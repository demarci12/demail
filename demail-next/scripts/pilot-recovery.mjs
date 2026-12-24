#!/usr/bin/env node
// Compare aggregate state only. Never copy credentials, addresses, message bodies or customer IDs.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { z } from "zod";

const [mode, project, file, ...extra] = process.argv.slice(2);
const ref = z.string().regex(/^[a-z]{20}$/);
if (!ref.safeParse(project).success || extra.length ||
    !(mode === "capture" && !file || mode === "compare" && file)) {
  throw Error("Usage: node scripts/pilot-recovery.mjs capture PROJECT_REF | compare RESTORE_REF baseline.json");
}

const tables = [
  "organizations", "organization_members", "workspace_security", "mailboxes", "mailbox_credentials",
  "campaigns", "campaign_steps", "campaign_mailboxes", "contacts", "campaign_contacts",
  "messages", "threads", "thread_messages", "delivery_events", "suppressed_recipients",
  "suppressed_domains", "unsubscribe_tickets", "outreach_orders",
];
const counts = {
  unsubscribed: "contacts where not subscribed",
  paid_orders: "outreach_orders where status in ('paid','closed')",
  active_campaigns: "campaigns where status='active'",
  active_enrollments: "campaign_contacts where status='active'",
  sent: "messages where status='sent'",
  queued: "messages where status='queued'",
  uncertain: "messages where status='failed' and error='Provider delivery could not be confirmed.'",
};
const version = z.string().regex(/^\d{14}$/);
const baseline = z.strictObject({
  format: z.literal(1), project: ref, observed_at: z.iso.datetime(),
  versions: z.array(version).min(1), counts: z.record(z.string(), z.int().nonnegative()),
  held: z.boolean(), scheduled_jobs: z.int().nonnegative(), rls_missing: z.int().nonnegative(),
});
const prior = file ? baseline.parse(JSON.parse(readFileSync(file, "utf8"))) : null;
if (prior?.project === project) throw Error("Compare against an isolated restore, never the source project.");

function query(sql) {
  const result = JSON.parse(execFileSync("supabase", ["db", "query", "--read-only", "--remote=" + project, sql], {
    encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 45000,
  }));
  if (result.target && result.target.project_ref !== project) throw Error("Unexpected project");
  if (result.rows?.length !== 1) throw Error("Missing recovery evidence");
  return result.rows[0];
}

const ledger = "(select jsonb_agg(version order by version) from supabase_migrations.schema_migrations)";
const versions = z.array(version).min(1).parse(query("select " + ledger + " as versions").versions);
if (!versions.includes("20260101009500")) throw Error("Expected Demail migration 009500 or later");
if (versions.includes("20260101009800")) {
  tables.push("contact_permission_events");
  counts.workspace_holds = "workspace_security where campaign_hold";
  counts.withdrawals = "contact_permission_events where decision='withdraw'";
}
if (versions.includes("20260101009900")) tables.push("pilot_feedback");

// Only constant table names and filters enter SQL. Never interpolate the supplied report.
const projections = Object.entries({ ...Object.fromEntries(tables.map(t => [t,t])), ...counts })
  .map(([name, from]) => `'${name}', (select count(*) from public.${from})`);
const row = query(`select now() as observed_at, ${ledger} as versions,
  jsonb_build_object(${projections.join(",\n")}) as counts,
  (select held from public.campaign_dispatch_control where singleton) as held,
  (select count(*)::int from cron.job where active and jobname like 'demail-%') as scheduled_jobs,
  (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname in (${tables.map(t => "'" + t + "'").join(",")})
    and not c.relrowsecurity) as rls_missing`);
const current = baseline.parse({ ...row, format: 1, project, observed_at: new Date(row.observed_at).toISOString() });
if (JSON.stringify(versions) !== JSON.stringify(current.versions)) throw Error("Schema changed while sampling. Retry.");

if (!prior) {
  console.log(JSON.stringify(current, null, 2));
} else {
  const differences = Object.keys(current.counts).filter(key => current.counts[key] !== prior.counts[key]);
  const issues = [];
  if (JSON.stringify(prior.versions) !== JSON.stringify(current.versions)) issues.push("Migration history differs");
  if (differences.length || Object.keys(prior.counts).length !== Object.keys(current.counts).length)
    issues.push("Aggregate counts differ");
  if (prior.rls_missing || current.rls_missing) issues.push("Review missing row-level security");
  if (!current.held || current.scheduled_jobs) issues.push("Isolate the restore and disable scheduled dispatch");
  if (current.counts.queued || current.counts.uncertain) issues.push("Reconcile pending sends before recovery");
  console.log(JSON.stringify({
    source_observed_at: prior.observed_at, restore_observed_at: current.observed_at,
    compared_counts: Object.keys(current.counts).length, differences, issues,
    manual_checks: ["Confirm backup provenance and recovery time", "Verify outbound isolation",
      "Check account access, storage objects and credential recovery without sending"],
  }, null, 2));
  if (issues.length) process.exitCode = 2;
}
