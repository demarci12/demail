create function public.cold_ramp_feedback(p_org uuid, p_mailbox_ids uuid[], p_now timestamptz)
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
