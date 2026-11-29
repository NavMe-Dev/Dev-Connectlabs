begin;

-- Optional exterior experience metadata. Canonical buildings, floors, scans,
-- rooms, markers and blueprint geometry are not copied or modified.
create table public.spatial_building_experiences (
 id uuid primary key default gen_random_uuid(),
 building_id uuid not null unique references public.spatial_buildings(id) on delete cascade,
 representation_type text not null default 'illustrative'
  check (representation_type in ('illustrative','model')),
 model_path text,
 model_filename text not null default '',
 model_mime text not null default '',
 model_verified boolean not null default false,
 building_width numeric not null default 8 check (building_width between 2 and 30),
 building_depth numeric not null default 4 check (building_depth between 2 and 30),
 floor_count integer not null default 10 check (floor_count between 1 and 40),
 floor_height numeric not null default 0.75 check (floor_height between 0.2 and 3),
 floor_offset numeric not null default 0 check (floor_offset between -20 and 20),
 model_scale numeric not null default 1 check (model_scale between 0.01 and 100),
 rotation_y numeric not null default 0 check (rotation_y between -360 and 360),
 camera_distance numeric not null default 13 check (camera_distance between 3 and 80),
 camera_height numeric not null default 6 check (camera_height between -10 and 50),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (model_path is null or (
  length(model_path) between 3 and 500
  and split_part(model_path,'/',1)=building_id::text
 ))
);
create trigger set_updated_at before update on public.spatial_building_experiences
 for each row execute function spatial_private.updated_at();
alter table public.spatial_building_experiences enable row level security;
revoke all on public.spatial_building_experiences from public,anon,authenticated;
grant select,insert,update,delete on public.spatial_building_experiences to authenticated;
create policy building_experience_owner on public.spatial_building_experiences
 to authenticated using(spatial_private.can_access(building_id,true))
 with check(spatial_private.can_access(building_id,true));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('spatial-models','spatial-models',false,26214400,
 array['model/gltf-binary','model/gltf+json','application/octet-stream'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,
 allowed_mime_types=excluded.allowed_mime_types;

create policy spatial_model_owner_select on storage.objects for select to authenticated
 using(bucket_id='spatial-models' and spatial_private.can_access((storage.foldername(name))[1]::uuid,true));
create policy spatial_model_owner_insert on storage.objects for insert to authenticated
 with check(bucket_id='spatial-models' and spatial_private.can_access((storage.foldername(name))[1]::uuid,true));
create policy spatial_model_owner_update on storage.objects for update to authenticated
 using(bucket_id='spatial-models' and spatial_private.can_access((storage.foldername(name))[1]::uuid,true))
 with check(bucket_id='spatial-models' and spatial_private.can_access((storage.foldername(name))[1]::uuid,true));
create policy spatial_model_owner_delete on storage.objects for delete to authenticated
 using(bucket_id='spatial-models' and spatial_private.can_access((storage.foldername(name))[1]::uuid,true));

create function spatial_private.published_model(object_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.spatial_building_experiences e
  join public.spatial_buildings b on b.id=e.building_id
  where b.public_published and e.representation_type='model'
   and e.model_verified and e.model_path=object_path
 );
$$;
revoke all on function spatial_private.published_model(text) from public;
grant execute on function spatial_private.published_model(text) to anon,authenticated;
create policy spatial_published_models on storage.objects for select to anon,authenticated
 using(bucket_id='spatial-models' and spatial_private.published_model(name));

-- Preserve the existing field-by-field public projection and add only the
-- approved exterior configuration. Private filenames and unverified paths are
-- never projected.
create or replace function spatial_private.published_experience(preview boolean default false)
returns jsonb language sql stable security definer set search_path = '' as $$
 with buildings as (
  select id,name,address,city,state,case when public_images then image end as image
  from public.spatial_buildings where
   (not preview and public_published) or (preview and owner_id=(select auth.uid()))
 ), experiences as (
  select e.id,e.building_id,e.representation_type,
   case when e.representation_type='model' and e.model_verified then e.model_path end as model_path,
   e.building_width,e.building_depth,e.floor_count,e.floor_height,e.floor_offset,
   e.model_scale,e.rotation_y,e.camera_distance,e.camera_height
  from public.spatial_building_experiences e join buildings b on b.id=e.building_id
 ), floors as (
  select f.id,f.building_id,f.name,f.floor_number,f.display_order,
   case when f.public_images then f.image end as image
  from public.spatial_floors f join buildings b on b.id=f.building_id where (preview or f.public_published)
 ), scans as (
  select distinct s.id,s.building_id,s.name,s.model_id,
   'https://my.matterport.com/show/?m=' || s.model_id as original_url
  from public.spatial_scans s join public.spatial_scan_floors sf on sf.scan_id=s.id
  join floors f on f.id=sf.floor_id and f.building_id=s.building_id
 ), links as (
  select sf.id,sf.building_id,sf.scan_id,sf.floor_id
  from public.spatial_scan_floors sf join floors f on f.id=sf.floor_id
  join scans s on s.id=sf.scan_id and s.building_id=f.building_id
 ), rooms as (
  select s.id,s.building_id,s.floor_id,s.office_number,s.office_number as name,s.type,
   case when s.public_description then s.description end as description,
   case when s.public_images then s.photos else '{}'::text[] end as photos,
   case when s.public_occupancy then
    case when live.id is not null then 'Occupied' when future.id is not null then 'Reserved'
     when s.status='Available' then 'Available'
     when not exists(select 1 from public.spatial_occupancies h where h.space_id=s.id)
       and s.status in ('Occupied','Reserved') then s.status else 'Unknown' end
   end as published_status,
   case when s.public_company and c.public_published then nullif(c.public_display_name,'') end as published_company
  from public.spatial_spaces s join floors f on f.id=s.floor_id and f.building_id=s.building_id
  left join lateral (select o.id,o.company_id from public.spatial_occupancies o
   where o.space_id=s.id and o.ended_at is null and o.starts_on <= (now() at time zone 'UTC')::date
    and (o.ends_on is null or o.ends_on > (now() at time zone 'UTC')::date) limit 1) live on true
  left join lateral (select o.id,o.company_id from public.spatial_occupancies o
   where o.space_id=s.id and o.ended_at is null and o.starts_on > (now() at time zone 'UTC')::date
   order by o.starts_on limit 1) future on true
  left join public.spatial_companies c on c.id=coalesce(live.company_id,future.company_id) and c.building_id=s.building_id
  where (preview or s.public_published) and s.archived_at is null
 ), markers as (
  select m.id,m.building_id,m.scan_id,m.space_id,m.floor_id,r.office_number as title,
   m.position_x,m.position_y,m.position_z,m.visible
  from public.spatial_markers m join rooms r on r.id=m.space_id
  join scans s on s.id=m.scan_id and s.building_id=r.building_id
  where m.visible and (r.floor_id is null or exists(select 1 from links l where l.scan_id=m.scan_id and l.floor_id=r.floor_id))
 ), viewpoints as (
  select v.id,v.building_id,v.scan_id,v.space_id,v.model_id,v.sweep_id,
   v.position_x,v.position_y,v.position_z,v.rotation_x,v.rotation_y
  from public.spatial_room_viewpoints v join rooms r on r.id=v.space_id
  join scans s on s.id=v.scan_id and s.building_id=r.building_id and s.model_id=v.model_id
  where exists(select 1 from links l where l.scan_id=v.scan_id and l.floor_id=r.floor_id)
 ), plans as (
  select p.id,p.building_id,p.scan_id,p.asset_path,p.width,p.height
  from public.spatial_blueprints p join scans s on s.id=p.scan_id
  where exists(select 1 from links l join public.spatial_floors f on f.id=l.floor_id
   where l.scan_id=p.scan_id and f.public_images)
 ), polygons as (
  select p.id,p.blueprint_id,p.space_id,p.points
  from public.spatial_room_polygons p join plans b on b.id=p.blueprint_id
  join rooms r on r.id=p.space_id and r.building_id=b.building_id
  where p.approved and lower(trim(p.room_number))=lower(trim(r.office_number))
   and exists(select 1 from links l where l.scan_id=b.scan_id and l.floor_id=r.floor_id)
 )
 select jsonb_build_object(
  'buildings',coalesce((select jsonb_agg(to_jsonb(b)) from buildings b),'[]'::jsonb),
  'building_experiences',coalesce((select jsonb_agg(to_jsonb(e)) from experiences e),'[]'::jsonb),
  'floors',coalesce((select jsonb_agg(to_jsonb(f) order by f.display_order) from floors f),'[]'::jsonb),
  'scans',coalesce((select jsonb_agg(to_jsonb(s)) from scans s),'[]'::jsonb),
  'scan_floors',coalesce((select jsonb_agg(to_jsonb(l)) from links l),'[]'::jsonb),
  'spaces',coalesce((select jsonb_agg(to_jsonb(r)) from rooms r),'[]'::jsonb),
  'markers',coalesce((select jsonb_agg(to_jsonb(m)) from markers m),'[]'::jsonb),
  'room_viewpoints',coalesce((select jsonb_agg(to_jsonb(v)) from viewpoints v),'[]'::jsonb),
  'blueprints',coalesce((select jsonb_agg(to_jsonb(p)) from plans p),'[]'::jsonb),
  'polygons',coalesce((select jsonb_agg(to_jsonb(p)) from polygons p),'[]'::jsonb)
 );
$$;

comment on table public.spatial_building_experiences is
 'Owner-managed exterior viewer metadata. Illustrative dimensions are configurable and are not verified architectural measurements.';
notify pgrst, 'reload schema';
commit;
