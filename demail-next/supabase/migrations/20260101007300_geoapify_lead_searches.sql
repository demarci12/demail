alter table public.lead_searches
  drop constraint lead_searches_provider_check,
  add constraint lead_searches_provider_check check (provider in ('overpass', 'google', 'geoapify'));
