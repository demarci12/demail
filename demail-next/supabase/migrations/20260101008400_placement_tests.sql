-- Inbox placement tests: one short email from a chosen mailbox to the workspace's other mailboxes, and where each copy landed.
create table public.placement_tests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  sender_mailbox_id uuid not null references public.mailboxes (id) on delete cascade,
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{20,64}$'),
  subject text not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index placement_tests_org_idx on public.placement_tests (organization_id, created_at desc);
create index placement_tests_sender_idx on public.placement_tests (sender_mailbox_id, created_at desc);

-- placement stays null until the recipient mailbox's sync finds the message.
create table public.placement_test_results (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  test_id uuid not null references public.placement_tests (id) on delete cascade,
  recipient_mailbox_id uuid not null references public.mailboxes (id) on delete cascade,
  recipient_provider text not null check (recipient_provider in ('google', 'microsoft', 'other')),
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed')),
  error text check (char_length(error) <= 300),
  rfc_message_id text,
  sent_at timestamptz,
  placement text check (placement in ('inbox', 'spam', 'other')),
  placed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (test_id, recipient_mailbox_id)
);
create index placement_test_results_org_idx on public.placement_test_results (organization_id);
create index placement_test_results_open_idx on public.placement_test_results (recipient_mailbox_id, created_at) where placement is null;

create trigger placement_tests_org_lock before update on public.placement_tests for each row execute function public.prevent_org_change();
create trigger placement_test_results_org_lock before update on public.placement_test_results for each row execute function public.prevent_org_change();

-- Members read their workspace's tests; every write goes through the service role.
alter table public.placement_tests enable row level security;
alter table public.placement_test_results enable row level security;
create policy placement_tests_select on public.placement_tests for select to authenticated using (public.is_org_member(organization_id));
create policy placement_test_results_select on public.placement_test_results for select to authenticated using (public.is_org_member(organization_id));
revoke all on public.placement_tests, public.placement_test_results from anon, authenticated;
grant select on public.placement_tests, public.placement_test_results to authenticated;
grant all on public.placement_tests, public.placement_test_results to service_role;
