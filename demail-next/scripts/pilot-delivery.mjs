#!/usr/bin/env node
// A dedicated controlled campaign with one initial send to each of three test inboxes.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { z } from "zod";

const input = z.strictObject({
  project: z.string().regex(/^[a-z]{20}$/),
  workspace: z.uuid(), campaign: z.uuid(),
  reply: z.uuid(), unsubscribe: z.uuid(), bounce: z.uuid(),
});
function readRun() {
  try {
    const run = input.parse(JSON.parse(readFileSync(process.argv[2], "utf8")));
    if (new Set([run.reply, run.unsubscribe, run.bounce].map(id => id.toLowerCase())).size === 3) return run;
  } catch { /* Do not echo private data on failure. */ }
  throw Error("Provide a private pilot run file with three distinct contact UUIDs. See FIRST_SALE_RELEASE_RUN.md.");
}
const run = readRun();
// All interpolated values are UUIDs. Use one snapshot and include the campaign's entire history.
const sql = `with target as (
  select id,organization_id,stop_on_reply from public.campaigns
  where organization_id='${run.workspace}' and id='${run.campaign}'
), expected(contact_id,scenario) as (values
  ('${run.reply}'::uuid,'reply'), ('${run.unsubscribe}'::uuid,'unsubscribe'), ('${run.bounce}'::uuid,'bounce')
), delivery as (
  select m.contact_id,m.status,m.sent_at,m.step_id
  from public.messages m join target t on t.id=m.campaign_id and t.organization_id=m.organization_id
), evidence as (
  select x.scenario, e.status='stopped' and e.next_send_at is null as stopped,
    d.at as first_send,d.sends,
    case x.scenario
      when 'reply' then (select min(m.created_at) from public.threads th join public.thread_messages m
        on m.thread_id=th.id and m.organization_id=th.organization_id
        where th.organization_id=t.organization_id and th.campaign_id=t.id and th.contact_id=x.contact_id
          and m.direction='in' and m.kind='reply')
      when 'unsubscribe' then (select min(s.created_at) from public.suppressed_recipients s
        where s.organization_id=t.organization_id and lower(s.email)=lower(c.email)
          and s.source='unsubscribe' and s.expires_at is null and not c.subscribed)
      when 'bounce' then (select min(b.created_at) from public.delivery_events b
        where b.organization_id=t.organization_id and b.campaign_id=t.id and b.contact_id=x.contact_id
          and b.type='bounce' and b.confirmed_hard_bounce and not c.subscribed
          and exists (select from public.suppressed_recipients s where s.organization_id=t.organization_id
            and lower(s.email)=lower(c.email) and s.source='bounce' and s.expires_at is null))
    end as observed
  from target t cross join expected x
  join public.contacts c on c.organization_id=t.organization_id and c.id=x.contact_id
  join public.campaign_contacts e on e.organization_id=t.organization_id and e.campaign_id=t.id and e.contact_id=x.contact_id
  cross join lateral (select min(sent_at) as at,count(*) as sends from delivery
    where contact_id=x.contact_id and status='sent') d
)
select t.stop_on_reply,
  (select count(*) from public.campaign_contacts e where e.organization_id=t.organization_id and e.campaign_id=t.id) as enrolled,
  (select count(*) from public.campaign_steps s where s.organization_id=t.organization_id and s.campaign_id=t.id and s.type='email') as email_steps,
  (select count(*) from delivery where status='sent') as sends,
  (select count(*) from delivery where status in ('queued','failed')) as unresolved,
  (select count(*) from (select 1 from delivery where status='sent' group by contact_id,step_id having count(*)>1) dup) as repeated_steps,
  (select count(*) from public.delivery_events b where b.organization_id=t.organization_id and b.campaign_id=t.id and b.type='complaint') as complaints,
  (select jsonb_object_agg(scenario,coalesce(stopped and sends=1 and observed>=first_send,false)) from evidence) as outcomes
from target t`;
const { target, rows } = JSON.parse(execFileSync("supabase", ["db", "query", "--read-only", "--remote="+run.project, sql], {
  encoding: "utf8", stdio: ["ignore","pipe","inherit"], timeout: 30000,
}));
if ((target && target.project_ref !== run.project) || rows?.length !== 1) throw Error("Check project, workspace and campaign");
const result = rows[0];
const passed = result.stop_on_reply === true && Number(result.enrolled) === 3 && Number(result.email_steps) >= 2 &&
  Number(result.sends) === 3 && Number(result.unresolved) === 0 && Number(result.repeated_steps) === 0 &&
  Number(result.complaints) === 0 && ["reply","unsubscribe","bounce"].every(k => result.outcomes?.[k] === true);
console.log(JSON.stringify({ checked_at: new Date().toISOString(), database_checks_passed: passed, ...result,
  manual_checks: ["Reconcile provider delivery and headers", "Confirm no provider duplicates after the follow-up window", "Check complaint reporting coverage"] }, null, 2));
if (!passed) process.exitCode = 2;
