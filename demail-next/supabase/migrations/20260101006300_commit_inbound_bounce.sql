create function public.commit_inbound_bounce(p_org uuid, p_thread uuid, p_message jsonb, p_detail text, p_confirmed_email text)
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

  insert into public.delivery_events (organization_id, mailbox_id, contact_id, campaign_id, type, source, detail)
  values (p_org, v_thread.mailbox_id, v_thread.contact_id, v_thread.campaign_id, 'bounce', 'sync', p_detail);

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
