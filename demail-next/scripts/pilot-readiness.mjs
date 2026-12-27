#!/usr/bin/env node
// Run from demail-next. No tokens, message bodies, URLs, addresses or per-customer IDs in output.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { z } from "zod";
import { metric, operatorEvidence } from "./operator-evidence.mjs";
import { inventoryQuery, inventorySchema } from "./pilot-inventory.mjs";
import { compareWorkers } from "./scheduler-observation.mjs";
const [project, previousFile, ...extra] = process.argv.slice(2);
if (extra.length || !/^[a-z]{20}$/.test(project ?? "")) throw Error("Usage: node scripts/pilot-readiness.mjs PROJECT_REF [previous-report.json]");
const sql = (query, schema) => operatorEvidence(project, ["db","query","--read-only",query],
  result => schema.parse(result.rows));
const local = readdirSync("supabase/migrations").filter(f => f.endsWith(".sql")).map(f => f.split("_")[0]).sort();
if (new Set(local).size !== local.length) throw Error("Duplicate migration version");
const applied = sql("select version from supabase_migrations.schema_migrations order by version", z.array(z.object({ version: z.string().regex(/^\d{14}$/) }))).map(r => r.version);
const pending = local.filter(v => !applied.includes(v));
const unexpected = applied.filter(v => !local.includes(v));
const expected = new Map([...readFileSync("supabase/setup/schedule.sql","utf8")
  .matchAll(/cron\.schedule\(\s*'(demail-[\w-]+)',\s*'([^']+)'/g)].map(m => [m[1],m[2]]));
const running = sql("select jobname,schedule from cron.job where active and jobname like 'demail-%'", z.array(z.object({ jobname: z.string(), schedule: z.string() })));
const missing = [...expected.keys()].filter(name => !running.some(r => r.jobname === name));
const changed = running.filter(r => expected.has(r.jobname) && expected.get(r.jobname) !== r.schedule).map(r => r.jobname);
const extraJobs = running.filter(r => !expected.has(r.jobname)).length;
const workers = sql(`select wanted.job,h.runs,h.last_run_at,h.last_ok,now() as observed_at,
  (select held from public.campaign_dispatch_control where singleton) as held,
  coalesce(h.last_ok and h.last_run_at between now() - interval '5 minutes' and now(),false) as healthy
  from (values ('send'),('sync'),('warmup')) wanted(job)
  left join public.cron_heartbeats h using(job) order by wanted.job`, z.array(z.object({
  job: z.enum(["send","sync","warmup"]), runs: metric.nullable(), last_run_at: z.string().nullable(),
  last_ok: z.boolean().nullable(), observed_at: z.string(), held: z.boolean(), healthy: z.boolean(),
})).length(3).refine(rows => new Set(rows.map(r=>r.job)).size === 3));
const unhealthy = workers.filter(r => !r.healthy).map(r=>r.job);
const candidate = execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
const observation = previousFile
  ? compareWorkers(JSON.parse(readFileSync(previousFile, "utf8")), { project, candidate, workers })
  : null;
const [state] = sql(inventoryQuery, inventorySchema);
if (observation && state.held !== true) observation.held_at_both_samples = false;
const backup = operatorEvidence(project, ["backups","list"], result => z.object({
  backups: z.array(z.unknown()).nullish(), pitr_enabled: z.boolean().nullish(),
  physical_backup_data: z.object({ latest_physical_backup_date_unix: metric.nullish() }).nullish(),
}).parse(result));
const notes = [];
if (pending.length || unexpected.length) notes.push("Reconcile migration versions before starting the new app");
if (!expected.size || missing.length || changed.length || extraJobs || workers.length !== 3 || unhealthy.length) notes.push("Review scheduler jobs and workers");
if (observation?.advances.some(r => !r.advanced)) notes.push("Worker counters or successful run times did not advance");
if (observation && !observation.held_at_both_samples) notes.push("Repeat the scheduler observation with dispatch held");
if (!backup.backups?.length && !backup.physical_backup_data?.latest_physical_backup_date_unix) notes.push("Verify a restorable backup");
if (state.held !== true || Number(state.queued)) notes.push("Dispatch is not held and drained for migration");
if (Number(state.unknown_sends)) notes.push("Reconcile uncertain sends before retry");
if (Number(state.blocked_campaigns)) notes.push("Review existing incompatible campaign senders");
if (Number(state.no_active_sender)) notes.push("Assign an active campaign sender or pause the campaign");
if (Number(state.all_senders_paused)) notes.push("Review paused sender health");
if (Number(state.campaigns_without_workspace_candidate)) notes.push("Connect or recover a permitted sender in each affected workspace");
console.log(JSON.stringify({ checked_at:new Date().toISOString(), project, candidate,
  last_applied:applied.at(-1), pending, unexpected, missing, changed, extraJobs, unhealthy, workers, observation, ...state, backup_count:backup.backups?.length ?? null,
  pitr:backup.pitr_enabled ?? null, notes, manual_checks:[...(!observation ? ["Compare two scheduler samples with dispatch held"] : []),"Restore rehearsal","Served release identifier","Controlled delivery and reply","Legal and provider review"] },null,2));
if (notes.length) process.exitCode = 2;
