-- Existing workspaces keep their settings. An owner may pause dispatch independently of review.
alter table public.workspace_security
  add column campaign_hold boolean not null default false,
  add column campaign_countries text[] not null default '{}'
    check (cardinality(campaign_countries) <= 250 and array_position(campaign_countries,null) is null
      and (cardinality(campaign_countries) = 0 or array_to_string(campaign_countries,',') ~ '^[A-Z]{2}(,[A-Z]{2})*$')),
  add column require_campaign_dns boolean not null default false;

create table public.contact_permission_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  contact_id uuid not null,
  decision text not null check (decision in ('allow','withdraw','address_changed','unsubscribed')),
  country text check (country ~ '^[A-Z]{2}$'),
  evidence text check (char_length(btrim(evidence)) between 1 and 160 and evidence !~ '[[:cntrl:]]'),
  actor uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (contact_id,organization_id) references public.contacts(id,organization_id) on delete cascade,
  check (decision <> 'allow' or (country is not null and evidence is not null))
);
create index contact_permission_latest on public.contact_permission_events(organization_id,contact_id,created_at desc,id desc);
alter table public.contact_permission_events enable row level security;
revoke all on public.contact_permission_events from public,anon,authenticated,service_role;
grant select on public.contact_permission_events to authenticated, service_role;
grant insert(organization_id,contact_id,decision,country,evidence) on public.contact_permission_events to authenticated;
create policy permission_read on public.contact_permission_events for select to authenticated
  using (public.is_org_member(organization_id));
create policy permission_manager on public.contact_permission_events for insert to authenticated
  with check (public.has_org_role(organization_id,array['owner','admin']::public.member_role[])
    and decision in ('allow','withdraw'));

-- Stamp time and actor after locking the address, even for direct authenticated writes.
create function public.stamp_permission() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.contacts where organization_id = new.organization_id and id = new.contact_id for update;
  if not found then raise sqlstate 'PT404' using message = 'Contact unavailable'; end if;
  new.actor := auth.uid();
  new.created_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function public.stamp_permission() from public, anon, authenticated;
create trigger stamp_permission before insert on public.contact_permission_events for each row execute function public.stamp_permission();

-- Never silently restore a previous permission after a change of address or an opt-out.
create function public.reset_contact_permission() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if lower(new.email) <> lower(old.email) or (old.subscribed and not new.subscribed) then
    insert into public.contact_permission_events(organization_id,contact_id,decision)
    values (new.organization_id,new.id,case when lower(new.email) <> lower(old.email) then 'address_changed' else 'unsubscribed' end);
  end if;
  return new;
end;
$$;
revoke all on function public.reset_contact_permission() from public, anon, authenticated;
create trigger reset_contact_permission after update of email, subscribed on public.contacts
  for each row execute function public.reset_contact_permission();

create function public.campaign_permission_issue(p_org uuid, p_contact uuid) returns text
language sql stable security invoker set search_path = '' as $$
  select case
    when s.campaign_hold then 'workspace_paused'
    when e.decision = 'withdraw' or (e.decision in ('address_changed','unsubscribed') and
      (select decision from public.contact_permission_events where organization_id=p_org and contact_id=p_contact
       and decision in ('allow','withdraw') order by created_at desc,id desc limit 1) = 'withdraw') then 'permission_withdrawn'
    when cardinality(s.campaign_countries) > 0 and e.decision is distinct from 'allow' then 'permission_required'
    when cardinality(s.campaign_countries) > 0 and not (e.country = any(s.campaign_countries)) then 'country_excluded'
  end
  from (select 1) anchor
  left join public.workspace_security s on s.organization_id = p_org
  left join lateral (select decision,country from public.contact_permission_events
    where organization_id = p_org and contact_id = p_contact order by created_at desc,id desc limit 1) e on true;
$$;
revoke all on function public.campaign_permission_issue(uuid,uuid) from public,anon;
grant execute on function public.campaign_permission_issue(uuid,uuid) to authenticated,service_role;

create function public.campaign_policy_issue(p_org uuid,p_campaign uuid) returns text
language sql stable security invoker set search_path = '' as $$
  select case when s.campaign_hold then 'workspace_paused'
    when s.require_campaign_dns and exists (
      select 1 from public.campaign_mailboxes a join public.mailboxes m
        on m.id=a.mailbox_id and m.organization_id=a.organization_id
      where a.organization_id=p_org and a.campaign_id=p_campaign and m.status='active'
        and not exists (select 1 from public.sending_domains d where d.organization_id=p_org
          and lower(d.domain)=lower(split_part(m.email,'@',2)) and d.spf_status='pass'
          and d.dkim_status='pass' and d.dmarc_status='pass' and d.last_checked_at > now()-interval '48 hours')
    ) then 'sender_dns_required' end
  from public.workspace_security s where s.organization_id=p_org;
$$;
revoke all on function public.campaign_policy_issue(uuid,uuid) from public,anon;
grant execute on function public.campaign_policy_issue(uuid,uuid) to authenticated,service_role;

-- A cancelled insert returns false from reserve_campaign_send. This also covers older workers.
create function public.guard_campaign_permission() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if public.campaign_permission_issue(new.organization_id,new.contact_id) is not null
     or public.campaign_policy_issue(new.organization_id,new.campaign_id) is not null then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_campaign_permission() from public,anon,authenticated;
create trigger campaign_permission_guard before insert on public.messages
  for each row when (new.status='queued') execute function public.guard_campaign_permission();

create or replace function public.campaign_blocked_enrollments(p_campaign uuid)
returns table (contact_id uuid, email text, reason text, total bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    c.id,
    c.email,
    case when not c.subscribed then 'unsubscribed' when c.verify_status = 'invalid' then 'invalid address' else coalesce(public.campaign_permission_issue(c.organization_id,c.id),'suppressed') end,
    count(*) over ()
  from public.campaign_contacts cc
  join public.contacts c on c.id = cc.contact_id and c.organization_id = cc.organization_id
  where cc.campaign_id = p_campaign
    and cc.status = 'active'
    and (
      public.campaign_permission_issue(c.organization_id,c.id) is not null
      or not c.subscribed
      or c.verify_status = 'invalid'
      or exists (
        select 1 from public.suppressed_recipients sr
        where sr.organization_id = c.organization_id
          and lower(sr.email) = lower(c.email)
          and (sr.expires_at is null or sr.expires_at > now())
      )
    )
  order by c.email
  limit 20;
$$;

-- The address the manager reviewed must still match. No permission action resubscribes a contact.
create function public.record_campaign_permission(p_org uuid,p_contact uuid,p_email text,p_decision text,p_country text,p_evidence text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.contacts where organization_id=p_org and id=p_contact and email=p_email for update;
  if not found then return false; end if;
  insert into public.contact_permission_events(organization_id,contact_id,decision,country,evidence)
  values (p_org,p_contact,p_decision,p_country,p_evidence);
  return true;
end;
$$;
revoke all on function public.record_campaign_permission(uuid,uuid,text,text,text,text) from public,anon,service_role;
grant execute on function public.record_campaign_permission(uuid,uuid,text,text,text,text) to authenticated;
