import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { openFor } from "@/lib/crypto/secretbox";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildDraft, cleanLine } from "./draft";
import { isTransient, ProviderError, type ClientOptions } from "./http";
import { cleanBlock, cleanLead } from "./lead";
import { openInstantly } from "./providers/instantly";
import { openSmartlead } from "./providers/smartlead";
import { isTool, TOOL_NAMES, type LeadStat, type MigrationOptions, type MigrationPreview, type Progress, type RunPhase, type Session, type Tool } from "./types";

type Admin = SupabaseClient<Database>;
type Job = Database["public"]["Functions"]["claim_tool_migration"]["Returns"][number];
export type MigrationError = "key" | "forbidden" | "unavailable" | "bad_reply" | "member_gone" | "key_missing" | "internal";

const TICK_MS = 40_000;
const SLICE_MS = 20_000;
const LEASE_SECONDS = 120;
const MAX_CAMPAIGNS = 500;
const MAX_MAILBOXES = 2000;
const MAX_BLOCKLIST_COUNT = 10_000;
const MAX_ATTEMPTS = 20;
const MAX_INTERNAL_ATTEMPTS = 5;

export function openTool(tool: Tool, key: string, opts?: ClientOptions): Session {
  return tool === "instantly" ? openInstantly(key, opts) : openSmartlead(key, opts);
}

// Works through waiting moves for one tick. Every page is checkpointed, so a stopped tick or a closed window loses nothing.
export async function runMigrateTick(opts: { admin?: Admin; open?: typeof openTool; budgetMs?: number } = {}) {
  const admin = opts.admin ?? createAdminClient();
  const deadline = Date.now() + (opts.budgetMs ?? TICK_MS);
  let jobs = 0;
  while (Date.now() < deadline) {
    const { data, error } = await admin.rpc("claim_tool_migration", { p_lease_seconds: LEASE_SECONDS });
    if (error) throw new Error("Could not claim a move");
    const job = data?.[0];
    if (!job) break;
    jobs++;
    await work(admin, job, opts.open ?? openTool, Math.min(deadline, Date.now() + SLICE_MS));
  }
  return { jobs };
}

// Thrown when the job was canceled or another worker holds it; the work stops without writing.
class LeaseLost extends Error {}

type Ctx = { admin: Admin; job: Job; tool: Tool; session: Session; options: MigrationOptions; preview: MigrationPreview; progress: Progress; advanced: boolean };
type Patch = Database["public"]["Tables"]["tool_migrations"]["Update"];

async function update(admin: Admin, job: Job, patch: Patch) {
  const { data, error } = await admin.from("tool_migrations").update(patch).eq("id", job.id).eq("lease_token", job.lease_token).eq("status", job.status).select("id");
  if (error) throw new Error("Could not save the move");
  if (!data?.length) throw new LeaseLost();
}
const finish = (admin: Admin, job: Job, status: "done" | "failed", error: MigrationError | null = null) =>
  update(admin, job, { status, error, finished_at: new Date().toISOString(), lease_token: null, lease_until: null });
const release = (admin: Admin, job: Job, waitMs: number) =>
  update(admin, job, { lease_token: null, lease_until: null, next_run_at: new Date(Date.now() + waitMs).toISOString() });

async function work(admin: Admin, job: Job, open: typeof openTool, sliceEnd: number) {
  let advanced = false;
  try {
    if (!job.authorized) return await finish(admin, job, "failed", "member_gone");
    if (!job.key_sealed || !isTool(job.provider)) return await finish(admin, job, "failed", "key_missing");
    let key: string;
    try {
      key = openFor("migration-key", job.key_sealed);
    } catch {
      return await finish(admin, job, "failed", "key_missing");
    }
    const ctx: Ctx = {
      admin, job, tool: job.provider, session: open(job.provider, key, { deadline: sliceEnd }),
      options: job.options as unknown as MigrationOptions, preview: job.preview as unknown as MigrationPreview, progress: job.progress as unknown as Progress, advanced: false,
    };
    const step = job.status === "scanning" ? scanStep : runStep;
    try {
      while (Date.now() < sliceEnd) if (await step(ctx)) return;
    } finally {
      advanced = ctx.advanced;
    }
    await release(admin, job, 0);
  } catch (e) {
    if (e instanceof LeaseLost) return;
    await settle(admin, job, e, advanced).catch(() => undefined);
  }
}

// Waits out a temporary problem and ends the move on a lasting one. What already arrived stays.
async function settle(admin: Admin, job: Job, e: unknown, advanced: boolean) {
  const attempts = advanced ? 1 : job.attempts;
  const backoff = Math.min(30_000 * 2 ** (attempts - 1), 15 * 60_000);
  if (e instanceof ProviderError) {
    if (e.kind === "deadline" && advanced) return release(admin, job, 0);
    if (isTransient(e)) return attempts >= MAX_ATTEMPTS ? finish(admin, job, "failed", "unavailable") : release(admin, job, Math.max(e.retryAfterMs, backoff));
    return finish(admin, job, "failed", e.kind === "key" || e.kind === "forbidden" ? e.kind : "bad_reply");
  }
  console.error("tool migration step failed", e instanceof Error ? e.message : "unknown error");
  return attempts >= MAX_INTERNAL_ATTEMPTS ? finish(admin, job, "failed", "internal") : release(admin, job, backoff);
}

// One request-sized piece of the preview. Returns true once the preview is ready.
async function scanStep(ctx: Ctx): Promise<boolean> {
  const { session, preview, progress } = ctx;
  const save = async (next: Progress, patch: Patch = {}) => {
    await update(ctx.admin, ctx.job, { preview: ctx.preview as unknown as Json, progress: next as unknown as Json, attempts: 0, ...patch });
    ctx.progress = next;
    ctx.advanced = true;
  };
  switch (progress.phase ?? "campaigns") {
    case "campaigns": {
      const all = await session.campaigns();
      preview.campaigns = all.slice(0, MAX_CAMPAIGNS).map((c) => ({ ...c, id: c.id.slice(0, 200), name: cleanLine(c.name, 200) }));
      preview.truncated = all.length > MAX_CAMPAIGNS;
      await save({ phase: "mailboxes" });
      return false;
    }
    case "mailboxes":
      preview.mailboxes = (await session.mailboxes()).slice(0, MAX_MAILBOXES).map((m) => ({ email: cleanLine(m.email, 320), name: cleanLine(m.name, 200), kind: m.kind }));
      await save({ phase: "counts", i: 0 });
      return false;
    case "counts": {
      const campaigns = preview.campaigns ?? [];
      const from = progress.i ?? 0;
      const batch = campaigns.slice(from, from + session.countBatch);
      if (batch.length) {
        const counts = await unlessRefused(() => session.leadCounts(batch.map((c) => c.id)), {} as Record<string, number>);
        for (const c of batch) c.leads = Object.hasOwn(counts, c.id) ? Math.max(0, Math.floor(counts[c.id])) : null;
      }
      const next = from + batch.length;
      await save(next < campaigns.length ? { phase: "counts", i: next } : { phase: "blocklist", page: null });
      return false;
    }
    default: {
      const page = await session.blocklist(progress.page ?? null);
      preview.blocklist = (preview.blocklist ?? 0) + page.items.length;
      preview.blocklist_more = page.next !== null && preview.blocklist >= MAX_BLOCKLIST_COUNT;
      if (page.next && !preview.blocklist_more) {
        await save({ phase: "blocklist", page: page.next });
        return false;
      }
      await save({}, { status: "ready", lease_token: null, lease_until: null });
      return true;
    }
  }
}

// One page of the import, in the order that keeps people safe: blocklist, campaigns, leads. Returns true when all of it is done.
async function runStep(ctx: Ctx): Promise<boolean> {
  const { session, options, progress } = ctx;
  const toolName = TOOL_NAMES[ctx.tool];
  const order = (["blocklist", "campaigns", "leads"] as const).filter((p) => options[p]);
  const phase = (progress.phase as RunPhase | undefined) ?? order[0];
  if (!phase) {
    await finish(ctx.admin, ctx.job, "done");
    return true;
  }
  const nextPhase = order[order.indexOf(phase) + 1];
  const selected = new Set(options.campaign_ids);
  const campaigns = (ctx.preview.campaigns ?? []).filter((c) => selected.has(c.id));
  // Leads the tool keeps outside campaigns come along only when everything else does.
  const loose = session.looseLeads && !ctx.preview.truncated && campaigns.length === (ctx.preview.campaigns ?? []).length;
  const ids: (string | null)[] = campaigns.map((c) => c.id);
  if (phase === "leads" && loose) ids.push(null);

  const i = progress.i ?? 0;
  const after = (done: boolean): Progress => (done ? { phase: nextPhase ?? phase, i: nextPhase ? 0 : ids.length } : { phase, i: i + 1 });
  const base = { p_migration: ctx.job.id, p_token: ctx.job.lease_token };
  const saved = (next: Progress, r: { data: boolean | null; error: { code?: string } | null }) => {
    if (r.error) throw new Error(`Could not save imported data (${r.error.code ?? "unknown"})`);
    if (!r.data) throw new LeaseLost();
    ctx.progress = next;
    ctx.advanced = true;
  };
  const json = (v: unknown) => v as Json;

  if (phase === "blocklist") {
    // Only after(true) sets i on a blocklist-only run. The last page committed
    // atomically with that checkpoint, even if the separate finish write failed.
    if (!nextPhase && progress.i !== undefined && !progress.page) {
      await finish(ctx.admin, ctx.job, "done");
      return true;
    }
    const page = await session.blocklist(progress.page ?? null);
    const rows = page.items.map(cleanBlock).filter((b) => b !== null);
    const next: Progress = page.next ? { phase, page: page.next } : after(true);
    saved(next, await ctx.admin.rpc("import_tool_blocklist", { ...base, p_rows: json(rows), p_reason: `Imported from ${toolName}`, p_progress: json(next) }));
    return !page.next && !nextPhase ? finish(ctx.admin, ctx.job, "done").then(() => true) : false;
  }

  if (i >= ids.length) {
    if (!nextPhase) {
      await finish(ctx.admin, ctx.job, "done");
      return true;
    }
    ctx.progress = after(true);
    return false;
  }
  const id = ids[i];

  if (phase === "campaigns") {
    const next = after(false);
    const source = await unlessRefused(() => session.campaign(id as string), null);
    if (!source) {
      await skip(ctx, "campaigns_skipped", next);
      return false;
    }
    const names = new Map((ctx.preview.mailboxes ?? []).map((m) => [m.email, m.name]));
    for (const s of source.senders) s.name ||= names.get(s.email) ?? "";
    saved(next, await ctx.admin.rpc("import_tool_campaign", { ...base, p_source: id as string, p_campaign: json(buildDraft(source)), p_progress: json(next) }));
    return false;
  }

  if (id !== null && session.stats && !progress.stats) {
    const page = await unlessRefused(() => session.stats!(id, progress.page ?? null), null);
    if (!page) {
      // Without knowing who was already written to, nobody in this campaign is brought over.
      await skip(ctx, "lead_lists_skipped", after(false));
      return false;
    }
    const next: Progress = page.next ? { phase, i, page: page.next } : { phase, i, stats: true };
    saved(next, await ctx.admin.rpc("save_tool_lead_stats", { ...base, p_source: id, p_rows: json(page.items.filter((r) => r.email.length <= 320)), p_progress: json(next) }));
    return false;
  }
  const page = await unlessRefused(() => session.leads(id, progress.page ?? null, (emails) => readStats(ctx, id, emails)), null);
  if (!page) {
    await skip(ctx, id === null ? null : "lead_lists_skipped", after(false));
    return false;
  }
  const rows = page.items.map(cleanLead).filter((l) => l !== null);
  const next: Progress = page.next ? { phase, i, page: page.next, stats: progress.stats } : after(false);
  saved(next, await ctx.admin.rpc("import_tool_leads", { ...base, p_source: id ?? "", p_rows: json(rows), p_label: `From ${toolName}`, p_tool: toolName, p_progress: json(next) }));
  return false;
}

// A single listing the tool will not serve is skipped and counted; a key, outage or rate problem still stops the step.
async function unlessRefused<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (e instanceof ProviderError && (e.kind === "not_found" || e.kind === "bad")) return fallback;
    throw e;
  }
}

async function skip(ctx: Ctx, count: "campaigns_skipped" | "lead_lists_skipped" | null, next: Progress) {
  const { data, error } = await ctx.admin.from("tool_migrations").select("counts").eq("id", ctx.job.id).single();
  if (error) throw new Error("Could not read the move");
  const counts = { ...(data.counts as Record<string, number>) };
  if (count) counts[count] = (counts[count] ?? 0) + 1;
  await update(ctx.admin, ctx.job, { counts, progress: next as unknown as Json, attempts: 0 });
  ctx.progress = next;
  ctx.advanced = true;
}

async function readStats(ctx: Ctx, campaignId: string | null, emails: string[]): Promise<Map<string, LeadStat>> {
  if (!emails.length || campaignId === null) return new Map();
  const { data, error } = await ctx.admin.from("tool_migration_leads").select("email, steps, replied, bounced, unsubscribed")
    .eq("migration_id", ctx.job.id).eq("organization_id", ctx.job.organization_id).eq("source_id", campaignId).in("email", emails);
  if (error) throw new Error("Could not read lead progress");
  return new Map((data ?? []).map((r) => [r.email, r]));
}
