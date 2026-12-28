import { z } from "zod";
import { metric } from "./operator-evidence.mjs";

// Compatible with the 009500 project. Keep hosts, email addresses and IDs in SQL.
export const inventoryQuery = `with classified as (
  select m.id, m.organization_id, h.band is distinct from 'paused' as healthy,
    case
      when m.provider in ('google','microsoft','resend') then m.provider::text
      when m.provider='smtp' and nullif(btrim(s.smtp_host),'') is null then 'smtp_missing_host'
      when m.provider='smtp' and lower(rtrim(btrim(s.smtp_host),'.')) ~ '(^|[.])resend[.]com$' then 'resend_smtp'
      when m.provider='smtp' then 'smtp'
      else 'unsupported'
    end as provider
  from public.mailboxes m
  left join public.mailbox_servers s on s.mailbox_id=m.id and s.organization_id=m.organization_id
  left join public.mailbox_health h on h.mailbox_id=m.id and h.organization_id=m.organization_id
  where m.status='active'
), inventory as (
  select *, provider in ('google','microsoft','smtp') as compatible from classified
), provider_counts as (
  select i.provider, count(distinct i.id) active,
    count(distinct i.id) filter(where i.healthy and i.compatible) candidates,
    count(distinct i.id) filter(where not i.healthy) paused,
    count(distinct c.id) campaigns
  from inventory i
  left join public.campaign_mailboxes a on a.organization_id=i.organization_id and a.mailbox_id=i.id
  left join public.campaigns c on c.id=a.campaign_id and c.organization_id=i.organization_id and c.status='active'
  group by i.provider
), by_campaign as (
  select c.id,c.organization_id,c.status,count(i.id) as assigned,
    bool_or(not i.compatible) as blocked, bool_or(i.compatible and i.healthy) as usable
  from public.campaigns c
  left join public.campaign_mailboxes a on a.campaign_id=c.id and a.organization_id=c.organization_id
  left join inventory i on i.id=a.mailbox_id and i.organization_id=c.organization_id
  where c.status in ('active','paused') group by c.id,c.organization_id,c.status
), assignments as (
  select * from by_campaign where status='active'
), coverage as (
  select organization_id, bool_or(healthy) as candidate
  from inventory where compatible group by organization_id
), paused as (
  select a.*, case
    when a.usable and not a.blocked then 'review'
    when w.candidate then 'reassign'
    when w.candidate is false then 'health'
    else 'connect'
  end as next_step
  from by_campaign a left join coverage w using (organization_id)
  where a.status='paused'
)
select
  (select jsonb_build_object(
    'total',count(*),
    'incompatible',count(*) filter(where blocked),
    'unassigned',count(*) filter(where assigned=0),
    'health_paused',count(*) filter(where assigned>0 and not blocked and not usable),
    'review',count(*) filter(where next_step='review'),
    'reassign',count(*) filter(where next_step='reassign'),
    'health',count(*) filter(where next_step='health'),
    'connect',count(*) filter(where next_step='connect'),
    'workspaces_to_connect',count(distinct organization_id) filter(where next_step='connect')
  ) from paused) paused_campaigns,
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
  (select count(*) from inventory) active_mailboxes,
  (select coalesce(jsonb_agg(to_jsonb(p) order by p.provider),'[]') from provider_counts p) providers`;

const provider = z.strictObject({
  provider: z.enum(["google","microsoft","resend","smtp","resend_smtp","smtp_missing_host","unsupported"]),
  active: metric, candidates: metric, paused: metric, campaigns: metric,
});
export const inventorySchema = z.tuple([z.strictObject({
  held: z.boolean(), queued: metric, active_campaigns: metric, active_enrollments: metric,
  unknown_sends: metric, blocked_campaigns: metric, no_active_sender: metric,
  all_senders_paused: metric, campaigns_without_workspace_candidate: metric, active_mailboxes: metric,
  providers: z.array(provider),
  paused_campaigns: z.strictObject({
    total: metric, incompatible: metric, unassigned: metric, health_paused: metric,
    review: metric, reassign: metric, health: metric, connect: metric, workspaces_to_connect: metric,
  }).refine(p =>
    p.incompatible + p.unassigned + p.health_paused + p.review === p.total &&
    p.reassign + p.health + p.connect + p.review === p.total &&
    p.workspaces_to_connect <= p.connect && (p.connect === 0) === (p.workspaces_to_connect === 0) &&
    p.connect <= p.incompatible + p.unassigned
  ),
}).refine(row =>
  (row.paused_campaigns.review + row.paused_campaigns.reassign === 0 || row.providers.some(p => p.candidates > 0)) &&
  row.providers.reduce((sum,p) => sum + p.active, 0) === row.active_mailboxes &&
  new Set(row.providers.map(p => p.provider)).size === row.providers.length &&
  row.providers.every(p => p.active > 0 && p.paused + p.candidates <= p.active && p.campaigns <= row.active_campaigns &&
    (["google","microsoft","smtp"].includes(p.provider) ? p.candidates + p.paused === p.active : p.candidates === 0)) &&
  row.blocked_campaigns + row.no_active_sender + row.all_senders_paused <= row.active_campaigns &&
  row.campaigns_without_workspace_candidate <= row.active_campaigns
)]);
