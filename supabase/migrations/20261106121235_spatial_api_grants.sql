-- Cloud defaults can grant anon access automatically. RLS already denies anonymous rows;
-- remove unnecessary grants as defense in depth, preserving authenticated access.
begin;
revoke all privileges on public.spatial_profiles from anon, public;
revoke all privileges on public.spatial_buildings from anon, public;
revoke all privileges on public.spatial_building_members from anon, public;
revoke all privileges on public.spatial_floors from anon, public;
revoke all privileges on public.spatial_scans from anon, public;
revoke all privileges on public.spatial_scan_floors from anon, public;
revoke all privileges on public.spatial_spaces from anon, public;
revoke all privileges on public.spatial_markers from anon, public;
revoke all privileges on public.spatial_companies from anon, public;
revoke all privileges on public.spatial_occupancies from anon, public;
commit;
