#!/usr/bin/env node
// Run from demail-next. No tokens, message bodies, URLs, addresses or per-customer IDs in output.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
const project = process.argv[2];
if (!/^[a-z]{20}$/.test(project ?? "")) throw Error("Usage: node scripts/pilot-readiness.mjs PROJECT_REF");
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
const expected = [...readFileSync("supabase/setup/schedule.sql","utf8").matchAll(/cron\.schedule\(\s*'(demail-[\w-]+)'/g)].map(m => m[1]);
const running = sql("select jobname from cron.job where active and jobname like 'demail-%'").map(r => r.jobname);
const missing = expected.filter(name => !running.includes(name));
const unhealthy = sql(`select wanted.job from (values ('send'),('sync'),('warmup')) wanted(job)
  left join public.cron_heartbeats h using(job)
  where h.last_ok is not true or h.last_run_at < now() - interval '5 minutes'`).map(r=>r.job);
const [state] = sql(`select
  (select held from public.campaign_dispatch_control where singleton) held,
  (select count(*) from public.messages where status='queued') queued,
  (select count(*) from public.campaigns where status='active') active_campaigns,
  (select count(*) from public.campaign_contacts e join public.campaigns c on c.id=e.campaign_id
     where c.status='active' and e.status='active') active_enrollments,
  (select count(*) from public.messages where status='failed' and error='Provider delivery could not be confirmed.') unknown_sends,
  (select count(distinct c.id) from public.campaigns c
     join public.campaign_mailboxes a on a.campaign_id=c.id join public.mailboxes m on m.id=a.mailbox_id
     left join public.mailbox_servers s on s.mailbox_id=m.id
     where c.status='active' and m.status='active' and (m.provider='resend' or
       (m.provider='smtp' and (s.smtp_host is null or lower(rtrim(btrim(s.smtp_host),'.')) ~ '(^|[.])resend[.]com$')))) blocked_campaigns,
  (select count(*) from public.mailboxes where status='active') active_mailboxes`);
const backup = cli("backups","list");
const notes = [];
if (pending.length || unexpected.length) notes.push("Reconcile migration versions before starting the new app");
if (!expected.length || missing.length || unhealthy.length) notes.push("Review scheduler jobs and workers");
if (!backup.backups?.length && !backup.physical_backup_data?.latest_physical_backup_date_unix) notes.push("Verify a restorable backup");
if (state.held !== true || Number(state.queued)) notes.push("Dispatch is not held and drained for migration");
if (Number(state.unknown_sends)) notes.push("Reconcile uncertain sends before retry");
if (Number(state.blocked_campaigns)) notes.push("Review existing incompatible campaign senders");
console.log(JSON.stringify({ checked_at:new Date().toISOString(), project, candidate:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),
  last_applied:applied.at(-1), pending, unexpected, missing, unhealthy, ...state, backup_count:backup.backups?.length ?? null,
  pitr:backup.pitr_enabled ?? null, notes, manual_checks:["Restore rehearsal","Served release identifier","Controlled delivery and reply","Legal and provider review"] },null,2));
if (notes.length) process.exitCode = 2;
