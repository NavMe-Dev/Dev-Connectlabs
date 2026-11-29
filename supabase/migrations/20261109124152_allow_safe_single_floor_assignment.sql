-- Preserve the marker-safety guard while allowing the publication screen to
-- assign an unassigned room when its building has exactly one possible floor.
-- Existing cross-floor moves remain blocked and marker coordinates are never
-- changed by this guard.
create or replace function spatial_private.guard_space_floor_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
 if new.floor_id is distinct from old.floor_id and exists
 (select 1 from public.spatial_markers m where m.space_id=old.id) then
  if not (
   old.floor_id is null
   and new.floor_id is not null
   and new.building_id=old.building_id
   and exists (
    select 1 from public.spatial_floors f
    where f.id=new.floor_id and f.building_id=new.building_id
   )
   and 1=(
    select count(*) from public.spatial_floors f
    where f.building_id=new.building_id
   )
   and not exists (
    select 1 from public.spatial_markers m
    where m.space_id=old.id and m.floor_id is not null
   )
  ) then
   raise exception 'Remove existing markers before changing the assigned floor' using errcode='23503';
  end if;
 end if;
 return new;
end
$$;

revoke all on function spatial_private.guard_space_floor_change()
from public,anon,authenticated;
