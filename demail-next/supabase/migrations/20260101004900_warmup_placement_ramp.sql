create index warmup_messages_spam_placement_idx
  on public.warmup_messages (organization_id, sender_mailbox_id, placement_checked_at)
  where placement = 'spam' and placement_checked_at is not null;

-- Return one compact summary per selected mailbox under the existing workspace RLS.
create function public.warmup_placement_signals(p_org uuid, p_now timestamptz, p_mailbox_ids uuid[])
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
      and w.placement_checked_at >= greatest(coalesce(m.warmup_started_at, p_now), p_now - interval '1440 hours')
      and w.placement_checked_at <= p_now
  ) placements
  where m.organization_id = p_org and m.id = any(p_mailbox_ids)
    and m.warmup_enabled and m.provider in ('google', 'microsoft');
$$;
revoke all on function public.warmup_placement_signals(uuid, timestamptz, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.warmup_placement_signals(uuid, timestamptz, uuid[]) to authenticated, service_role;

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
    where m.warmup_enabled and m.status = 'active' and m.provider in ('google', 'microsoft')
      and (
        select count(*) from public.mailboxes x
        where x.organization_id = m.organization_id and x.warmup_enabled and x.status = 'active' and x.provider in ('google', 'microsoft')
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
