-- Public API and outgoing webhooks: API keys, per-key rate buckets, idempotency records, webhook endpoints and their delivery queue.
-- Additive: the previous release ignores these tables. Triggers only enqueue rows and never fail the statement that fired them.

-- API keys. The secret is shown once; only its SHA-256 is stored, and no member can select it.
create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  prefix text not null unique check (prefix ~ '^dml_[A-Za-z0-9]{8}$'),
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null check (cardinality(scopes) between 1 and 20),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index api_keys_org_idx on public.api_keys (organization_id, created_at);
create trigger api_keys_org_immutable before update on public.api_keys
  for each row execute function public.prevent_org_change();
alter table public.api_keys enable row level security;
create policy api_keys_select on public.api_keys for select to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy api_keys_update on public.api_keys for update to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.api_keys from anon, authenticated;
-- secret_hash is left out of every grant, so no signed-in user can read or write it.
grant select (id, organization_id, name, prefix, scopes, created_by, created_at, last_used_at, revoked_at) on public.api_keys to authenticated;
grant update (revoked_at) on public.api_keys to authenticated;
grant all on public.api_keys to service_role;

-- Creates a key for the caller's workspace. Owner or admin only; the app generates the secret and passes its hash.
create function public.create_api_key(p_org uuid, p_name text, p_prefix text, p_hash text, p_scopes text[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_org_role(p_org, array['owner', 'admin']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if (select count(*) from public.api_keys where organization_id = p_org and revoked_at is null) >= 50 then
    raise exception 'too many active keys' using errcode = '54000';
  end if;
  insert into public.api_keys (organization_id, name, prefix, secret_hash, scopes)
  values (p_org, p_name, p_prefix, p_hash, p_scopes)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.create_api_key(uuid, text, text, text, text[]) from public, anon;
grant execute on function public.create_api_key(uuid, text, text, text, text[]) to authenticated, service_role;

-- Fixed one-minute buckets per key. Returns the hit count in the current minute and stamps last_used_at at most once a minute.
create table public.api_rate_buckets (
  key_id uuid not null references public.api_keys (id) on delete cascade,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key_id, window_start)
);
alter table public.api_rate_buckets enable row level security;
revoke all on public.api_rate_buckets from anon, authenticated;
grant all on public.api_rate_buckets to service_role;

create function public.api_rate_hit(p_key uuid) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hits integer;
begin
  delete from public.api_rate_buckets where key_id = p_key and window_start < now() - interval '10 minutes';
  insert into public.api_rate_buckets (key_id, window_start, hits)
  values (p_key, date_trunc('minute', now()), 1)
  on conflict (key_id, window_start) do update set hits = public.api_rate_buckets.hits + 1
  returning hits into v_hits;
  update public.api_keys set last_used_at = now()
  where id = p_key and (last_used_at is null or last_used_at < now() - interval '1 minute');
  return v_hits;
end;
$$;
revoke all on function public.api_rate_hit(uuid) from public, anon, authenticated;
grant execute on function public.api_rate_hit(uuid) to service_role;

-- Stored responses for Idempotency-Key replays. Service role only.
create table public.api_idempotency (
  key_id uuid not null references public.api_keys (id) on delete cascade,
  idem_key text not null check (char_length(idem_key) between 1 and 128),
  request_hash text not null,
  status integer not null,
  body jsonb,
  created_at timestamptz not null default now(),
  primary key (key_id, idem_key)
);
create index api_idempotency_created_idx on public.api_idempotency (created_at);
alter table public.api_idempotency enable row level security;
revoke all on public.api_idempotency from anon, authenticated;
grant all on public.api_idempotency to service_role;

-- Webhook endpoints. The signing secret is sealed by the app and never selectable by a signed-in user.
create table public.webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  url text not null check (char_length(url) <= 300 and url ~ '^https://'),
  description text check (description is null or char_length(description) <= 120),
  events text[] not null check (
    cardinality(events) between 1 and 5
    and events <@ array['contact.created', 'reply.received', 'email.bounced', 'campaign.completed', 'unsubscribe']::text[]
  ),
  secret_sealed text not null,
  enabled boolean not null default true,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (id, organization_id)
);
create index webhook_endpoints_org_idx on public.webhook_endpoints (organization_id, created_at);
create trigger webhook_endpoints_org_immutable before update on public.webhook_endpoints
  for each row execute function public.prevent_org_change();
alter table public.webhook_endpoints enable row level security;
create policy webhook_endpoints_select on public.webhook_endpoints for select to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy webhook_endpoints_update on public.webhook_endpoints for update to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]))
  with check (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy webhook_endpoints_delete on public.webhook_endpoints for delete to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.webhook_endpoints from anon, authenticated;
grant select (id, organization_id, url, description, events, enabled, created_by, created_at) on public.webhook_endpoints to authenticated;
grant update (enabled) on public.webhook_endpoints to authenticated;
grant delete on public.webhook_endpoints to authenticated;
grant all on public.webhook_endpoints to service_role;

create function public.create_webhook_endpoint(p_org uuid, p_url text, p_description text, p_events text[], p_secret_sealed text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_org_role(p_org, array['owner', 'admin']::public.member_role[]) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if (select count(*) from public.webhook_endpoints where organization_id = p_org) >= 20 then
    raise exception 'too many endpoints' using errcode = '54000';
  end if;
  insert into public.webhook_endpoints (organization_id, url, description, events, secret_sealed)
  values (p_org, p_url, p_description, p_events, p_secret_sealed)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.create_webhook_endpoint(uuid, text, text, text[], text) from public, anon;
grant execute on function public.create_webhook_endpoint(uuid, text, text, text[], text) to authenticated, service_role;

-- Delivery queue. pending rows are claimed by the cron route; dead rows ran out of attempts.
create table public.webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  endpoint_id uuid not null,
  event_type text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'delivered', 'dead')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_status integer,
  last_error text check (last_error is null or char_length(last_error) <= 300),
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  foreign key (endpoint_id, organization_id) references public.webhook_endpoints (id, organization_id) on delete cascade
);
create index webhook_deliveries_due_idx on public.webhook_deliveries (next_attempt_at) where status = 'pending';
create index webhook_deliveries_endpoint_idx on public.webhook_deliveries (endpoint_id, created_at desc);
alter table public.webhook_deliveries enable row level security;
create policy webhook_deliveries_select on public.webhook_deliveries for select to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.webhook_deliveries from anon, authenticated;
grant select (id, organization_id, endpoint_id, event_type, status, attempts, next_attempt_at, last_status, last_error, created_at, delivered_at) on public.webhook_deliveries to authenticated;
grant all on public.webhook_deliveries to service_role;

-- Queues one delivery per enabled endpoint of the workspace that listens for the event.
create function public.enqueue_webhook_event(p_org uuid, p_type text, p_payload jsonb) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.webhook_deliveries (organization_id, endpoint_id, event_type, payload)
  select e.organization_id, e.id, p_type, p_payload
  from public.webhook_endpoints e
  where e.organization_id = p_org and e.enabled and p_type = any (e.events);
$$;
revoke all on function public.enqueue_webhook_event(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.enqueue_webhook_event(uuid, text, jsonb) to service_role;

-- Takes up to p_limit due deliveries and pushes their next attempt out by five minutes so a crashed run is retried.
create function public.claim_webhook_deliveries(p_limit integer)
returns table (id uuid, organization_id uuid, endpoint_id uuid, event_type text, payload jsonb, attempts integer, created_at timestamptz, url text, secret_sealed text)
language sql
security definer
set search_path = ''
as $$
  with due as (
    select d.id from public.webhook_deliveries d
    where d.status = 'pending' and d.next_attempt_at <= now()
      and exists (select 1 from public.webhook_endpoints e where e.id = d.endpoint_id and e.enabled)
    order by d.next_attempt_at
    limit greatest(least(p_limit, 100), 1)
    for update skip locked
  ), claimed as (
    update public.webhook_deliveries d
    set attempts = d.attempts + 1, next_attempt_at = now() + interval '5 minutes'
    from due where d.id = due.id
    returning d.id, d.organization_id, d.endpoint_id, d.event_type, d.payload, d.attempts, d.created_at
  )
  select c.id, c.organization_id, c.endpoint_id, c.event_type, c.payload, c.attempts, c.created_at, e.url, e.secret_sealed
  from claimed c join public.webhook_endpoints e on e.id = c.endpoint_id and e.organization_id = c.organization_id;
$$;
revoke all on function public.claim_webhook_deliveries(integer) from public, anon, authenticated;
grant execute on function public.claim_webhook_deliveries(integer) to service_role;

-- Housekeeping: old deliveries and idempotency records.
create function public.purge_api_records() returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.webhook_deliveries where status <> 'pending' and created_at < now() - interval '14 days';
  delete from public.webhook_deliveries where status = 'pending' and created_at < now() - interval '3 days';
  delete from public.api_idempotency where created_at < now() - interval '24 hours';
$$;
revoke all on function public.purge_api_records() from public, anon, authenticated;
grant execute on function public.purge_api_records() to service_role;

-- Event triggers: payloads carry ids and addresses, never message bodies. A failure here is swallowed.
create function public.webhook_contact_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.enqueue_webhook_event(new.organization_id, 'contact.created',
    jsonb_build_object('contact_id', new.id, 'email', new.email));
  return new;
exception when others then
  return new;
end;
$$;
create function public.webhook_reply_received() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'reply' then
    perform public.enqueue_webhook_event(new.organization_id, 'reply.received',
      jsonb_build_object('thread_id', new.thread_id, 'message_id', new.id, 'from_email', new.from_email, 'subject', new.subject, 'received_at', new.sent_at));
  end if;
  return new;
exception when others then
  return new;
end;
$$;
create function public.webhook_campaign_completed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    perform public.enqueue_webhook_event(new.organization_id, 'campaign.completed',
      jsonb_build_object('campaign_id', new.id, 'name', new.name));
  end if;
  return new;
exception when others then
  return new;
end;
$$;
create function public.webhook_suppression_added() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.source = 'unsubscribe' then
    perform public.enqueue_webhook_event(new.organization_id, 'unsubscribe',
      jsonb_build_object('email', new.email, 'campaign_id', new.campaign_id));
  elsif new.source = 'bounce' then
    perform public.enqueue_webhook_event(new.organization_id, 'email.bounced',
      jsonb_build_object('email', new.email, 'campaign_id', new.campaign_id, 'reason', new.reason));
  end if;
  return new;
exception when others then
  return new;
end;
$$;
revoke all on function public.webhook_contact_created() from public, anon, authenticated;
revoke all on function public.webhook_reply_received() from public, anon, authenticated;
revoke all on function public.webhook_campaign_completed() from public, anon, authenticated;
revoke all on function public.webhook_suppression_added() from public, anon, authenticated;

create trigger webhook_contact_created after insert on public.contacts
  for each row execute function public.webhook_contact_created();
create trigger webhook_reply_received after insert on public.thread_messages
  for each row execute function public.webhook_reply_received();
create trigger webhook_campaign_completed after update of status on public.campaigns
  for each row execute function public.webhook_campaign_completed();
create trigger webhook_suppression_added after insert on public.suppressed_recipients
  for each row execute function public.webhook_suppression_added();
