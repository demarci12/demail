create table public.warmup_content_bank (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  theme text not null,
  subject text not null check (char_length(subject) between 1 and 160),
  turns text[] not null check (cardinality(turns) = 4 and array_position(turns, null) is null),
  subject_key text not null check (subject_key ~ '^[0-9a-f]{64}$'),
  opening_key text not null check (opening_key ~ '^[0-9a-f]{64}$'),
  unique (organization_id, subject_key),
  unique (organization_id, opening_key)
);
alter table public.warmup_content_bank enable row level security;
revoke all on table public.warmup_content_bank from public, anon, authenticated, service_role;
grant select on table public.warmup_content_bank to service_role;

create function public.save_reviewed_warmup_thread(
  p_org uuid, p_theme text, p_subject text, p_turns text[], p_subject_key text, p_opening_key text
) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.organizations where id = p_org for no key update;
  if not found or (select count(*) from public.warmup_content_bank where organization_id = p_org) >= 500 then
    return false;
  end if;
  insert into public.warmup_content_bank (organization_id, theme, subject, turns, subject_key, opening_key)
  values (p_org, p_theme, p_subject, p_turns, p_subject_key, p_opening_key)
  on conflict do nothing;
  return found;
end;
$$;
revoke all on function public.save_reviewed_warmup_thread(uuid, text, text, text[], text, text) from public, anon, authenticated;
grant execute on function public.save_reviewed_warmup_thread(uuid, text, text, text[], text, text) to service_role;

create function public.warmup_content_recency(p_org uuid, p_mailbox_ids uuid[], p_keys text[])
returns table (library_key text, created_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select t.library_key, max(t.created_at)
  from public.warmup_threads t
  where t.organization_id = p_org and t.library_key = any(p_keys)
    and (t.initiator_mailbox_id = any(p_mailbox_ids) or t.partner_mailbox_id = any(p_mailbox_ids))
  group by t.library_key;
$$;
revoke all on function public.warmup_content_recency(uuid, uuid[], text[]) from public, anon, authenticated, service_role;
grant execute on function public.warmup_content_recency(uuid, uuid[], text[]) to service_role;
