-- Trigger functions run only from their trigger; no API role calls them directly.
revoke execute on function public.deals_check_refs() from public, anon, authenticated;
