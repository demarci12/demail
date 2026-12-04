create function public.save_oauth_mailbox(
  p_org uuid, p_provider text, p_provider_account text, p_email text,
  p_name text, p_creator uuid, p_ciphertext text, p_scopes text,
  p_expires_at timestamptz, p_link uuid default null
) returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_mailbox uuid;
begin
  if p_provider is null or p_provider not in ('google', 'microsoft') then
    raise sqlstate '22023' using message = 'Unsupported OAuth provider';
  end if;

  perform member.user_id
  from public.organizations workspace
  join public.organization_members member on member.organization_id in (workspace.id, workspace.agency_id)
  where workspace.id = p_org and member.user_id = p_creator and member.role in ('owner', 'admin')
  for share of workspace, member;
  if not found then
    raise sqlstate 'PT403' using message = 'Mailbox connection requires a current workspace owner or administrator';
  end if;

  if p_link is not null then
    update public.mailbox_connect_links
    set uses = uses + 1, last_used_at = now()
    where id = p_link and organization_id = p_org and created_by = p_creator
      and uses < max_uses and expires_at > now();
    if not found then
      raise sqlstate 'PT410' using message = 'Connect link is unavailable';
    end if;
  end if;

  insert into public.mailboxes (organization_id, email, from_name, provider, provider_account_id, created_by)
  values (p_org, p_email, p_name, p_provider, p_provider_account, p_creator)
  on conflict (organization_id, lower(email)) do update set
    provider = excluded.provider,
    provider_account_id = excluded.provider_account_id,
    status = case when mailboxes.status = 'paused' then mailboxes.status else 'active' end,
    last_synced_at = null,
    last_error = null
  returning id into v_mailbox;

  insert into public.mailbox_credentials (mailbox_id, organization_id, ciphertext, scopes, expires_at)
  values (v_mailbox, p_org, p_ciphertext, p_scopes, p_expires_at)
  on conflict (mailbox_id) do update set
    ciphertext = excluded.ciphertext,
    scopes = excluded.scopes,
    expires_at = excluded.expires_at,
    version = mailbox_credentials.version + 1;

  insert into public.mailbox_sync_state (mailbox_id, organization_id, next_sync_at)
  values (v_mailbox, p_org, now())
  on conflict (mailbox_id) do update set next_sync_at = excluded.next_sync_at, last_synced_at = null, consecutive_errors = 0;

  return v_mailbox;
end;
$$;

revoke all on function public.save_oauth_mailbox(uuid, text, text, text, text, uuid, text, text, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.save_oauth_mailbox(uuid, text, text, text, text, uuid, text, text, timestamptz, uuid) to service_role;
