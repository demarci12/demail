create function public.guard_campaign_activation() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.campaign_steps
    where organization_id = new.organization_id and campaign_id = new.id and type = 'email'
  ) then
    raise sqlstate 'PT409' using message = 'Add at least one email step before launching.';
  end if;

  if not exists (
    select 1 from public.campaign_mailboxes assignment
    join public.mailboxes mailbox on mailbox.id = assignment.mailbox_id
      and mailbox.organization_id = assignment.organization_id
    where assignment.organization_id = new.organization_id and assignment.campaign_id = new.id
      and mailbox.status = 'active'
  ) then
    raise sqlstate 'PT409' using message = 'Activate at least one assigned sender before sending.';
  end if;

  if exists (
    select 1 from public.campaign_steps branch
    cross join lateral (values (branch.yes_action, branch.yes_step_id), (branch.no_action, branch.no_step_id)) as edge(action, target)
    where branch.organization_id = new.organization_id and branch.campaign_id = new.id and branch.type = 'branch'
      and (edge.action is null or (edge.action = 'step' and not exists (
        select 1 from public.campaign_steps target
        where target.id = edge.target and target.organization_id = branch.organization_id
          and target.campaign_id = branch.campaign_id and target.position > branch.position
      )))
  ) then
    raise sqlstate 'PT409' using message = 'Every branch must point to a later step or end its path.';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_campaign_activation() from public, anon, authenticated;
create trigger campaigns_guard_activation before update of status on public.campaigns
for each row when (new.status = 'active' and old.status is distinct from new.status)
execute function public.guard_campaign_activation();
