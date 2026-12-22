-- A workspace that requires two-step sign-in now asks for the second step in every rule, as can_write_org already did for members' changes.
-- Without this a session with only the password could go around the app: read the workspace, switch the requirement off, invite people or create API keys.
-- The check is written out in both functions: these run once per row, and a nested call doubles the time of a large list.
create or replace function public.is_org_member(org uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select (
    exists (
      select 1 from public.organization_members m
      where m.organization_id = org and m.user_id = auth.uid()
    ) or exists (
      select 1 from public.organizations o
      join public.organization_members m on m.organization_id = o.agency_id
      where o.id = org and m.user_id = auth.uid()
    )
  ) and (
    not exists (select 1 from public.workspace_security s where s.organization_id = org and s.require_two_factor)
    or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
  );
$$;

create or replace function public.has_org_role(org uuid, roles public.member_role[]) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select (
    exists (
      select 1 from public.organization_members m
      where m.organization_id = org and m.user_id = auth.uid() and m.role = any (roles)
    ) or exists (
      select 1 from public.organizations o
      join public.organization_members m on m.organization_id = o.agency_id
      where o.id = org and m.user_id = auth.uid() and m.role = any (roles)
    )
  ) and (
    not exists (select 1 from public.workspace_security s where s.organization_id = org and s.require_two_factor)
    or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
  );
$$;

-- The app has to see that the second step is required in order to ask for it, so this one row stays readable with the password alone.
drop policy workspace_security_select on public.workspace_security;
create policy workspace_security_select on public.workspace_security for select to authenticated
  using (organization_id in (select w.id from public.my_workspaces() w));

-- Every workspace the caller may read in this session.
create function public.readable_org_ids() returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select w.id from public.my_workspaces() w
  where not exists (select 1 from public.workspace_security s where s.organization_id = w.id and s.require_two_factor)
    or coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;
revoke all on function public.readable_org_ids() from public, anon;
grant execute on function public.readable_org_ids() to authenticated, service_role;

-- The plain read rule now looks the workspaces up once per query instead of once per row; who may read what stays the same as is_org_member.
do $$
declare
  p record;
begin
  for p in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public' and cmd = 'SELECT' and qual ~ '^\(?(public\.)?is_org_member\(organization_id\)\)?$'
  loop
    execute format('alter policy %I on %I.%I using (organization_id in (select public.readable_org_ids()))', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;
