create index campaign_mailboxes_mailbox_org_idx
  on public.campaign_mailboxes (mailbox_id, organization_id);

create function public.warmup_campaign_mailboxes(p_org uuid, p_mailbox_ids uuid[])
returns table (mailbox_id uuid)
language sql stable security invoker
set search_path = ''
as $$
  select distinct cm.mailbox_id
  from public.campaign_mailboxes cm
  join public.campaigns c on c.id = cm.campaign_id and c.organization_id = cm.organization_id
  where cm.organization_id = p_org and cm.mailbox_id = any(p_mailbox_ids) and c.status = 'active';
$$;
revoke all on function public.warmup_campaign_mailboxes(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.warmup_campaign_mailboxes(uuid, uuid[]) to authenticated, service_role;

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
