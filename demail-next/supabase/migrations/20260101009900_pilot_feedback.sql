-- Feedback records a preference only. The operator still closes expired orders manually.
create table public.pilot_feedback (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  order_id uuid not null references public.outreach_orders(id) on delete cascade,
  actor uuid references auth.users(id) on delete set null,
  answer text not null check (answer in ('continue','undecided','price','results','setup','timing','other')),
  created_at timestamptz not null default clock_timestamp()
);
create index pilot_feedback_latest on public.pilot_feedback(order_id,created_at desc,id desc);
create index pilot_feedback_org on public.pilot_feedback(organization_id,created_at);
alter table public.pilot_feedback enable row level security;
revoke all on public.pilot_feedback from public,anon,authenticated,service_role;
grant select on public.pilot_feedback to authenticated, service_role;
create policy pilot_feedback_owner on public.pilot_feedback for select to authenticated using (
  public.has_org_role(organization_id,array['owner']::public.member_role[]) and
  exists (select from public.outreach_orders o where o.organization_id=pilot_feedback.organization_id and o.id=pilot_feedback.order_id)
);

create function public.save_pilot_feedback(p_org uuid,p_order uuid,p_previous uuid,p_answer text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  previous public.pilot_feedback;
begin
  if public.can_write_org(p_org) is not true or not exists (
    select from public.organization_members m join public.organizations w on w.id=m.organization_id
    where m.organization_id=p_org and m.user_id=auth.uid() and m.role='owner' and w.agency_id is null
  ) then return false; end if;
  perform 1 from public.outreach_orders where organization_id=p_org and id=p_order
    and status='paid' and paid_at<=now() and paid_at+days*interval '24 hours'>now() for update;
  if not found then return false; end if;
  select * into previous from public.pilot_feedback where order_id=p_order and organization_id=p_org
    order by created_at desc,id desc limit 1;
  if previous.answer=p_answer then return true; end if;
  if previous.id is distinct from p_previous then return false; end if;
  insert into public.pilot_feedback(organization_id,order_id,actor,answer)
    values(p_org,p_order,auth.uid(),p_answer);
  return true;
end;
$$;
revoke all on function public.save_pilot_feedback(uuid,uuid,uuid,text) from public,anon,service_role;
grant execute on function public.save_pilot_feedback(uuid,uuid,uuid,text) to authenticated;

-- Order visibility and the time window come from the same paid record.
create function public.pilot_results(p_org uuid,p_order uuid)
returns table(sent bigint,repliers bigint,meetings bigint)
language sql stable security invoker set search_path = '' as $$
  with period as (
    select organization_id,paid_at as lo,least(now(),paid_at+days*interval '24 hours') as hi
    from public.outreach_orders where organization_id=p_org and id=p_order
      and status in ('paid','closed') and paid_at<=now()
  )
  select
    (select count(*) from public.messages m where m.organization_id=p.organization_id
      and m.status='sent' and m.sent_at>=p.lo and m.sent_at<p.hi),
    (select count(distinct t.contact_id) from public.threads t join public.thread_messages m
      on t.id=m.thread_id and t.organization_id=m.organization_id
      where t.organization_id=p.organization_id and t.campaign_id is not null
        and m.direction='in' and m.kind='reply' and m.sent_at>=p.lo and m.sent_at<p.hi),
    (select count(*) from public.meetings m where m.organization_id=p.organization_id
      and m.campaign_id is not null and m.status not in ('canceled','no_show')
      and m.created_at>=p.lo and m.created_at<p.hi)
  from period p;
$$;
revoke all on function public.pilot_results(uuid,uuid) from public,anon,service_role;
grant execute on function public.pilot_results(uuid,uuid) to authenticated;
