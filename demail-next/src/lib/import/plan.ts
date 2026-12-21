// Turns an opened export into ordered batches. Blocks always come first, so nobody is mailable for even a moment in between.
import type { z } from "zod";
import type { Archive, RawRow } from "./archive";
import { addCounts, BATCH, BATCH_BYTES, NO_COUNTS, ROWS, type Counts, type Kind } from "./rows";

export const GROUPS = ["blocks", "contacts", "templates", "campaigns", "segments", "deals"] as const;
export type Group = (typeof GROUPS)[number];
export type Batch = { kind: Kind; rows: unknown[] };
export type Prepared = Record<Kind, { rows: unknown[]; skipped: number }>;

// Contacts need both block lists whole: a missing block would make someone mailable who must not be.
export const contactsAllowed = (a: Archive) => a.tables.suppressed_recipients.complete && a.tables.suppressed_domains.complete;

export const GROUP_KINDS: Record<Group, readonly Kind[]> = {
  blocks: ["blocked", "domains", "unsubscribed"],
  contacts: ["blocked", "domains", "unsubscribed", "labels", "contacts"],
  templates: ["templates"],
  campaigns: ["campaigns"],
  segments: ["labels", "segments"],
  deals: ["pipelines", "deals", "tasks"],
};

function groupBy(rows: RawRow[], column: string) {
  const out = new Map<string, RawRow[]>();
  for (const row of rows) {
    const key = row[column];
    if (!key) continue;
    const list = out.get(key);
    if (list) list.push(row);
    else out.set(key, [row]);
  }
  return out;
}

export function prepare(a: Archive, now: number): Prepared {
  const check = (kind: Kind, rows: unknown[]) => {
    const schema = ROWS[kind] as z.ZodType;
    const good: unknown[] = [];
    // Batches carry the checked values; the server checks them again.
    for (const row of rows) {
      const parsed = schema.safeParse(row);
      if (parsed.success && new TextEncoder().encode(JSON.stringify(parsed.data)).length <= BATCH_BYTES) good.push(parsed.data);
    }
    return { rows: good, skipped: rows.length - good.length };
  };
  const t = a.tables;
  const byId = (rows: RawRow[]) => new Map(rows.map((r) => [r.id ?? "", r]));
  const labelNames = new Map(t.labels.rows.map((r) => [r.id ?? "", r.name ?? ""]));
  const contactLabels = new Map<string, string[]>();
  for (const { contact_id, label_id } of t.contact_labels.rows) {
    const name = labelNames.get(label_id ?? "");
    if (!contact_id || !name) continue;
    const list = contactLabels.get(contact_id);
    if (list) list.push(name);
    else contactLabels.set(contact_id, [name]);
  }
  const contacts = byId(t.contacts.rows);
  const steps = groupBy(t.campaign_steps.rows, "campaign_id");
  const variants = groupBy(t.campaign_step_variants.rows, "step_id");
  const stages = groupBy(t.pipeline_stages.rows, "pipeline_id");
  const pipelines = byId(t.pipelines.rows);
  const stageById = byId(t.pipeline_stages.rows);

  const blocked = check("blocked", t.suppressed_recipients.rows);
  // A block that already ran out no longer blocks anyone.
  const live = (blocked.rows as { expires_at: string | null }[]).filter((b) => !b.expires_at || Date.parse(b.expires_at) > now);
  const domains = check("domains", t.suppressed_domains.rows);
  const stopped = new Set([...(live as unknown as { email: string }[]).map((b) => b.email), ...(domains.rows as { domain: string }[]).map((d) => d.domain)]);
  const isStopped = (address = "") => stopped.has(address) || stopped.has(address.slice(address.lastIndexOf("@") + 1));
  const segments = t.segments.rows.map((r) => {
    const used = (r.rules ?? "").match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi) ?? [];
    return { ...r, label_names: Object.fromEntries(used.flatMap((id) => (labelNames.get(id) ? [[id, labelNames.get(id)]] : []))) };
  });
  return {
    blocked: { rows: live, skipped: blocked.skipped + blocked.rows.length - live.length },
    domains,
    unsubscribed: check("unsubscribed", t.contacts.rows.filter((r) => r.subscribed !== "true").map((r) => ({ email: r.email, blocked: isStopped(r.email?.trim().toLowerCase()) }))),
    labels: check("labels", t.labels.rows),
    contacts: check("contacts", t.contacts.rows.map((r) => ({ ...r, custom_fields: r.custom_fields ?? "{}", invalid: r.verify_status === "invalid", labels: contactLabels.get(r.id ?? "") ?? [] }))),
    templates: check("templates", t.email_templates.rows),
    // An incomplete step list would import a campaign that reads as finished but is not.
    campaigns: t.campaign_steps.complete && t.campaign_step_variants.complete
      ? check("campaigns", t.campaigns.rows.map((c) => ({ ...c, steps: (steps.get(c.id ?? "") ?? []).map((s) => ({ ...s, variants: variants.get(s.id ?? "") ?? [] })) })))
      : { rows: [], skipped: t.campaigns.rows.length },
    segments: check("segments", segments),
    pipelines: check("pipelines", t.pipelines.rows.map((p) => ({ ...p, stages: stages.get(p.id ?? "") ?? [] }))),
    deals: check("deals", t.deals.rows.map((d) => ({ ...d, pipeline: pipelines.get(d.pipeline_id ?? ""), stage: stageById.get(d.stage_id ?? ""), contact_email: contacts.get(d.contact_id ?? "")?.email ?? null }))),
    tasks: check("tasks", t.deal_tasks.rows),
  };
}

export function batches(p: Prepared, kinds: ReadonlySet<Kind>): Batch[] {
  const out: Batch[] = [];
  for (const kind of Object.keys(ROWS) as Kind[]) {
    if (!kinds.has(kind)) continue;
    let rows: unknown[] = [];
    let bytes = 0;
    for (const row of p[kind].rows) {
      const size = new TextEncoder().encode(JSON.stringify(row)).length;
      if (rows.length === BATCH[kind] || (rows.length && bytes + size > BATCH_BYTES)) {
        out.push({ kind, rows });
        rows = [];
        bytes = 0;
      }
      rows.push(row);
      bytes += size;
    }
    if (rows.length) out.push({ kind, rows });
  }
  return out;
}

export function kindsFor(groups: Iterable<Group>, a: Archive): Set<Kind> {
  const kinds = new Set<Kind>();
  for (const group of groups) if (group !== "contacts" || contactsAllowed(a)) for (const kind of GROUP_KINDS[group]) kinds.add(kind);
  return kinds;
}

export type Totals = Partial<Record<Kind, Counts>>;
export type SendBatch = (batch: Batch) => Promise<{ counts: Counts } | { error: string }>;

// Runs batches one after another and stops at the first refusal; running the same file again picks up what is missing.
export async function runImport(p: Prepared, kinds: ReadonlySet<Kind>, send: SendBatch, onProgress: (done: number, all: number) => void = () => {}): Promise<{ totals: Totals; error: string | null }> {
  const totals: Totals = {};
  for (const kind of kinds) totals[kind] = { ...NO_COUNTS, skipped: p[kind].skipped };
  const work = batches(p, kinds);
  for (const [i, batch] of work.entries()) {
    onProgress(i, work.length);
    const result = await send(batch);
    if ("error" in result) return { totals, error: result.error };
    totals[batch.kind] = addCounts(totals[batch.kind] ?? NO_COUNTS, result.counts);
  }
  onProgress(work.length, work.length);
  return { totals, error: null };
}
