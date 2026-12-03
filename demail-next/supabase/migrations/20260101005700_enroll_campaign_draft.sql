create function public.enroll_campaign_draft(p_org uuid, p_campaign uuid, p_contact_ids uuid[])
returns integer language plpgsql security invoker set search_path = ''
as $$
declare
  v_status public.campaign_status;
begin
  select status into v_status
  from public.campaigns
  where id = p_campaign and organization_id = p_org
  for update;

  if not found then
    raise sqlstate 'PT404' using message = 'Campaign not found';
  end if;
  if v_status not in ('draft', 'paused') then
    raise sqlstate 'PT409' using message = 'Only draft or paused campaigns can enroll contacts';
  end if;

  return public.enroll_contacts(p_campaign, p_contact_ids);
end;
$$;

revoke all on function public.enroll_campaign_draft(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.enroll_campaign_draft(uuid, uuid, uuid[]) to service_role;
