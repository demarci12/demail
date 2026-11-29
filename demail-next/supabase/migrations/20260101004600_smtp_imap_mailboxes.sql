-- SMTP and IMAP mailboxes. Additive: a release that does not know provider 'smtp' never reads these rows
-- (its sync claim ignores them), and passwords stay sealed in mailbox_credentials like OAuth tokens.
alter table public.mailboxes drop constraint mailboxes_provider_check;
alter table public.mailboxes add constraint mailboxes_provider_check check (provider in ('resend', 'google', 'microsoft', 'smtp'));

-- Server addresses are not secret, so members can read them. Usernames and passwords are sealed elsewhere.
create table public.mailbox_servers (
  mailbox_id uuid primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  smtp_host text not null check (length(smtp_host) between 3 and 253),
  smtp_port integer not null check (smtp_port between 1 and 65535),
  smtp_security text not null check (smtp_security in ('ssl', 'starttls')),
  imap_host text check (imap_host is null or length(imap_host) between 3 and 253),
  imap_port integer check (imap_port is null or imap_port between 1 and 65535),
  imap_security text check (imap_security is null or imap_security in ('ssl', 'starttls')),
  spam_folder text check (spam_folder is null or length(spam_folder) <= 200),
  updated_at timestamptz not null default now(),
  check ((imap_host is null) = (imap_port is null) and (imap_host is null) = (imap_security is null)),
  foreign key (mailbox_id, organization_id) references public.mailboxes (id, organization_id) on delete cascade
);
create trigger mailbox_servers_updated_at before update on public.mailbox_servers
  for each row execute function public.set_updated_at();
create trigger mailbox_servers_org_immutable before update on public.mailbox_servers
  for each row execute function public.prevent_org_change();
alter table public.mailbox_servers enable row level security;
create policy mailbox_servers_select on public.mailbox_servers for select to authenticated
  using (public.is_org_member(organization_id));
revoke all on public.mailbox_servers from anon, authenticated;
grant select on public.mailbox_servers to authenticated;
grant all on public.mailbox_servers to service_role;

-- Sync claims SMTP mailboxes only when an IMAP server is set.
create or replace function public.claim_due_mailbox_syncs(batch integer, p_org uuid default null) returns setof public.mailbox_sync_state
language sql security definer
set search_path = ''
as $$
  with due as (
    select s.mailbox_id
    from public.mailbox_sync_state s
    join public.mailboxes m on m.id = s.mailbox_id
    where m.status = 'active'
      and (
        m.provider in ('google', 'microsoft')
        or (m.provider = 'smtp' and exists (select 1 from public.mailbox_servers v where v.mailbox_id = m.id and v.imap_host is not null))
      )
      and s.next_sync_at <= now()
      and (p_org is null or s.organization_id = p_org)
    order by s.next_sync_at
    limit greatest(batch, 0)
    for update of s skip locked
  )
  update public.mailbox_sync_state s
  set next_sync_at = now() + interval '5 minutes'
  from due
  where s.mailbox_id = due.mailbox_id
  returning s.*;
$$;
