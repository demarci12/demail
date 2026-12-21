-- AI contact research: one row per contact with the latest run, a daily cap per workspace, and a safe write of the opening line a person approved.
create table public.contact_research (
  contact_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'nothing_found', 'failed')),
  -- Why nothing was found or the run failed, as a fixed code the app translates.
  reason text check (char_length(reason) <= 40),
  language text not null default 'en' check (language in ('en', 'hu')),
  website text check (char_length(website) <= 500),
  summary text check (char_length(summary) <= 600),
  summary_url text check (char_length(summary_url) <= 1000),
  facts jsonb not null default '[]' check (jsonb_typeof(facts) = 'array'),
  -- Only a suggestion: emails read contacts.custom_fields.opening_line, which no background job writes.
  opening_line text check (char_length(opening_line) <= 300),
  opening_url text check (char_length(opening_url) <= 1000),
  requested_by uuid references auth.users (id) on delete set null,
  requested_at timestamptz not null default now(),
  finished_at timestamptz,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  foreign key (contact_id, organization_id) references public.contacts (id, organization_id) on delete cascade
);
create index contact_research_org_idx on public.contact_research (organization_id, requested_at desc);
create index contact_research_due_idx on public.contact_research (next_attempt_at) where status in ('queued', 'running');
create trigger contact_research_org_lock before update on public.contact_research for each row execute function public.prevent_org_change();

alter table public.contact_research enable row level security;
create policy contact_research_select on public.contact_research for select to authenticated using (public.is_org_member(organization_id));
revoke all on public.contact_research from anon, authenticated;
grant select on public.contact_research to authenticated;
grant all on public.contact_research to service_role;

-- Contacts queued per workspace and UTC day, written only by queue_contact_research.
create table public.contact_research_usage (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  day date not null,
  contacts integer not null default 0 check (contacts >= 0),
  primary key (organization_id, day)
);
alter table public.contact_research_usage enable row level security;
create policy contact_research_usage_select on public.contact_research_usage for select to authenticated using (public.is_org_member(organization_id));
revoke all on public.contact_research_usage from anon, authenticated;
grant select on public.contact_research_usage to authenticated;
grant all on public.contact_research_usage to service_role;

-- Queues contacts of one workspace, up to 50 a day. p_again also takes contacts that already have an answer.
create function public.queue_contact_research(p_org uuid, p_contacts uuid[], p_language text, p_again boolean)
returns table (queued integer, skipped integer, over_limit integer)
language plpgsql security definer set search_path = ''
as $$
declare
  v_cap constant integer := 50;
  v_today date := (now() at time zone 'utc')::date;
  v_used integer;
  v_wanted uuid[];
  v_take uuid[];
begin
  if not public.can_write_org(p_org) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_contacts), 0) not between 1 and 100 then
    raise exception 'between 1 and 100 contacts' using errcode = '22023';
  end if;
  insert into public.contact_research_usage (organization_id, day) values (p_org, v_today) on conflict do nothing;
  -- The row lock makes simultaneous requests of one workspace take turns.
  select u.contacts into v_used from public.contact_research_usage u where u.organization_id = p_org and u.day = v_today for update;
  select coalesce(array_agg(c.id order by c.created_at, c.id), '{}') into v_wanted
  from public.contacts c
  left join public.contact_research r on r.contact_id = c.id
  where c.organization_id = p_org and c.id = any (p_contacts)
    and (r.contact_id is null or r.status = 'failed' or (p_again and r.status in ('done', 'nothing_found')));
  v_take := v_wanted[1:greatest(v_cap - v_used, 0)];
  insert into public.contact_research as r (contact_id, organization_id, language, requested_by)
  select id, p_org, case when p_language = 'hu' then 'hu' else 'en' end, auth.uid() from unnest(v_take) as id
  on conflict (contact_id) do update set
    status = 'queued', reason = null, language = excluded.language, requested_by = excluded.requested_by, requested_at = now(),
    finished_at = null, attempts = 0, next_attempt_at = now(), lease_token = null, lease_until = null;
  update public.contact_research_usage u set contacts = u.contacts + cardinality(v_take) where u.organization_id = p_org and u.day = v_today;
  return query select cardinality(v_take), cardinality(p_contacts) - cardinality(v_wanted), cardinality(v_wanted) - cardinality(v_take);
end;
$$;
revoke all on function public.queue_contact_research(uuid, uuid[], text, boolean) from public, anon, authenticated;
grant execute on function public.queue_contact_research(uuid, uuid[], text, boolean) to authenticated;

-- Leases due rows for one worker; a worker that died is retried, and a third lost try ends as failed.
create function public.claim_contact_research(p_limit integer, p_contact uuid default null)
returns setof public.contact_research
language plpgsql security definer set search_path = ''
as $$
begin
  update public.contact_research r set status = 'failed', reason = 'error', finished_at = now(), lease_token = null, lease_until = null
  where r.status = 'running' and r.lease_until < now() and r.attempts >= 3;
  return query
  update public.contact_research r set status = 'running', attempts = r.attempts + 1, lease_token = gen_random_uuid(), lease_until = now() + interval '3 minutes'
  where r.contact_id in (
    select d.contact_id from public.contact_research d
    where ((d.status = 'queued' and d.next_attempt_at <= now()) or (d.status = 'running' and d.lease_until < now()))
      and (p_contact is null or d.contact_id = p_contact)
    order by d.next_attempt_at
    limit least(greatest(p_limit, 1), 20)
    for update skip locked
  )
  returning r.*;
end;
$$;
revoke all on function public.claim_contact_research(integer, uuid) from public, anon, authenticated;
grant execute on function public.claim_contact_research(integer, uuid) to service_role;

-- Puts an approved line into the merge field, or removes it when empty. False when the line changed since the caller saw it, so nobody's edit is lost.
create function public.set_contact_opening_line(p_org uuid, p_contact uuid, p_line text, p_expected text) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  v_line text := nullif(btrim(coalesce(p_line, '')), '');
begin
  if char_length(v_line) > 300 then
    raise exception 'line too long' using errcode = '22001';
  end if;
  update public.contacts c
  set custom_fields = case when v_line is null then c.custom_fields - 'opening_line' else c.custom_fields || jsonb_build_object('opening_line', v_line) end
  where c.id = p_contact and c.organization_id = p_org
    and coalesce(c.custom_fields ->> 'opening_line', '') = coalesce(p_expected, '');
  return found;
end;
$$;
revoke all on function public.set_contact_opening_line(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_contact_opening_line(uuid, uuid, text, text) to authenticated;
