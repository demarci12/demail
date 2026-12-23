-- Businesses from Overture Maps (CDLA-Permissive-2.0 / Apache-2.0), refreshed by scripts/import-overture.mjs.
-- Public map data, not workspace data: no policy, service role only.
create table public.overture_places (
  id text primary key check (char_length(id) between 1 and 100),
  name text not null check (char_length(name) between 1 and 200),
  category text not null check (char_length(category) between 1 and 120),
  hierarchy text[] not null,
  address text check (char_length(address) <= 300),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  website text check (char_length(website) <= 500),
  phone text check (char_length(phone) <= 40),
  email text check (char_length(email) <= 320),
  release text not null check (release ~ '^\d{4}-\d{2}-\d{2}\.\d+$')
);
create index overture_places_position on public.overture_places (latitude, longitude);
create index overture_places_release on public.overture_places (release);
alter table public.overture_places enable row level security;
revoke all on public.overture_places from public, anon, authenticated;
grant all on public.overture_places to service_role;

-- The nearest businesses of the given kinds inside a circle.
create function public.search_overture_places(p_latitude double precision, p_longitude double precision, p_radius_m integer, p_categories text[], p_limit integer default 300)
returns setof public.overture_places
language sql
stable
set search_path = ''
as $$
  select (found.place_row).*
  from (
    select p as place_row,
      2 * 6371000 * asin(least(1, sqrt(
        sin(radians(p.latitude - p_latitude) / 2) ^ 2
        + cos(radians(p_latitude)) * cos(radians(p.latitude)) * sin(radians(p.longitude - p_longitude) / 2) ^ 2))) as metres
    from public.overture_places p
    where p.latitude between p_latitude - p_radius_m / 111000.0 and p_latitude + p_radius_m / 111000.0
      and p.longitude between p_longitude - p_radius_m / (111000.0 * greatest(0.01, cos(radians(p_latitude))))
                          and p_longitude + p_radius_m / (111000.0 * greatest(0.01, cos(radians(p_latitude))))
      and p.hierarchy && p_categories
  ) found
  where found.metres <= least(greatest(p_radius_m, 100), 25000)
  order by found.metres
  limit least(greatest(p_limit, 1), 300);
$$;
revoke all on function public.search_overture_places(double precision, double precision, integer, text[], integer) from public, anon, authenticated;
grant execute on function public.search_overture_places(double precision, double precision, integer, text[], integer) to service_role;

alter table public.lead_searches
  drop constraint lead_searches_provider_check,
  add constraint lead_searches_provider_check check (provider in ('overpass', 'google', 'geoapify', 'overture'));
