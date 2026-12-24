-- Existing writers can omit the classification. Do not infer it from historical text.
alter table public.delivery_events add column confirmed_hard_bounce boolean
  check (confirmed_hard_bounce is not true or type = 'bounce');
alter table public.mailbox_health add column hard_bounces_7d integer
  check (hard_bounces_7d >= 0);

-- Keep the RPC signatures, permissions and deduplication from 006300 and 009100.
create or replace function public.commit_inbound_bounce(p_org uuid, p_thread uuid, p_message jsonb, p_detail text, p_confirmed_email text)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
  v_thread public.threads;
  v_message public.thread_messages;
  v_current_email text;
begin
  select * into v_thread from public.threads
  where id = p_thread and organization_id = p_org for share;
  if not found then
    raise sqlstate 'PT404' using message = 'Thread not found';
  end if;

  v_message := jsonb_populate_record(null::public.thread_messages, p_message);
  insert into public.thread_messages (
    organization_id, thread_id, direction, kind, provider_message_id, rfc_message_id, in_reply_to,
    from_email, from_name, to_emails, subject, body_text, sent_at
  ) values (
    p_org, p_thread, 'in', 'bounce', v_message.provider_message_id, v_message.rfc_message_id,
    v_message.in_reply_to, v_message.from_email, v_message.from_name, v_message.to_emails,
    v_message.subject, v_message.body_text, v_message.sent_at
  ) on conflict (thread_id, provider_message_id) do nothing;
  if not found then return false; end if;
  if v_thread.contact_id is null then return true; end if;

  insert into public.delivery_events (organization_id, mailbox_id, contact_id, campaign_id, type, source, detail, confirmed_hard_bounce)
  values (p_org, v_thread.mailbox_id, v_thread.contact_id, v_thread.campaign_id, 'bounce', 'sync', p_detail, p_confirmed_email is not null);

  if p_confirmed_email is not null then
    select email into v_current_email from public.contacts
    where id = v_thread.contact_id and organization_id = p_org and lower(email) = lower(p_confirmed_email)
    for update;
    if found then
      insert into public.suppressed_recipients (organization_id, email, reason, source, campaign_id)
      values (p_org, lower(v_current_email), 'Delivery failure', 'bounce', v_thread.campaign_id)
      on conflict (organization_id, lower(email)) do nothing;

      update public.campaign_contacts set status = 'stopped', next_send_at = null, stopped_reason = 'bounced'
      where organization_id = p_org and contact_id = v_thread.contact_id and status = 'active';
    end if;
  end if;
  return true;
end;
$$;

revoke all on function public.commit_inbound_bounce(uuid, uuid, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.commit_inbound_bounce(uuid, uuid, jsonb, text, text) to service_role;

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
  hard_bounces integer;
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
    select count(*) filter (where d.type = 'bounce'), count(*) filter (where d.type = 'complaint'),
      count(*) filter (where d.confirmed_hard_bounce and d.campaign_id is not null)
      into bounces, complaints, hard_bounces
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
    -- Compare counts before rounding. Retain all-bounce protection for older events.
    if hard_bounces >= denom * 0.02 or complaints >= denom * 0.002 or b_rate >= 0.08 then
      target := 3;
    elsif b_rate >= 0.05 then
      target := 2;
    elsif hard_bounces >= denom * 0.01 or complaints >= denom * 0.001 or b_rate >= 0.02 then
      target := 1;
    elsif dom_issue is not null or spam_issue is not null then
      target := 1;
      trigger_reason := coalesce(dom_issue, spam_issue);
    end if;
    if target > 0 and trigger_reason is null then
      trigger_reason := format('7d: %s confirmed hard bounces, %s total bounces, %s complaints, denominator %s',
        hard_bounces, bounces, complaints, denom);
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
    insert into public.mailbox_health as h (mailbox_id, organization_id, band, sent_7d, bounces_7d, hard_bounces_7d, complaints_7d, bounce_rate, complaint_rate, spam_rate, reason, band_changed_at, updated_at)
    values (r.id, r.organization_id, ranks[new_rank + 1], sent, bounces, hard_bounces, complaints, b_rate, c_rate, spam_ratio, new_reason, now(), now())
    on conflict (mailbox_id) do update set
      band = excluded.band,
      sent_7d = excluded.sent_7d,
      bounces_7d = excluded.bounces_7d,
      hard_bounces_7d = excluded.hard_bounces_7d,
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
