-- Reports, team activity leaderboard, and public tools rate buckets.
-- Migration 004900. Additive only; RLS guards all rows.

-- Shared report links for campaigns or the whole workspace.
create table public.report_links (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  created_by      uuid not null references auth.users(id) on delete set null,
  token           text not null unique,          -- signed, derived from UNSUBSCRIBE_SECRET
  label           text,                          -- optional display name
  scope           jsonb not null default '{}'::jsonb,  -- {campaign_id?} or {} for all
  schedule        text,                          -- 'weekly' | 'monthly' | null
  schedule_to     text,                          -- email address to deliver scheduled report
  last_sent_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.report_links enable row level security;

-- Only owners and admins read or write report links.
create policy "report_links_org" on public.report_links
  using (organization_id = (select current_setting('app.organization_id', true)::uuid));

-- Team activity leaderboard is opt-in; default off.
create table public.workspace_reports_settings (
  organization_id  uuid primary key references public.organizations(id) on delete cascade,
  leaderboard_all  boolean not null default false  -- if true, all members see leaderboard; otherwise owner/admin only
);

alter table public.workspace_reports_settings enable row level security;

create policy "reports_settings_org" on public.workspace_reports_settings
  using (organization_id = (select current_setting('app.organization_id', true)::uuid));

-- Rate buckets for public tools; no authentication, no PII stored.
-- bucket is a one-way hash of (tool, ip prefix, UTC hour).
create table public.tool_rate_buckets (
  bucket       text primary key,
  count        integer not null default 1,
  window_start timestamptz not null
);

-- No RLS: service role only; this table is never read by the client.
-- Daily purge removes old buckets; runs with the existing demail-purge job.
create or replace function public.purge_old_tool_buckets()
returns void language sql as $$
  delete from public.tool_rate_buckets where window_start < now() - interval '2 hours';
$$;
