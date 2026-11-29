begin;
-- Both the blueprint and spaces cascade when their property is deleted. Check
-- this cross-link at transaction end so cascade order cannot block that delete.
-- A room still cannot be deleted while a surviving polygon references it.
alter table public.spatial_room_polygons alter constraint spatial_room_polygons_space_id_building_id_fkey deferrable initially deferred;
commit;
