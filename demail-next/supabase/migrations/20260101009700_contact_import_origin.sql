-- Store the declaration at creation only. Never infer permission from a CSV header.
alter table public.contacts add column import_origin jsonb
  check (jsonb_typeof(import_origin) = 'object' and octet_length(import_origin::text) <= 4096);

-- An address change cannot carry the old address's permission or evidence forward.
create function public.protect_contact_origin() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if lower(old.email) is distinct from lower(new.email) and old.import_origin is not null then
    new.import_origin := null;
    new.subscribed := false;
  elsif old.import_origin is distinct from new.import_origin then
    raise sqlstate 'PT409' using message = 'Original import details cannot be replaced';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_contact_origin() from public, anon, authenticated;
create trigger contacts_protect_origin before update of email, import_origin on public.contacts
  for each row execute function public.protect_contact_origin();

-- Extend the 009000 import in one transaction. Re-imports only update profile fields.
create function public.import_contact_batch_with_origin(p_org uuid, p_rows jsonb, p_origin jsonb)
returns table (created integer, updated integer, skipped integer)
language plpgsql security invoker set search_path = ''
as $$
declare
  candidate record;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 500 then
    raise sqlstate 'PT400' using message = 'Expected up to 500 contact rows';
  end if;
  if current_user <> 'service_role' and not public.can_write_org(p_org) then
    raise insufficient_privilege using message = 'Workspace access required';
  end if;

  if p_origin is not null then
    if jsonb_typeof(p_origin) <> 'object'
      or p_origin - array['source','country','collected_on','permission','reference'] <> '{}'::jsonb
      or jsonb_typeof(p_origin->'source') is distinct from 'string'
      or char_length(btrim(p_origin->>'source')) not between 1 and 160
      or p_origin->>'source' ~ '[[:cntrl:]]'
      or coalesce(p_origin->>'permission','') not in ('review','consent','other')
      or (p_origin->>'permission' <> 'review' and not (p_origin ? 'reference'))
      or (p_origin ? 'reference' and (jsonb_typeof(p_origin->'reference') <> 'string'
        or char_length(btrim(p_origin->>'reference')) not between 1 and 160
        or p_origin->>'reference' ~ '[[:cntrl:]]'))
      or (p_origin ? 'country' and coalesce(p_origin->>'country','') !~ '^[A-Z]{2}$')
      or (p_origin ? 'collected_on' and (coalesce(p_origin->>'collected_on','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        or (p_origin->>'collected_on')::date > (now() at time zone 'UTC')::date)) then
      raise sqlstate 'PT400' using message = 'Invalid import source or permission record';
    end if;
  end if;

  created := 0;
  updated := 0;
  skipped := 0;
  for candidate in
    select lower(btrim(row.email)) as email, nullif(row.first_name, '') as first_name,
      nullif(row.last_name, '') as last_name, nullif(row.company, '') as company,
      nullif(row.phone, '') as phone, coalesce(row.custom, '{}'::jsonb) as custom,
      case when public.is_timezone(row.timezone) then row.timezone end as timezone
    from jsonb_to_recordset(p_rows) as row(email text, first_name text, last_name text, company text, phone text, custom jsonb, timezone text)
    order by 1
  loop
    if exists (
      select 1 from public.suppressed_recipients suppressed
      where suppressed.organization_id = p_org and lower(suppressed.email) = candidate.email
        and (suppressed.expires_at is null or suppressed.expires_at > now())
    ) then
      skipped := skipped + 1;
      continue;
    end if;

    insert into public.contacts (organization_id, email, first_name, last_name, company, phone, custom_fields, timezone, import_origin, subscribed)
    values (p_org, candidate.email, candidate.first_name, candidate.last_name, candidate.company, candidate.phone, candidate.custom, candidate.timezone,
      p_origin, (p_origin->>'permission') is distinct from 'review')
    on conflict (organization_id, lower(email)) do nothing;
    if found then
      created := created + 1;
      continue;
    end if;

    update public.contacts contact
    set first_name = coalesce(candidate.first_name, contact.first_name),
        last_name = coalesce(candidate.last_name, contact.last_name),
        company = coalesce(candidate.company, contact.company),
        phone = coalesce(candidate.phone, contact.phone),
        timezone = coalesce(candidate.timezone, contact.timezone),
        custom_fields = contact.custom_fields || candidate.custom
    where contact.organization_id = p_org and lower(contact.email) = candidate.email;
    if found then
      updated := updated + 1;
    else
      skipped := skipped + 1;
    end if;
  end loop;
  return next;
end;
$$;
revoke all on function public.import_contact_batch_with_origin(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.import_contact_batch_with_origin(uuid,jsonb,jsonb) to authenticated, service_role;

-- Preserve existing callers and SQL clients without making the new argument ambiguous.
create or replace function public.import_contact_batch(p_org uuid, p_rows jsonb)
returns table (created integer, updated integer, skipped integer)
language sql security invoker set search_path = ''
as $$
  select * from public.import_contact_batch_with_origin(p_org, p_rows, null);
$$;
