-- Reusable email templates: a workspace library members copy into campaign steps; a step never links back to its template.
create table public.email_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  category text check (category is null or char_length(btrim(category)) between 1 and 40),
  subject text not null check (char_length(btrim(subject)) between 1 and 500),
  body_plain text not null check (char_length(btrim(body_plain)) between 1 and 20000),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index email_templates_org_name_idx on public.email_templates (organization_id, lower(name));
create index email_templates_org_updated_idx on public.email_templates (organization_id, updated_at desc);
create trigger email_templates_updated_at before update on public.email_templates
  for each row execute function public.set_updated_at();
create trigger email_templates_org_immutable before update on public.email_templates
  for each row execute function public.prevent_org_change();

alter table public.email_templates enable row level security;
create policy email_templates_select on public.email_templates for select to authenticated
  using (public.is_org_member(organization_id));
create policy email_templates_insert on public.email_templates for insert to authenticated
  with check (public.has_org_role(organization_id, array['owner', 'admin', 'member']::public.member_role[]));
create policy email_templates_update on public.email_templates for update to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin', 'member']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['owner', 'admin', 'member']::public.member_role[]));
create policy email_templates_delete on public.email_templates for delete to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin', 'member']::public.member_role[]));

grant select, insert, update, delete on public.email_templates to authenticated;
grant all on public.email_templates to service_role;
