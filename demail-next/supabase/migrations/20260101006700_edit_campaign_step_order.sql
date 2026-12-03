create function public.edit_campaign_step_order(p_org uuid, p_campaign uuid, p_step uuid, p_action text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_status public.campaign_status;
  v_position integer;
  v_neighbor public.campaign_steps;
  v_previous jsonb;
  v_keys jsonb;
begin
  if p_action is null or p_action not in ('up', 'down', 'delete') then
    raise sqlstate 'PT400' using message = 'Invalid step action';
  end if;

  if not public.is_org_member(p_org) then
    raise sqlstate 'PT404' using message = 'Campaign not found';
  end if;

  select status into v_status from public.campaigns
  where id = p_campaign and organization_id = p_org for update;
  if not found then
    raise sqlstate 'PT404' using message = 'Campaign not found';
  end if;
  if v_status = 'active' then
    raise sqlstate 'PT409' using message = 'Pause the campaign before changing steps.';
  end if;

  select position into v_position from public.campaign_steps
  where id = p_step and campaign_id = p_campaign and organization_id = p_org;
  if not found then
    raise sqlstate 'PT404' using message = 'Step not found';
  end if;

  if exists (
    select 1 from public.messages
    where organization_id = p_org and campaign_id = p_campaign
      and (status = 'queued' or (status = 'failed' and error = 'Provider delivery could not be confirmed.'))
  ) then
    raise sqlstate 'PT409' using message = 'Resolve pending sends before changing step order.';
  end if;

  select jsonb_agg(jsonb_build_object('id', id, 'position', position)) into v_previous
  from public.campaign_steps where campaign_id = p_campaign and organization_id = p_org;

  if p_action = 'delete' then
    if exists (
      select 1 from public.campaign_steps
      where campaign_id = p_campaign and organization_id = p_org
        and (yes_step_id = p_step or no_step_id = p_step)
    ) then
      raise sqlstate 'PT409' using message = 'A condition goes to this step. Change that condition first.';
    end if;
    delete from public.campaign_steps where id = p_step and campaign_id = p_campaign and organization_id = p_org;

    with positions as (
      select id, (row_number() over (order by position) - 1)::integer as new_position
      from public.campaign_steps where campaign_id = p_campaign and organization_id = p_org
    )
    update public.campaign_steps step set position = positions.new_position
    from positions where step.id = positions.id and step.campaign_id = p_campaign and step.organization_id = p_org
      and step.position <> positions.new_position;
  else
    select * into v_neighbor from public.campaign_steps
    where campaign_id = p_campaign and organization_id = p_org
      and ((p_action = 'up' and position < v_position) or (p_action = 'down' and position > v_position))
    order by case when p_action = 'up' then -position else position end
    limit 1;
    if not found then return false; end if;

    update public.campaign_steps
    set position = case when id = p_step then v_neighbor.position else v_position end
    where campaign_id = p_campaign and organization_id = p_org and id in (p_step, v_neighbor.id);

    if exists (
      select 1 from public.campaign_steps branch
      cross join lateral (values (branch.yes_action, branch.yes_step_id), (branch.no_action, branch.no_step_id)) as edge(action, target)
      where branch.campaign_id = p_campaign and branch.organization_id = p_org and branch.type = 'branch'
        and (edge.action is null or (edge.action = 'step' and not exists (
          select 1 from public.campaign_steps target
          where target.id = edge.target and target.campaign_id = p_campaign and target.organization_id = p_org
            and target.position > branch.position
        )))
    ) then
      raise sqlstate 'PT409' using message = 'That move would send a condition backwards. Change its targets first.';
    end if;

  end if;

  with old_steps as (
    select * from jsonb_to_recordset(v_previous) as previous(id uuid, position integer)
  ), positions as (
    select old.position as old_position, coalesce(
      live.position,
      (select next_step.position from old_steps later
        join public.campaign_steps next_step on next_step.id = later.id
        where later.position > old.position and next_step.campaign_id = p_campaign and next_step.organization_id = p_org
        order by later.position limit 1),
      (select coalesce(max(position) + 1, 0) from public.campaign_steps where campaign_id = p_campaign and organization_id = p_org)
    ) as new_position
    from old_steps old left join public.campaign_steps live
      on live.id = old.id and live.campaign_id = p_campaign and live.organization_id = p_org
  )
  update public.campaign_contacts enrollment set current_step = positions.new_position
  from positions
  where enrollment.campaign_id = p_campaign and enrollment.organization_id = p_org
    and enrollment.status in ('active', 'failed') and enrollment.current_step = positions.old_position
    and (enrollment.current_step > 0 or enrollment.last_sent_at is not null or enrollment.attempts > 0 or enrollment.status = 'failed'
      or exists (select 1 from public.messages m where m.organization_id = p_org and m.campaign_id = p_campaign
        and m.contact_id = enrollment.contact_id and m.idempotency_key like enrollment.id::text || ':%'))
    and enrollment.current_step <> positions.new_position;

  -- Move through unique temporary keys so a swap also works with the previous worker's position-based lookup.
  with changes as (
    select message.id, case
      when step.id is null then split_part(message.idempotency_key, ':', 1) || ':retired:' || message.id::text
      else regexp_replace(message.idempotency_key, '^([^:]+):[0-9]+', '\1:' || step.position::text)
    end as new_key
    from public.messages message
    left join public.campaign_steps step on step.id = message.step_id
      and step.campaign_id = p_campaign and step.organization_id = p_org
    where message.campaign_id = p_campaign and message.organization_id = p_org
      and message.idempotency_key ~ '^[0-9a-f-]{36}:[0-9]+(:[^:]+)?$'
  )
  select jsonb_agg(jsonb_build_object('id', id, 'new_key', new_key)) into v_keys from changes;

  update public.messages message set idempotency_key = 'reorder:' || message.id::text
  from jsonb_to_recordset(v_keys) as change(id uuid, new_key text)
  where message.id = change.id and message.campaign_id = p_campaign and message.organization_id = p_org
    and message.idempotency_key <> change.new_key;

  update public.messages message set idempotency_key = change.new_key
  from jsonb_to_recordset(v_keys) as change(id uuid, new_key text)
  where message.id = change.id and message.campaign_id = p_campaign and message.organization_id = p_org
    and message.idempotency_key = 'reorder:' || message.id::text;

  return true;
end;
$$;

revoke all on function public.edit_campaign_step_order(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.edit_campaign_step_order(uuid, uuid, uuid, text) to authenticated;
