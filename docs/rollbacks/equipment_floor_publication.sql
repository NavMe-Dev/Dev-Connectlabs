-- Restores the previously reviewed room-required public gate. No data changes.
begin;
create or replace function spatial_private.equipment_is_public(equipment_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.spatial_equipment e
  join public.spatial_spaces s on s.id=e.space_id and s.building_id=e.building_id
  join public.spatial_floors f on f.id=s.floor_id and f.building_id=e.building_id
  join public.spatial_buildings b on b.id=e.building_id
  join public.spatial_scans scan on scan.id=e.scan_id and scan.building_id=e.building_id and scan.model_id=e.model_id
  join public.spatial_scan_floors sf on sf.scan_id=e.scan_id and sf.floor_id=f.id and sf.building_id=e.building_id
  where e.id=equipment_id and e.review_status='Approved' and e.public_published
   and e.visible and s.archived_at is null and s.public_published
   and f.public_published and b.public_published
 );
$$;
revoke all on function spatial_private.equipment_is_public(uuid) from public,anon,authenticated;
grant execute on function spatial_private.equipment_is_public(uuid) to anon,authenticated;
commit;
