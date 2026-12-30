-- Existing timestamp-only checkpoints retain strict "after" semantics. A deleted
-- message must not erase the tie-breaker, so the UUID is deliberately not an FK.
alter table public.crm_connections add column push_cursor_id uuid,
  add column pull_after text check (char_length(pull_after) between 1 and 2048);
create index thread_messages_crm_reply_order on public.thread_messages (organization_id, created_at, id)
  where direction = 'in' and kind = 'reply';

create function public.crm_reply_page(p_org uuid, p_lease timestamptz)
returns table (id uuid, thread_id uuid, from_email text, subject text, body_text text, sent_at timestamptz, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select m.id, m.thread_id, m.from_email, m.subject, m.body_text, m.sent_at, m.created_at
  from public.crm_connections c
  join public.thread_messages m on m.organization_id = c.organization_id
  where c.organization_id = p_org and c.provider = 'hubspot' and c.enabled and c.push_replies
    and c.lease_until = p_lease and c.lease_until > now()
    and m.direction = 'in' and m.kind = 'reply'
    and (m.created_at, m.id) > (c.push_cursor, coalesce(c.push_cursor_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid))
  order by m.created_at, m.id
  limit 25;
$$;
revoke all on function public.crm_reply_page(uuid,timestamptz) from public, anon, authenticated;
grant execute on function public.crm_reply_page(uuid,timestamptz) to service_role;

-- Check current settings and credential generation without returning token material.
create function public.crm_sync_allowed(p_org uuid, p_lease timestamptz, p_portal text, p_credential_at timestamptz, p_push boolean)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select exists (
    select from public.crm_connections c join public.crm_credentials k using (organization_id,provider)
    where c.organization_id=p_org and c.provider='hubspot' and c.enabled and (case when p_push then c.push_replies else c.pull_contacts end)
      and c.lease_until=p_lease and c.lease_until>now() and c.portal_id is not distinct from p_portal
      and k.updated_at=p_credential_at
  );
$$;

-- A rejected reply and its checkpoint must settle together, or neither is saved.
create function public.crm_settle_reply(p_org uuid, p_lease timestamptz, p_message uuid, p_rejected boolean)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
  head record;
begin
  perform 1 from public.crm_connections where organization_id=p_org and provider='hubspot'
    and lease_until=p_lease and enabled and push_replies for update;
  if not found then return false; end if;
  select id,created_at into head from public.crm_reply_page(p_org,p_lease) order by created_at,id limit 1;
  if not found or head.id is distinct from p_message or p_rejected is null then return false; end if;
  if p_rejected then
    insert into public.crm_push_skips(organization_id,provider,message_id) values(p_org,'hubspot',p_message)
    on conflict(message_id,provider) do nothing;
  end if;
  update public.crm_connections set push_cursor=head.created_at,push_cursor_id=head.id
    where organization_id=p_org and provider='hubspot';
  return true;
end;
$$;
revoke all on function public.crm_sync_allowed(uuid,timestamptz,text,timestamptz,boolean),
  public.crm_settle_reply(uuid,timestamptz,uuid,boolean) from public,anon,authenticated;
grant execute on function public.crm_sync_allowed(uuid,timestamptz,text,timestamptz,boolean),
  public.crm_settle_reply(uuid,timestamptz,uuid,boolean) to service_role;

-- Apply one provider page atomically, including new-contact labels and links.
create function public.crm_apply_contacts(p_org uuid, p_lease timestamptz, p_portal text, p_credential_at timestamptz, p_rows jsonb)
returns integer language plpgsql security invoker set search_path = ''
as $$
declare
  target uuid;
  contact uuid;
  item record;
  added integer := 0;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 100 then
    raise sqlstate 'PT400' using message='Invalid CRM page';
  end if;
  select c.label_id into target from public.crm_connections c
    join public.crm_credentials k using (organization_id,provider)
    where c.organization_id=p_org and c.provider='hubspot' and c.enabled and c.pull_contacts
      and c.lease_until=p_lease and c.lease_until>now() and c.portal_id is not distinct from p_portal
      and k.updated_at=p_credential_at for share of c,k;
  if not found then raise sqlstate 'PT409' using message='CRM connection changed'; end if;

  for item in select * from jsonb_to_recordset(p_rows) r(
    external_id text,email text,first_name text,last_name text,company text,phone text,opted_out boolean
  ) order by lower(email),external_id loop
    insert into public.contacts(organization_id,email,first_name,last_name,company,phone,subscribed)
      values(p_org,lower(item.email),item.first_name,item.last_name,item.company,item.phone,not item.opted_out)
      on conflict (organization_id,lower(email)) do nothing returning id into contact;
    if found then
      added := added+1;
      if target is not null then
        insert into public.contact_labels(organization_id,contact_id,label_id) values(p_org,contact,target)
          on conflict do nothing;
      end if;
    else
      select id into strict contact from public.contacts where organization_id=p_org and lower(email)=lower(item.email) for update;
      update public.contacts c set
        first_name=case when nullif(btrim(c.first_name),'') is null then coalesce(item.first_name,c.first_name) else c.first_name end,
        last_name=case when nullif(btrim(c.last_name),'') is null then coalesce(item.last_name,c.last_name) else c.last_name end,
        company=case when nullif(btrim(c.company),'') is null then coalesce(item.company,c.company) else c.company end,
        phone=case when nullif(btrim(c.phone),'') is null then coalesce(item.phone,c.phone) else c.phone end,
        subscribed=c.subscribed and not item.opted_out
      where c.id=contact and c.organization_id=p_org and (
        (c.subscribed and item.opted_out)
        or (nullif(btrim(c.first_name),'') is null and item.first_name is not null)
        or (nullif(btrim(c.last_name),'') is null and item.last_name is not null)
        or (nullif(btrim(c.company),'') is null and item.company is not null)
        or (nullif(btrim(c.phone),'') is null and item.phone is not null));
    end if;
    -- Do not take a HubSpot ID already linked to a different local contact.
    insert into public.crm_contact_links(organization_id,provider,contact_id,external_id)
      select p_org,'hubspot',contact,item.external_id where not exists (
        select from public.crm_contact_links where organization_id=p_org and provider='hubspot'
          and external_id=item.external_id and contact_id<>contact)
      on conflict(contact_id,provider) do update set external_id=excluded.external_id,synced_at=now()
      where crm_contact_links.organization_id=p_org;
  end loop;
  return added;
end;
$$;
revoke all on function public.crm_apply_contacts(uuid,timestamptz,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.crm_apply_contacts(uuid,timestamptz,text,timestamptz,jsonb) to service_role;

-- Serialize setup and teardown with page writes, even for first-time connections.
create function public.crm_configure_hubspot(p_org uuid, p_actor uuid, p_disconnect boolean, p_portal text, p_ciphertext text, p_hint text)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  previous public.crm_connections%rowtype;
  replacing boolean;
begin
  perform 1 from public.organizations o join public.organization_members m
    on m.organization_id in (o.id,o.agency_id)
    where o.id=p_org and m.user_id=p_actor and m.role in ('owner','admin') for share of o,m;
  if not found then raise insufficient_privilege using message='Workspace administrator required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hubspot:' || p_org::text,0));
  select * into previous from public.crm_connections where organization_id=p_org and provider='hubspot' for update;
  if p_disconnect then
    delete from public.crm_contact_links where organization_id=p_org and provider='hubspot';
    delete from public.crm_connections where organization_id=p_org and provider='hubspot';
    return;
  end if;
  if p_disconnect is null or nullif(p_ciphertext,'') is null then
    raise sqlstate 'PT400' using message='Missing connection details';
  end if;
  if previous.lease_until > now() then raise sqlstate 'PT409' using message='Sync in progress'; end if;
  if previous.organization_id is not null and nullif(p_portal,'') is null then
    raise sqlstate 'PT422' using message='Portal identity unavailable';
  end if;
  replacing := previous.organization_id is not null and previous.portal_id is distinct from p_portal;
  if replacing then
    delete from public.crm_contact_links where organization_id=p_org and provider='hubspot';
    delete from public.crm_push_skips where organization_id=p_org and provider='hubspot';
  end if;
  insert into public.crm_connections as c(organization_id,provider,portal_id)
    values(p_org,'hubspot',p_portal)
    on conflict(organization_id,provider) do update set
      portal_id=excluded.portal_id,enabled=true,next_sync_at=now(),last_error=null,consecutive_errors=0,lease_until=null,
      pull_cursor=case when replacing then null else c.pull_cursor end,
      pull_after=case when replacing then null else c.pull_after end,
      push_cursor=case when replacing then now() else c.push_cursor end,
      push_cursor_id=case when replacing then null else c.push_cursor_id end,
      last_synced_at=case when replacing then null else c.last_synced_at end;
  insert into public.crm_credentials(organization_id,provider,ciphertext,key_hint)
    values(p_org,'hubspot',p_ciphertext,p_hint)
    on conflict(organization_id,provider) do update set ciphertext=excluded.ciphertext,key_hint=excluded.key_hint;
end;
$$;

-- An in-flight provider response must not recreate links after disconnection.
create function public.crm_update_link(p_org uuid,p_lease timestamptz,p_contact uuid,p_external text,p_remove boolean)
returns boolean language plpgsql security invoker set search_path = ''
as $$
begin
  perform 1 from public.crm_connections where organization_id=p_org and provider='hubspot'
    and lease_until=p_lease and lease_until>now() and enabled and push_replies for share;
  if not found then return false; end if;
  perform 1 from public.contacts where organization_id=p_org and id=p_contact for key share;
  if not found then return false; end if;
  if p_remove then
    delete from public.crm_contact_links where organization_id=p_org and provider='hubspot'
      and contact_id=p_contact and external_id=p_external;
  else
    insert into public.crm_contact_links(organization_id,provider,contact_id,external_id)
      values(p_org,'hubspot',p_contact,p_external)
      on conflict(contact_id,provider) do update set external_id=excluded.external_id,synced_at=now()
      where crm_contact_links.organization_id=p_org;
  end if;
  return true;
end;
$$;
revoke all on function public.crm_configure_hubspot(uuid,uuid,boolean,text,text,text),
  public.crm_update_link(uuid,timestamptz,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.crm_configure_hubspot(uuid,uuid,boolean,text,text,text),
  public.crm_update_link(uuid,timestamptz,uuid,text,boolean) to service_role;
