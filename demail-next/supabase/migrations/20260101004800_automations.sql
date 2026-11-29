-- Automations: a typed graph per automation, an event queue written by small triggers, runs with leases, a per-contact loop guard and a per-workspace daily cap.
-- Additive: the previous release ignores these tables. Every automation is off by default. Event triggers never fail the statement that fired them.

create table public.automations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  enabled boolean not null default false,
  trigger_type text not null check (trigger_type in (
    'contact_created', 'label_added', 'form_submitted', 'reply_received', 'email_opened', 'link_clicked', 'campaign_completed', 'inbound_webhook'
  )),
  -- The app validates the graph with zod on write; the database pins the shape and the version.
  graph jsonb not null check (
    jsonb_typeof(graph) = 'object'
    and graph ->> 'version' = '1'
    and jsonb_typeof(graph -> 'nodes') = 'array'
    and jsonb_array_length(graph -> 'nodes') <= 40
    and graph -> 'trigger' ->> 'type' = trigger_type
  ),
  max_runs_per_contact_per_day integer not null default 1 check (max_runs_per_contact_per_day between 1 and 50),
  hook_secret_hash text check (hook_secret_hash is null or hook_secret_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);
create index automations_org_idx on public.automations (organization_id, created_at);
create index automations_trigger_idx on public.automations (organization_id, trigger_type) where enabled;
create trigger automations_updated_at before update on public.automations for each row execute function public.set_updated_at();
create trigger automations_org_immutable before update on public.automations for each row execute function public.prevent_org_change();
alter table public.automations enable row level security;
create policy automations_select on public.automations for select to authenticated using (public.is_org_member(organization_id));
create policy automations_insert on public.automations for insert to authenticated with check (public.can_write_org(organization_id));
create policy automations_update on public.automations for update to authenticated
  using (public.can_write_org(organization_id)) with check (public.can_write_org(organization_id));
create policy automations_delete on public.automations for delete to authenticated using (public.can_write_org(organization_id));
revoke all on public.automations from anon, authenticated;
-- hook_secret_hash is left out of every grant; only the service role reads or sets it.
grant select (id, organization_id, name, enabled, trigger_type, graph, max_runs_per_contact_per_day, created_by, created_at, updated_at) on public.automations to authenticated;
grant insert (organization_id, name, enabled, trigger_type, graph, max_runs_per_contact_per_day) on public.automations to authenticated;
grant update (name, enabled, trigger_type, graph, max_runs_per_contact_per_day) on public.automations to authenticated;
grant delete on public.automations to authenticated;
grant all on public.automations to service_role;

-- Events written by the triggers below and by the inbound webhook route. Service role only.
create table public.automation_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  type text not null check (type in (
    'contact_created', 'label_added', 'form_submitted', 'reply_received', 'reply_classified', 'email_opened', 'link_clicked', 'campaign_completed', 'inbound_webhook'
  )),
  contact_id uuid,
  automation_id uuid,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  foreign key (contact_id, organization_id) references public.contacts (id, organization_id) on delete cascade
);
create index automation_events_due_idx on public.automation_events (created_at) where processed_at is null;
alter table public.automation_events enable row level security;
revoke all on public.automation_events from anon, authenticated;
grant all on public.automation_events to service_role;

-- Runs. pending runs are claimed with a lease; the log keeps the last steps as jsonb.
create table public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  automation_id uuid not null,
  contact_id uuid not null,
  event_id uuid references public.automation_events (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed', 'skipped')),
  current_node text,
  next_run_at timestamptz not null default now(),
  lease_until timestamptz,
  attempts integer not null default 0,
  error text check (error is null or char_length(error) <= 300),
  log jsonb not null default '[]'::jsonb check (jsonb_typeof(log) = 'array' and jsonb_array_length(log) <= 80),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (automation_id, organization_id) references public.automations (id, organization_id) on delete cascade,
  foreign key (contact_id, organization_id) references public.contacts (id, organization_id) on delete cascade
);
create index automation_runs_due_idx on public.automation_runs (next_run_at) where status in ('pending', 'running');
create index automation_runs_automation_idx on public.automation_runs (automation_id, created_at desc);
create index automation_runs_guard_idx on public.automation_runs (automation_id, contact_id, created_at);
create index automation_runs_org_day_idx on public.automation_runs (organization_id, created_at);
alter table public.automation_runs enable row level security;
create policy automation_runs_select on public.automation_runs for select to authenticated using (public.is_org_member(organization_id));
revoke all on public.automation_runs from anon, authenticated;
grant select on public.automation_runs to authenticated;
grant all on public.automation_runs to service_role;

-- In-app notices from the "notify members" action.
create table public.automation_notices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  automation_id uuid not null,
  contact_id uuid,
  message text not null check (char_length(message) between 1 and 500),
  created_at timestamptz not null default now(),
  foreign key (automation_id, organization_id) references public.automations (id, organization_id) on delete cascade
);
create index automation_notices_org_idx on public.automation_notices (organization_id, created_at desc);
alter table public.automation_notices enable row level security;
create policy automation_notices_select on public.automation_notices for select to authenticated using (public.is_org_member(organization_id));
revoke all on public.automation_notices from anon, authenticated;
grant select on public.automation_notices to authenticated;
grant all on public.automation_notices to service_role;

-- Outgoing webhooks gain one more event the automation action can send.
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.webhook_endpoints'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%events%' loop
    execute format('alter table public.webhook_endpoints drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.webhook_endpoints add constraint webhook_endpoints_events_check check (
  cardinality(events) between 1 and 6
  and events <@ array['contact.created', 'reply.received', 'email.bounced', 'campaign.completed', 'unsubscribe', 'automation.fired']::text[]
);

-- Writes one event when the workspace has an enabled automation listening for it. A failure is swallowed by the callers.
create function public.automation_emit(p_org uuid, p_type text, p_contact uuid, p_payload jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.automation_events (organization_id, type, contact_id, payload)
  select p_org, p_type, p_contact, p_payload
  where exists (
    select 1 from public.automations a
    where a.organization_id = p_org and a.enabled
      and a.trigger_type = case when p_type = 'reply_classified' then 'reply_received' else p_type end
  );
$$;
revoke all on function public.automation_emit(uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.automation_emit(uuid, text, uuid, jsonb) to service_role;

create function public.automation_on_contact() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.automation_emit(new.organization_id, 'contact_created', new.id, '{}'::jsonb);
  return new;
exception when others then return new;
end $$;
create function public.automation_on_label() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.automation_emit(new.organization_id, 'label_added', new.contact_id, jsonb_build_object('label_id', new.label_id));
  return new;
exception when others then return new;
end $$;
create function public.automation_on_form() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.automation_emit(new.organization_id, 'form_submitted', new.contact_id, jsonb_build_object('form_id', new.form_id));
  return new;
exception when others then return new;
end $$;
create function public.automation_on_reply() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_contact uuid; v_campaign uuid;
begin
  if new.kind = 'reply' then
    select t.contact_id, t.campaign_id into v_contact, v_campaign from public.threads t where t.id = new.thread_id and t.organization_id = new.organization_id;
    if v_contact is not null then
      perform public.automation_emit(new.organization_id, 'reply_received', v_contact, jsonb_build_object('thread_id', new.thread_id, 'campaign_id', v_campaign));
    end if;
  end if;
  return new;
exception when others then return new;
end $$;
create function public.automation_on_intent() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.intent is not null and new.intent is distinct from old.intent and new.contact_id is not null then
    perform public.automation_emit(new.organization_id, 'reply_classified', new.contact_id,
      jsonb_build_object('thread_id', new.id, 'campaign_id', new.campaign_id, 'intent', new.intent));
  end if;
  return new;
exception when others then return new;
end $$;
create function public.automation_on_tracking() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.counted and new.contact_id is not null then
    perform public.automation_emit(new.organization_id, case when new.type = 'open' then 'email_opened' else 'link_clicked' end, new.contact_id,
      jsonb_build_object('campaign_id', new.campaign_id));
  end if;
  return new;
exception when others then return new;
end $$;
create function public.automation_on_campaign() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    for r in select contact_id from public.campaign_contacts where campaign_id = new.id and organization_id = new.organization_id limit 500 loop
      perform public.automation_emit(new.organization_id, 'campaign_completed', r.contact_id, jsonb_build_object('campaign_id', new.id));
    end loop;
  end if;
  return new;
exception when others then return new;
end $$;
revoke all on function public.automation_on_contact(), public.automation_on_label(), public.automation_on_form(), public.automation_on_reply(),
  public.automation_on_intent(), public.automation_on_tracking(), public.automation_on_campaign() from public, anon, authenticated;

create trigger automation_contact after insert on public.contacts for each row execute function public.automation_on_contact();
create trigger automation_label after insert on public.contact_labels for each row execute function public.automation_on_label();
create trigger automation_form after insert on public.form_submissions for each row execute function public.automation_on_form();
create trigger automation_reply after insert on public.thread_messages for each row execute function public.automation_on_reply();
create trigger automation_intent after update of intent on public.threads for each row execute function public.automation_on_intent();
create trigger automation_tracking after insert on public.tracking_events for each row execute function public.automation_on_tracking();
create trigger automation_campaign after update of status on public.campaigns for each row execute function public.automation_on_campaign();

-- Workspace-wide cap on runs started per UTC day.
create function public.automation_daily_cap() returns integer language sql immutable as $$ select 2000 $$;
revoke all on function public.automation_daily_cap() from public, anon, authenticated;
grant execute on function public.automation_daily_cap() to service_role;

-- Turns due events into runs. Each trigger filter (label, form, campaign, intent) must be unset or equal to the event.
-- The loop guard and the daily cap record a skipped run instead of starting one.
create function public.automation_dispatch(p_limit integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  e record; a record; v_made integer := 0; v_status text; v_err text; v_start text;
begin
  for e in
    select * from public.automation_events where processed_at is null order by created_at limit greatest(least(p_limit, 500), 1) for update skip locked
  loop
    for a in
      select x.* from public.automations x
      where x.organization_id = e.organization_id and x.enabled
        and (e.automation_id is null or x.id = e.automation_id)
        and x.trigger_type = case when e.type = 'reply_classified' then 'reply_received' else e.type end
        and (x.graph -> 'trigger' ->> 'label_id' is null or x.graph -> 'trigger' ->> 'label_id' = e.payload ->> 'label_id')
        and (x.graph -> 'trigger' ->> 'form_id' is null or x.graph -> 'trigger' ->> 'form_id' = e.payload ->> 'form_id')
        and (x.graph -> 'trigger' ->> 'campaign_id' is null or x.graph -> 'trigger' ->> 'campaign_id' = e.payload ->> 'campaign_id')
        and ((x.graph -> 'trigger' ->> 'intent' is null and e.type <> 'reply_classified')
          or (x.graph -> 'trigger' ->> 'intent' is not null and e.type = 'reply_classified' and x.graph -> 'trigger' ->> 'intent' = e.payload ->> 'intent'))
    loop
      continue when e.contact_id is null;
      v_status := 'pending'; v_err := null; v_start := a.graph ->> 'start';
      if v_start is null then
        v_status := 'skipped'; v_err := 'no steps';
      elsif (select count(*) from public.automation_runs r where r.automation_id = a.id and r.contact_id = e.contact_id and r.created_at > now() - interval '24 hours')
            >= a.max_runs_per_contact_per_day then
        v_status := 'skipped'; v_err := 'loop guard';
      elsif (select count(*) from public.automation_runs r where r.organization_id = a.organization_id and r.status <> 'skipped' and r.created_at >= date_trunc('day', now()))
            >= public.automation_daily_cap() then
        v_status := 'skipped'; v_err := 'daily cap';
      end if;
      insert into public.automation_runs (organization_id, automation_id, contact_id, event_id, status, current_node, error, finished_at)
      values (a.organization_id, a.id, e.contact_id, e.id, v_status, case when v_status = 'pending' then v_start end, v_err,
              case when v_status = 'skipped' then now() end);
      v_made := v_made + 1;
    end loop;
    update public.automation_events set processed_at = now() where id = e.id;
  end loop;
  delete from public.automation_events where processed_at < now() - interval '2 days';
  delete from public.automation_runs where status in ('done', 'failed', 'skipped') and created_at < now() - interval '60 days';
  delete from public.automation_notices where created_at < now() - interval '60 days';
  return v_made;
end $$;
revoke all on function public.automation_dispatch(integer) from public, anon, authenticated;
grant execute on function public.automation_dispatch(integer) to service_role;

-- Leases due runs for five minutes so concurrent ticks never take the same run. A run of an automation that is off is skipped.
-- A run that was leased five times without finishing is failed.
create function public.automation_claim_runs(p_limit integer)
returns table (id uuid, organization_id uuid, automation_id uuid, contact_id uuid, current_node text, attempts integer, log jsonb, graph jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  update public.automation_runs r set status = 'skipped', error = 'automation off', finished_at = now(), lease_until = null
  where r.status in ('pending', 'running') and r.next_run_at <= now()
    and not exists (select 1 from public.automations a where a.id = r.automation_id and a.enabled);
  update public.automation_runs r set status = 'failed', error = 'lease expired too often', finished_at = now(), lease_until = null
  where r.status = 'running' and r.lease_until < now() and r.attempts >= 5;
  return query
  with due as (
    select r.id from public.automation_runs r
    where r.next_run_at <= now() and (r.status = 'pending' or (r.status = 'running' and r.lease_until < now()))
    order by r.next_run_at limit greatest(least(p_limit, 100), 1) for update skip locked
  ), claimed as (
    update public.automation_runs r set status = 'running', lease_until = now() + interval '5 minutes', attempts = r.attempts + 1
    from due where r.id = due.id
    returning r.id, r.organization_id, r.automation_id, r.contact_id, r.current_node, r.attempts, r.log
  )
  select c.id, c.organization_id, c.automation_id, c.contact_id, c.current_node, c.attempts, c.log, a.graph
  from claimed c join public.automations a on a.id = c.automation_id and a.organization_id = c.organization_id;
end $$;
revoke all on function public.automation_claim_runs(integer) from public, anon, authenticated;
grant execute on function public.automation_claim_runs(integer) to service_role;
