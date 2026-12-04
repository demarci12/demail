create or replace function public.import_contact_batch(p_org uuid, p_rows jsonb)
returns table (created integer, updated integer, skipped integer)
language plpgsql security invoker set search_path = ''
as $$
declare
  candidate record;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 500 then
    raise sqlstate 'PT400' using message = 'Expected up to 500 contact rows';
  end if;
  if current_user <> 'service_role' and not public.is_org_member(p_org) then
    raise insufficient_privilege using message = 'Workspace access required';
  end if;

  created := 0;
  updated := 0;
  skipped := 0;
  for candidate in
    select lower(btrim(row.email)) as email, nullif(row.first_name, '') as first_name,
      nullif(row.last_name, '') as last_name, nullif(row.company, '') as company,
      nullif(row.phone, '') as phone, coalesce(row.custom, '{}'::jsonb) as custom
    from jsonb_to_recordset(p_rows) as row(email text, first_name text, last_name text, company text, phone text, custom jsonb)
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

    insert into public.contacts (organization_id, email, first_name, last_name, company, phone, custom_fields)
    values (p_org, candidate.email, candidate.first_name, candidate.last_name, candidate.company, candidate.phone, candidate.custom)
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

revoke all on function public.import_contact_batch(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.import_contact_batch(uuid, jsonb) to authenticated, service_role;
