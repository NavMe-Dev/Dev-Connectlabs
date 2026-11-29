begin;
-- Blueprint metadata only. Canonical spaces, assignments and markers are reused.
create table public.spatial_blueprints (
 id uuid primary key default gen_random_uuid(),
 building_id uuid not null references public.spatial_buildings(id) on delete cascade,
 scan_id uuid not null,
 source_key text not null check(source_key='pearl-l7'),
 asset_path text not null check(asset_path='/blueprints/pearl-l7.webp'),
 source_sha256 text not null check(source_sha256 ~ '^[0-9a-f]{64}$'),
 width integer not null check(width=3024), height integer not null check(height=2160),
 created_at timestamptz not null default now(),
 unique(scan_id,source_key), unique(id,building_id),
 foreign key(scan_id,building_id) references public.spatial_scans(id,building_id) on delete cascade
);
create table public.spatial_room_polygons (
 id uuid primary key default gen_random_uuid(),
 building_id uuid not null,
 blueprint_id uuid not null,
 source_room_key text not null check(length(source_room_key) between 1 and 160),
 room_number text not null check(length(trim(room_number)) between 1 and 160),
 room_type text not null default '', area_sf numeric check(area_sf>=0),
 points jsonb not null,
 rentable boolean not null default false,
 approved boolean not null default false,
 space_id uuid,
 revision integer not null default 1 check(revision>0),
 updated_at timestamptz not null default now(),
 unique(blueprint_id,source_room_key), unique(blueprint_id,space_id),
 foreign key(blueprint_id,building_id) references public.spatial_blueprints(id,building_id) on delete cascade,
 foreign key(space_id,building_id) references public.spatial_spaces(id,building_id),
 check(not approved or jsonb_array_length(points)>=3),
 check(jsonb_typeof(points)='array' and jsonb_array_length(points)<=256)
);
create index spatial_blueprints_building_idx on public.spatial_blueprints(building_id);
create index spatial_room_polygons_building_idx on public.spatial_room_polygons(building_id);
create index spatial_room_polygons_space_idx on public.spatial_room_polygons(space_id);
-- API callers cannot persist malformed/out-of-page vertices, approve a conflicting
-- room number, or silently overwrite another editor's revision.
create function spatial_private.check_room_polygon() returns trigger
language plpgsql security invoker set search_path='' as $$
declare p jsonb; sx numeric; sy numeric; rn text;
begin
 for p in select value from jsonb_array_elements(new.points) loop
  if jsonb_typeof(p)<>'array' or jsonb_array_length(p)<>2 or jsonb_typeof(p->0)<>'number' or jsonb_typeof(p->1)<>'number' then
   raise exception 'Each polygon vertex must be a numeric XY pair' using errcode='23514'; end if;
  sx=(p->>0)::numeric; sy=(p->>1)::numeric;
  if sx<0 or sx>3024 or sy<0 or sy>2160 then raise exception 'Polygon vertex outside source page' using errcode='23514'; end if;
 end loop;
 if new.space_id is not null then
  select office_number into rn from public.spatial_spaces where id=new.space_id and building_id=new.building_id;
  if not found or lower(trim(rn))<>lower(trim(new.room_number)) then
   raise exception 'Link an existing room with the same room number in this property' using errcode='23514'; end if;
 end if;
 if tg_op='UPDATE' then
  if new.revision<>old.revision+1 then raise exception 'Polygon changed; reload before saving' using errcode='40001'; end if;
 end if;
 new.updated_at=now(); return new;
end $$;
revoke all on function spatial_private.check_room_polygon() from public,anon,authenticated;
create trigger check_room_polygon before insert or update on public.spatial_room_polygons for each row execute function spatial_private.check_room_polygon();
alter table public.spatial_blueprints enable row level security;
alter table public.spatial_room_polygons enable row level security;
create policy blueprint_owner on public.spatial_blueprints to authenticated using(spatial_private.can_access(building_id,true)) with check(spatial_private.can_access(building_id,true));
create policy polygon_owner on public.spatial_room_polygons to authenticated using(spatial_private.can_access(building_id,true)) with check(spatial_private.can_access(building_id,true));
revoke all on public.spatial_blueprints,public.spatial_room_polygons from public,anon,authenticated;
grant select,insert,update,delete on public.spatial_blueprints,public.spatial_room_polygons to authenticated;
commit;
