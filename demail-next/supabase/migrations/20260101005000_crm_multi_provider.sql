-- Widen provider constraints so Salesforce, Pipedrive and Zoho can share the existing CRM tables.
-- All changes are additive (expand only); the new check accepts the existing 'hubspot' rows.

-- crm_connections: drop the hubspot-only check and replace with an open enum.
alter table public.crm_connections
  drop constraint if exists crm_connections_provider_check;
alter table public.crm_connections
  add constraint crm_connections_provider_check
    check (provider in ('hubspot', 'salesforce', 'pipedrive', 'zoho'));

-- crm_credentials: same change.
-- (No explicit constraint on provider here; parent FK is the guard.)

-- crm_contact_links: same.
alter table public.crm_contact_links
  drop constraint if exists crm_contact_links_provider_check;
alter table public.crm_contact_links
  add constraint crm_contact_links_provider_check
    check (provider in ('hubspot', 'salesforce', 'pipedrive', 'zoho'));

-- crm_push_skips: same.
alter table public.crm_push_skips
  drop constraint if exists crm_push_skips_provider_check;
alter table public.crm_push_skips
  add constraint crm_push_skips_provider_check
    check (provider in ('hubspot', 'salesforce', 'pipedrive', 'zoho'));

-- Widen the claim function so it claims any provider, not just hubspot.
-- The function already has no provider filter, so this is a no-op; kept for documentation.
-- New OAuth state table: short-lived PKCE state for providers that use OAuth.
create table if not exists public.crm_oauth_states (
  id text not null primary key check (char_length(id) between 10 and 128),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  provider text not null check (provider in ('salesforce', 'zoho')),
  code_verifier text not null,
  created_at timestamptz not null default now()
);
create index crm_oauth_states_org_idx on public.crm_oauth_states (organization_id);
-- GC: rows older than 10 minutes are expired; the app deletes on use.
alter table public.crm_oauth_states enable row level security;
revoke all on public.crm_oauth_states from anon, authenticated;
grant all on public.crm_oauth_states to service_role;
