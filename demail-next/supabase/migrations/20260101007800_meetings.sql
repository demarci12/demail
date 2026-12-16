-- Meetings (Warmbly meeting_bookings, 000032): booked calls linked to the contact, campaign, deal and reply they came from.
create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  source text not null default 'manual' check (source in ('manual', 'calendly', 'calcom')),
  external_event_id text check (external_event_id is null or char_length(external_event_id) <= 200),
  title text not null check (char_length(title) between 1 and 200),
  starts_at timestamptz not null,
  ends_at timestamptz,
  status text not null default 'booked' check (status in ('booked', 'rescheduled', 'canceled', 'completed', 'no_show')),
  invitee_email text check (invitee_email is null or char_length(invitee_email) <= 320),
  invitee_name text check (invitee_name is null or char_length(invitee_name) <= 120),
  join_url text check (join_url is null or (char_length(join_url) <= 500 and join_url ~ '^https://')),
  location text check (location is null or char_length(location) <= 200),
  notes text check (notes is null or char_length(notes) <= 5000),
  canceled_reason text check (canceled_reason is null or char_length(canceled_reason) <= 500),
  contact_id uuid references public.contacts(id) on delete set null,
  campaign_id uuid references public.campaigns(id) on delete set null,
  deal_id uuid references public.deals(id) on delete set null,
  thread_id uuid references public.threads(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at > starts_at)
);
create index meetings_org_start_idx on public.meetings (organization_id, starts_at);
create index meetings_deal_idx on public.meetings (deal_id) where deal_id is not null;
create index meetings_contact_idx on public.meetings (contact_id) where contact_id is not null;
-- A booking tool resends the same event on every change, so its id is unique per workspace and source.
create unique index meetings_external_key on public.meetings (organization_id, source, external_event_id) where external_event_id is not null;

create function public.meetings_check_refs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.contact_id is not null and not exists (select 1 from public.contacts c where c.id = new.contact_id and c.organization_id = new.organization_id) then
    raise exception 'contact belongs to another workspace' using errcode = '23503';
  end if;
  if new.campaign_id is not null and not exists (select 1 from public.campaigns c where c.id = new.campaign_id and c.organization_id = new.organization_id) then
    raise exception 'campaign belongs to another workspace' using errcode = '23503';
  end if;
  if new.deal_id is not null and not exists (select 1 from public.deals d where d.id = new.deal_id and d.organization_id = new.organization_id) then
    raise exception 'deal belongs to another workspace' using errcode = '23503';
  end if;
  if new.thread_id is not null and not exists (select 1 from public.threads t where t.id = new.thread_id and t.organization_id = new.organization_id) then
    raise exception 'thread belongs to another workspace' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke all on function public.meetings_check_refs() from public, anon, authenticated;
create trigger meetings_check_refs before insert or update of contact_id, campaign_id, deal_id, thread_id, organization_id on public.meetings
  for each row execute function public.meetings_check_refs();
create trigger meetings_updated_at before update on public.meetings for each row execute function public.set_updated_at();
create trigger meetings_org_lock before update on public.meetings for each row execute function public.prevent_org_change();

alter table public.meetings enable row level security;
create policy meetings_select on public.meetings for select to authenticated using (public.is_org_member(organization_id));
create policy meetings_insert on public.meetings for insert to authenticated with check (public.can_write_org(organization_id));
create policy meetings_update on public.meetings for update to authenticated using (public.can_write_org(organization_id)) with check (public.can_write_org(organization_id));
create policy meetings_delete on public.meetings for delete to authenticated using (public.can_write_org(organization_id));
revoke all on public.meetings from anon, authenticated;
grant select, insert, update, delete on public.meetings to authenticated;
grant all on public.meetings to service_role;
