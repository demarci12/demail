create function public.replace_campaign_senders(
  p_org uuid, p_campaign uuid, p_mailbox_ids uuid[], p_require_draft boolean default false
) returns integer language plpgsql security invoker set search_path = ''
as $$
declare
  v_status public.campaign_status;
  v_count integer;
begin
  select status into v_status
  from public.campaigns
  where id = p_campaign and organization_id = p_org
  for update;

  if not found then
    raise sqlstate 'PT404' using message = 'Campaign not found';
  end if;
  if p_require_draft and v_status not in ('draft', 'paused') then
    raise sqlstate 'PT409' using message = 'Only draft or paused campaigns can change senders through MCP';
  end if;

  select count(distinct id) into v_count from unnest(p_mailbox_ids) as requested(id);
  if p_mailbox_ids is null or array_position(p_mailbox_ids, null) is not null or
     v_count <> (select count(*) from public.mailboxes where organization_id = p_org and id = any(p_mailbox_ids)) then
    raise sqlstate 'PT404' using message = 'Mailbox not found';
  end if;

  delete from public.campaign_mailboxes
  where organization_id = p_org and campaign_id = p_campaign and not (mailbox_id = any(p_mailbox_ids));

  insert into public.campaign_mailboxes (organization_id, campaign_id, mailbox_id)
  select p_org, p_campaign, id from (select distinct unnest(p_mailbox_ids) as id) requested
  order by id
  on conflict (campaign_id, mailbox_id) do nothing;

  return v_count;
end;
$$;

revoke all on function public.replace_campaign_senders(uuid, uuid, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.replace_campaign_senders(uuid, uuid, uuid[], boolean) to authenticated, service_role;
