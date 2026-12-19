-- Move from another tool (Instantly, Smartlead): a resumable import job, its sealed API key, the campaigns it created, and blocked domains.

-- Domains that never receive campaign mail. Sending already requires contacts.subscribed, so the block is applied there.
create table public.suppressed_domains (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  domain text not null check (domain = lower(domain) and char_length(domain) between 3 and 253 and domain !~ '[@[:space:]]'),
  reason text check (char_length(reason) <= 300),
  source text not null default 'manual' check (source in ('manual', 'import')),
  created_at timestamptz not null default now(),
  unique (organization_id, domain)
);
create trigger suppressed_domains_org_lock before update on public.suppressed_domains for each row execute function public.prevent_org_change();

create function public.suppress_domain_contacts() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.contacts set subscribed = false
  where organization_id = new.organization_id and split_part(lower(email), '@', 2) = new.domain and subscribed;
  return new;
end;
$$;
create trigger suppressed_domains_unsubscribe after insert on public.suppressed_domains
  for each row execute function public.suppress_domain_contacts();

create function public.contact_blocked_domain() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.subscribed and exists (
    select 1 from public.suppressed_domains d
    where d.organization_id = new.organization_id and d.domain = split_part(lower(new.email), '@', 2)
  ) then
    new.subscribed := false;
  end if;
  return new;
end;
$$;
create trigger contacts_blocked_domain before insert or update of email, subscribed on public.contacts
  for each row execute function public.contact_blocked_domain();
revoke all on function public.suppress_domain_contacts(), public.contact_blocked_domain() from public, anon, authenticated;

alter table public.suppressed_domains enable row level security;
create policy suppressed_domains_select on public.suppressed_domains for select to authenticated using (public.is_org_member(organization_id));
create policy suppressed_domains_delete on public.suppressed_domains for delete to authenticated
  using (public.can_write_org(organization_id) and public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.suppressed_domains from anon, authenticated;
grant select, delete on public.suppressed_domains to authenticated;
grant all on public.suppressed_domains to service_role;

create table public.tool_migrations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  provider text not null check (provider in ('instantly', 'smartlead')),
  status text not null default 'scanning' check (status in ('scanning', 'ready', 'running', 'done', 'failed', 'canceled')),
  options jsonb not null default '{}' check (jsonb_typeof(options) = 'object'),
  preview jsonb not null default '{}' check (jsonb_typeof(preview) = 'object'),
  progress jsonb not null default '{}' check (jsonb_typeof(progress) = 'object'),
  counts jsonb not null default '{}' check (jsonb_typeof(counts) = 'object'),
  error text check (char_length(error) <= 300),
  attempts integer not null default 0,
  next_run_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);
create index tool_migrations_org_idx on public.tool_migrations (organization_id, created_at desc);
create unique index tool_migrations_one_open_idx on public.tool_migrations (organization_id) where status in ('scanning', 'ready', 'running');
create index tool_migrations_due_idx on public.tool_migrations (next_run_at) where status in ('scanning', 'running');
create trigger tool_migrations_org_lock before update on public.tool_migrations for each row execute function public.prevent_org_change();
create trigger tool_migrations_updated_at before update on public.tool_migrations for each row execute function public.set_updated_at();

-- The other tool's API key, sealed by the app and readable by the service role only.
create table public.tool_migration_keys (
  migration_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  key_sealed text not null,
  created_at timestamptz not null default now(),
  foreign key (migration_id, organization_id) references public.tool_migrations (id, organization_id) on delete cascade
);

-- One row per source campaign and workspace, so a resumed or repeated import finds the campaign it already created.
create table public.tool_migration_campaigns (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  migration_id uuid not null,
  provider text not null check (provider in ('instantly', 'smartlead')),
  source_id text not null check (char_length(source_id) between 1 and 200),
  campaign_id uuid,
  name text not null,
  senders text[] not null default '{}',
  notes jsonb not null default '[]' check (jsonb_typeof(notes) = 'array'),
  created_at timestamptz not null default now(),
  unique (organization_id, provider, source_id),
  foreign key (migration_id, organization_id) references public.tool_migrations (id, organization_id) on delete cascade,
  foreign key (campaign_id, organization_id) references public.campaigns (id, organization_id) on delete set null (campaign_id)
);
create index tool_migration_campaigns_migration_idx on public.tool_migration_campaigns (migration_id);
create index tool_migration_campaigns_campaign_idx on public.tool_migration_campaigns (campaign_id);
create trigger tool_migration_campaigns_org_lock before update on public.tool_migration_campaigns for each row execute function public.prevent_org_change();

-- Working notes while a migration runs: what the other tool already sent a lead, and who must not be enrolled anywhere. Cleared when it ends.
create table public.tool_migration_leads (
  migration_id uuid not null,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text not null,
  source_id text not null,
  steps integer not null default 0,
  replied boolean not null default false,
  bounced boolean not null default false,
  unsubscribed boolean not null default false,
  held boolean not null default false,
  primary key (migration_id, email, source_id),
  foreign key (migration_id, organization_id) references public.tool_migrations (id, organization_id) on delete cascade
);

-- The key never outlives the job, whichever path ends it.
create function public.clear_tool_migration() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.tool_migration_keys where migration_id = new.id;
  delete from public.tool_migration_leads where migration_id = new.id;
  return new;
end;
$$;
create trigger tool_migrations_clear after update of status on public.tool_migrations
  for each row when (new.status in ('done', 'failed', 'canceled')) execute function public.clear_tool_migration();
revoke all on function public.clear_tool_migration() from public, anon, authenticated;

alter table public.tool_migrations enable row level security;
alter table public.tool_migration_keys enable row level security;
alter table public.tool_migration_campaigns enable row level security;
alter table public.tool_migration_leads enable row level security;
create policy tool_migrations_select on public.tool_migrations for select to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy tool_migration_campaigns_select on public.tool_migration_campaigns for select to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.tool_migrations, public.tool_migration_keys, public.tool_migration_campaigns, public.tool_migration_leads from anon, authenticated;
grant select (id, organization_id, provider, status, options, preview, progress, counts, error, attempts, created_by, created_at, started_at, finished_at, updated_at)
  on public.tool_migrations to authenticated;
grant select on public.tool_migration_campaigns to authenticated;
grant all on public.tool_migrations, public.tool_migration_keys, public.tool_migration_campaigns, public.tool_migration_leads to service_role;

-- Stores the job and its sealed key together; a second open job for the workspace fails on the unique index.
create function public.create_tool_migration(p_org uuid, p_provider text, p_key text, p_user uuid) returns uuid
language plpgsql set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.tool_migrations (organization_id, provider, created_by) values (p_org, p_provider, p_user) returning id into v_id;
  insert into public.tool_migration_keys (migration_id, organization_id, key_sealed) values (v_id, p_org, p_key);
  return v_id;
end;
$$;

-- Leases the job waiting longest. A preview nobody started within seven days is closed, which deletes its key.
create function public.claim_tool_migration(p_lease_seconds integer)
returns table (id uuid, organization_id uuid, provider text, status text, options jsonb, preview jsonb, progress jsonb, attempts integer, lease_token uuid, key_sealed text, authorized boolean)
language plpgsql set search_path = ''
as $$
#variable_conflict use_column
declare
  v_id uuid;
begin
  update public.tool_migrations m set status = 'canceled', error = 'expired', finished_at = now(), lease_token = null, lease_until = null
  where m.status = 'ready' and m.updated_at < now() - interval '7 days';

  select m.id into v_id from public.tool_migrations m
  where m.status in ('scanning', 'running') and m.next_run_at <= now() and (m.lease_until is null or m.lease_until < now())
  order by m.next_run_at limit 1 for update skip locked;
  if v_id is null then return; end if;

  return query
  with leased as (
    update public.tool_migrations m
    set lease_token = gen_random_uuid(), lease_until = now() + make_interval(secs => p_lease_seconds), attempts = m.attempts + 1
    where m.id = v_id returning m.*
  )
  select l.id, l.organization_id, l.provider, l.status, l.options, l.preview, l.progress, l.attempts, l.lease_token, k.key_sealed,
    exists (select 1 from public.organization_members om where om.organization_id = l.organization_id and om.user_id = l.created_by and om.role in ('owner', 'admin'))
  from leased l left join public.tool_migration_keys k on k.migration_id = l.id;
end;
$$;

create function public.tool_migration_add(p_counts jsonb, p_delta jsonb) returns jsonb
language sql immutable set search_path = ''
as $$
  select p_counts || coalesce((
    select jsonb_object_agg(d.key, coalesce((p_counts ->> d.key)::bigint, 0) + d.value::bigint) from jsonb_each_text(p_delta) d
  ), '{}'::jsonb);
$$;

-- Each write below checks the lease, applies one page and moves the checkpoint in the same transaction, so a page is never applied twice.
create function public.import_tool_blocklist(p_migration uuid, p_token uuid, p_rows jsonb, p_reason text, p_progress jsonb) returns boolean
language plpgsql set search_path = ''
as $$
declare
  m public.tool_migrations;
  v_emails integer;
  v_domains integer;
begin
  select * into m from public.tool_migrations where id = p_migration and lease_token = p_token and status = 'running' for update;
  if not found then return false; end if;

  insert into public.suppressed_recipients as s (organization_id, email, reason, source)
  select distinct m.organization_id, lower(r.value), p_reason, 'import'
  from jsonb_to_recordset(p_rows) as r(value text, domain boolean) where not r.domain
  on conflict (organization_id, lower(email)) do update set expires_at = null where s.expires_at is not null;
  get diagnostics v_emails = row_count;

  insert into public.suppressed_domains (organization_id, domain, reason, source)
  select distinct m.organization_id, lower(r.value), p_reason, 'import'
  from jsonb_to_recordset(p_rows) as r(value text, domain boolean) where r.domain
  on conflict (organization_id, domain) do nothing;
  get diagnostics v_domains = row_count;

  update public.tool_migrations set progress = p_progress, attempts = 0,
    counts = public.tool_migration_add(counts, jsonb_build_object('blocked_emails', v_emails, 'blocked_domains', v_domains))
  where id = m.id;
  return true;
end;
$$;

-- Creates one draft campaign with its steps and already connected senders. A source campaign that is still here is left as it is.
create function public.import_tool_campaign(p_migration uuid, p_token uuid, p_source text, p_campaign jsonb, p_progress jsonb) returns boolean
language plpgsql set search_path = ''
as $$
declare
  m public.tool_migrations;
  v_campaign uuid;
  v_step uuid;
  v_senders text[] := array(select lower(value) from jsonb_array_elements_text(p_campaign -> 'senders'));
  s jsonb;
  v_position integer := 0;
  v_created integer := 0;
begin
  select * into m from public.tool_migrations where id = p_migration and lease_token = p_token and status = 'running' for update;
  if not found then return false; end if;

  select campaign_id into v_campaign from public.tool_migration_campaigns
  where organization_id = m.organization_id and provider = m.provider and source_id = p_source;

  if v_campaign is null then
    insert into public.campaigns (organization_id, name, status, stop_on_reply, daily_limit, timezone, send_days, send_start, send_end, track_opens, track_clicks, created_by)
    values (m.organization_id, p_campaign ->> 'name', 'draft', (p_campaign ->> 'stop_on_reply')::boolean, (p_campaign ->> 'daily_limit')::integer,
      p_campaign ->> 'timezone', (p_campaign ->> 'send_days')::smallint, (p_campaign ->> 'send_start')::time, (p_campaign ->> 'send_end')::time,
      (p_campaign ->> 'track_opens')::boolean, (p_campaign ->> 'track_clicks')::boolean, m.created_by)
    returning id into v_campaign;
    v_created := 1;

    for s in select value from jsonb_array_elements(p_campaign -> 'steps') loop
      insert into public.campaign_steps (organization_id, campaign_id, position, type, subject, body_plain, wait_seconds)
      values (m.organization_id, v_campaign, v_position, (s ->> 'type')::public.step_type, s ->> 'subject', s ->> 'body_plain', (s ->> 'wait_seconds')::integer)
      returning id into v_step;
      v_position := v_position + 1;
      insert into public.campaign_step_variants (organization_id, step_id, label, subject, body_plain, active)
      select m.organization_id, v_step, v.label, v.subject, v.body_plain, v.active
      from jsonb_to_recordset(coalesce(s -> 'variants', '[]'::jsonb)) as v(label text, subject text, body_plain text, active boolean);
    end loop;

    insert into public.campaign_mailboxes (organization_id, campaign_id, mailbox_id)
    select m.organization_id, v_campaign, mb.id from public.mailboxes mb
    where mb.organization_id = m.organization_id and lower(mb.email) = any (v_senders);
  end if;

  insert into public.tool_migration_campaigns (organization_id, migration_id, provider, source_id, campaign_id, name, senders, notes)
  values (m.organization_id, m.id, m.provider, p_source, v_campaign, p_campaign ->> 'name', v_senders, p_campaign -> 'notes')
  on conflict (organization_id, provider, source_id) do update
    set migration_id = excluded.migration_id, campaign_id = excluded.campaign_id, name = excluded.name, senders = excluded.senders, notes = excluded.notes;

  update public.tool_migrations set progress = p_progress, attempts = 0,
    counts = public.tool_migration_add(counts, jsonb_build_object('campaigns', v_created, 'campaigns_kept', 1 - v_created))
  where id = m.id;
  return true;
end;
$$;

-- What the other tool already sent each lead of one campaign, kept until the lead itself is read.
create function public.save_tool_lead_stats(p_migration uuid, p_token uuid, p_source text, p_rows jsonb, p_progress jsonb) returns boolean
language plpgsql set search_path = ''
as $$
declare
  m public.tool_migrations;
begin
  select * into m from public.tool_migrations where id = p_migration and lease_token = p_token and status = 'running' for update;
  if not found then return false; end if;
  insert into public.tool_migration_leads as l (migration_id, organization_id, email, source_id, steps, replied, bounced, unsubscribed)
  select m.id, m.organization_id, lower(r.email), p_source, max(r.steps), bool_or(r.replied), bool_or(r.bounced), bool_or(r.unsubscribed)
  from jsonb_to_recordset(p_rows) as r(email text, steps integer, replied boolean, bounced boolean, unsubscribed boolean)
  group by lower(r.email)
  on conflict (migration_id, email, source_id) do update
    set steps = greatest(l.steps, excluded.steps), replied = l.replied or excluded.replied,
        bounced = l.bounced or excluded.bounced, unsubscribed = l.unsubscribed or excluded.unsubscribed;
  update public.tool_migrations set progress = p_progress, attempts = 0 where id = m.id;
  return true;
end;
$$;

-- One page of leads. state: start (enroll), partway or held (contact only), unsubscribed or bounced (contact plus suppression).
-- Someone held or suppressed in one source campaign is enrolled in none of the imported drafts, whatever order the campaigns are read in.
create function public.import_tool_leads(p_migration uuid, p_token uuid, p_source text, p_rows jsonb, p_label text, p_tool text, p_progress jsonb) returns boolean
language plpgsql set search_path = ''
as $$
declare
  m public.tool_migrations;
  r record;
  v_label uuid;
  v_campaign uuid;
  v_contact uuid;
  v_start uuid[] := '{}';
  n integer;
  v_created integer := 0;
  v_updated integer := 0;
  v_enrolled integer := 0;
  v_partway integer := 0;
  v_held integer := 0;
  v_suppressed integer := 0;
begin
  select * into m from public.tool_migrations where id = p_migration and lease_token = p_token and status = 'running' for update;
  if not found then return false; end if;

  insert into public.labels (organization_id, name) values (m.organization_id, p_label) on conflict (organization_id, lower(name)) do nothing;
  select id into v_label from public.labels where organization_id = m.organization_id and lower(name) = lower(p_label);

  for r in
    select distinct on (lower(x.email)) lower(x.email) as email, nullif(x.first_name, '') as first_name, nullif(x.last_name, '') as last_name,
      nullif(x.company, '') as company, nullif(x.phone, '') as phone, coalesce(x.custom, '{}'::jsonb) as custom, x.state
    from jsonb_to_recordset(p_rows) as x(email text, first_name text, last_name text, company text, phone text, custom jsonb, state text)
    order by lower(x.email), array_position(array['unsubscribed', 'bounced', 'held', 'partway', 'start'], x.state)
  loop
    insert into public.contacts (organization_id, email, first_name, last_name, company, phone, custom_fields, subscribed, created_by)
    values (m.organization_id, r.email, r.first_name, r.last_name, r.company, r.phone, r.custom,
      r.state not in ('unsubscribed', 'bounced') and not exists (
        select 1 from public.suppressed_recipients s where s.organization_id = m.organization_id and lower(s.email) = r.email and (s.expires_at is null or s.expires_at > now())
      ), m.created_by)
    on conflict (organization_id, lower(email)) do nothing returning id into v_contact;
    if found then
      v_created := v_created + 1;
    else
      -- What is already in the workspace wins; the import only fills gaps.
      update public.contacts c
      set first_name = coalesce(nullif(c.first_name, ''), r.first_name), last_name = coalesce(nullif(c.last_name, ''), r.last_name),
          company = coalesce(nullif(c.company, ''), r.company), phone = coalesce(nullif(c.phone, ''), r.phone), custom_fields = r.custom || c.custom_fields
      where c.organization_id = m.organization_id and lower(c.email) = r.email returning c.id into v_contact;
      v_updated := v_updated + 1;
    end if;
    insert into public.contact_labels (contact_id, label_id, organization_id) values (v_contact, v_label, m.organization_id) on conflict do nothing;

    if r.state in ('unsubscribed', 'bounced') then
      insert into public.suppressed_recipients as s (organization_id, email, reason, source)
      values (m.organization_id, r.email, case r.state when 'bounced' then 'Bounced in ' else 'Unsubscribed in ' end || p_tool, 'import')
      on conflict (organization_id, lower(email)) do update set expires_at = null where s.expires_at is not null;
      update public.contacts set subscribed = false where id = v_contact and organization_id = m.organization_id and subscribed;
      v_suppressed := v_suppressed + 1;
    end if;

    if r.state in ('unsubscribed', 'bounced', 'held') then
      if r.state = 'held' then v_held := v_held + 1; end if;
      insert into public.tool_migration_leads (migration_id, organization_id, email, source_id, held) values (m.id, m.organization_id, r.email, p_source, true)
      on conflict (migration_id, email, source_id) do update set held = true;
      delete from public.campaign_contacts cc using public.campaigns c, public.tool_migration_campaigns tc
      where cc.contact_id = v_contact and cc.organization_id = m.organization_id and cc.last_sent_at is null
        and c.id = cc.campaign_id and c.status = 'draft' and tc.campaign_id = c.id and tc.migration_id = m.id;
      get diagnostics n = row_count;
      v_enrolled := v_enrolled - n;
    elsif r.state = 'partway' then
      v_partway := v_partway + 1;
    elsif exists (select 1 from public.tool_migration_leads l where l.migration_id = m.id and l.email = r.email and l.held) then
      v_held := v_held + 1;
    else
      v_start := v_start || v_contact;
    end if;
  end loop;

  -- Only a campaign that is still a draft takes leads, so an import never adds people to one that is sending.
  select c.id into v_campaign from public.tool_migration_campaigns tc join public.campaigns c on c.id = tc.campaign_id
  where tc.migration_id = m.id and tc.source_id = p_source and c.status = 'draft' for update of c;
  if v_campaign is not null then
    v_enrolled := v_enrolled + public.enroll_contacts(v_campaign, v_start);
  end if;

  update public.tool_migrations set progress = p_progress, attempts = 0,
    counts = public.tool_migration_add(counts, jsonb_build_object('contacts', v_created, 'contacts_kept', v_updated, 'enrolled', v_enrolled,
      'partway', v_partway, 'held', v_held, 'suppressed', v_suppressed))
  where id = m.id;
  return true;
end;
$$;

-- Adds mailboxes connected since the import to the imported drafts that used them.
create function public.link_tool_senders(p_org uuid) returns integer
language plpgsql set search_path = ''
as $$
declare
  n integer;
begin
  insert into public.campaign_mailboxes (organization_id, campaign_id, mailbox_id)
  select p_org, c.id, mb.id
  from public.tool_migration_campaigns tc
  join public.campaigns c on c.id = tc.campaign_id and c.status = 'draft'
  join public.mailboxes mb on mb.organization_id = p_org and lower(mb.email) = any (tc.senders)
  where tc.organization_id = p_org
  on conflict (campaign_id, mailbox_id) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.create_tool_migration(uuid, text, text, uuid), public.claim_tool_migration(integer), public.tool_migration_add(jsonb, jsonb),
  public.import_tool_blocklist(uuid, uuid, jsonb, text, jsonb), public.import_tool_campaign(uuid, uuid, text, jsonb, jsonb),
  public.save_tool_lead_stats(uuid, uuid, text, jsonb, jsonb), public.import_tool_leads(uuid, uuid, text, jsonb, text, text, jsonb),
  public.link_tool_senders(uuid) from public, anon, authenticated;
grant execute on function public.create_tool_migration(uuid, text, text, uuid), public.claim_tool_migration(integer), public.tool_migration_add(jsonb, jsonb),
  public.import_tool_blocklist(uuid, uuid, jsonb, text, jsonb), public.import_tool_campaign(uuid, uuid, text, jsonb, jsonb),
  public.save_tool_lead_stats(uuid, uuid, text, jsonb, jsonb), public.import_tool_leads(uuid, uuid, text, jsonb, text, text, jsonb),
  public.link_tool_senders(uuid) to service_role;
