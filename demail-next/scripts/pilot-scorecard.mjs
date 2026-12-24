#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { z } from "zod";

const [project, start, end, ledger] = process.argv.slice(2);
if (!/^[a-z]{20}$/.test(project ?? "") || !z.iso.date().safeParse(start).success ||
    !z.iso.date().safeParse(end).success || start >= end || Date.parse(end)-Date.parse(start)>366*86400000)
  throw Error("Usage: node scripts/pilot-scorecard.mjs PROJECT_REF YYYY-MM-DD YYYY-MM-DD [private-ledger.json]");
const count = z.number().int().min(0).max(1e9);
const costs = z.strictObject({
  ai:count, enrichment:count, infrastructure:count, mailboxes:count, domains:count,
  processing:count, support_minutes:count, hourly_rate:count, acquisition:count,
});
const tracking = z.strictObject({
  start:z.literal(start),end:z.literal(end),
  interviews:z.strictObject({ recruitment:count,software:count,services:count }),
  qualified_demos:count,renewal_intentions:count,qualified_conversations:count,
  costs_cents:z.record(z.uuid(),costs),
});
const manual = ledger ? tracking.parse(JSON.parse(readFileSync(ledger, "utf8"))) : null;
// Dates are constrained to ISO calendar dates. Never query bodies, names, email addresses or credentials.
const sql = `with period as (
  select '${start}T00:00:00Z'::timestamptz as lo, least(now(),'${end}T00:00:00Z'::timestamptz) as hi
), orders as (
  select o.*,lead(paid_at) over (partition by organization_id order by paid_at,id) as following,
    paid_at + days * interval '24 hours' as expiry
  from public.outreach_orders o,period where paid_at < hi and status in ('paid','closed')
), customers as (
  select organization_id, sum(amount_usd) filter(where paid_at>=lo) as cash,
    count(*) filter(where expiry>=lo and expiry<hi) as eligible,
    count(*) filter(where expiry>=lo and expiry<hi and following>=expiry) as renewed,
    range_agg(tstzrange(paid_at,expiry,'[)')) as coverage
  from orders,period where expiry>=lo group by organization_id
)
select c.organization_id,c.cash,c.eligible,c.renewed,
  (select count(*) from public.messages where organization_id=c.organization_id and status='sent'
    and sent_at>=lo and sent_at <@ c.coverage and sent_at<hi) as sent,
  (select count(distinct t.contact_id) from public.threads t join public.thread_messages m
     on t.id=m.thread_id and t.organization_id=m.organization_id
     where t.organization_id=c.organization_id and t.campaign_id is not null and m.kind='reply'
     and m.direction='in' and m.sent_at>=lo and m.sent_at <@ c.coverage and m.sent_at<hi) as replied,
  (select count(*) from public.meetings where organization_id=c.organization_id and campaign_id is not null
     and status not in ('canceled','no_show') and created_at>=lo and created_at <@ c.coverage and created_at<hi) as meetings,
  (select count(*) from public.delivery_events where organization_id=c.organization_id and type='bounce'
     and occurred_at>=lo and occurred_at <@ c.coverage and occurred_at<hi) as bounces,
  (select coalesce(sum(calls),0) from public.ai_usage where organization_id=c.organization_id
     and day>='${start}' and day<'${end}') ai_calls,
  (select coalesce(sum(prompt_tokens+completion_tokens),0) from public.ai_usage where organization_id=c.organization_id
     and day>='${start}' and day<'${end}') tokens,
  (select coalesce(sum(calls),0) from public.enrichment_usage where organization_id=c.organization_id
     and day>='${start}' and day<'${end}') enrichment_calls
from customers c,period order by c.organization_id`;
function query(statement) {
  const { rows, target } = JSON.parse(execFileSync("supabase",["db","query","--remote="+project,"--read-only",statement],{
    encoding:"utf8",stdio:["ignore","pipe","inherit"],timeout:30000,
  }));
  if (target && target.project_ref !== project) throw Error("Unexpected project");
  if (!Array.isArray(rows)) throw Error("Missing operator report");
  return rows;
}
const rows = query(sql);
const available = query("select to_regclass('public.pilot_feedback') is not null as enabled")[0]?.enabled;
const feedback = available ? query(`with latest as (
  select distinct on (f.order_id) f.answer
  from public.pilot_feedback f join public.outreach_orders o
    on o.id=f.order_id and o.organization_id=f.organization_id
  where f.created_at>='${start}T00:00:00Z' and f.created_at<least(now(),'${end}T00:00:00Z'::timestamptz)
    and o.status in ('paid','closed')
  order by f.order_id,f.created_at desc,f.id desc
)
select count(*) as responses, count(*) filter(where answer='continue') as interested,
  count(*) filter(where answer='undecided') as undecided,
  count(*) filter(where answer='price') as price, count(*) filter(where answer='results') as results,
  count(*) filter(where answer='setup') as setup, count(*) filter(where answer='timing') as timing,
  count(*) filter(where answer='other') as other from latest`)[0] : null;
const sum = field => rows.reduce((n,r)=>n+Number(r[field]??0),0);
const missing = rows.filter(r=>!manual?.costs_cents[r.organization_id]).length;
if (manual && Object.keys(manual.costs_cents).some(id=>!rows.some(r=>r.organization_id===id))) throw Error("Cost ledger contains a workspace outside the paid cohort");
const cash = sum("cash")*100;
const lines = rows.map(r=>{
  const c=manual?.costs_cents[r.organization_id];
  const variable = c ? c.ai+c.enrichment+c.infrastructure+c.mailboxes+c.domains+c.processing+Math.round(c.support_minutes*c.hourly_rate/60) : null;
  return { ...r, cash:Number(r.cash??0), variable_cents:variable, acquisition_cents:c?.acquisition??null,
    contribution_cents:variable===null?null:Number(r.cash??0)*100-variable };
});
const contribution = missing || !lines.length ? null : lines.reduce((n,l)=>n+l.contribution_cents,0);
const margin = contribution===null || !cash ? null : contribution/cash;
const paid=rows.filter(r=>Number(r.cash)>0).length;
const interviews=manual ? Object.values(manual.interviews).reduce((a,b)=>a+b,0) : null;
const actions=[];
if (!ledger) actions.push("Enter discovery, outcomes and cost figures for this period");
if (manual && manual.qualified_demos>=15 && !paid) actions.push("Revisit the offer before expanding");
if (missing) actions.push("Complete all workspace costs before assessing margin");
if (margin!==null && margin<0.7) actions.push("Review support time, usage and pricing before adding seats");
console.log(JSON.stringify({start,end_exclusive:end,as_of:new Date().toISOString(),interviews,segments:manual?.interviews??null,
  qualified_demos:manual?.qualified_demos??null,paying_workspaces:paid,cash_usd:cash/100,
  workspaces_with_sends:rows.filter(r=>Number(r.sent)>0).length,sent:sum("sent"),unique_repliers_per_workspace:sum("replied"),
  bounces:sum("bounces"),campaign_meetings:sum("meetings"),qualified_conversations:manual?.qualified_conversations??null,
  owner_feedback:feedback,
  renewal_intentions:manual?.renewal_intentions??null,expired_orders:sum("eligible"),renewals:sum("renewed"),
  contribution_usd:contribution===null?null:contribution/100,margin_percent:margin===null?null:Math.round(margin*10000)/100,
  ai_calls:sum("ai_calls"),tokens:sum("tokens"),enrichment_calls:sum("enrichment_calls"),actions,
  ...(process.env.DEMAIL_PRIVATE_BREAKDOWN==="1"?{workspaces:lines}:{})},null,2));
