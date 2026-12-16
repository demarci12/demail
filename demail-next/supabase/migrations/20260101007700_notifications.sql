-- In-app notifications (Warmbly 000037/000076): one row per member, raised by triggers so every write path produces them, rendered by the app in the reader's language.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category text not null check (category in ('reply', 'mailbox', 'campaign', 'deal', 'form')),
  params jsonb not null default '{}'::jsonb,
  link text not null check (link ~ '^/app(/|$)'),
  group_key text,
  count integer not null default 1 check (count >= 1),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notifications_user_recent_idx on public.notifications (user_id, organization_id, created_at desc);
create index notifications_user_unread_idx on public.notifications (user_id, organization_id) where read_at is null;
-- While a notification is unread, more of the same event (replies in one thread, submissions to one form) fold into it.
create unique index notifications_open_group_key on public.notifications (user_id, group_key) where read_at is null and group_key is not null;

create table public.notification_settings (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  muted text[] not null default '{}' check (muted <@ array['reply', 'mailbox', 'campaign', 'deal', 'form']::text[]),
  updated_at timestamptz not null default now()
);

alter table public.notifications enable row level security;
alter table public.notification_settings enable row level security;
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid() and public.is_org_member(organization_id));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_delete on public.notifications for delete to authenticated using (user_id = auth.uid());
create policy notification_settings_select on public.notification_settings for select to authenticated using (user_id = auth.uid());
create policy notification_settings_insert on public.notification_settings for insert to authenticated with check (user_id = auth.uid());
create policy notification_settings_update on public.notification_settings for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.notifications from anon, authenticated;
revoke all on public.notification_settings from anon, authenticated;
-- Members only read, mark read and clear their own; rows are created by the triggers below.
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, insert, update on public.notification_settings to authenticated;
grant all on public.notifications, public.notification_settings to service_role;
create trigger notifications_updated_at before update on public.notifications for each row execute function public.set_updated_at();
create trigger notification_settings_updated_at before update on public.notification_settings for each row execute function public.set_updated_at();

-- Fans one event out to every member who has not muted its category, except the member who caused it.
create function public.notify_members(p_org uuid, p_category text, p_params jsonb, p_link text, p_group text, p_exclude uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, organization_id, category, params, link, group_key)
  select m.user_id, p_org, p_category, p_params, p_link, p_group
  from public.organization_members m
  left join public.notification_settings s on s.user_id = m.user_id
  where m.organization_id = p_org
    and m.user_id is distinct from p_exclude
    and not (p_category = any(coalesce(s.muted, '{}')))
  on conflict (user_id, group_key) where read_at is null and group_key is not null
  do update set count = public.notifications.count + 1, params = excluded.params, created_at = now();
end;
$$;
revoke all on function public.notify_members(uuid, text, jsonb, text, text, uuid) from public, anon, authenticated;

-- A notification must never fail the write that raised it (reply ingest, sending, form posts).
create function public.notify_on_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  f public.forms%rowtype;
  who text;
begin
  begin
    if tg_table_name = 'thread_messages' then
      if new.direction = 'in' and new.kind = 'reply' then
        perform public.notify_members(new.organization_id, 'reply',
          jsonb_build_object('name', left(coalesce(nullif(btrim(new.from_name), ''), new.from_email, ''), 120), 'subject', left(coalesce(new.subject, ''), 160)),
          '/app/unibox/' || new.thread_id, 'reply:' || new.thread_id, null);
      end if;
    elsif tg_table_name = 'mailboxes' then
      if new.status = 'disconnected' and old.status is distinct from 'disconnected' then
        perform public.notify_members(new.organization_id, 'mailbox',
          jsonb_build_object('email', new.email), '/app/mailboxes', 'mailbox:' || new.id, auth.uid());
      end if;
    elsif tg_table_name = 'campaigns' then
      if new.status = 'completed' and old.status is distinct from 'completed' then
        perform public.notify_members(new.organization_id, 'campaign',
          jsonb_build_object('name', left(new.name, 120)), '/app/campaigns/' || new.id, 'campaign:' || new.id, auth.uid());
      end if;
    elsif tg_table_name = 'deals' then
      if new.status = 'won' and old.status is distinct from 'won' then
        perform public.notify_members(new.organization_id, 'deal',
          jsonb_build_object('name', left(new.name, 160), 'value', new.value, 'currency', new.currency), '/app/deals/' || new.id, 'deal:' || new.id, auth.uid());
      end if;
    elsif tg_table_name = 'form_submissions' then
      select * into f from public.forms where id = new.form_id;
      select c.email into who from public.contacts c where c.id = new.contact_id;
      perform public.notify_members(new.organization_id, 'form',
        jsonb_build_object('form', left(coalesce(f.name, ''), 120), 'email', coalesce(who, '')), '/app/forms/' || new.form_id, 'form:' || new.form_id, null);
    end if;
  exception when others then
    raise warning 'notification skipped on %: %', tg_table_name, sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function public.notify_on_event() from public, anon, authenticated;

create trigger notify_reply after insert on public.thread_messages for each row execute function public.notify_on_event();
create trigger notify_mailbox after update of status on public.mailboxes for each row execute function public.notify_on_event();
create trigger notify_campaign after update of status on public.campaigns for each row execute function public.notify_on_event();
create trigger notify_deal after update of status on public.deals for each row execute function public.notify_on_event();
create trigger notify_form after insert on public.form_submissions for each row execute function public.notify_on_event();
