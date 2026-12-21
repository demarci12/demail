-- Slack notifications: one incoming webhook per workspace, a queue of posts raised by triggers, and lease functions for the cron lane.

create table public.slack_connections (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  -- Sealed by the app; readable by the service role only.
  url_sealed text not null,
  events text[] not null check (events <@ array['reply', 'interested', 'meeting', 'mailbox', 'campaign', 'deal', 'form']::text[]),
  -- Posts are written in the language of the person who connected Slack.
  locale text not null default 'en' check (locale in ('en', 'hu')),
  status text not null default 'active' check (status in ('active', 'revoked')),
  last_error text check (char_length(last_error) <= 100),
  last_posted_at timestamptz,
  paused_until timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger slack_connections_org_lock before update on public.slack_connections for each row execute function public.prevent_org_change();
create trigger slack_connections_updated_at before update on public.slack_connections for each row execute function public.set_updated_at();

-- Removing the connection removes its queue. A row is 'sending' from just before the request until its answer is recorded.
create table public.slack_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.slack_connections (organization_id) on delete cascade,
  event text not null check (event in ('reply', 'interested', 'meeting', 'mailbox', 'campaign', 'deal', 'form')),
  dedupe_key text not null check (char_length(dedupe_key) <= 400),
  params jsonb not null default '{}' check (jsonb_typeof(params) = 'object'),
  link text not null check (link ~ '^/app(/|$)'),
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  started_at timestamptz,
  last_error text check (char_length(last_error) <= 100),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (organization_id, dedupe_key)
);
create index slack_deliveries_due_idx on public.slack_deliveries (organization_id, next_attempt_at) where status = 'pending';
create index slack_deliveries_sending_idx on public.slack_deliveries (started_at) where status = 'sending';
create index slack_deliveries_created_idx on public.slack_deliveries (created_at);

alter table public.slack_connections enable row level security;
alter table public.slack_deliveries enable row level security;
create policy slack_connections_select on public.slack_connections for select to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
create policy slack_deliveries_select on public.slack_deliveries for select to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.member_role[]));
revoke all on public.slack_connections, public.slack_deliveries from anon, authenticated;
grant select (organization_id, events, locale, status, last_error, last_posted_at, paused_until, created_by, created_at, updated_at) on public.slack_connections to authenticated;
grant select (id, organization_id, event, status, attempts, last_error, created_at, sent_at) on public.slack_deliveries to authenticated;
grant all on public.slack_connections, public.slack_deliveries to service_role;

-- Queues one post when the workspace listens for the event. The same key is never queued twice.
create function public.enqueue_slack(p_org uuid, p_event text, p_key text, p_params jsonb, p_link text) returns void
language sql security definer set search_path = ''
as $$
  insert into public.slack_deliveries (organization_id, event, dedupe_key, params, link)
  select c.organization_id, p_event, p_key, p_params, p_link
  from public.slack_connections c
  where c.organization_id = p_org and c.status = 'active' and p_event = any (c.events)
  on conflict (organization_id, dedupe_key) do nothing;
$$;
revoke all on function public.enqueue_slack(uuid, text, text, jsonb, text) from public, anon, authenticated;

-- A Slack post must never fail the write that raised it. States that can repeat are announced at most once an hour.
create function public.slack_on_event() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_hour text := to_char(now() at time zone 'utc', 'YYYYMMDDHH24');
  v_name text;
  v_subject text;
begin
  begin
    if tg_table_name = 'thread_messages' then
      if new.direction = 'in' and new.kind = 'reply' then
        perform public.enqueue_slack(new.organization_id, 'reply', 'reply:' || new.id,
          jsonb_build_object('name', left(coalesce(nullif(btrim(new.from_name), ''), new.from_email, ''), 120), 'subject', left(coalesce(new.subject, ''), 160)),
          '/app/unibox/' || new.thread_id);
      end if;
    elsif tg_table_name = 'reply_intents' then
      if new.status = 'done' and new.intent in ('interested', 'meeting') then
        -- A plain reply post still waiting becomes the interested one, so one email is not announced twice in a row.
        update public.slack_deliveries d set event = 'interested'
        from public.slack_connections c
        where c.organization_id = new.organization_id and 'interested' = any (c.events)
          and d.organization_id = c.organization_id and d.dedupe_key = 'reply:' || new.thread_message_id and d.status = 'pending' and d.event = 'reply';
        if not found and not exists (
          select 1 from public.slack_deliveries d
          where d.organization_id = new.organization_id and d.dedupe_key = 'reply:' || new.thread_message_id and d.event = 'interested'
        ) then
          select left(coalesce(nullif(btrim(m.from_name), ''), m.from_email, ''), 120), left(coalesce(m.subject, ''), 160) into v_name, v_subject
          from public.thread_messages m where m.id = new.thread_message_id and m.organization_id = new.organization_id;
          perform public.enqueue_slack(new.organization_id, 'interested', 'interested:' || new.thread_message_id,
            jsonb_build_object('name', coalesce(v_name, ''), 'subject', coalesce(v_subject, '')), '/app/unibox/' || new.thread_id);
        end if;
      end if;
    elsif tg_table_name = 'meetings' then
      if new.status = 'booked' and new.starts_at > now() then
        perform public.enqueue_slack(new.organization_id, 'meeting', 'meeting:' || new.id,
          jsonb_build_object('title', left(new.title, 160), 'name', left(coalesce(nullif(btrim(new.invitee_name), ''), new.invitee_email, ''), 120),
            'starts_at', extract(epoch from new.starts_at)::bigint), '/app/deals/meetings/' || new.id);
      end if;
    elsif tg_table_name = 'mailboxes' then
      if new.status in ('disconnected', 'paused') and old.status is distinct from new.status then
        perform public.enqueue_slack(new.organization_id, 'mailbox', 'mailbox:' || new.status || ':' || new.id || ':' || v_hour,
          jsonb_build_object('kind', new.status, 'email', new.email), '/app/mailboxes');
      end if;
    elsif tg_table_name = 'mailbox_health_events' then
      if new.to_band = 'paused' then
        select m.email into v_name from public.mailboxes m where m.id = new.mailbox_id and m.organization_id = new.organization_id;
        perform public.enqueue_slack(new.organization_id, 'mailbox', 'health:' || new.id,
          jsonb_build_object('kind', 'health', 'email', coalesce(v_name, '')), '/app/deliverability');
      end if;
    elsif tg_table_name = 'dnsbl_pauses' then
      if new.active then
        if tg_op = 'UPDATE' then
          if old.active then return null; end if;
        end if;
        perform public.enqueue_slack(new.organization_id, 'mailbox', 'blocklist:' || new.domain || ':' || v_hour,
          jsonb_build_object('kind', 'blocklist', 'domain', new.domain), '/app/deliverability');
      end if;
    elsif tg_table_name = 'campaigns' then
      if new.status = 'completed' and old.status is distinct from 'completed' then
        perform public.enqueue_slack(new.organization_id, 'campaign', 'campaign:' || new.id || ':' || v_hour,
          jsonb_build_object('name', left(new.name, 120)), '/app/campaigns/' || new.id);
      end if;
    elsif tg_table_name = 'deals' then
      if new.status = 'won' and old.status is distinct from 'won' then
        perform public.enqueue_slack(new.organization_id, 'deal', 'deal:' || new.id || ':' || v_hour,
          jsonb_build_object('name', left(new.name, 160), 'value', new.value, 'currency', new.currency), '/app/deals/' || new.id);
      end if;
    elsif tg_table_name = 'form_submissions' then
      select left(f.name, 120) into v_name from public.forms f where f.id = new.form_id and f.organization_id = new.organization_id;
      select c.email into v_subject from public.contacts c where c.id = new.contact_id and c.organization_id = new.organization_id;
      perform public.enqueue_slack(new.organization_id, 'form', 'form:' || new.id,
        jsonb_build_object('form', coalesce(v_name, ''), 'email', coalesce(v_subject, '')), '/app/forms/' || new.form_id);
    end if;
  exception when others then
    raise warning 'slack post skipped on %: %', tg_table_name, sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function public.slack_on_event() from public, anon, authenticated;

create trigger slack_reply after insert on public.thread_messages for each row execute function public.slack_on_event();
create trigger slack_interested after insert or update of status, intent on public.reply_intents for each row execute function public.slack_on_event();
create trigger slack_meeting after insert on public.meetings for each row execute function public.slack_on_event();
create trigger slack_mailbox after update of status on public.mailboxes for each row execute function public.slack_on_event();
create trigger slack_health after insert on public.mailbox_health_events for each row execute function public.slack_on_event();
create trigger slack_blocklist after insert or update of active on public.dnsbl_pauses for each row execute function public.slack_on_event();
create trigger slack_campaign after update of status on public.campaigns for each row execute function public.slack_on_event();
create trigger slack_deal after update of status on public.deals for each row execute function public.slack_on_event();
create trigger slack_form after insert on public.form_submissions for each row execute function public.slack_on_event();

-- Leases workspaces with posts due. One run per workspace, because Slack accepts about one message a second per webhook.
create function public.claim_slack_connections(p_limit integer, p_lease_seconds integer)
returns table (organization_id uuid, lease_token uuid, url_sealed text, locale text)
language plpgsql set search_path = ''
as $$
#variable_conflict use_column
begin
  -- A run that died after posting left no answer. Slack may have shown the message, so it is not sent again.
  update public.slack_deliveries d set status = 'failed', last_error = 'unknown' where d.status = 'sending' and d.started_at < now() - interval '5 minutes';
  update public.slack_deliveries d set status = 'failed', last_error = coalesce(d.last_error, 'expired') where d.status = 'pending' and d.created_at < now() - interval '24 hours';
  delete from public.slack_deliveries d where d.status in ('sent', 'failed') and d.created_at < now() - interval '14 days';

  return query
  with due as (
    select c.organization_id as org from public.slack_connections c
    where c.status = 'active' and (c.lease_until is null or c.lease_until < now()) and (c.paused_until is null or c.paused_until <= now())
      and exists (select 1 from public.slack_deliveries d
        where d.organization_id = c.organization_id and d.status = 'pending' and d.next_attempt_at <= now() and d.event = any (c.events))
    order by c.lease_until nulls first
    limit greatest(least(p_limit, 100), 1)
    for update of c skip locked
  )
  update public.slack_connections c set lease_token = gen_random_uuid(), lease_until = now() + make_interval(secs => p_lease_seconds)
  from due where c.organization_id = due.org
  returning c.organization_id, c.lease_token, c.url_sealed, c.locale;
end;
$$;

-- Marks the oldest due post as sending before the request leaves, while the lease still holds.
create function public.next_slack_delivery(p_org uuid, p_token uuid)
returns table (id uuid, event text, params jsonb, link text, attempts integer)
language plpgsql set search_path = ''
as $$
#variable_conflict use_column
declare
  c public.slack_connections;
begin
  select * into c from public.slack_connections s
  where s.organization_id = p_org and s.lease_token = p_token and s.lease_until > now() and s.status = 'active' for update;
  if not found then return; end if;
  return query
  update public.slack_deliveries d set status = 'sending', attempts = d.attempts + 1, lease_token = p_token, started_at = now()
  where d.id = (
    select q.id from public.slack_deliveries q
    where q.organization_id = p_org and q.status = 'pending' and q.next_attempt_at <= now() and q.event = any (c.events)
    order by q.created_at limit 1 for update skip locked
  )
  returning d.id, d.event, d.params, d.link, d.attempts;
end;
$$;

-- Records the answer. p_wait delays this post, p_pause delays the whole webhook; 'revoked' stops the connection and clears what was waiting.
create function public.finish_slack_delivery(p_id uuid, p_token uuid, p_outcome text, p_error text, p_wait integer, p_pause integer) returns void
language plpgsql set search_path = ''
as $$
declare
  v_org uuid;
begin
  if p_outcome not in ('sent', 'retry', 'failed', 'revoked') then
    raise exception 'unknown outcome' using errcode = '22023';
  end if;
  -- The connection is always locked before its posts, as next_slack_delivery does.
  select d.organization_id into v_org from public.slack_deliveries d where d.id = p_id;
  perform 1 from public.slack_connections c where c.organization_id = v_org for update;
  update public.slack_deliveries d set
    status = case p_outcome when 'sent' then 'sent' when 'retry' then 'pending' else 'failed' end,
    sent_at = case when p_outcome = 'sent' then now() end,
    last_error = p_error,
    next_attempt_at = case when p_outcome = 'retry' then now() + make_interval(secs => coalesce(p_wait, 60)) else d.next_attempt_at end,
    lease_token = null
  where d.id = p_id and d.status = 'sending' and d.lease_token = p_token;
  if not found then return; end if;

  -- A connection replaced or released meanwhile has another token and is left alone.
  update public.slack_connections c set
    status = case when p_outcome = 'revoked' then 'revoked' else c.status end,
    last_error = p_error,
    last_posted_at = case when p_outcome = 'sent' then now() else c.last_posted_at end,
    paused_until = case when p_pause > 0 then now() + make_interval(secs => p_pause) end
  where c.organization_id = v_org and c.lease_token = p_token;
  if found and p_outcome = 'revoked' then
    update public.slack_deliveries d set status = 'failed', last_error = 'revoked' where d.organization_id = v_org and d.status = 'pending';
  end if;
end;
$$;

revoke all on function public.claim_slack_connections(integer, integer) from public, anon, authenticated;
revoke all on function public.next_slack_delivery(uuid, uuid) from public, anon, authenticated;
revoke all on function public.finish_slack_delivery(uuid, uuid, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_slack_connections(integer, integer) to service_role;
grant execute on function public.next_slack_delivery(uuid, uuid) to service_role;
grant execute on function public.finish_slack_delivery(uuid, uuid, text, text, integer, integer) to service_role;
