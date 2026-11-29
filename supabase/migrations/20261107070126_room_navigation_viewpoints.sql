begin;
-- Optional per-room, per-scan navigation metadata. Never derived from marker XYZ.
create table public.spatial_room_viewpoints (
 id uuid primary key default gen_random_uuid(),
 building_id uuid not null,
 scan_id uuid not null,
 space_id uuid not null,
 model_id text not null check(model_id ~ '^[a-zA-Z0-9]{11}$'),
 sweep_id text not null check(length(trim(sweep_id)) between 1 and 160),
 position_x double precision not null check(position_x between -1000000 and 1000000),
 position_y double precision not null check(position_y between -1000000 and 1000000),
 position_z double precision not null check(position_z between -1000000 and 1000000),
 rotation_x double precision not null check(rotation_x between -90 and 90),
 rotation_y double precision not null check(rotation_y between -360 and 360),
 updated_at timestamptz not null default now(),
 unique(scan_id,space_id),
 foreign key(scan_id,building_id) references public.spatial_scans(id,building_id) on delete cascade,
 foreign key(space_id,building_id) references public.spatial_spaces(id,building_id) on delete cascade
);
create index spatial_room_viewpoints_building_idx on public.spatial_room_viewpoints(building_id);
create index spatial_room_viewpoints_space_idx on public.spatial_room_viewpoints(space_id);
create function spatial_private.check_room_viewpoint() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.spatial_scans where id=new.scan_id and building_id=new.building_id and model_id=new.model_id) then
  raise exception 'Viewpoint model must match its authorized scan' using errcode='23514';
 end if;
 new.updated_at=now(); return new;
end $$;
revoke all on function spatial_private.check_room_viewpoint() from public,anon,authenticated;
create trigger check_room_viewpoint before insert or update on public.spatial_room_viewpoints for each row execute function spatial_private.check_room_viewpoint();
alter table public.spatial_room_viewpoints enable row level security;
create policy room_viewpoint_owner on public.spatial_room_viewpoints to authenticated
 using(spatial_private.can_access(building_id,true)) with check(spatial_private.can_access(building_id,true));
revoke all on public.spatial_room_viewpoints from public,anon,authenticated;
grant select,insert,update,delete on public.spatial_room_viewpoints to authenticated;
commit;
