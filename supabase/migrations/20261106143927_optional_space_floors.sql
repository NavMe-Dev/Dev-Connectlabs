-- Optional floor metadata for spaces positioned directly inside a saved scan.
-- No rows, ownership policies, privileges, or existing floor associations change.
begin;
alter table public.spatial_spaces alter column floor_id drop not null;
alter table public.spatial_markers alter column floor_id drop not null;
-- Composite keys containing NULL do not enforce relationships (MATCH SIMPLE).
-- These always-present pairs preserve scan/space/building integrity without a floor.
alter table public.spatial_markers
 add constraint spatial_markers_scan_building_fk foreign key(scan_id,building_id)
 references public.spatial_scans(id,building_id) on delete cascade,
 add constraint spatial_markers_space_building_fk foreign key(space_id,building_id)
 references public.spatial_spaces(id,building_id) on delete cascade;

create function spatial_private.check_marker_floor() returns trigger
language plpgsql security invoker set search_path='' as $$
declare space_floor uuid;
begin
 select s.floor_id into space_floor from public.spatial_spaces s
 where s.id=new.space_id and s.building_id=new.building_id for key share;
 if not found then raise exception 'Space unavailable in this property' using errcode='23503'; end if;
 if new.floor_id is distinct from space_floor then
  raise exception 'Marker floor must match its space, including no assigned floor' using errcode='23503';
 end if;
 return new;
end $$;
revoke all on function spatial_private.check_marker_floor() from public,anon,authenticated;
create trigger check_spatial_marker_floor before insert or update of space_id,building_id,floor_id
 on public.spatial_markers for each row execute function spatial_private.check_marker_floor();

create function spatial_private.guard_space_floor_change() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.floor_id is distinct from old.floor_id and exists
 (select 1 from public.spatial_markers m where m.space_id=old.id) then
  raise exception 'Remove existing markers before changing the assigned floor' using errcode='23503';
 end if;
 return new;
end $$;
revoke all on function spatial_private.guard_space_floor_change() from public,anon,authenticated;
create trigger guard_spatial_space_floor before update of floor_id on public.spatial_spaces
 for each row execute function spatial_private.guard_space_floor_change();
commit;
