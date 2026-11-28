-- Viewer write block, audit log, and workspace security settings (two-factor requirement, audit retention).

-- Workspace security settings. Owners write them; every member reads them (the app needs the two-factor flag).
create table public.workspace_security (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  require_two_factor boolean not null default false,
  audit_retention_days integer not null default 365 check (audit_retention_days between 30 and 3650),
  updated_at timestamptz not null default now()
);
alter table public.workspace_security enable row level security;
create policy workspace_security_select on public.workspace_security for select to authenticated
  using (public.is_org_member(organization_id));
create policy workspace_security_insert on public.workspace_security for insert to authenticated
  with check (public.has_org_role(organization_id, array['owner']::public.member_role[]));
create policy workspace_security_update on public.workspace_security for update to authenticated
  using (public.has_org_role(organization_id, array['owner']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['owner']::public.member_role[]));
revoke all on public.workspace_security from anon;
revoke delete on public.workspace_security from authenticated;

-- True when the caller may change this workspace's data: any role except viewer.
-- When the workspace requires two-factor, the session must also be at assurance level aal2.
create function public.can_write_org(org uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.has_org_role(org, array['owner', 'admin', 'member']::public.member_role[])
    and (
      coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not coalesce((select s.require_two_factor from public.workspace_security s where s.organization_id = org), false)
    );
$$;
revoke all on function public.can_write_org(uuid) from public, anon;
grant execute on function public.can_write_org(uuid) to authenticated, service_role;

-- Every insert, update and delete policy that let any member write now lets only non-viewers write.
do $$
declare
  p record;
  using_sql text;
  check_sql text;
  stmt text;
begin
  for p in
    select schemaname, tablename, policyname, cmd, qual, with_check from pg_policies
    where schemaname = 'public' and cmd <> 'SELECT' and (qual ~ 'is_org_member\(' or with_check ~ 'is_org_member\(')
  loop
    if p.cmd = 'ALL' then
      raise exception 'policy % on % is FOR ALL; split it before the viewer role can be enforced', p.policyname, p.tablename;
    end if;
    using_sql := regexp_replace(p.qual, '(public\.)?is_org_member\(', 'public.can_write_org(', 'g');
    check_sql := regexp_replace(p.with_check, '(public\.)?is_org_member\(', 'public.can_write_org(', 'g');
    stmt := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    if using_sql is not null then stmt := stmt || format(' using (%s)', using_sql); end if;
    if check_sql is not null then stmt := stmt || format(' with check (%s)', check_sql); end if;
    execute stmt;
  end loop;
end;
$$;

-- A member undoes a promotion; a viewer cannot.
create or replace function public.undo_promotion(p_step uuid) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  org uuid;
begin
  select organization_id into org from public.campaign_steps where id = p_step and promoted_label is not null;
  if not found or not public.can_write_org(org) then
    return false;
  end if;
  update public.campaign_steps
  set promoted_label = null, promoted_at = null, promote_winner = false,
      promotion_decision = coalesce(promotion_decision, '{}'::jsonb) || jsonb_build_object('undone_at', now())
  where id = p_step;
  return true;
end;
$$;
revoke all on function public.undo_promotion(uuid) from public, anon;
grant execute on function public.undo_promotion(uuid) to authenticated, service_role;

-- Audit log: rows arrive only through the service role; owners and admins read their own workspace.
create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) between 1 and 80),
  target_type text check (char_length(target_type) <= 80),
  target_id text check (char_length(target_id) <= 200),
  metadata jsonb not null default '{}' check (jsonb_typeof(metadata) = 'object' and pg_column_size(metadata) < 4000),
  ip_prefix text check (char_length(ip_prefix) <= 64),
  created_at timestamptz not null default now()
);
create index audit_events_org_time_idx on public.audit_events (organization_id, created_at desc, id desc);
alter table public.audit_events enable row level security;
create policy audit_events_select on public.audit_events for select to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.audit_events from anon, authenticated;
grant select on public.audit_events to authenticated;

-- Retention purge, run by the existing daily purge job.
create function public.purge_audit_events() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.audit_events a
  where a.created_at < now() - make_interval(days => coalesce(
    (select s.audit_retention_days from public.workspace_security s where s.organization_id = a.organization_id), 365));
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.purge_audit_events() from public, anon, authenticated;
grant execute on function public.purge_audit_events() to service_role;
