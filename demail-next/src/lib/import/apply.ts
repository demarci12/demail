import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Counts, Kind, Row } from "./rows";

// db acts as the signed-in user under RLS. admin writes blocks and contacts, which users cannot fully write; the caller has already checked role and workspace.
export type ImportContext = { db: SupabaseClient; admin: SupabaseClient; orgId: string; userId: string; dry: boolean };
type Values = Record<string, unknown>;
type Outcome = "added" | "existing" | "skipped";

// The same row of the same export always gets the same new id in a workspace, so a repeated import finds what it made before.
export function importedId(orgId: string, table: string, sourceId: string): string {
  const h = createHash("sha256").update(`demail-import:${orgId}:${table}:${sourceId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const lower = (s: string) => s.trim().toLowerCase();
const tally = (outcomes: Iterable<Outcome>): Counts => {
  const counts = { added: 0, existing: 0, skipped: 0 };
  for (const o of outcomes) counts[o]++;
  return counts;
};
function must<T>(result: { data: T; error: { code?: string } | null }): NonNullable<T> {
  if (result.error || result.data === null) throw new Error(`import query failed: ${result.error?.code ?? "no data"}`);
  return result.data as NonNullable<T>;
}
function ok(result: { error: { code?: string } | null }) {
  if (result.error) throw new Error(`import write failed: ${result.error.code ?? "unknown"}`);
}

// Filters travel in the request address, so a list is cut by length as well as by count.
function chunks(values: Iterable<string>): string[][] {
  const out: string[][] = [];
  let size = Infinity;
  for (const v of new Set(values)) {
    if (size + v.length > 5000 || out[out.length - 1].length >= 100) {
      out.push([]);
      size = 0;
    }
    out[out.length - 1].push(v);
    size += v.length + 6;
  }
  return out;
}
async function find<T>(c: ImportContext, client: SupabaseClient, table: string, columns: string, column: string, values: Iterable<string>): Promise<T[]> {
  const rows: T[] = [];
  for (const part of chunks(values)) rows.push(...(must(await client.from(table).select(columns).eq("organization_id", c.orgId).in(column, part)) as T[]));
  return rows;
}
async function all<T>(c: ImportContext, table: string, columns: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const page = must(await c.db.from(table).select(columns).eq("organization_id", c.orgId).order("id").range(from, from + 999)) as T[];
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

// Where each row of the file lives here: under its own id when the file came from this workspace, else under its import id.
async function here(c: ImportContext, table: string, sourceIds: string[]): Promise<Map<string, string>> {
  const found = new Set((await find<{ id: string }>(c, c.db, table, "id", "id", sourceIds.flatMap((s) => [s, importedId(c.orgId, table, s)]))).map((r) => r.id));
  const out = new Map<string, string>();
  for (const s of sourceIds) for (const id of [importedId(c.orgId, table, s), s]) if (found.has(id)) out.set(s, id);
  return out;
}

// One request for the batch; when a row is refused, each row is tried alone so only that one is left out.
async function insert(client: SupabaseClient, table: string, rows: Values[]): Promise<Outcome[]> {
  if (!rows.length) return [];
  const { error } = await client.from(table).insert(rows);
  if (!error) return rows.map(() => "added");
  if (!/^2[23]/.test(error.code ?? "")) throw new Error(`import write failed: ${error.code ?? "unknown"}`);
  if (rows.length === 1) return [error.code === "23505" ? "existing" : "skipped"];
  const out: Outcome[] = [];
  for (const row of rows) out.push(...(await insert(client, table, [row])));
  return out;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");
const stricter = (a: string | null, b: string | null) => a === null || (b !== null && Date.parse(a) >= Date.parse(b)) ? a : b;

async function blocked(c: ImportContext, rows: Row<"blocked">[]): Promise<Counts> {
  const wanted = new Map<string, Row<"blocked">>();
  for (const row of rows) {
    const same = wanted.get(row.email);
    wanted.set(row.email, same ? { ...same, expires_at: stricter(same.expires_at, row.expires_at) } : row);
  }
  const current = new Map((await find<{ email: string; expires_at: string | null }>(c, c.admin, "suppressed_recipients", "email, expires_at", "email", wanted.keys())).map((r) => [lower(r.email), r.expires_at]));
  const missing = [...wanted.values()].filter((r) => !current.has(r.email));
  // The pattern only narrows the search, since an address may hold wildcard characters; the exact comparison decides.
  const locate = async (table: string, email: string) =>
    (must(await c.admin.from(table).select("id, email").eq("organization_id", c.orgId).ilike("email", escapeLike(email))) as { id: string; email: string }[]).filter((r) => lower(r.email) === email).map((r) => r.id);
  const extend = async (r: Row<"blocked">): Promise<Outcome> => {
    // Unsubscribing first means an interruption never leaves a longer block with a subscribed contact.
    ok(await c.admin.from("contacts").update({ subscribed: false }).eq("organization_id", c.orgId).in("id", await locate("contacts", r.email)));
    // The condition repeats the comparison in the database, so a block made longer meanwhile is never cut short.
    const q = c.admin.from("suppressed_recipients").update({ expires_at: r.expires_at }).eq("organization_id", c.orgId).in("id", await locate("suppressed_recipients", r.email));
    ok(await (r.expires_at === null ? q.not("expires_at", "is", null) : q.lt("expires_at", r.expires_at)));
    return "added";
  };
  const outcomes: Outcome[] = [];
  for (const [email, r] of wanted) {
    if (!current.has(email)) continue;
    const now = current.get(email) ?? null;
    if (now === null || (r.expires_at !== null && Date.parse(r.expires_at) <= Date.parse(now))) outcomes.push("existing");
    else outcomes.push(c.dry ? "added" : await extend(r));
  }
  if (c.dry) return tally([...outcomes, ...missing.map(() => "added" as const)]);
  const inserted = await insert(c.admin, "suppressed_recipients", missing.map((r) => ({ organization_id: c.orgId, email: r.email, reason: r.reason, source: r.source, expires_at: r.expires_at })));
  for (const [i, outcome] of inserted.entries()) {
    // Appeared since the lookup, or is stored in other letter case.
    if (outcome === "existing") await extend(missing[i]);
    if (outcome === "skipped") throw new Error("import refused a block");
  }
  return tally([...outcomes, ...inserted]);
}

async function domains(c: ImportContext, rows: Row<"domains">[]): Promise<Counts> {
  const wanted = new Map(rows.map((r) => [r.domain, r]));
  const current = new Set((await find<{ domain: string }>(c, c.admin, "suppressed_domains", "domain", "domain", wanted.keys())).map((r) => r.domain));
  const missing = [...wanted.values()].filter((r) => !current.has(r.domain));
  const kept = [...wanted.keys()].filter((d) => current.has(d)).map(() => "existing" as const);
  if (c.dry) return tally([...kept, ...missing.map(() => "added" as const)]);
  const inserted = await insert(c.admin, "suppressed_domains", missing.map((r) => ({ organization_id: c.orgId, domain: r.domain, reason: r.reason, source: "import" })));
  if (inserted.includes("skipped")) throw new Error("import refused a block");
  return tally([...kept, ...inserted]);
}

// People who unsubscribed in the other workspace and are still subscribed here get a permanent block.
async function unsubscribed(c: ImportContext, rows: Row<"unsubscribed">[]): Promise<Counts> {
  const contacts = await find<{ email: string; subscribed: boolean }>(c, c.admin, "contacts", "email, subscribed", "email", rows.map((r) => r.email));
  const subscribed = contacts.filter((r) => r.subscribed).map((r) => lower(r.email));
  if (!c.dry && subscribed.length) {
    await blocked(c, subscribed.map((email) => ({ email, reason: "Unsubscribed in the imported workspace", source: "unsubscribe", expires_at: null })));
    for (const part of chunks(subscribed)) ok(await c.admin.from("contacts").update({ subscribed: false }).eq("organization_id", c.orgId).in("email", part));
  }
  // A check runs before the blocks are written, so people counted there are not counted a second time here.
  const handled = new Set(c.dry ? rows.filter((r) => r.blocked).map((r) => r.email) : []);
  const added = subscribed.filter((email) => !handled.has(email)).length;
  return { added, existing: contacts.length - added, skipped: 0 };
}

const byName = <T extends { name: string }>(rows: T[]) => new Map(rows.map((r) => [lower(r.name), r]));

// Labels, templates and segments: a row already imported or a name already used here is kept as it is.
async function named(c: ImportContext, table: string, rows: { id: string; name: string }[], values: (row: never) => Values): Promise<Counts> {
  const [mine, names] = [await here(c, table, rows.map((r) => r.id)), byName(await all<{ id: string; name: string }>(c, table, "id, name"))];
  const outcomes: Outcome[] = [];
  const fresh: Values[] = [];
  const taken = new Set(names.keys());
  for (const r of rows) {
    if (mine.has(r.id) || taken.has(lower(r.name))) {
      outcomes.push("existing");
      continue;
    }
    taken.add(lower(r.name));
    fresh.push({ id: importedId(c.orgId, table, r.id), organization_id: c.orgId, name: r.name, ...values(r as never) });
  }
  return tally([...outcomes, ...(c.dry ? fresh.map(() => "added" as const) : await insert(c.db, table, fresh))]);
}

async function contacts(c: ImportContext, rows: Row<"contacts">[]): Promise<Counts> {
  const wanted = new Map<string, Row<"contacts">>();
  for (const r of rows) {
    const same = wanted.get(r.email);
    if (!same) wanted.set(r.email, r);
    else if (!r.subscribed) wanted.set(r.email, { ...same, subscribed: false });
  }
  const list = [...wanted.values()];
  const taken = new Set((await find<{ email: string }>(c, c.admin, "contacts", "email", "email", wanted.keys())).map((r) => lower(r.email)));
  const mine = await here(c, "contacts", list.map((r) => r.id));
  const missing = list.filter((r) => !taken.has(r.email) && !mine.has(r.id));
  const kept = list.length - missing.length;
  if (c.dry) return { added: missing.length, existing: kept, skipped: 0 };

  const now = Date.now();
  const blocks = new Set((await find<{ email: string; expires_at: string | null }>(c, c.admin, "suppressed_recipients", "email, expires_at", "email", missing.map((r) => r.email)))
    .filter((b) => !b.expires_at || Date.parse(b.expires_at) > now).map((b) => lower(b.email)));
  const outcomes = await insert(c.admin, "contacts", missing.map((r) => ({
    id: importedId(c.orgId, "contacts", r.id), organization_id: c.orgId, email: r.email, first_name: r.first_name, last_name: r.last_name, company: r.company, phone: r.phone,
    timezone: r.timezone, custom_fields: r.custom_fields, subscribed: r.subscribed && !blocks.has(r.email), created_by: c.userId,
    // A known bad address stays marked, because campaigns skip those. Every other check runs again here.
    verify_status: r.invalid ? "invalid" : null, verified_at: r.invalid ? new Date(now).toISOString() : null,
  })));

  // Labels go to contacts this import made; one left without any by an interrupted run gets them now.
  const made = new Map(list.map((r) => [importedId(c.orgId, "contacts", r.id), r]));
  const present = await find<{ id: string }>(c, c.db, "contacts", "id", "id", made.keys());
  const labelled = new Set((await find<{ contact_id: string }>(c, c.db, "contact_labels", "contact_id", "contact_id", present.map((r) => r.id))).map((r) => r.contact_id));
  const labels = byName(await all<{ id: string; name: string }>(c, "labels", "id, name"));
  const links = present.filter((r) => !labelled.has(r.id)).flatMap((r) =>
    [...new Set((made.get(r.id)?.labels ?? []).flatMap((name) => labels.get(lower(name))?.id ?? []))].map((label_id) => ({ contact_id: r.id, label_id, organization_id: c.orgId })));
  for (let i = 0; i < links.length; i += 1000) ok(await c.db.from("contact_labels").upsert(links.slice(i, i + 1000), { onConflict: "contact_id,label_id", ignoreDuplicates: true }));
  return tally([...Array<Outcome>(kept).fill("existing"), ...outcomes]);
}

async function campaign(c: ImportContext, r: Row<"campaigns">): Promise<Outcome> {
  const existing = (await here(c, "campaigns", [r.id])).get(r.id);
  const id = existing ?? importedId(c.orgId, "campaigns", r.id);
  if (existing) {
    if (existing === r.id || !r.steps.length) return "existing";
    // A draft without steps is what an interrupted import leaves behind.
    const state = must(await c.db.from("campaigns").select("status").eq("organization_id", c.orgId).eq("id", id)) as { status: string }[];
    const steps = must(await c.db.from("campaign_steps").select("id").eq("organization_id", c.orgId).eq("campaign_id", id).limit(1));
    if (state[0]?.status !== "draft" || steps.length) return "existing";
  }
  if (c.dry) return "added";
  const stepId = (s: string | null) => (s && r.steps.some((x) => x.id === s) ? importedId(c.orgId, "campaign_steps", s) : null);
  if (!existing) {
    const [outcome] = await insert(c.db, "campaigns", [{
      id, organization_id: c.orgId, name: r.name, status: "draft", stop_on_reply: r.stop_on_reply, daily_limit: r.daily_limit, timezone: r.timezone, send_days: r.send_days,
      send_start: r.send_start, send_end: r.send_end, unsubscribe_header: r.unsubscribe_header, track_opens: r.track_opens, track_clicks: r.track_clicks,
      skip_holidays: r.skip_holidays, esp_matching: r.esp_matching, lead_local_time: r.lead_local_time,
    }]);
    if (outcome !== "added") return outcome;
  }
  // All steps in one statement: conditions point at later steps.
  const failed = await insertAll(c.db, "campaign_steps", r.steps.map((s) => ({
    id: importedId(c.orgId, "campaign_steps", s.id), organization_id: c.orgId, campaign_id: id, position: s.position, type: s.type, name: s.name,
    subject: s.type === "email" ? s.subject : null, body_plain: s.type === "email" ? s.body_plain : null, wait_seconds: s.type === "wait" ? s.wait_seconds : null,
    branch_condition: s.type === "branch" ? s.branch_condition : null, branch_path: s.type === "branch" ? s.branch_path : null,
    yes_action: s.type === "branch" ? s.yes_action : null, yes_step_id: s.type === "branch" ? stepId(s.yes_step_id) : null,
    no_action: s.type === "branch" ? s.no_action : null, no_step_id: s.type === "branch" ? stepId(s.no_step_id) : null,
    promote_winner: s.type === "email" && s.promote_winner, promote_min_sample: s.promote_min_sample,
  })))
    ?? await insertAll(c.db, "campaign_step_variants", r.steps.filter((s) => s.type === "email").flatMap((s) => s.variants.map((v) => ({
    id: importedId(c.orgId, "campaign_step_variants", v.id), organization_id: c.orgId, step_id: importedId(c.orgId, "campaign_steps", s.id), label: v.label, subject: v.subject, body_plain: v.body_plain, active: v.active,
  }))));
  if (failed === null) return "added";
  // Never leave half a campaign.
  ok(await c.db.from("campaigns").delete().eq("organization_id", c.orgId).eq("id", id).eq("status", "draft"));
  // Only a refused row is the campaign's own fault; anything else stops the import so a repeat can finish it.
  if (!/^2[23]/.test(failed)) throw new Error(`import write failed: ${failed || "unknown"}`);
  return "skipped";
}
// The error code of a refused write, or null when every row went in.
async function insertAll(client: SupabaseClient, table: string, rows: Values[]): Promise<string | null> {
  const error = rows.length ? (await client.from(table).insert(rows)).error : null;
  return error ? (error.code ?? "") : null;
}

async function segments(c: ImportContext, rows: Row<"segments">[]): Promise<Counts> {
  const labels = byName(await all<{ id: string; name: string }>(c, "labels", "id, name"));
  const usable: { id: string; name: string; rules: unknown }[] = [];
  for (const r of rows) {
    const conditions = r.rules.conditions.map((rule) => {
      if (rule.field !== "label") return rule;
      const name = r.label_names[rule.value];
      const value = name && (labels.get(lower(name))?.id ?? (c.dry ? rule.value : undefined));
      return value ? { ...rule, value } : null;
    });
    // Dropping a condition would widen the segment, so it is left out as a whole.
    if (conditions.every((x) => x !== null)) usable.push({ id: r.id, name: r.name, rules: { match: r.rules.match, conditions } });
  }
  const counts = await named(c, "segments", usable, (r: { rules: unknown }) => ({ rules: r.rules, live: false, campaign_id: null }));
  return { ...counts, skipped: counts.skipped + rows.length - usable.length };
}

type Stage = { id: string; name: string; pipeline_id: string; position: number };
async function pipelines(c: ImportContext, rows: Row<"pipelines">[]): Promise<Counts> {
  const current = await all<{ id: string; name: string; position: number }>(c, "pipelines", "id, name, position");
  const names = byName(current);
  const mine = await here(c, "pipelines", rows.map((r) => r.id));
  let last = Math.max(-1, ...current.map((p) => p.position));
  const outcomes: Outcome[] = [];
  for (const r of [...rows].sort((a, b) => a.position - b.position)) {
    let id = mine.get(r.id) ?? names.get(lower(r.name))?.id;
    outcomes.push(id ? "existing" : "added");
    if (c.dry) continue;
    if (!id) {
      id = importedId(c.orgId, "pipelines", r.id);
      ok(await c.db.from("pipelines").insert({ id, organization_id: c.orgId, name: r.name, position: ++last }));
      names.set(lower(r.name), { id, name: r.name, position: last });
    }
    // Stages the pipeline lacks go at its end, so every imported deal has a place.
    const stages = must(await c.db.from("pipeline_stages").select("id, name, pipeline_id, position").eq("organization_id", c.orgId).eq("pipeline_id", id)) as Stage[];
    const known = new Set(stages.flatMap((s) => [s.id, lower(s.name)]));
    let position = Math.max(-1, ...stages.map((s) => s.position));
    const fresh: Values[] = [];
    for (const s of [...r.stages].sort((a, b) => a.position - b.position)) {
      const stageId = importedId(c.orgId, "pipeline_stages", s.id);
      if (known.has(stageId) || known.has(s.id) || known.has(lower(s.name))) continue;
      known.add(lower(s.name));
      fresh.push({ id: stageId, organization_id: c.orgId, pipeline_id: id, name: s.name, color: s.color, position: ++position });
    }
    if (fresh.length) ok(await c.db.from("pipeline_stages").insert(fresh));
  }
  return tally(outcomes);
}

async function deals(c: ImportContext, rows: Row<"deals">[]): Promise<Counts> {
  const mine = await here(c, "deals", rows.map((r) => r.id));
  const fresh = rows.filter((r) => !mine.has(r.id));
  const kept = Array<Outcome>(rows.length - fresh.length).fill("existing");
  if (c.dry || !fresh.length) return tally([...kept, ...fresh.map(() => "added" as const)]);
  const names = byName(await all<{ id: string; name: string }>(c, "pipelines", "id, name"));
  const pipelineIds = await here(c, "pipelines", fresh.map((r) => r.pipeline.id));
  const stages = await all<Stage>(c, "pipeline_stages", "id, name, pipeline_id, position");
  const people = new Map((await find<{ id: string; email: string }>(c, c.db, "contacts", "id, email", "email", fresh.flatMap((r) => r.contact_email ?? []))).map((r) => [lower(r.email), r.id]));
  const campaigns = await here(c, "campaigns", fresh.flatMap((r) => r.campaign_id ?? []));
  const values: Values[] = [];
  for (const r of fresh) {
    const pipeline = pipelineIds.get(r.pipeline.id) ?? names.get(lower(r.pipeline.name))?.id;
    const options = stages.filter((s) => s.pipeline_id === pipeline);
    const stage = options.find((s) => s.id === r.stage.id || s.id === importedId(c.orgId, "pipeline_stages", r.stage.id)) ?? options.find((s) => lower(s.name) === lower(r.stage.name));
    if (!stage) continue;
    values.push({
      id: importedId(c.orgId, "deals", r.id), organization_id: c.orgId, pipeline_id: stage.pipeline_id, stage_id: stage.id, contact_id: (r.contact_email && people.get(r.contact_email)) || null,
      campaign_id: (r.campaign_id && campaigns.get(r.campaign_id)) || null, name: r.name, value: r.value, currency: r.currency, status: r.status,
      expected_close_date: r.expected_close_date, won_at: r.won_at, lost_at: r.lost_at, lost_reason: r.lost_reason, notes: r.notes,
    });
  }
  return tally([...kept, ...Array<Outcome>(fresh.length - values.length).fill("skipped"), ...(await insert(c.db, "deals", values))]);
}

async function tasks(c: ImportContext, rows: Row<"tasks">[]): Promise<Counts> {
  const mine = await here(c, "deal_tasks", rows.map((r) => r.id));
  const parents = await here(c, "deals", rows.map((r) => r.deal_id));
  const outcomes: Outcome[] = [];
  const values: Values[] = [];
  for (const r of rows) {
    const deal = parents.get(r.deal_id);
    if (mine.has(r.id)) outcomes.push("existing");
    else if (c.dry) outcomes.push("added");
    else if (!deal) outcomes.push("skipped");
    else values.push({ id: importedId(c.orgId, "deal_tasks", r.id), organization_id: c.orgId, deal_id: deal, title: r.title, due_at: r.due_at, done_at: r.done_at });
  }
  return tally([...outcomes, ...(await insert(c.db, "deal_tasks", values))]);
}

export async function applyRows<K extends Kind>(c: ImportContext, kind: K, checked: Row<K>[]): Promise<Counts> {
  const rows = checked as never;
  switch (kind as Kind) {
    case "blocked": return blocked(c, rows);
    case "domains": return domains(c, rows);
    case "unsubscribed": return unsubscribed(c, rows);
    case "labels": return named(c, "labels", rows, (r: Row<"labels">) => ({ color: r.color }));
    case "contacts": return contacts(c, rows);
    case "templates": return named(c, "email_templates", rows, (r: Row<"templates">) => ({ category: r.category, subject: r.subject, body_plain: r.body_plain }));
    case "campaigns": {
      const outcomes: Outcome[] = [];
      for (const r of checked as Row<"campaigns">[]) outcomes.push(await campaign(c, r));
      return tally(outcomes);
    }
    case "segments": return segments(c, rows);
    case "pipelines": return pipelines(c, rows);
    case "deals": return deals(c, rows);
    case "tasks": return tasks(c, rows);
  }
}
