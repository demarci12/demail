import { z } from "zod";

export function scorecardQueries(start, end) {
  if (!z.iso.date().safeParse(start).success || !z.iso.date().safeParse(end).success ||
      start >= end || Date.parse(end)-Date.parse(start)>366*86400000) throw Error("Invalid scorecard window");
  // Dates are constrained to ISO calendar dates. Never query bodies, names, email addresses or credentials.
  const customers = `with period as (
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
select count(*) over () as cohort_size,c.organization_id,c.cash,c.eligible,c.renewed,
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
  const feedback = `with latest as (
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
  count(*) filter(where answer='other') as other from latest`;
  return { customers, feedback };
}
