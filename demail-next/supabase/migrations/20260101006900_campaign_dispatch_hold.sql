create table public.campaign_dispatch_control (
  singleton boolean primary key default true check (singleton),
  held boolean not null default false
);

insert into public.campaign_dispatch_control default values;
alter table public.campaign_dispatch_control enable row level security;
revoke all on public.campaign_dispatch_control from public, anon, authenticated, service_role;
grant select, update (held) on public.campaign_dispatch_control to service_role;

create function public.claim_campaign_work(batch integer, supports_branch boolean) returns setof public.campaign_contacts
language sql security invoker set search_path = ''
as $$
  with dispatch as materialized (
    select singleton from public.campaign_dispatch_control where singleton and not held for share
  ), due as (
    select cc.id
    from public.campaign_contacts cc
    join public.campaigns c on c.id = cc.campaign_id and c.organization_id = cc.organization_id
    where c.status = 'active' and cc.status = 'active' and cc.next_send_at <= now()
      and exists (select 1 from dispatch)
      and (supports_branch or not exists (
        select 1 from public.campaign_steps step
        where step.campaign_id = c.id and step.organization_id = c.organization_id and step.type = 'branch'
      ))
    order by cc.next_send_at
    limit greatest(batch, 0)
    for update of cc skip locked
  )
  update public.campaign_contacts cc
  set next_send_at = now() + interval '10 minutes'
  from due where cc.id = due.id
  returning cc.*;
$$;

revoke all on function public.claim_campaign_work(integer, boolean) from public, anon, authenticated, service_role;

create or replace function public.claim_send_batch(batch integer) returns setof public.campaign_contacts
language sql security definer set search_path = ''
as $$ select * from public.claim_campaign_work(batch, true); $$;

create or replace function public.claim_due_enrollments(batch integer) returns setof public.campaign_contacts
language sql security definer set search_path = ''
as $$ select * from public.claim_campaign_work(batch, false); $$;

create function public.check_campaign_dispatch_hold() returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  perform singleton from public.campaign_dispatch_control where singleton and not held for share;
  if not found then return null; end if;
  return new;
end;
$$;

revoke all on function public.check_campaign_dispatch_hold() from public, anon, authenticated;
create trigger messages_campaign_dispatch_hold before insert on public.messages
for each row when (new.status = 'queued')
execute function public.check_campaign_dispatch_hold();
