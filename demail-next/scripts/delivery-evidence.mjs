import { z } from "zod";

const input = z.strictObject({
  project: z.string().regex(/^[a-z]{20}$/),
  workspace: z.uuid(), campaign: z.uuid(),
  reply: z.uuid(), unsubscribe: z.uuid(), bounce: z.uuid(),
});

export function deliveryQuery(values) {
  const run = input.parse(values);
  if (new Set([run.reply, run.unsubscribe, run.bounce].map(id => id.toLowerCase())).size !== 3)
    throw Error("Three distinct contacts required");
  // All interpolated values are UUIDs. Use one snapshot and include the campaign's entire history.
  return `with target as (
  select id,organization_id,stop_on_reply from public.campaigns
  where organization_id='${run.workspace}' and id='${run.campaign}'
), expected(contact_id,scenario) as (values
  ('${run.reply}'::uuid,'reply'), ('${run.unsubscribe}'::uuid,'unsubscribe'), ('${run.bounce}'::uuid,'bounce')
), first_email as (
  select s.id from public.campaign_steps s join target t on s.organization_id=t.organization_id and s.campaign_id=t.id
  where s.type='email' order by s.position limit 1
), delivery as (
  select m.contact_id,m.status,m.sent_at,m.step_id
  from public.messages m join target t on t.id=m.campaign_id and t.organization_id=m.organization_id
), evidence as (
  select x.scenario, e.status='stopped' and e.next_send_at is null as stopped,
    d.at as first_send,d.sends,d.initial,
    case x.scenario
      when 'reply' then (select min(m.created_at) from public.threads th join public.thread_messages m
        on m.thread_id=th.id and m.organization_id=th.organization_id
        where th.organization_id=t.organization_id and th.campaign_id=t.id and th.contact_id=x.contact_id
          and m.direction='in' and m.kind='reply' and m.sent_at between d.at and now())
      when 'unsubscribe' then (select min(s.created_at) from public.suppressed_recipients s
        where s.organization_id=t.organization_id and lower(s.email)=lower(c.email)
          and s.source='unsubscribe' and s.expires_at is null and not c.subscribed)
      when 'bounce' then (select min(b.created_at) from public.delivery_events b
        where b.organization_id=t.organization_id and b.campaign_id=t.id and b.contact_id=x.contact_id
          and b.type='bounce' and b.confirmed_hard_bounce and not c.subscribed
          and exists (select from public.suppressed_recipients s where s.organization_id=t.organization_id
            and lower(s.email)=lower(c.email) and s.source='bounce' and s.expires_at is null
            and s.campaign_id=t.id and s.created_at>=d.at))
    end as observed
  from target t cross join expected x
  join public.contacts c on c.organization_id=t.organization_id and c.id=x.contact_id
  join public.campaign_contacts e on e.organization_id=t.organization_id and e.campaign_id=t.id and e.contact_id=x.contact_id
  cross join lateral (select min(sent_at) as at,count(*) as sends,
    bool_and(step_id=(select id from first_email)) as initial from delivery
    where contact_id=x.contact_id and status='sent') d
)
select t.stop_on_reply,
  (select count(*) from public.campaign_contacts e where e.organization_id=t.organization_id and e.campaign_id=t.id) as enrolled,
  (select count(*) from public.campaign_steps s where s.organization_id=t.organization_id and s.campaign_id=t.id and s.type='email') as email_steps,
  (select count(*) from delivery where status='sent') as sends,
  (select count(*) from delivery where status in ('queued','failed')) as unresolved,
  (select count(*) from (select 1 from delivery where status='sent' group by contact_id,step_id having count(*)>1) dup) as repeated_steps,
  (select count(*) from public.delivery_events b where b.organization_id=t.organization_id and b.campaign_id=t.id and b.type='complaint') as complaints,
  (select jsonb_object_agg(scenario,coalesce(stopped and sends=1 and initial and observed between first_send and now(),false)) from evidence) as outcomes
from target t`;
}

const count = z.union([z.int().nonnegative(), z.string().regex(/^\d+$/).transform(Number).pipe(z.int().nonnegative())]);
const report = z.object({
  stop_on_reply: z.boolean(),
  enrolled: count, email_steps: count, sends: count,
  unresolved: count, repeated_steps: count, complaints: count,
  outcomes: z.object({ reply: z.boolean().optional(), unsubscribe: z.boolean().optional(), bounce: z.boolean().optional() }).nullable(),
});

export function assessDelivery(row) {
  const result = report.parse(row);
  const issues = [];
  if (!result.stop_on_reply) issues.push("stop_on_reply_disabled");
  if (result.enrolled !== 3) issues.push("unexpected_enrollment_count");
  if (result.email_steps < 2) issues.push("missing_follow_up");
  if (result.sends !== 3) issues.push("unexpected_send_count");
  if (result.unresolved) issues.push("unresolved_attempts");
  if (result.repeated_steps) issues.push("duplicate_steps");
  if (result.complaints) issues.push("complaints");
  for (const scenario of ["reply", "unsubscribe", "bounce"]) {
    if (!result.outcomes?.[scenario]) issues.push(scenario + "_unverified");
  }
  return { ...result, issues, database_checks_passed: issues.length === 0 };
}
