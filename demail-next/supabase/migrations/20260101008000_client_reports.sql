-- Shared client reports (Warmbly report links): a read-only link to one campaign's or the whole workspace's headline numbers.
create table public.report_links (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete cascade,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{32,64}$'),
  title text not null check (char_length(title) between 1 and 120),
  created_by uuid references auth.users (id) on delete set null,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index report_links_org_idx on public.report_links (organization_id, created_at desc);
create index report_links_campaign_idx on public.report_links (campaign_id) where campaign_id is not null;

create function public.report_links_check_refs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.campaign_id is not null and not exists (select 1 from public.campaigns c where c.id = new.campaign_id and c.organization_id = new.organization_id) then
    raise exception 'campaign belongs to another workspace' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function public.report_links_check_refs() from public, anon, authenticated;
create trigger report_links_check_refs before insert or update of campaign_id, organization_id on public.report_links
  for each row execute function public.report_links_check_refs();
create trigger report_links_org_lock before update on public.report_links for each row execute function public.prevent_org_change();

-- Members read their workspace's links; writers create and revoke them. The public page reads through the service role only.
alter table public.report_links enable row level security;
create policy report_links_select on public.report_links for select to authenticated using (public.is_org_member(organization_id));
create policy report_links_insert on public.report_links for insert to authenticated with check (public.can_write_org(organization_id));
create policy report_links_update on public.report_links for update to authenticated using (public.can_write_org(organization_id)) with check (public.can_write_org(organization_id));
revoke all on public.report_links from anon, authenticated;
grant select, insert on public.report_links to authenticated;
grant update (revoked_at) on public.report_links to authenticated;
grant all on public.report_links to service_role;
