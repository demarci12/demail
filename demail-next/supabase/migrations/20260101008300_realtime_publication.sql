-- Live header bell and Unibox: Supabase Realtime only streams tables in this publication.
-- Each subscriber still receives only the rows its select policy allows (notifications_select, threads_select, thread_messages_select).
do $$
declare
  t text;
begin
  -- A publication for all tables already covers these, and refuses added tables.
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    return;
  end if;
  foreach t in array array['notifications', 'threads', 'thread_messages'] loop
    if not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;
