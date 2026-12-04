create function public.reserve_campaign_send(
  p_org uuid, p_campaign uuid, p_enrollment uuid, p_lease timestamptz, p_position integer,
  p_mailbox uuid, p_step uuid, p_recipient text, p_message uuid, p_subject text,
  p_mailbox_cap integer, p_instance_cap integer,
  p_variant uuid default null, p_rfc_message_id text default null, p_window_day date default null
) returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
  v_campaign public.campaigns;
  v_mailbox public.mailboxes;
  v_contact uuid;
  v_now timestamptz;
  v_mailbox_day timestamptz;
  v_campaign_day timestamptz;
  v_local timestamp;
  v_band text;
  v_gap double precision;
  v_mailbox_cap integer;
begin
  select * into v_campaign from public.campaigns
  where id = p_campaign and organization_id = p_org for update;
  if not found or v_campaign.status <> 'active' then return false; end if;

  select * into v_mailbox from public.mailboxes
  where id = p_mailbox and organization_id = p_org and status = 'active' for update;
  if not found then return false; end if;

  if v_mailbox.provider = 'resend' then
    perform pg_advisory_xact_lock(hashtext('demail:resend-campaign-cap')::bigint);
  end if;
  v_now := clock_timestamp();
  v_local := v_now at time zone v_campaign.timezone;
  v_mailbox_day := date_trunc('day', v_now at time zone v_mailbox.timezone) at time zone v_mailbox.timezone;
  v_campaign_day := date_trunc('day', v_local) at time zone v_campaign.timezone;
  if (v_campaign.send_days & (1 << extract(dow from v_local)::integer)) = 0 or
     v_local::time < v_campaign.send_start or v_local::time >= v_campaign.send_end or
     (p_window_day is not null and p_window_day <> v_local::date) then
    return false;
  end if;
  select band into v_band from public.mailbox_health where mailbox_id = p_mailbox and organization_id = p_org;
  if v_band = 'paused' then return false; end if;
  v_gap := v_mailbox.min_gap_seconds::double precision * case when v_band = 'throttled' then 2 else 1 end;
  if p_mailbox_cap is null or p_mailbox_cap < 1 then return false; end if;
  v_mailbox_cap := least(p_mailbox_cap, v_mailbox.daily_limit);
  if v_band = 'throttled' then v_mailbox_cap := greatest(1, v_mailbox_cap / 2); end if;

  select enrollment.contact_id into v_contact
  from public.campaign_contacts enrollment
  join public.contacts contact on contact.id = enrollment.contact_id and contact.organization_id = enrollment.organization_id
  join public.campaign_steps step on step.campaign_id = enrollment.campaign_id and step.organization_id = enrollment.organization_id
    and step.id = p_step and step.position = enrollment.current_step and step.type = 'email'
  join public.campaign_mailboxes assignment on assignment.campaign_id = enrollment.campaign_id
    and assignment.organization_id = enrollment.organization_id and assignment.mailbox_id = p_mailbox
  join public.mailboxes mailbox on mailbox.id = assignment.mailbox_id and mailbox.organization_id = assignment.organization_id
  where enrollment.id = p_enrollment and enrollment.organization_id = p_org and enrollment.campaign_id = p_campaign
    and enrollment.status = 'active' and enrollment.current_step = p_position
    and enrollment.next_send_at = p_lease and p_lease > clock_timestamp()
    and mailbox.status = 'active' and contact.email = p_recipient
    and contact.subscribed and contact.verify_status is distinct from 'invalid'
    and not exists (
      select 1 from public.suppressed_recipients suppression
      where suppression.organization_id = p_org and lower(suppression.email) = lower(p_recipient)
        and (suppression.expires_at is null or suppression.expires_at > now())
    )
  for update of enrollment;
  if not found then return false; end if;

  if (
    select count(*) from public.messages
    where organization_id = p_org and mailbox_id = p_mailbox
      and (status = 'sent' or status = 'queued' or (status = 'failed' and error = 'Provider delivery could not be confirmed.'))
      and coalesce(sent_at, created_at) >= v_mailbox_day
  ) >= v_mailbox_cap then return false; end if;

  if v_gap > 0 and exists (
    select 1 from public.messages
    where organization_id = p_org and mailbox_id = p_mailbox
      and (status = 'sent' or status = 'queued' or (status = 'failed' and error = 'Provider delivery could not be confirmed.'))
      and coalesce(sent_at, created_at) > v_now - make_interval(secs => v_gap)
  ) then return false; end if;

  if v_campaign.daily_limit is not null and (
    select count(*) from public.messages
    where organization_id = p_org and campaign_id = p_campaign
      and (status = 'sent' or status = 'queued' or (status = 'failed' and error = 'Provider delivery could not be confirmed.'))
      and coalesce(sent_at, created_at) >= v_campaign_day
  ) >= v_campaign.daily_limit then return false; end if;

  if v_mailbox.provider = 'resend' and (p_instance_cap is null or p_instance_cap < 1 or (
    select count(*) from public.messages message
    left join public.mailboxes sender on sender.id = message.mailbox_id and sender.organization_id = message.organization_id
    where (message.status = 'sent' and message.resend_id is not null
      or (message.status = 'queued' or (message.status = 'failed' and message.error = 'Provider delivery could not be confirmed.'))
        and sender.provider = 'resend')
      and coalesce(message.sent_at, message.created_at) >= (date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC')
  ) >= p_instance_cap) then return false; end if;

  insert into public.messages (id, organization_id, campaign_id, contact_id, step_id, mailbox_id, status,
    rfc_message_id, idempotency_key, subject, variant_id)
  values (p_message, p_org, p_campaign, v_contact, p_step, p_mailbox, 'queued',
    p_rfc_message_id, p_enrollment::text || ':' || p_position::text, p_subject, p_variant)
  on conflict (idempotency_key) do nothing;
  return found;
end;
$$;

revoke all on function public.reserve_campaign_send(uuid, uuid, uuid, timestamptz, integer, uuid, uuid, text, uuid, text, integer, integer, uuid, text, date) from public, anon, authenticated;
grant execute on function public.reserve_campaign_send(uuid, uuid, uuid, timestamptz, integer, uuid, uuid, text, uuid, text, integer, integer, uuid, text, date) to service_role;
