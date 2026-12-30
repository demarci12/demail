-- Only the import server actions can access this ledger. No uploaded cells are retained.
create table public.contact_import_checkpoints (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor uuid not null references auth.users(id) on delete cascade,
  plan text not null,
  hashes text[] not null,
  block_batches integer not null,
  label_id uuid,
  label_hash bytea,
  origin_hash text not null,
  next_batch integer not null default 0,
  created integer not null default 0,
  updated integer not null default 0,
  skipped integer not null default 0,
  blocked integer not null default 0,
  tagged integer not null default 0,
  touched_at timestamptz not null default now(),
  unique (organization_id, actor, plan)
);
alter table public.contact_import_checkpoints enable row level security;
revoke all on public.contact_import_checkpoints from public, anon, authenticated;
grant select,insert,update,delete on public.contact_import_checkpoints to service_role;
create index contact_import_checkpoint_actor on public.contact_import_checkpoints(actor, touched_at);

create function public.open_contact_import(
  p_org uuid, p_actor uuid, p_hashes text[], p_blocks integer, p_label text,
  p_origin jsonb, p_source text, p_restart uuid
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  fingerprint text;
  job public.contact_import_checkpoints%rowtype;
  target uuid;
  stale boolean := false;
begin
  -- The action checks can_write_org with the user's session. Lock the
  -- client relationship and current direct or inherited writer for this batch.
  perform 1 from public.organizations o join public.organization_members m
    on m.organization_id in (o.id, o.agency_id)
    where o.id = p_org and m.user_id = p_actor and m.role in ('owner','admin','member')
    for share of o, m;
  if not found then raise insufficient_privilege using message = 'Workspace access required'; end if;
  if p_hashes is null or cardinality(p_hashes) not between 1 and 5000 or p_blocks is null
    or p_blocks not between 0 and cardinality(p_hashes)
    or exists(select from unnest(p_hashes) h where h is null or h !~ '^[0-9a-f]{64}$')
    or p_source is null or p_source !~ '^[0-9a-f]{64}$' then
    raise sqlstate 'PT400' using message = 'Invalid import plan';
  end if;
  fingerprint := encode(sha256(convert_to(jsonb_build_array(p_hashes,p_blocks,p_label,p_origin,p_source)::text,'UTF8')),'hex');
  -- Serialize simultaneous starts, including retries of an explicit restart.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text || p_actor::text,0));
  select * into job from public.contact_import_checkpoints
    where organization_id = p_org and actor = p_actor and plan = fingerprint for update;
  if job.label_id is not null then
    perform 1 from public.labels where id = job.label_id and organization_id = p_org
      and sha256(convert_to(lower(name),'UTF8')) = job.label_hash for share;
    stale := not found;
  end if;
  if p_restart is not null then
    if job.id is distinct from p_restart or (not stale and job.next_batch <> cardinality(job.hashes)) then
      raise sqlstate 'PT409' using message = 'Refresh import status';
    end if;
    delete from public.contact_import_checkpoints where id = job.id;
    job.id := null;
    stale := false;
  end if;
  if job.id is null then
    if p_label is not null then
      insert into public.labels(organization_id,name) values (p_org,p_label) on conflict do nothing;
      select id into strict target from public.labels where organization_id = p_org and lower(name) = lower(p_label) for share;
    end if;
    insert into public.contact_import_checkpoints(organization_id,actor,plan,hashes,block_batches,label_id,label_hash,origin_hash)
    values (p_org,p_actor,fingerprint,p_hashes,p_blocks,target,sha256(convert_to(lower(p_label),'UTF8')),
      encode(sha256(convert_to(coalesce(p_origin::text,'null'),'UTF8')),'hex')) returning * into job;
  end if;
  return (case when stale then '{"stale":true}'::jsonb else '{}'::jsonb end) || (to_jsonb(job) - array['organization_id','actor','plan','hashes','label_hash','origin_hash','touched_at','block_batches']);
end;
$$;

create function public.apply_contact_import(
  p_org uuid, p_actor uuid, p_job uuid, p_index integer, p_hash text, p_rows jsonb, p_origin jsonb, p_reason text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  job public.contact_import_checkpoints%rowtype;
  outcome record;
  linked integer := 0;
begin
  -- The action checks can_write_org with the user's session. Lock the
  -- client relationship and current direct or inherited writer for this batch.
  perform 1 from public.organizations o join public.organization_members m
    on m.organization_id in (o.id, o.agency_id)
    where o.id = p_org and m.user_id = p_actor and m.role in ('owner','admin','member')
    for share of o, m;
  if not found then raise insufficient_privilege using message = 'Workspace access required'; end if;
  select * into job from public.contact_import_checkpoints
    where organization_id = p_org and actor = p_actor and id = p_job for update;
  if not found or p_index is null or p_index < 0 or p_index > job.next_batch or p_index >= cardinality(job.hashes)
    or p_hash is distinct from job.hashes[p_index+1]
    or encode(sha256(convert_to(coalesce(p_origin::text,'null'),'UTF8')),'hex') <> job.origin_hash then
    raise sqlstate 'PT409' using message = 'Import changed';
  end if;
  if p_index = job.next_batch then
    if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
      raise sqlstate 'PT400' using message = 'Invalid batch';
    end if;
    if (p_index < job.block_batches) <> (p_reason is not null) then raise sqlstate 'PT400' using message = 'Invalid batch type'; end if;
    if p_index < job.block_batches then
      insert into public.suppressed_recipients(organization_id,email,source,reason)
        select p_org,address,'import',p_reason from jsonb_array_elements_text(p_rows) address order by address
        on conflict (organization_id,lower(email)) do update set expires_at = null where suppressed_recipients.expires_at is not null;
      update public.contacts set subscribed = false where organization_id = p_org and subscribed
        and lower(email) in (select jsonb_array_elements_text(p_rows));
      job.blocked := job.blocked + jsonb_array_length(p_rows);
    else
      if job.label_id is not null then
        perform 1 from public.labels where id = job.label_id and organization_id = p_org
          and sha256(convert_to(lower(name),'UTF8')) = job.label_hash for share;
        if not found then raise sqlstate 'PT409' using message = 'Import label removed'; end if;
      end if;
      select * into strict outcome from public.import_contact_batch_with_origin(p_org,p_rows,p_origin);
      if job.label_id is not null then
        insert into public.contact_labels(organization_id,contact_id,label_id)
          select p_org,c.id,job.label_id from public.contacts c
          where c.organization_id = p_org and lower(c.email) in (select r->>'email' from jsonb_array_elements(p_rows) r)
            and not exists (select 1 from public.suppressed_recipients s where s.organization_id = p_org
              and lower(s.email) = lower(c.email) and (s.expires_at is null or s.expires_at > now()))
          on conflict do nothing;
        get diagnostics linked = row_count;
      end if;
      job.created := job.created + outcome.created;
      job.updated := job.updated + outcome.updated;
      job.skipped := job.skipped + outcome.skipped;
    end if;
    update public.contact_import_checkpoints set next_batch = job.next_batch + 1,
      created = job.created, updated = job.updated, skipped = job.skipped, blocked = job.blocked,
      tagged = job.tagged + linked, touched_at = now() where id = job.id returning * into job;
  end if;
  return to_jsonb(job) - array['organization_id','actor','plan','hashes','label_hash','origin_hash','touched_at','block_batches'];
end;
$$;
revoke all on function public.open_contact_import(uuid,uuid,text[],integer,text,jsonb,text,uuid),
  public.apply_contact_import(uuid,uuid,uuid,integer,text,jsonb,jsonb,text) from public,anon,authenticated;
grant execute on function public.open_contact_import(uuid,uuid,text[],integer,text,jsonb,text,uuid),
  public.apply_contact_import(uuid,uuid,uuid,integer,text,jsonb,jsonb,text) to service_role;
