-- Advisor: which findings a workspace snoozed or dismissed, and the counts the rules read. Findings themselves are computed on read and never stored.
create table public.advisor_dismissals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  rule text not null check (rule ~ '^[a-z_]{3,40}$'),
  -- A mailbox id, a campaign id or a sending domain.
  subject text not null check (char_length(subject) between 1 and 253),
  -- A dismissed finding comes back when it is worse than this.
  severity text not null check (severity in ('critical', 'high', 'medium')),
  -- Set for a snooze; null means dismissed until the problem clears.
  hidden_until timestamptz,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (organization_id, rule, subject)
);
create trigger advisor_dismissals_org_lock before update on public.advisor_dismissals for each row execute function public.prevent_org_change();
alter table public.advisor_dismissals enable row level security;
create policy advisor_dismissals_select on public.advisor_dismissals for select to authenticated using (public.is_org_member(organization_id));
create policy advisor_dismissals_insert on public.advisor_dismissals for insert to authenticated with check (public.can_write_org(organization_id));
create policy advisor_dismissals_update on public.advisor_dismissals for update to authenticated
  using (public.can_write_org(organization_id)) with check (public.can_write_org(organization_id));
create policy advisor_dismissals_delete on public.advisor_dismissals for delete to authenticated using (public.can_write_org(organization_id));
revoke all on public.advisor_dismissals from anon, authenticated;
grant select, insert, update, delete on public.advisor_dismissals to authenticated;
grant all on public.advisor_dismissals to service_role;

-- Both functions check membership once instead of per message row, so they run as definer with the caller's organization as the only filter.
create function public.advisor_mailbox_stats(p_org uuid)
returns table (mailbox_id uuid, sent_30d bigint, sent_1d bigint, bounces_30d bigint, complaints_30d bigint, active_campaigns bigint)
language sql stable security definer set search_path = ''
as $$
  select box.id, sends.month, sends.day, events.bounces, events.complaints,
    (select count(*) from public.campaign_mailboxes link
      join public.campaigns campaign on campaign.id = link.campaign_id and campaign.organization_id = link.organization_id
      where link.mailbox_id = box.id and link.organization_id = box.organization_id and campaign.status = 'active')
  from public.mailboxes box
  cross join lateral (
    select count(*) as month, count(*) filter (where message.sent_at >= now() - interval '1 day') as day
    from public.messages message
    where message.mailbox_id = box.id and message.organization_id = box.organization_id
      and message.status = 'sent' and message.sent_at >= now() - interval '30 days'
  ) sends
  cross join lateral (
    select count(*) filter (where event.type = 'bounce') as bounces, count(*) filter (where event.type = 'complaint') as complaints
    from public.delivery_events event
    where event.mailbox_id = box.id and event.organization_id = box.organization_id
      and event.occurred_at >= now() - interval '30 days'
  ) events
  where box.organization_id = p_org and (select public.is_org_member(p_org));
$$;
revoke all on function public.advisor_mailbox_stats(uuid) from public, anon;
grant execute on function public.advisor_mailbox_stats(uuid) to authenticated, service_role;

-- "Sendable" mirrors the campaign sender: an active mailbox whose health band is not paused and whose domain has no active blocklist pause.
-- A campaign is "fed" when a live segment, published form, rule or automation can still add contacts to it.
create function public.advisor_campaign_stats(p_org uuid)
returns table (campaign_id uuid, name text, enrolled bigint, waiting bigint, senders bigint, sendable bigint, fed boolean)
language sql stable security definer set search_path = ''
as $$
  select campaign.id, campaign.name, audience.enrolled, audience.waiting, pool.senders, pool.sendable,
    exists (select 1 from public.segments segment where segment.organization_id = p_org and segment.campaign_id = campaign.id and segment.live)
    or exists (select 1 from public.forms form where form.organization_id = p_org and form.campaign_id = campaign.id and form.published)
    or exists (select 1 from public.campaign_rules rule where rule.organization_id = p_org and rule.target_campaign_id = campaign.id and rule.enabled)
    or exists (select 1 from public.automations automation where automation.organization_id = p_org and automation.enabled and strpos(automation.graph::text, campaign.id::text) > 0)
  from public.campaigns campaign
  cross join lateral (
    select count(*) as enrolled, count(*) filter (where enrollment.status = 'active') as waiting
    from public.campaign_contacts enrollment
    where enrollment.campaign_id = campaign.id and enrollment.organization_id = p_org
  ) audience
  cross join lateral (
    select count(*) as senders, count(*) filter (
      where box.status = 'active'
        and not exists (select 1 from public.mailbox_health health where health.mailbox_id = box.id and health.band = 'paused')
        and not exists (select 1 from public.dnsbl_pauses pause
          where pause.organization_id = p_org and pause.active and pause.domain = lower(split_part(box.email, '@', 2)))
    ) as sendable
    from public.campaign_mailboxes link
    join public.mailboxes box on box.id = link.mailbox_id and box.organization_id = link.organization_id
    where link.campaign_id = campaign.id and link.organization_id = p_org
  ) pool
  where campaign.organization_id = p_org and campaign.status = 'active' and (select public.is_org_member(p_org));
$$;
revoke all on function public.advisor_campaign_stats(uuid) from public, anon;
grant execute on function public.advisor_campaign_stats(uuid) to authenticated, service_role;
