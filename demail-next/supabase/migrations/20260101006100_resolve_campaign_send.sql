create function public.resolve_campaign_send(
  p_org uuid, p_key uuid, p_campaign uuid, p_message uuid, p_outcome text,
  p_reference text, p_rfc_message_id text default null, p_sent_at timestamptz default null
) returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_actor uuid;
  v_status public.campaign_status;
  v_message public.messages;
  v_enrollment public.campaign_contacts;
  v_position integer;
begin
  if p_outcome is null or p_outcome not in ('sent', 'not_sent') or
     p_reference is null or char_length(btrim(p_reference)) not between 1 and 200 or p_reference ~ '[[:cntrl:]]' or
     (p_outcome = 'sent' and (p_sent_at is null or p_rfc_message_id is null or
       char_length(btrim(p_rfc_message_id)) not between 1 and 998 or p_rfc_message_id ~ '[[:cntrl:]]')) or
     (p_outcome = 'not_sent' and (p_sent_at is not null or p_rfc_message_id is not null)) then
    raise sqlstate 'PT400' using message = 'Valid provider evidence is required';
  end if;

  select key.created_by into v_actor
  from public.api_keys key
  join public.organization_members member on member.organization_id = key.organization_id and member.user_id = key.created_by
  where key.id = p_key and key.organization_id = p_org and key.revoked_at is null
    and 'campaigns:write' = any(key.scopes) and member.role in ('owner', 'admin')
  for share of key, member;
  if not found then
    raise sqlstate 'PT403' using message = 'A current workspace owner or administrator must resolve this send';
  end if;

  select status into v_status from public.campaigns
  where id = p_campaign and organization_id = p_org for update;
  if not found then
    raise sqlstate 'PT404' using message = 'Campaign not found';
  end if;
  if v_status <> 'paused' then
    raise sqlstate 'PT409' using message = 'Pause the campaign before resolving this send';
  end if;

  select * into v_message from public.messages
  where id = p_message and campaign_id = p_campaign and organization_id = p_org for update;
  if not found then
    raise sqlstate 'PT404' using message = 'Send attempt not found';
  end if;
  if v_message.created_at > now() - interval '10 minutes' or
     not (v_message.status = 'queued' or (v_message.status = 'failed' and
          v_message.error is not distinct from 'Provider delivery could not be confirmed.')) or
     (p_outcome = 'sent' and (p_sent_at < v_message.created_at or p_sent_at > now())) then
    raise sqlstate 'PT409' using message = 'Send attempt or evidence is not eligible for resolution';
  end if;

  select position into v_position from public.campaign_steps
  where id = v_message.step_id and campaign_id = p_campaign and organization_id = p_org;
  select * into v_enrollment from public.campaign_contacts
  where campaign_id = p_campaign and organization_id = p_org and contact_id = v_message.contact_id
    and v_message.idempotency_key = id::text || ':' || v_position::text
  for update;
  if not found or v_enrollment.current_step <> v_position or coalesce(v_enrollment.next_send_at > now(), false) then
    raise sqlstate 'PT409' using message = 'Enrollment or campaign sequence changed';
  end if;

  if p_outcome = 'sent' then
    update public.messages set status = 'sent', error = null, sent_at = p_sent_at, rfc_message_id = btrim(p_rfc_message_id)
    where id = p_message and organization_id = p_org;
  else
    delete from public.messages where id = p_message and organization_id = p_org;
  end if;

  update public.campaign_contacts set status = 'active', next_send_at = now(), error = null
  where id = v_enrollment.id and organization_id = p_org
    and (status = 'active' or (status = 'failed' and error = 'Provider delivery could not be confirmed.'));

  insert into public.audit_events (organization_id, actor, action, target_type, target_id, metadata)
  values (p_org, v_actor, 'campaign.send_resolved', 'message', p_message::text,
    jsonb_build_object('campaign_id', p_campaign, 'outcome', p_outcome, 'reference', btrim(p_reference)));
end;
$$;

revoke all on function public.resolve_campaign_send(uuid, uuid, uuid, uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.resolve_campaign_send(uuid, uuid, uuid, uuid, text, text, text, timestamptz) to service_role;
