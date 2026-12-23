-- Manual invoicing. Only the operator can record payment or close an order.
create table public.outreach_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  requested_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  amount_usd integer not null default 99 check (amount_usd > 0),
  days integer not null default 30 check (days > 0),
  status text not null default 'requested' check (status in ('requested','invoiced','paid','closed','cancelled')),
  paid_at timestamptz,
  check ((status in ('paid','closed')) = (paid_at is not null)),
  check (paid_at is null or paid_at >= created_at)
);
create unique index outreach_orders_current on public.outreach_orders(organization_id)
  where status in ('requested','invoiced','paid');
create index outreach_orders_org_history on public.outreach_orders(organization_id, created_at desc);
create index outreach_orders_requester on public.outreach_orders(requested_by);
alter table public.outreach_orders enable row level security;
revoke all on public.outreach_orders from public, anon, authenticated;
grant select, insert (organization_id) on public.outreach_orders to authenticated;
grant select, update(status, paid_at) on public.outreach_orders to service_role;
-- Direct owners only. An agency owner cannot purchase on behalf of a client.
create policy owner_reads_orders on public.outreach_orders for select to authenticated using (
  public.has_org_role(organization_id, array['owner']::public.member_role[])
  and exists (select 1 from public.organization_members m where m.organization_id = outreach_orders.organization_id
    and m.user_id = (select auth.uid()) and m.role = 'owner')
);
create policy owner_requests_order on public.outreach_orders for insert to authenticated with check (
  requested_by = (select auth.uid())
  and public.has_org_role(organization_id, array['owner']::public.member_role[])
  and exists (select 1 from public.organization_members m where m.organization_id = outreach_orders.organization_id
    and m.user_id = (select auth.uid()) and m.role = 'owner')
);
