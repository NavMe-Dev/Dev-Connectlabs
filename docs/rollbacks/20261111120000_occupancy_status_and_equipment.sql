-- Manual recovery only. Export equipment records/media metadata before use.
-- This schema-only migration never rewrites legacy room statuses.
begin;
drop policy equipment_public_select on public.spatial_equipment;
drop function spatial_private.equipment_is_public(uuid);
drop table public.spatial_equipment;
drop function spatial_private.check_equipment_associations();
alter table public.spatial_spaces drop constraint spatial_spaces_confirmed_status_check;
notify pgrst, 'reload schema';
commit;
