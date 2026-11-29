-- Lead finder: place search, website reading and scoring. Every outside call runs on a member click and counts against a daily cap.
create table public.lead_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  daily_search_limit integer not null default 30 check (daily_search_limit between 1 and 1000),
  daily_site_limit integer not null default 200 check (daily_site_limit between 1 and 5000),
  google_enabled boolean not null default false,
  google_daily_limit integer not null default 20 check (google_daily_limit between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger lead_settings_updated_at before update on public.lead_settings
  for each row execute function public.set_updated_at();
create trigger lead_settings_org_immutable before update on public.lead_settings
  for each row execute function public.prevent_org_change();
alter table public.lead_settings enable row level security;
create policy lead_settings_select on public.lead_settings for select to authenticated
  using (public.is_org_member(organization_id));
create policy lead_settings_insert on public.lead_settings for insert to authenticated
  with check (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy lead_settings_update on public.lead_settings for update to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
grant all on public.lead_settings to service_role;

-- The sealed Google Places key; no policy and no grant for signed-in users.
create table public.lead_credentials (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  ciphertext text not null,
  key_hint text not null check (char_length(key_hint) between 1 and 8),
  updated_at timestamptz not null default now()
);
create trigger lead_credentials_updated_at before update on public.lead_credentials
  for each row execute function public.set_updated_at();
alter table public.lead_credentials enable row level security;
revoke all on public.lead_credentials from anon, authenticated;
grant all on public.lead_credentials to service_role;

-- Calls per workspace and UTC day, written only by reserve_lead_usage.
create table public.lead_usage (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  day date not null,
  searches integer not null default 0,
  google_searches integer not null default 0,
  sites integer not null default 0,
  primary key (organization_id, day)
);
alter table public.lead_usage enable row level security;
create policy lead_usage_select on public.lead_usage for select to authenticated
  using (public.is_org_member(organization_id));
revoke insert, update, delete on public.lead_usage from anon, authenticated;
grant all on public.lead_usage to service_role;

-- Takes p_amount calls of one kind from today's cap; false when the cap would be passed (or Google is off).
create function public.reserve_lead_usage(p_org uuid, p_kind text, p_amount integer default 1) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.lead_settings;
  v_used integer;
  v_limit integer;
  v_today date := (now() at time zone 'utc')::date;
begin
  if p_kind not in ('search', 'google', 'site') or p_amount < 1 or p_amount > 100 then
    return false;
  end if;
  select * into s from public.lead_settings where organization_id = p_org;
  if not found then
    s.daily_search_limit := 30;
    s.daily_site_limit := 200;
    s.google_enabled := false;
    s.google_daily_limit := 20;
  end if;
  if p_kind = 'google' and not s.google_enabled then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('demail:leads:' || p_org::text, 0));
  insert into public.lead_usage (organization_id, day) values (p_org, v_today) on conflict do nothing;
  select case p_kind when 'search' then u.searches when 'google' then u.google_searches else u.sites end into v_used
  from public.lead_usage u where u.organization_id = p_org and u.day = v_today;
  v_limit := case p_kind when 'search' then s.daily_search_limit when 'google' then s.google_daily_limit else s.daily_site_limit end;
  if v_used + p_amount > v_limit then
    return false;
  end if;
  update public.lead_usage u set
    searches = u.searches + case when p_kind = 'search' then p_amount else 0 end,
    google_searches = u.google_searches + case when p_kind = 'google' then p_amount else 0 end,
    sites = u.sites + case when p_kind = 'site' then p_amount else 0 end
  where u.organization_id = p_org and u.day = v_today;
  return true;
end;
$$;
revoke all on function public.reserve_lead_usage(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.reserve_lead_usage(uuid, text, integer) to service_role;

-- Public map data cached per query for a day. Not workspace data: no policy, service role only.
create table public.lead_cache (
  cache_key text primary key check (char_length(cache_key) = 64),
  kind text not null check (kind in ('overpass', 'geocode')),
  body jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.lead_cache enable row level security;
revoke all on public.lead_cache from anon, authenticated;
grant all on public.lead_cache to service_role;

create table public.lead_searches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  provider text not null check (provider in ('overpass', 'google')),
  place text not null check (char_length(place) between 1 and 200),
  category text not null check (char_length(category) between 1 and 120),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  radius_m integer not null check (radius_m between 100 and 25000),
  name text check (name is null or char_length(btrim(name)) between 1 and 80),
  saved boolean not null default false,
  result_count integer not null default 0,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (id, organization_id)
);
create index lead_searches_org_idx on public.lead_searches (organization_id, created_at desc);
create trigger lead_searches_org_immutable before update on public.lead_searches
  for each row execute function public.prevent_org_change();
alter table public.lead_searches enable row level security;
create policy lead_searches_select on public.lead_searches for select to authenticated
  using (public.is_org_member(organization_id));
create policy lead_searches_update on public.lead_searches for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
create policy lead_searches_delete on public.lead_searches for delete to authenticated
  using (public.can_write_org(organization_id));
grant all on public.lead_searches to service_role;
grant select, update (name, saved), delete on public.lead_searches to authenticated;

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  search_id uuid not null,
  source_id text not null check (char_length(source_id) between 1 and 120),
  name text not null check (char_length(name) between 1 and 200),
  category text check (category is null or char_length(category) <= 120),
  address text check (address is null or char_length(address) <= 300),
  latitude double precision,
  longitude double precision,
  website text check (website is null or char_length(website) <= 500),
  phone text check (phone is null or char_length(phone) <= 40),
  email text check (email is null or char_length(email) <= 320),
  owner_name text check (owner_name is null or char_length(owner_name) <= 120),
  socials jsonb not null default '{}'::jsonb check (jsonb_typeof(socials) = 'object'),
  category_match boolean not null default true,
  site_status text not null default 'pending' check (site_status in ('pending', 'ok', 'unreachable', 'blocked', 'none')),
  email_status text check (email_status in ('valid', 'risky', 'invalid', 'unknown')),
  score integer not null default 0 check (score between 0 and 100),
  contact_id uuid,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (search_id, source_id),
  foreign key (search_id, organization_id) references public.lead_searches (id, organization_id) on delete cascade,
  foreign key (contact_id, organization_id) references public.contacts (id, organization_id) on delete set null (contact_id)
);
create index leads_search_idx on public.leads (search_id, score desc);
create index leads_org_idx on public.leads (organization_id);
create trigger leads_org_immutable before update on public.leads
  for each row execute function public.prevent_org_change();
alter table public.leads enable row level security;
create policy leads_select on public.leads for select to authenticated
  using (public.is_org_member(organization_id));
revoke insert, update, delete on public.leads from anon, authenticated;
grant all on public.leads to service_role;
