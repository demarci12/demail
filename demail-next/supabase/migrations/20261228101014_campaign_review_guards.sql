-- Serialize a dashboard save with every other replacement through 005800.
-- Keep the existing RPC for old clients and explicit agent replacements.
create function public.save_reviewed_senders(
  p_org uuid, p_campaign uuid, p_expected uuid[], p_mailbox_ids uuid[]
) returns integer language plpgsql security invoker set search_path = ''
as $$
declare
  assigned uuid[];
begin
  if public.can_write_org(p_org) is not true then
    raise sqlstate 'PT404' using message = 'Campaign not found';
  end if;
  perform 1 from public.campaigns where organization_id = p_org and id = p_campaign for update;
  if not found then
    raise sqlstate 'PT404' using message = 'Campaign not found';
  end if;
  select array(select mailbox_id from public.campaign_mailboxes
    where organization_id = p_org and campaign_id = p_campaign order by mailbox_id) into assigned;
  if p_expected is distinct from assigned then
    raise sqlstate 'PT409' using message = 'Sender assignments changed. Reload the campaign.';
  end if;
  return public.replace_campaign_senders(p_org, p_campaign, p_mailbox_ids, true);
end;
$$;
revoke all on function public.save_reviewed_senders(uuid,uuid,uuid[],uuid[]) from public, anon, service_role;
grant execute on function public.save_reviewed_senders(uuid,uuid,uuid[],uuid[]) to authenticated;

-- The control is not readable by workspace roles. Take the same row lock as
-- the scheduler, only for activation. A missing control must also block launch.
create function public.guard_dispatch_activation() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.status = 'active' then return new; end if;
  perform 1 from public.campaign_dispatch_control where singleton and not held for share;
  if not found then
    raise sqlstate 'PT409' using message = 'Campaign dispatch is on hold. Review again before launch.';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_dispatch_activation() from public, anon, authenticated, service_role;
-- AFTER runs after RLS checks. A failure still rolls back the transaction.
create trigger campaigns_dispatch_activation after insert or update of status on public.campaigns
for each row when (new.status = 'active') execute function public.guard_dispatch_activation();
