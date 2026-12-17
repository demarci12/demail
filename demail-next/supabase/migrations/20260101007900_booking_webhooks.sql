-- Booking webhooks: one Cal.com and one Calendly link per workspace. The token is the secret part of the public
-- webhook URL; signing_secret verifies each request and is readable by the service role only. Meetings already carry
-- source and external_event_id with a unique key per workspace (migration 007800), which makes replays idempotent.
create table public.booking_integrations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('cal', 'calendly')),
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{32,64}$'),
  signing_secret text not null check (char_length(signing_secret) between 32 and 128),
  enabled boolean not null default true,
  last_event_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, provider)
);
create trigger booking_integrations_updated_at before update on public.booking_integrations
  for each row execute function public.set_updated_at();
create trigger booking_integrations_org_lock before update on public.booking_integrations
  for each row execute function public.prevent_org_change();

alter table public.booking_integrations enable row level security;
create policy booking_integrations_select on public.booking_integrations for select to authenticated
  using (public.is_org_member(organization_id));
-- Members see that a link exists and its URL token; the signing secret and every write go through the service role.
revoke all on public.booking_integrations from anon, authenticated;
grant select (id, organization_id, provider, token, enabled, last_event_at, created_by, created_at, updated_at)
  on public.booking_integrations to authenticated;
grant all on public.booking_integrations to service_role;
