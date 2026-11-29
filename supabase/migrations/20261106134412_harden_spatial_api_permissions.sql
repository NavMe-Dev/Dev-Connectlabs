-- Supabase's hosted defaults may grant more table/function privileges than the
-- browser client needs. RLS remains the row-level boundary; these grants are a
-- second, least-privilege boundary for the Spatial Studio API surface only.

revoke all privileges on table public.spatial_profiles from anon, public, authenticated;
revoke all privileges on table public.spatial_buildings from anon, public, authenticated;
revoke all privileges on table public.spatial_building_members from anon, public, authenticated;
revoke all privileges on table public.spatial_floors from anon, public, authenticated;
revoke all privileges on table public.spatial_scans from anon, public, authenticated;
revoke all privileges on table public.spatial_scan_floors from anon, public, authenticated;
revoke all privileges on table public.spatial_spaces from anon, public, authenticated;
revoke all privileges on table public.spatial_markers from anon, public, authenticated;
revoke all privileges on table public.spatial_companies from anon, public, authenticated;
revoke all privileges on table public.spatial_occupancies from anon, public, authenticated;

grant select, insert, update, delete on table public.spatial_profiles to authenticated;
grant select, insert, update, delete on table public.spatial_buildings to authenticated;
grant select, insert, update, delete on table public.spatial_floors to authenticated;
grant select, insert, update, delete on table public.spatial_scans to authenticated;
grant select, insert, update, delete on table public.spatial_scan_floors to authenticated;
grant select, insert, update, delete on table public.spatial_spaces to authenticated;
grant select, insert, update, delete on table public.spatial_markers to authenticated;
grant select, insert, update, delete on table public.spatial_companies to authenticated;
grant select, insert, update, delete on table public.spatial_occupancies to authenticated;

-- The legacy membership table is retained for compatibility/data preservation,
-- but the single-Superadmin application no longer exposes it through the API.
revoke all privileges on table public.spatial_building_members from authenticated;

revoke all privileges on function public.spatial_save_scan(uuid, uuid, text, text, text, text, uuid[]) from public, anon, authenticated;
grant execute on function public.spatial_save_scan(uuid, uuid, text, text, text, text, uuid[]) to authenticated;
