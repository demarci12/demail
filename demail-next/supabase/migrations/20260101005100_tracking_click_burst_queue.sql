-- Transient click staging. The existing tracking RPC continues to record immediate events.
create schema app_private;
revoke all on schema app_private from public, anon, authenticated, service_role;

create table app_private.pending_tracking_clicks (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  source_key text not null check (source_key ~ '^[0-9a-f]{64}$'),
  destination_key bytea not null check (octet_length(destination_key) = 32),
  url text not null check (char_length(url) <= 2000),
  user_agent text check (char_length(user_agent) <= 200),
  filter_reason text check (filter_reason in ('bot', 'prefetch', 'privacy_proxy', 'too_early', 'own_read', 'burst')),
  received_at timestamptz not null
);
alter table app_private.pending_tracking_clicks enable row level security;
revoke all on table app_private.pending_tracking_clicks from public, anon, authenticated, service_role;
create index pending_tracking_clicks_recent_idx
  on app_private.pending_tracking_clicks (message_id, source_key, received_at);
create index pending_tracking_clicks_due_idx
  on app_private.pending_tracking_clicks (received_at, id);

create table app_private.pending_click_visitors (
  click_id uuid not null references app_private.pending_tracking_clicks (id) on delete cascade,
  visitor_id uuid not null,
  organization_id uuid not null,
  primary key (click_id, visitor_id),
  foreign key (visitor_id, organization_id) references public.site_visitors (id, organization_id) on delete cascade
);
alter table app_private.pending_click_visitors enable row level security;
revoke all on table app_private.pending_click_visitors from public, anon, authenticated, service_role;
create index pending_click_visitors_visitor_idx on app_private.pending_click_visitors (visitor_id, organization_id);

alter table public.tracking_events
  drop constraint tracking_events_filter_reason_check,
  add constraint tracking_events_filter_reason_check
    check (filter_reason in ('bot', 'prefetch', 'privacy_proxy', 'too_early', 'own_read', 'burst')) not valid;

create or replace function public.record_tracking_event(p_message uuid, p_type text, p_url text, p_counted boolean, p_reason text, p_ua text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare m public.messages%rowtype;
begin
  select * into m from public.messages where id = p_message and status = 'sent' for update;
  if not found then return false; end if;
  if (select count(*) from public.tracking_events where message_id = p_message)
    + (select count(*) from app_private.pending_tracking_clicks where message_id = p_message) >= 200 then
    return false;
  end if;
  insert into public.tracking_events (organization_id, message_id, contact_id, campaign_id, mailbox_id, type, url, counted, filter_reason, user_agent)
  values (m.organization_id, m.id, m.contact_id, m.campaign_id, m.mailbox_id, p_type, left(p_url, 2000), p_counted, p_reason, left(p_ua, 200));
  return true;
end;
$$;

-- Writers and the finalizer serialize per message before checking the window or cap.
create function public.queue_tracking_click(p_message uuid, p_url text, p_source_key text, p_reason text, p_ua text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.messages%rowtype;
  received timestamptz;
  since timestamptz;
  destination bytea;
  reason text := p_reason;
  queued uuid;
begin
  if p_source_key is null or p_source_key !~ '^[0-9a-f]{64}$'
    or p_url is null or p_url = '' or octet_length(p_url) > 65536
    or (p_reason is not null and p_reason not in ('bot', 'prefetch', 'privacy_proxy', 'too_early', 'own_read')) then
    return null;
  end if;
  select * into m from public.messages where id = p_message and status = 'sent' for update;
  if not found then return null; end if;
  if (select count(*) from public.tracking_events where message_id = p_message)
    + (select count(*) from app_private.pending_tracking_clicks where message_id = p_message) >= 200 then
    return null;
  end if;

  received := clock_timestamp();
  since := received - interval '5 seconds';
  destination := sha256(convert_to(p_url, 'UTF8'));
  if reason is null and exists (
    select 1 from app_private.pending_tracking_clicks q
    where q.message_id = p_message and q.source_key = p_source_key
      and q.received_at >= since and q.destination_key <> destination
  ) then
    reason := 'burst';
    update app_private.pending_tracking_clicks q set filter_reason = 'burst'
    where q.message_id = p_message and q.source_key = p_source_key and q.received_at >= since and q.filter_reason is null;
  end if;
  insert into app_private.pending_tracking_clicks (message_id, source_key, destination_key, url, user_agent, filter_reason, received_at)
  values (m.id, p_source_key, destination, left(p_url, 2000), left(p_ua, 200), reason, received)
  returning id into queued;
  return queued;
end;
$$;

-- Promote a bounded set once. Insertion is the existing automation entry point.
create function public.finalize_tracking_clicks(p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.messages%rowtype;
  tick_at timestamptz := clock_timestamp();
  cutoff timestamptz := tick_at - interval '5 seconds';
  expired_at timestamptz := tick_at - interval '24 hours';
  batch integer := greatest(least(coalesce(p_limit, 200), 500), 1);
  release_ids uuid[];
  finalized integer := 0;
begin
  delete from app_private.pending_tracking_clicks q
  where q.id in (
    select stale.id from app_private.pending_tracking_clicks stale
    where stale.received_at < expired_at order by stale.received_at, stale.id
    limit batch for update skip locked
  );
  for m in
    select sent.* from public.messages sent
    where sent.id in (
      select due.message_id from app_private.pending_tracking_clicks due
      where due.received_at >= expired_at and due.received_at < cutoff
      order by due.received_at, due.id limit batch
    )
    order by sent.id
    for update skip locked
  loop
    release_ids := array(
      select due.id from app_private.pending_tracking_clicks due
      where due.message_id = m.id and due.received_at >= expired_at and due.received_at < cutoff
      order by due.received_at, due.id limit batch - finalized
    );
    insert into public.tracking_events (id, organization_id, message_id, contact_id, campaign_id, mailbox_id, type, url, counted, filter_reason, user_agent, created_at)
    select q.id, m.organization_id, m.id, m.contact_id, m.campaign_id, m.mailbox_id, 'click',
      q.url, q.filter_reason is null, q.filter_reason, q.user_agent, q.received_at
    from app_private.pending_tracking_clicks q where q.id = any(release_ids);
    if m.contact_id is not null then
      update public.site_visitors v set contact_id = m.contact_id
      from public.site_trackers tracker
      where tracker.id = v.tracker_id and tracker.organization_id = v.organization_id
        and tracker.enabled and tracker.identify_from_email
        and v.organization_id = m.organization_id and v.contact_id is null and exists (
          select 1 from app_private.pending_click_visitors candidate
          join app_private.pending_tracking_clicks q on q.id = candidate.click_id
          where candidate.visitor_id = v.id and candidate.organization_id = v.organization_id
            and q.id = any(release_ids) and q.filter_reason is null
        );
    end if;
    delete from app_private.pending_tracking_clicks where id = any(release_ids);
    finalized := finalized + cardinality(release_ids);
    exit when finalized >= batch;
  end loop;
  return finalized;
end;
$$;

revoke all on function public.record_tracking_event(uuid, text, text, boolean, text, text),
  public.queue_tracking_click(uuid, text, text, text, text), public.finalize_tracking_clicks(integer)
from public, anon, authenticated;
grant execute on function public.record_tracking_event(uuid, text, text, boolean, text, text),
  public.queue_tracking_click(uuid, text, text, text, text), public.finalize_tracking_clicks(integer)
to service_role;

create function public.record_site_view_for_click(
  p_key text, p_bucket text, p_visitor uuid, p_host text, p_path text,
  p_referrer text, p_consented boolean, p_message uuid, p_click uuid
) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  m public.messages%rowtype;
  outcome text;
  counted_message uuid;
begin
  select * into m from public.messages where id = p_message and status = 'sent' for update;
  if found and exists (
    select 1 from public.tracking_events t
    where t.id = p_click and t.message_id = m.id and t.organization_id = m.organization_id
      and t.type = 'click' and t.counted
  ) then
    counted_message := m.id;
  end if;
  outcome := public.record_site_view(p_key, p_bucket, p_visitor, p_host, p_path, p_referrer, p_consented);
  if outcome = 'ok' and m.contact_id is not null and counted_message is not null then
    update public.site_visitors v set contact_id = m.contact_id
    from public.site_trackers tracker
    where tracker.id = v.tracker_id and tracker.organization_id = v.organization_id
      and tracker.public_key = p_key and tracker.enabled and tracker.identify_from_email
      and v.organization_id = m.organization_id and v.visitor_key = p_visitor and v.contact_id is null;
  elsif outcome = 'ok' and m.contact_id is not null then
    insert into app_private.pending_click_visitors (click_id, visitor_id, organization_id)
    select q.id, v.id, v.organization_id
    from public.site_trackers tracker
    join public.site_visitors v on v.tracker_id = tracker.id and v.organization_id = tracker.organization_id
    join app_private.pending_tracking_clicks q on q.id = p_click and q.message_id = m.id
    where tracker.public_key = p_key and tracker.organization_id = m.organization_id
      and tracker.enabled and tracker.identify_from_email
      and v.visitor_key = p_visitor and v.contact_id is null
      and q.filter_reason is null and q.received_at >= now() - interval '24 hours'
    on conflict do nothing;
  end if;
  return outcome;
end;
$$;
revoke all on function public.record_site_view_for_click(text, text, uuid, text, text, text, boolean, uuid, uuid)
from public, anon, authenticated;
grant execute on function public.record_site_view_for_click(text, text, uuid, text, text, text, boolean, uuid, uuid)
to service_role;

create or replace function public.decide_branch(p_enrollment uuid, p_step uuid) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  e public.campaign_contacts%rowtype;
  s public.campaign_steps%rowtype;
  stored boolean;
  v boolean;
  pending boolean;
begin
  select * into e from public.campaign_contacts where id = p_enrollment;
  if not found then
    return null;
  end if;
  select * into s from public.campaign_steps
  where id = p_step and campaign_id = e.campaign_id and organization_id = e.organization_id and type::text = 'branch';
  if not found then
    return null;
  end if;
  select r.outcome into stored from public.campaign_branch_results r where r.enrollment_id = p_enrollment and r.step_id = p_step;
  if found then
    return stored;
  end if;
  if s.branch_condition = 'always' then
    v := true;
  elsif s.branch_condition in ('opened', 'clicked') then
    -- Read both sources in one snapshot while finalization moves clicks between them.
    select exists (
      select 1 from public.tracking_events t
      where t.organization_id = e.organization_id and t.campaign_id = e.campaign_id and t.contact_id = e.contact_id
        and t.counted and t.created_at >= e.created_at
        and (s.branch_condition = 'opened' or t.type = 'click')
    ), exists (
      select 1 from public.messages m
      join app_private.pending_tracking_clicks q on q.message_id = m.id
      where m.organization_id = e.organization_id and m.campaign_id = e.campaign_id and m.contact_id = e.contact_id
        and q.filter_reason is null and q.received_at >= e.created_at
        and q.received_at >= now() - interval '24 hours'
    ) into v, pending;
    if not v and pending then
      return null;
    end if;
  elsif s.branch_condition = 'replied' then
    v := exists (
      select 1 from public.thread_messages tm
      join public.threads th on th.id = tm.thread_id and th.organization_id = tm.organization_id
      where th.organization_id = e.organization_id and th.campaign_id = e.campaign_id and th.contact_id = e.contact_id
        and tm.direction = 'in' and tm.kind = 'reply' and tm.created_at >= e.created_at
    );
  elsif s.branch_condition = 'visited_site' then
    select exists (
      select 1 from public.site_page_views pv
      join public.site_visitors vis on vis.id = pv.visitor_id and vis.organization_id = pv.organization_id
      where vis.organization_id = e.organization_id and vis.contact_id = e.contact_id and pv.created_at >= e.created_at
        and (s.branch_tracker_id is null or pv.tracker_id = s.branch_tracker_id)
        and (s.branch_path is null or left(pv.path, char_length(s.branch_path)) = s.branch_path)
    ), exists (
      select 1 from public.site_page_views pv
      join app_private.pending_click_visitors candidate on candidate.visitor_id = pv.visitor_id and candidate.organization_id = pv.organization_id
      join app_private.pending_tracking_clicks q on q.id = candidate.click_id
      join public.messages m on m.id = q.message_id and m.organization_id = candidate.organization_id
      where pv.organization_id = e.organization_id and m.contact_id = e.contact_id and pv.created_at >= e.created_at
        and q.filter_reason is null and q.received_at >= now() - interval '24 hours'
        and (s.branch_tracker_id is null or pv.tracker_id = s.branch_tracker_id)
        and (s.branch_path is null or left(pv.path, char_length(s.branch_path)) = s.branch_path)
    ) into v, pending;
    if not v and pending then
      return null;
    end if;
  else
    v := false;
  end if;
  insert into public.campaign_branch_results (enrollment_id, step_id, organization_id, campaign_id, outcome)
  values (e.id, s.id, e.organization_id, e.campaign_id, v)
  on conflict do nothing;
  select r.outcome into stored from public.campaign_branch_results r where r.enrollment_id = p_enrollment and r.step_id = p_step;
  return stored;
end;
$$;
