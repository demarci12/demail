create function public.append_campaign_step(
  p_org uuid, p_campaign uuid, p_type public.step_type, p_name text,
  p_subject text, p_body_plain text, p_wait_seconds integer,
  p_branch_condition text default null, p_branch_tracker_id uuid default null,
  p_branch_path text default null, p_yes_action text default null, p_no_action text default null
) returns public.campaign_steps
language plpgsql security invoker set search_path = ''
as $$
declare
  v_status public.campaign_status;
  v_step public.campaign_steps;
begin
  select status into v_status
  from public.campaigns
  where id = p_campaign and organization_id = p_org
  for update;

  if not found then
    raise sqlstate 'PT404' using message = 'Campaign not found';
  end if;
  if v_status = 'active' then
    raise sqlstate 'PT409' using message = 'Pause the campaign before changing steps';
  end if;

  insert into public.campaign_steps (
    organization_id, campaign_id, position, type, name, subject, body_plain, wait_seconds,
    branch_condition, branch_tracker_id, branch_path, yes_action, no_action
  )
  select p_org, p_campaign, coalesce(max(position), -1) + 1,
    p_type, p_name, p_subject, p_body_plain, p_wait_seconds,
    p_branch_condition, p_branch_tracker_id, p_branch_path, p_yes_action, p_no_action
  from public.campaign_steps
  where organization_id = p_org and campaign_id = p_campaign
  returning * into v_step;

  return v_step;
end;
$$;

revoke all on function public.append_campaign_step(uuid, uuid, public.step_type, text, text, text, integer, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.append_campaign_step(uuid, uuid, public.step_type, text, text, text, integer, text, uuid, text, text, text) to authenticated, service_role;
