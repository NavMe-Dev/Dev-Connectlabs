begin;

alter table public.spatial_building_experiences
 add column google_maps_enabled boolean not null default false,
 add column map_coordinates_verified boolean not null default false,
 add column map_latitude numeric,
 add column map_longitude numeric,
 add column map_altitude numeric not null default 30,
 add column map_initial_range numeric not null default 650,
 add column map_initial_tilt numeric not null default 67,
 add column map_initial_heading numeric not null default 25,
 add column map_fly_range numeric not null default 220,
 add column map_fly_tilt numeric not null default 70,
 add column map_fly_heading numeric not null default 10,
 add column map_marker_altitude numeric not null default 0,
 add constraint spatial_building_experiences_map_coordinates check (
  (map_latitude is null and map_longitude is null) or
  (map_latitude between -90 and 90 and map_longitude between -180 and 180)
 ),
 add constraint spatial_building_experiences_map_camera check (
  map_altitude between -500 and 10000 and
  map_initial_range between 25 and 20000 and
  map_initial_tilt between 0 and 90 and
  map_initial_heading between -360 and 360 and
  map_fly_range between 10 and 5000 and
  map_fly_tilt between 0 and 90 and
  map_fly_heading between -360 and 360 and
  map_marker_altitude between -500 and 2000
 ),
 add constraint spatial_building_experiences_verified_map check (
  not google_maps_enabled or (
   map_coordinates_verified and map_latitude is not null and map_longitude is not null
  )
 );

-- Keep the reviewed public experience projection intact, then wrap it with
-- the approved Google Maps fields. Raw configuration remains owner-only.
alter function spatial_private.published_experience(boolean)
 rename to published_experience_before_google_maps;
revoke all on function spatial_private.published_experience_before_google_maps(boolean)
 from public,anon,authenticated;

create function spatial_private.published_experience(preview boolean default false)
returns jsonb language sql stable security definer set search_path='' as $$
 with buildings as (
  select id from public.spatial_buildings
  where (not preview and public_published) or (preview and owner_id=(select auth.uid()))
 ), experiences as (
  select e.id,e.building_id,e.representation_type,
   case when e.representation_type='model' and e.model_verified then e.model_path end as model_path,
   e.building_width,e.building_depth,e.floor_count,e.floor_height,e.floor_offset,
   e.model_scale,e.rotation_y,e.camera_distance,e.camera_height,
   (e.google_maps_enabled and e.map_coordinates_verified) as google_maps_enabled,
   e.map_coordinates_verified,
   case when e.map_coordinates_verified then e.map_latitude end as map_latitude,
   case when e.map_coordinates_verified then e.map_longitude end as map_longitude,
   e.map_altitude,e.map_initial_range,e.map_initial_tilt,e.map_initial_heading,
   e.map_fly_range,e.map_fly_tilt,e.map_fly_heading,e.map_marker_altitude
  from public.spatial_building_experiences e join buildings b on b.id=e.building_id
 )
 select spatial_private.published_experience_before_google_maps(preview) ||
  jsonb_build_object(
   'building_experiences',coalesce(
    (select jsonb_agg(to_jsonb(e)) from experiences e),'[]'::jsonb
   )
  );
$$;
revoke all on function spatial_private.published_experience(boolean)
 from public,anon,authenticated;
grant execute on function spatial_private.published_experience(boolean)
 to anon,authenticated;

comment on column public.spatial_building_experiences.map_coordinates_verified is
 'Owner attestation that the marker coordinates identify the intended building; Google imagery is not interior floor geometry.';
notify pgrst, 'reload schema';
commit;
