create function public.finish_mailbox_sync(
  p_org uuid, p_mailbox uuid, p_lease timestamptz, p_next timestamptz,
  p_cursor text default null, p_error text default null
) returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
  v_now timestamptz;
begin
  perform id from public.mailboxes
  where id = p_mailbox and organization_id = p_org and status = 'active' for update;
  if not found then return false; end if;
  v_now := clock_timestamp();
  if p_lease is null or p_lease <= v_now or p_next is null then return false; end if;

  update public.mailbox_sync_state sync
  set cursor = case when p_error is null then p_cursor else sync.cursor end,
      last_synced_at = case when p_error is null then v_now else sync.last_synced_at end,
      consecutive_errors = case when p_error is null then 0 else sync.consecutive_errors + 1 end,
      next_sync_at = p_next
  where mailbox_id = p_mailbox and organization_id = p_org and next_sync_at = p_lease;
  if not found then return false; end if;

  update public.mailboxes mailbox
  set last_error = left(p_error, 500),
      last_synced_at = case when p_error is null then v_now else mailbox.last_synced_at end
  where mailbox.id = p_mailbox and mailbox.organization_id = p_org;
  return true;
end;
$$;

revoke all on function public.finish_mailbox_sync(uuid, uuid, timestamptz, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.finish_mailbox_sync(uuid, uuid, timestamptz, timestamptz, text, text) to service_role;

create function public.reset_mailbox_sync(p_org uuid, p_mailbox uuid) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  update public.mailboxes set last_synced_at = null where id = p_mailbox and organization_id = p_org;
  if not found then raise sqlstate 'PT404' using message = 'Mailbox not found'; end if;

  insert into public.mailbox_sync_state (organization_id, mailbox_id, next_sync_at)
  values (p_org, p_mailbox, now())
  on conflict (mailbox_id) do update set
    next_sync_at = excluded.next_sync_at, last_synced_at = null, consecutive_errors = 0;
end;
$$;

revoke all on function public.reset_mailbox_sync(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reset_mailbox_sync(uuid, uuid) to service_role;
