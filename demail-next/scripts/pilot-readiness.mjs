#!/usr/bin/env node
// Run from demail-next. No tokens, message bodies, URLs, addresses or per-customer IDs in output.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
const [project, previousFile, ...extra] = process.argv.slice(2);
if (extra.length || !/^[a-z]{20}$/.test(project ?? "")) throw Error("Usage: node scripts/pilot-readiness.mjs PROJECT_REF [previous-report.json]");
function cli(...args) {
  const result = JSON.parse(execFileSync("supabase", [...args, "--remote=" + project], {
    encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 30000,
  }));
  if (result.target && result.target.project_ref !== project) throw Error("Unexpected project");
  return result;
}
const sql = (query) => cli("db", "query", "--read-only", query).rows;
const local = readdirSync("supabase/migrations").filter(f => f.endsWith(".sql")).map(f => f.split("_")[0]).sort();
if (new Set(local).size !== local.length) throw Error("Duplicate migration version");
const applied = sql("select version from supabase_migrations.schema_migrations order by version").map(r => r.version);
const pending = local.filter(v => !applied.includes(v));
const unexpected = applied.filter(v => !local.includes(v));
const expected = new Map([...readFileSync("supabase/setup/schedule.sql","utf8")
  .matchAll(/cron\.schedule\(\s*'(demail-[\w-]+)',\s*'([^']+)'/g)].map(m => [m[1],m[2]]));
const running = sql("select jobname,schedule from cron.job where active and jobname like 'demail-%'");
const missing = [...expected.keys()].filter(name => !running.some(r => r.jobname === name));
const changed = running.filter(r => expected.has(r.jobname) && expected.get(r.jobname) !== r.schedule).map(r => r.jobname);
const extraJobs = running.filter(r => !expected.has(r.jobname)).length;
const workers = sql(`select wanted.job,h.runs,h.last_run_at,h.last_ok,now() as observed_at,
  (select held from public.campaign_dispatch_control where singleton) as held,
  coalesce(h.last_ok and h.last_run_at between now() - interval '5 minutes' and now(),false) as healthy
  from (values ('send'),('sync'),('warmup')) wanted(job)
  left join public.cron_heartbeats h using(job) order by wanted.job`);
const unhealthy = workers.filter(r => !r.healthy).map(r=>r.job);
let observation = null;
if (previousFile) {
  const prior = JSON.parse(readFileSync(previousFile,"utf8"));
  if (prior.project !== project || !Array.isArray(prior.workers) || prior.workers.length !== 3 || workers.length !== 3)
    throw Error("Use a previous report from this project with all three workers");
  const seconds = (Date.parse(workers[0].observed_at) - Date.parse(prior.workers[0].observed_at)) / 1000;
  if (!Number.isFinite(seconds) || seconds < 120 || seconds > 600)
    throw Error("Take both observations two to ten minutes apart");
  const advances = workers.map(row => {
    const before = prior.workers.find(r => r.job === row.job);
    if (!before) throw Error("Missing baseline worker");
    const runs = Number(row.runs) - Number(before.runs);
    const advanced = row.healthy === true && before.healthy === true && before.runs != null &&
      Number.isSafeInteger(runs) && runs > 0 && Date.parse(row.last_run_at) > Date.parse(before.observed_at);
    return { job: row.job, runs, advanced };
  });
  const heldAtBoth = [...workers, ...prior.workers].every(r => r.held === true);
  observation = { seconds, advances, held_at_both_samples: heldAtBoth };
}
const [state] = sql(`with inventory as (
  select m.id, m.organization_id, h.band is distinct from 'paused' as healthy,
    m.provider in ('google','microsoft') or
      (m.provider='smtp' and nullif(btrim(s.smtp_host),'') is not null
        and lower(rtrim(btrim(s.smtp_host),'.')) !~ '(^|[.])resend[.]com$') as compatible
  from public.mailboxes m
  left join public.mailbox_servers s on s.mailbox_id=m.id and s.organization_id=m.organization_id
  left join public.mailbox_health h on h.mailbox_id=m.id and h.organization_id=m.organization_id
  where m.status='active'
), assignments as (
  select c.id,c.organization_id,count(i.id) as assigned,
    bool_or(not i.compatible) as blocked, bool_or(i.compatible and i.healthy) as usable
  from public.campaigns c
  left join public.campaign_mailboxes a on a.campaign_id=c.id and a.organization_id=c.organization_id
  left join inventory i on i.id=a.mailbox_id and i.organization_id=c.organization_id
  where c.status='active' group by c.id,c.organization_id
)
select
  (select held from public.campaign_dispatch_control where singleton) held,
  (select count(*) from public.messages where status='queued') queued,
  (select count(*) from public.campaigns where status='active') active_campaigns,
  (select count(*) from public.campaign_contacts e join public.campaigns c on c.id=e.campaign_id
     where c.status='active' and e.status='active') active_enrollments,
  (select count(*) from public.messages where status='failed' and error='Provider delivery could not be confirmed.') unknown_sends,
  (select count(*) from assignments where blocked) blocked_campaigns,
  (select count(*) from assignments where assigned=0) no_active_sender,
  (select count(*) from assignments where assigned>0 and not blocked and not usable) all_senders_paused,
  (select count(*) from assignments a where not exists (
    select from inventory i where i.organization_id=a.organization_id and i.compatible and i.healthy
  )) campaigns_without_workspace_candidate,
  (select count(*) from inventory) active_mailboxes`);
const backup = cli("backups","list");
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
console.log(JSON.stringify({ checked_at:new Date().toISOString(), project, candidate:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),
  last_applied:applied.at(-1), pending, unexpected, missing, changed, extraJobs, unhealthy, workers, observation, ...state, backup_count:backup.backups?.length ?? null,
  pitr:backup.pitr_enabled ?? null, notes, manual_checks:[...(!observation ? ["Compare two scheduler samples with dispatch held"] : []),"Restore rehearsal","Served release identifier","Controlled delivery and reply","Legal and provider review"] },null,2));
if (notes.length) process.exitCode = 2;
