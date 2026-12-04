create function public.save_smtp_mailbox(
  p_org uuid, p_creator uuid, p_email text, p_name text, p_ciphertext text, p_servers jsonb
) returns uuid language plpgsql security invoker set search_path = ''
as $$
declare
  v_mailbox uuid;
  v_servers public.mailbox_servers;
begin
  perform member.user_id
  from public.organizations workspace
  join public.organization_members member on member.organization_id in (workspace.id, workspace.agency_id)
  where workspace.id = p_org and member.user_id = p_creator and member.role in ('owner', 'admin')
  for share of workspace, member;
  if not found then
    raise sqlstate 'PT403' using message = 'Mailbox connection requires a current workspace owner or administrator';
  end if;

  insert into public.mailboxes (organization_id, email, from_name, provider, created_by)
  values (p_org, p_email, p_name, 'smtp', p_creator)
  on conflict (organization_id, lower(email)) do update set
    status = case when mailboxes.status = 'paused' then mailboxes.status else 'active' end,
    last_error = null
  where mailboxes.provider = 'smtp'
  returning id into v_mailbox;
  if not found then
    raise sqlstate 'PT409' using message = 'Mailbox uses another provider';
  end if;

  insert into public.mailbox_credentials (mailbox_id, organization_id, ciphertext)
  values (v_mailbox, p_org, p_ciphertext)
  on conflict (mailbox_id) do update set
    ciphertext = excluded.ciphertext, scopes = null, expires_at = null, version = mailbox_credentials.version + 1;

  v_servers := jsonb_populate_record(null::public.mailbox_servers, p_servers);
  insert into public.mailbox_servers (mailbox_id, organization_id, smtp_host, smtp_port, smtp_security,
    imap_host, imap_port, imap_security, spam_folder)
  values (v_mailbox, p_org, v_servers.smtp_host, v_servers.smtp_port, v_servers.smtp_security,
    v_servers.imap_host, v_servers.imap_port, v_servers.imap_security, v_servers.spam_folder)
  on conflict (mailbox_id) do update set
    smtp_host = excluded.smtp_host, smtp_port = excluded.smtp_port, smtp_security = excluded.smtp_security,
    imap_host = excluded.imap_host, imap_port = excluded.imap_port, imap_security = excluded.imap_security,
    spam_folder = excluded.spam_folder;

  perform public.reset_mailbox_sync(p_org, v_mailbox);
  return v_mailbox;
end;
$$;

create function public.read_smtp_mailbox_config(p_org uuid, p_mailbox uuid)
returns table (smtp_host text, smtp_port integer, smtp_security text, imap_host text,
  imap_port integer, imap_security text, spam_folder text, ciphertext text)
language sql stable security invoker set search_path = ''
as $$
  select s.smtp_host, s.smtp_port, s.smtp_security, s.imap_host,
    s.imap_port, s.imap_security, s.spam_folder, credential.ciphertext
  from public.mailbox_servers s
  join public.mailbox_credentials credential using (mailbox_id, organization_id)
  join public.mailboxes mailbox on mailbox.id = s.mailbox_id and mailbox.organization_id = s.organization_id
  where s.mailbox_id = p_mailbox and s.organization_id = p_org and mailbox.provider = 'smtp';
$$;

revoke all on function public.save_smtp_mailbox(uuid, uuid, text, text, text, jsonb),
  public.read_smtp_mailbox_config(uuid, uuid) from public, anon, authenticated;
grant execute on function public.save_smtp_mailbox(uuid, uuid, text, text, text, jsonb),
  public.read_smtp_mailbox_config(uuid, uuid) to service_role;
