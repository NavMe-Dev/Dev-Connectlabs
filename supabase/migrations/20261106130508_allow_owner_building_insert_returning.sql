-- INSERT ... RETURNING also applies the SELECT policy. The stable lookup helper
-- cannot see a building inserted by the current command. Check its owner directly;
-- retain the existing helper for membership access to already saved buildings.
begin;
alter policy buildings_select on public.spatial_buildings
using (owner_id = (select auth.uid()) or spatial_private.can_access(id));
commit;
