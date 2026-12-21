-- SMTP mailboxes with an IMAP server join warmup, and every mailbox has a warmup language.
alter table public.mailboxes
  drop constraint mailboxes_warmup_provider_check,
  add constraint mailboxes_warmup_provider_check check (not warmup_enabled or provider in ('google', 'microsoft', 'smtp')),
  add column warmup_language text not null default 'en',
  add constraint mailboxes_warmup_language_check check (warmup_language in ('en', 'hu'));

create or replace function public.plan_warmup_jobs(p_now timestamptz default now()) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  local_now timestamp;
  today date;
  ref timestamptz;
  days integer;
  target integer;
  n_start integer;
  lo timestamp;
  hi timestamp;
  t timestamp;
  added integer;
  placement record;
  total integer := 0;
begin
  update public.warmup_jobs set status = 'skipped', error = 'Plan day passed'
  where kind = 'start' and status = 'pending' and plan_day is not null and plan_day < (p_now at time zone 'UTC')::date - 1;
  for r in
    select m.id, m.organization_id, m.timezone, m.warmup_started_at, m.warmup_start, m.warmup_end,
      coalesce(h.band, 'healthy') as band, h.band_changed_at
    from public.mailboxes m
    left join public.mailbox_health h on h.mailbox_id = m.id
    where m.warmup_enabled and m.status = 'active'
      and (m.provider in ('google', 'microsoft') or (m.provider = 'smtp' and exists (select 1 from public.mailbox_servers v where v.mailbox_id = m.id and v.organization_id = m.organization_id and v.imap_host is not null)))
      and (
        select count(*) from public.mailboxes x
        where x.organization_id = m.organization_id and x.warmup_enabled and x.status = 'active'
          and (x.provider in ('google', 'microsoft') or (x.provider = 'smtp' and exists (select 1 from public.mailbox_servers v where v.mailbox_id = x.id and v.organization_id = x.organization_id and v.imap_host is not null)))
      ) >= 2
  loop
    begin
      local_now := p_now at time zone r.timezone;
      today := local_now::date;
      update public.warmup_jobs set status = 'skipped', error = 'Plan day passed'
      where mailbox_id = r.id and kind = 'start' and status = 'pending' and plan_day < today;
      continue when r.band = 'paused' or extract(dow from local_now) in (0, 6);
      ref := case when r.band = 'throttled' then least(p_now, coalesce(r.band_changed_at, p_now)) else p_now end;
      select * into placement from public.warmup_placement_signals(r.organization_id, p_now, array[r.id]);
      ref := ref - coalesce(placement.frozen_ms, 0) * interval '1 millisecond';
      days := greatest(0, (ref at time zone r.timezone)::date - (coalesce(r.warmup_started_at, p_now) at time zone r.timezone)::date);
      target := least(40, 10 + days);
      if exists (select 1 from public.warmup_campaign_mailboxes(r.organization_id, array[r.id])) then
        target := least(5, target);
      end if;
      if r.band = 'throttled' then
        target := greatest(1, target / 2);
      elsif r.band = 'healthy' and placement.latest_at >= p_now - interval '48 hours' then
        target := greatest(1, round(target * 0.75)::integer);
      end if;
      n_start := round(target * 0.6)::integer;
      lo := greatest(local_now + interval '1 minute', today + r.warmup_start);
      hi := today + r.warmup_end;
      continue when lo >= hi;
      for slot_no in 1..n_start loop
        t := null;
        for tries in 1..20 loop
          t := lo + random() * (hi - lo);
          exit when not (t::time >= time '12:00' and t::time < time '13:00');
          t := null;
        end loop;
        continue when t is null;
        insert into public.warmup_jobs (organization_id, mailbox_id, kind, plan_day, slot, run_at)
        values (r.organization_id, r.id, 'start', today, slot_no, t at time zone r.timezone)
        on conflict do nothing;
        get diagnostics added = row_count;
        total := total + added;
      end loop;
    exception when others then
      continue;
    end;
  end loop;
  return total;
end;
$$;
revoke all on function public.plan_warmup_jobs(timestamptz) from public, anon, authenticated;
grant execute on function public.plan_warmup_jobs(timestamptz) to service_role;

-- A small server's own spam filter never holds back a Google or Microsoft sender, here and in the two functions below.
create or replace function public.warmup_placement_signals(p_org uuid, p_now timestamptz, p_mailbox_ids uuid[])
returns table (mailbox_id uuid, frozen_ms bigint, latest_at timestamptz)
language sql stable security invoker
set search_path = ''
as $$
  select m.id,
    coalesce((select sum(extract(epoch from (upper(span) - lower(span))) * 1000)
      from unnest(placements.frozen) as holds(span)), 0)::bigint,
    placements.latest_at
  from public.mailboxes m
  left join public.mailbox_health h on h.mailbox_id = m.id and h.organization_id = m.organization_id
  cross join lateral (
    select case when h.band = 'throttled' then least(p_now, coalesce(h.band_changed_at, p_now)) else p_now end as ref
  ) ramp
  cross join lateral (
    select max(w.placement_checked_at) as latest_at,
      range_agg(tstzrange(w.placement_checked_at, least(w.placement_checked_at + interval '72 hours', ramp.ref), '[)'))
        filter (where w.placement_checked_at < ramp.ref) as frozen
    from public.warmup_messages w
    where w.organization_id = m.organization_id and w.sender_mailbox_id = m.id
      and w.placement = 'spam'
      and (m.provider = 'smtp' or exists (select 1 from public.mailboxes rcpt where rcpt.id = w.recipient_mailbox_id and rcpt.organization_id = w.organization_id and rcpt.provider in ('google', 'microsoft')))
      and w.placement_checked_at >= greatest(coalesce(m.warmup_started_at, p_now), p_now - interval '1440 hours')
      and w.placement_checked_at <= p_now
  ) placements
  where m.organization_id = p_org and m.id = any(p_mailbox_ids)
    and m.warmup_enabled and m.provider in ('google', 'microsoft', 'smtp');
$$;
revoke all on function public.warmup_placement_signals(uuid, timestamptz, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.warmup_placement_signals(uuid, timestamptz, uuid[]) to authenticated, service_role;

create or replace function public.cold_ramp_feedback(p_org uuid, p_mailbox_ids uuid[], p_now timestamptz)
returns table (mailbox_id uuid, clean_days integer, confirmed_replies integer)
language sql stable security invoker set search_path = ''
as $$
  select m.id,
    greatest(0, floor((extract(epoch from p_now - first_send.at) - coalesce(holds.seconds, 0)) / 86400))::integer,
    case when feedback.complaints > 0 then 0 else replies.total end::integer
  from public.mailboxes m
  cross join lateral (
    select min(msg.sent_at) as at from public.messages msg
    where msg.organization_id = m.organization_id and msg.mailbox_id = m.id
      and msg.campaign_id is not null and msg.status = 'sent' and msg.sent_at <= p_now
  ) first_send
  cross join lateral (
    select max(d.occurred_at) filter (where d.type = 'bounce') as bounce,
      max(d.occurred_at) filter (where d.type = 'complaint') as complaint,
      count(*) filter (where d.type = 'complaint') as complaints
    from public.delivery_events d
    where d.organization_id = m.organization_id and d.mailbox_id = m.id
      and d.campaign_id is not null and d.occurred_at between p_now - interval '168 hours' and p_now
  ) feedback
  cross join lateral (
    select sum(extract(epoch from upper(span) - lower(span))) as seconds
    from unnest((
      select range_agg(tstzrange(signal.at, least(signal.at + interval '72 hours', p_now), '[)'))
      from (
        select w.placement_checked_at as at from public.warmup_messages w
        where w.organization_id = m.organization_id and w.sender_mailbox_id = m.id and w.placement = 'spam'
          and (m.provider not in ('google', 'microsoft') or exists (select 1 from public.mailboxes rcpt where rcpt.id = w.recipient_mailbox_id and rcpt.organization_id = w.organization_id and rcpt.provider in ('google', 'microsoft')))
          and w.placement_checked_at >= p_now - interval '1440 hours'
        union all values (feedback.bounce), (feedback.complaint)
      ) signal
      where signal.at >= first_send.at and signal.at < p_now
    )) held(span)
  ) holds
  cross join lateral (
    select count(distinct th.contact_id) as total
    from public.threads th
    join public.thread_messages tm on tm.thread_id = th.id and tm.organization_id = th.organization_id
    where th.organization_id = m.organization_id and th.mailbox_id = m.id
      and tm.direction = 'in' and tm.kind = 'reply'
      and tm.sent_at between p_now - interval '168 hours' and p_now
      and exists (
        select 1 from public.messages msg
        where msg.organization_id = th.organization_id and msg.mailbox_id = th.mailbox_id
          and msg.campaign_id = th.campaign_id and msg.contact_id = th.contact_id and msg.status = 'sent'
          and msg.sent_at between p_now - interval '168 hours' and tm.sent_at
      )
      and not exists (
        select 1 from public.delivery_events d
        where d.organization_id = th.organization_id and d.mailbox_id = th.mailbox_id
          and d.campaign_id = th.campaign_id and d.contact_id = th.contact_id
          and d.occurred_at between p_now - interval '168 hours' and p_now
      )
  ) replies
  where m.organization_id = p_org and m.id = any(p_mailbox_ids) and m.warmup_enabled and m.warmup_started_at is not null;
$$;
revoke all on function public.cold_ramp_feedback(uuid, uuid[], timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.cold_ramp_feedback(uuid, uuid[], timestamptz) to authenticated, service_role;

create or replace function public.refresh_mailbox_health() returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  ranks constant text[] := array['healthy', 'watch', 'throttled', 'paused'];
  cur_rank integer;
  target integer;
  new_rank integer;
  cur_band text;
  cur_changed timestamptz;
  had_row boolean;
  sent integer;
  bounces integer;
  complaints integer;
  denom numeric;
  b_rate numeric;
  c_rate numeric;
  dom_issue text;
  checked integer;
  spam integer;
  spam_ratio numeric;
  spam_issue text;
  trigger_reason text;
  new_reason text;
  n integer := 0;
begin
  -- Domains behind the mailboxes get a row so they can be checked and shown.
  insert into public.sending_domains (organization_id, domain, provider_hint)
  select distinct on (m.organization_id, lower(split_part(m.email, '@', 2)))
    m.organization_id, lower(split_part(m.email, '@', 2)),
    case m.provider when 'google' then 'google' when 'microsoft' then 'microsoft' when 'resend' then 'resend' else 'other' end
  from public.mailboxes m
  where lower(split_part(m.email, '@', 2)) ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
    and char_length(split_part(m.email, '@', 2)) <= 253
  order by m.organization_id, lower(split_part(m.email, '@', 2)), m.created_at
  on conflict do nothing;
  for r in
    select m.id, m.organization_id, m.email, m.provider
    from public.mailboxes m
    where exists (select 1 from public.mailbox_health h where h.mailbox_id = m.id)
      or exists (select 1 from public.messages x where x.mailbox_id = m.id and x.status = 'sent' and x.sent_at >= now() - interval '7 days')
      or exists (select 1 from public.delivery_events d where d.mailbox_id = m.id and d.occurred_at >= now() - interval '7 days')
      or exists (select 1 from public.warmup_messages w where w.sender_mailbox_id = m.id and w.sent_at >= now() - interval '7 days')
  loop
    select count(*) into sent from public.messages x
      where x.mailbox_id = r.id and x.organization_id = r.organization_id and x.status = 'sent' and x.sent_at >= now() - interval '7 days';
    select count(*) filter (where d.type = 'bounce'), count(*) filter (where d.type = 'complaint') into bounces, complaints
      from public.delivery_events d
      where d.mailbox_id = r.id and d.organization_id = r.organization_id and d.occurred_at >= now() - interval '7 days';
    select count(*) filter (where w.placement in ('inbox', 'spam', 'other')), count(*) filter (where w.placement = 'spam') into checked, spam
      from public.warmup_messages w
      where w.sender_mailbox_id = r.id and w.organization_id = r.organization_id and w.sent_at >= now() - interval '7 days'
        and (r.provider not in ('google', 'microsoft') or exists (select 1 from public.mailboxes rcpt where rcpt.id = w.recipient_mailbox_id and rcpt.organization_id = w.organization_id and rcpt.provider in ('google', 'microsoft')));
    spam_ratio := case when checked >= 10 then round(spam::numeric / checked, 4) end;
    spam_issue := case when spam_ratio >= 0.3 then format('%s%% of checked warmup mail landed in spam over 7 days', round(spam_ratio * 100, 0)) end;
    denom := greatest(sent, 20);
    b_rate := round(bounces / denom, 4);
    c_rate := round(complaints / denom, 4);
    select case
        when s.spf_status in ('missing', 'fail') then 'SPF is ' || s.spf_status || ' for ' || s.domain
        when s.dmarc_status in ('missing', 'fail') then 'DMARC is ' || s.dmarc_status || ' for ' || s.domain
      end into dom_issue
      from public.sending_domains s
      where s.organization_id = r.organization_id and lower(s.domain) = lower(split_part(r.email, '@', 2));
    target := 0;
    trigger_reason := null;
    if b_rate >= 0.08 or c_rate >= 0.005 then
      target := 3;
    elsif b_rate >= 0.05 or c_rate >= 0.003 then
      target := 2;
    elsif b_rate >= 0.02 or c_rate >= 0.001 then
      target := 1;
    elsif dom_issue is not null or spam_issue is not null then
      target := 1;
    end if;
    if target > 0 and (b_rate >= 0.02 or c_rate >= 0.001) then
      trigger_reason := format('Bounce rate %s%%, complaint rate %s%% over 7 days', round(b_rate * 100, 1), round(c_rate * 100, 2));
    elsif target > 0 then
      trigger_reason := coalesce(dom_issue, spam_issue);
    end if;
    select h.band, h.band_changed_at into cur_band, cur_changed from public.mailbox_health h where h.mailbox_id = r.id;
    had_row := found;
    if not had_row then
      cur_band := 'healthy';
      cur_changed := now();
    end if;
    cur_rank := array_position(ranks, cur_band) - 1;
    if target >= cur_rank then
      new_rank := target;
    elsif now() - cur_changed >= interval '24 hours' then
      new_rank := cur_rank - 1;
    else
      new_rank := cur_rank;
    end if;
    if new_rank = target then
      new_reason := trigger_reason;
    else
      new_reason := 'Recovering: stepping down one band at a time, at least 24 hours apart';
    end if;
    if new_rank <> cur_rank then
      insert into public.mailbox_health_events (organization_id, mailbox_id, from_band, to_band, reason)
      values (r.organization_id, r.id, cur_band, ranks[new_rank + 1], new_reason);
    end if;
    insert into public.mailbox_health as h (mailbox_id, organization_id, band, sent_7d, bounces_7d, complaints_7d, bounce_rate, complaint_rate, spam_rate, reason, band_changed_at, updated_at)
    values (r.id, r.organization_id, ranks[new_rank + 1], sent, bounces, complaints, b_rate, c_rate, spam_ratio, new_reason, now(), now())
    on conflict (mailbox_id) do update set
      band = excluded.band,
      sent_7d = excluded.sent_7d,
      bounces_7d = excluded.bounces_7d,
      complaints_7d = excluded.complaints_7d,
      bounce_rate = excluded.bounce_rate,
      complaint_rate = excluded.complaint_rate,
      spam_rate = excluded.spam_rate,
      reason = excluded.reason,
      band_changed_at = case when h.band <> excluded.band then now() else h.band_changed_at end,
      updated_at = now();
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.refresh_mailbox_health() from public, anon, authenticated;
grant execute on function public.refresh_mailbox_health() to service_role;

-- Inbound sync recognises warmup mail by its Message-ID.
create index warmup_messages_rfc_idx on public.warmup_messages (organization_id, rfc_message_id);

-- Per mailbox: warmup sent since local midnight, and checked and inbox placements over 7 days, under the caller's RLS.
create function public.warmup_mailbox_stats(p_org uuid, p_now timestamptz)
returns table (mailbox_id uuid, sent_today integer, checked_7d integer, inbox_7d integer)
language sql stable security invoker
set search_path = ''
as $$
  select m.id,
    count(*) filter (where w.sent_at >= date_trunc('day', p_now at time zone m.timezone) at time zone m.timezone)::integer,
    count(*) filter (where w.placement in ('inbox', 'spam', 'other') and w.sent_at >= p_now - interval '7 days')::integer,
    count(*) filter (where w.placement = 'inbox' and w.sent_at >= p_now - interval '7 days')::integer
  from public.mailboxes m
  join public.warmup_messages w on w.organization_id = m.organization_id and w.sender_mailbox_id = m.id
    and w.sent_at >= p_now - interval '8 days' and w.sent_at <= p_now
  where m.organization_id = p_org
  group by m.id;
$$;
revoke all on function public.warmup_mailbox_stats(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.warmup_mailbox_stats(uuid, timestamptz) to authenticated, service_role;
