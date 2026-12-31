-- Keep message attribution when a sender has already reserved this variant.
-- The messages_variant_fk check takes a key-share lock. Read history in a
-- separate statement after acquiring the conflicting row lock.
create function public.remove_campaign_variant(p_org uuid, p_campaign uuid, p_variant uuid)
returns text language plpgsql security invoker set search_path = '' as $$
begin
  if public.can_write_org(p_org) is not true then
    raise sqlstate 'PT404' using message = 'Variant not found';
  end if;
  perform 1 from public.campaigns
    where organization_id = p_org and id = p_campaign and status <> 'active' for update;
  if not found then raise sqlstate 'PT409' using message = 'Reload the campaign before editing'; end if;

  perform 1 from public.campaign_steps s join public.campaign_step_variants v
    on v.organization_id = s.organization_id and v.step_id = s.id
    where s.organization_id = p_org and s.campaign_id = p_campaign and v.id = p_variant
    for update of s, v;
  if not found then raise sqlstate 'PT404' using message = 'Variant not found'; end if;

  if exists (select from public.messages where organization_id = p_org and variant_id = p_variant) then
    update public.campaign_step_variants set active = false where organization_id = p_org and id = p_variant;
    if found then return 'archived'; end if;
  else
    delete from public.campaign_step_variants where organization_id = p_org and id = p_variant;
    if found then return 'deleted'; end if;
  end if;
  raise sqlstate 'PT409' using message = 'Could not remove the variant';
end;
$$;
revoke all on function public.remove_campaign_variant(uuid,uuid,uuid) from public, anon, service_role;
grant execute on function public.remove_campaign_variant(uuid,uuid,uuid) to authenticated;

-- Older clients can still delete unused drafts. A direct DELETE already
-- holds the row lock. Leave parent step cascades to their existing FKs.
create function public.guard_variant_history()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select from public.campaign_steps where id = old.step_id and organization_id = old.organization_id)
     and exists (select from public.messages where variant_id = old.id and organization_id = old.organization_id) then
    raise sqlstate 'PT409' using message = 'Archive variants with message history instead';
  end if;
  return old;
end;
$$;
revoke all on function public.guard_variant_history() from public, anon, authenticated;
create trigger preserve_variant_history before delete on public.campaign_step_variants
  for each row execute function public.guard_variant_history();
