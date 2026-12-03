create function public.apply_contact_unsubscribe(p_org uuid, p_contact uuid) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  v_email text;
begin
  select email into v_email from public.contacts
  where id = p_contact and organization_id = p_org for update;
  if not found then return false; end if;

  insert into public.suppressed_recipients (organization_id, email, source)
  values (p_org, lower(v_email), 'unsubscribe')
  on conflict (organization_id, lower(email)) do update set expires_at = null
  where suppressed_recipients.expires_at is not null;

  update public.contacts set subscribed = false
  where id = p_contact and organization_id = p_org and subscribed;

  update public.campaign_contacts set status = 'stopped', next_send_at = null, error = 'Unsubscribed'
  where contact_id = p_contact and organization_id = p_org and status = 'active';
  return true;
end;
$$;

revoke all on function public.apply_contact_unsubscribe(uuid, uuid) from public, anon, authenticated;
grant execute on function public.apply_contact_unsubscribe(uuid, uuid) to service_role;

create or replace function public.apply_unsubscribe_ticket(p_digest text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  target record;
begin
  select organization_id, contact_id into target from public.unsubscribe_tickets
  where digest = p_digest and expires_at > now();
  if not found then return false; end if;

  return public.apply_contact_unsubscribe(target.organization_id, target.contact_id);
end;
$$;

create function public.stop_enrollments_after_inbound_reply() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  target record;
begin
  select contact_id, campaign_id into target from public.threads
  where id = new.thread_id and organization_id = new.organization_id;
  if target.contact_id is not null then
    perform public.stop_enrollments_on_reply(new.organization_id, target.contact_id, target.campaign_id);
  end if;
  return new;
end;
$$;

revoke all on function public.stop_enrollments_after_inbound_reply() from public, anon, authenticated;
create trigger thread_messages_stop_on_reply
after insert on public.thread_messages
for each row when (new.direction = 'in' and new.kind = 'reply')
execute function public.stop_enrollments_after_inbound_reply();
