-- CRM pipeline (Warmbly WB deals/pipelines/tasks): pipelines of stages, deals that end won or lost, and follow-up tasks on a deal.

-- Templates follow the workspace write rule (viewers and unverified sessions under required 2FA cannot write), like every other table.
alter policy email_templates_insert on public.email_templates with check (public.can_write_org(organization_id));
alter policy email_templates_update on public.email_templates
  using (public.can_write_org(organization_id)) with check (public.can_write_org(organization_id));
alter policy email_templates_delete on public.email_templates using (public.can_write_org(organization_id));

create table public.pipelines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);
create unique index pipelines_org_name_key on public.pipelines (organization_id, lower(name));

create table public.pipeline_stages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  pipeline_id uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  color text not null default '#0284c7' check (color ~* '^#[0-9a-f]{6}$'),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, pipeline_id),
  foreign key (pipeline_id, organization_id) references public.pipelines(id, organization_id) on delete cascade
);
create index pipeline_stages_pipeline_idx on public.pipeline_stages (pipeline_id, position);

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  pipeline_id uuid not null,
  stage_id uuid not null,
  contact_id uuid references public.contacts(id) on delete set null,
  campaign_id uuid references public.campaigns(id) on delete set null,
  thread_id uuid references public.threads(id) on delete set null,
  name text not null check (char_length(name) between 1 and 160),
  value numeric(14,2) check (value is null or value >= 0),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'open' check (status in ('open', 'won', 'lost')),
  expected_close_date date,
  won_at timestamptz,
  lost_at timestamptz,
  lost_reason text check (lost_reason is null or char_length(lost_reason) <= 500),
  notes text check (notes is null or char_length(notes) <= 5000),
  owner_id uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id),
  foreign key (pipeline_id, organization_id) references public.pipelines(id, organization_id) on delete cascade,
  foreign key (stage_id, pipeline_id) references public.pipeline_stages(id, pipeline_id)
);
create index deals_org_status_idx on public.deals (organization_id, status, updated_at desc);
create index deals_stage_idx on public.deals (stage_id, status);
create index deals_contact_idx on public.deals (contact_id) where contact_id is not null;
create index deals_campaign_idx on public.deals (campaign_id, status) where campaign_id is not null;

create table public.deal_tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  deal_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  due_at timestamptz,
  done_at timestamptz,
  assigned_to uuid,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (deal_id, organization_id) references public.deals(id, organization_id) on delete cascade
);
create index deal_tasks_open_idx on public.deal_tasks (organization_id, due_at) where done_at is null;
create index deal_tasks_deal_idx on public.deal_tasks (deal_id, created_at);

-- A deal may only point at a contact, campaign or thread of its own workspace.
create function public.deals_check_refs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.contact_id is not null and not exists (select 1 from public.contacts c where c.id = new.contact_id and c.organization_id = new.organization_id) then
    raise exception 'contact belongs to another workspace' using errcode = '23503';
  end if;
  if new.campaign_id is not null and not exists (select 1 from public.campaigns c where c.id = new.campaign_id and c.organization_id = new.organization_id) then
    raise exception 'campaign belongs to another workspace' using errcode = '23503';
  end if;
  if new.thread_id is not null and not exists (select 1 from public.threads t where t.id = new.thread_id and t.organization_id = new.organization_id) then
    raise exception 'thread belongs to another workspace' using errcode = '23503';
  end if;
  return new;
end;
$$;
create trigger deals_check_refs before insert or update of contact_id, campaign_id, thread_id, organization_id on public.deals
  for each row execute function public.deals_check_refs();

do $$
declare t text;
begin
  foreach t in array array['pipelines', 'pipeline_stages', 'deals', 'deal_tasks'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.prevent_org_change()', t || '_org_lock', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_org_member(organization_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.can_write_org(organization_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.can_write_org(organization_id)) with check (public.can_write_org(organization_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.can_write_org(organization_id))', t || '_delete', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end;
$$;

-- Creates the workspace's first pipeline once, with the stage names the caller passes in its own language; runs with the caller's rights.
create function public.ensure_default_pipeline(p_org uuid, p_name text, p_stages text[]) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  pid uuid;
  i integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('pipeline:' || p_org::text, 0));
  select p.id into pid from public.pipelines p where p.organization_id = p_org order by p.position, p.created_at limit 1;
  if pid is not null then return pid; end if;
  if not public.can_write_org(p_org) then return null; end if;
  insert into public.pipelines (organization_id, name) values (p_org, p_name) returning id into pid;
  for i in 1 .. coalesce(array_length(p_stages, 1), 0) loop
    insert into public.pipeline_stages (organization_id, pipeline_id, name, position) values (p_org, pid, p_stages[i], i);
  end loop;
  return pid;
end;
$$;
revoke all on function public.ensure_default_pipeline(uuid, text, text[]) from public, anon;
grant execute on function public.ensure_default_pipeline(uuid, text, text[]) to authenticated, service_role;
