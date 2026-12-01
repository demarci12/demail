-- Bearer ticket digests are readable only by the server.
create table public.unsubscribe_tickets (
  digest text primary key check (digest ~ '^[0-9a-f]{64}$'),
  organization_id uuid not null,
  contact_id uuid not null,
  expires_at timestamptz not null,
  foreign key (contact_id, organization_id)
    references public.contacts (id, organization_id) on delete cascade
);
create index unsubscribe_tickets_expiry_idx on public.unsubscribe_tickets (expires_at);
create index unsubscribe_tickets_contact_idx on public.unsubscribe_tickets (contact_id, organization_id);

alter table public.unsubscribe_tickets enable row level security;
revoke all on table public.unsubscribe_tickets from public, anon, authenticated, service_role;
grant select on table public.unsubscribe_tickets to service_role;

create function public.ensure_unsubscribe_ticket(p_digest text, p_org uuid, p_contact uuid, p_anchor timestamptz)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  -- Keep expired deliveries from regaining an already issued bearer after purge.
  if p_anchor <= now() and p_anchor > now() - interval '8760 hours' then
    insert into public.unsubscribe_tickets (digest, organization_id, contact_id, expires_at)
      values (p_digest, p_org, p_contact, now() + interval '8760 hours')
      on conflict (digest) do nothing;
  end if;
  return exists (
    select 1 from public.unsubscribe_tickets
    where digest = p_digest and organization_id = p_org and contact_id = p_contact and expires_at > now()
  );
end;
$$;
revoke all on function public.ensure_unsubscribe_ticket(text, uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.ensure_unsubscribe_ticket(text, uuid, uuid, timestamptz) to service_role;

create function public.apply_unsubscribe_ticket(p_digest text) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  target record;
begin
  select c.id, c.organization_id, c.email into target
    from public.unsubscribe_tickets t
    join public.contacts c on c.id = t.contact_id and c.organization_id = t.organization_id
    where t.digest = p_digest and t.expires_at > now();
  if not found then return false; end if;

  insert into public.suppressed_recipients (organization_id, email, source)
    values (target.organization_id, lower(target.email), 'unsubscribe')
    on conflict (organization_id, lower(email)) do nothing;
  update public.contacts set subscribed = false
    where id = target.id and organization_id = target.organization_id and subscribed;
  update public.campaign_contacts set status = 'stopped', next_send_at = null, error = 'Unsubscribed'
    where contact_id = target.id and organization_id = target.organization_id and status = 'active';
  return true;
end;
$$;
revoke all on function public.apply_unsubscribe_ticket(text) from public, anon, authenticated;
grant execute on function public.apply_unsubscribe_ticket(text) to service_role;

create function public.purge_unsubscribe_tickets() returns void
language sql security definer set search_path = ''
as $$
  delete from public.unsubscribe_tickets where expires_at <= now();
$$;
revoke all on function public.purge_unsubscribe_tickets() from public, anon, authenticated;
grant execute on function public.purge_unsubscribe_tickets() to service_role;
