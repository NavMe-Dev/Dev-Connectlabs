-- REVIEWED ARTIFACT: applied with owner approval on 2026-11-11.
-- Remote history: 20261111091258_equipment_floor_publication.
-- Keep this reviewed source for provenance; do not apply it again.
-- Canonical local sequence: ../migrations/20261111120001_equipment_floor_publication.sql.
-- The original CLI-generated timestamp precedes its future-dated local table dependency.
-- No backfill, publication, owner-policy, table-grant, or canonical-data changes.

begin;

-- Keep the existing private-schema boolean helper and its restricted grants.
-- A verified published floor is sufficient when no room is assigned. If a room
-- is assigned, that room must also belong to the same floor/building and be live.
create or replace function spatial_private.equipment_is_public(equipment_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.spatial_equipment e
  join public.spatial_buildings b on b.id=e.building_id
  join public.spatial_floors f on f.id=e.floor_id and f.building_id=e.building_id
  join public.spatial_scans scan on scan.id=e.scan_id
   and scan.building_id=e.building_id and scan.model_id=e.model_id
  join public.spatial_scan_floors sf on sf.scan_id=scan.id
   and sf.floor_id=f.id and sf.building_id=e.building_id
  where e.id=equipment_id
   and e.review_status='Approved' and e.public_published and e.visible
   and f.public_published and b.public_published
   and (
    e.space_id is null or exists(
     select 1 from public.spatial_spaces s
     where s.id=e.space_id and s.building_id=e.building_id
      and s.floor_id=f.id and s.archived_at is null and s.public_published
    )
   )
 );
$$;

-- CREATE OR REPLACE preserves the prior ACL. Explicitly retain its limited
-- execution contract; no direct API schema exposure or wider column grants.
revoke all on function spatial_private.equipment_is_public(uuid) from public,anon,authenticated;
grant execute on function spatial_private.equipment_is_public(uuid) to anon,authenticated;

commit;
