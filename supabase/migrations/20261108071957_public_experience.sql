begin;
-- Additive publishing metadata only: no canonical records, assignments, or geometry change.
alter table public.spatial_buildings
 add column public_published boolean not null default false,
 add column public_images boolean not null default false;
alter table public.spatial_floors
 add column public_published boolean not null default false,
 add column public_images boolean not null default false;
alter table public.spatial_spaces
 add column public_published boolean not null default false,
 add column public_description boolean not null default false,
 add column public_company boolean not null default false,
 add column public_occupancy boolean not null default false,
 add column public_images boolean not null default false;
alter table public.spatial_companies
 add column public_display_name text not null default '',
 add column public_published boolean not null default false;

-- This is intentionally an anonymous publishing API, not an owner-data lookup.
-- Definer access is confined to a non-exposed schema. Its only argument is an owner-authorized preview flag; it has no
-- writes, dynamic SQL, row-to-JSON of private records, or caller-selected columns.
-- Every output field is explicitly projected; base-table grants/RLS stay private.
create function spatial_private.published_experience(preview boolean default false)
returns jsonb language sql stable security definer set search_path = '' as $$
 with buildings as (
  select id,name,address,city,state,case when public_images then image end as image
  from public.spatial_buildings where
   (not preview and public_published) or (preview and owner_id=(select auth.uid()))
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
revoke all on function spatial_private.published_experience(boolean) from public,anon,authenticated;
grant usage on schema spatial_private to anon;
grant execute on function spatial_private.published_experience(boolean) to anon,authenticated;
create function public.spatial_public_experience(preview boolean default false)
returns jsonb language sql stable security invoker set search_path='' as $$
 select spatial_private.published_experience(preview);
$$;
revoke all on function public.spatial_public_experience(boolean) from public;
grant execute on function public.spatial_public_experience(boolean) to anon,authenticated;

-- The private bucket remains private. Only exact, currently approved object paths
-- can be read/signed; unknown paths and company logos never become public.
create function spatial_private.published_image(object_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.spatial_buildings b
  where b.public_published and b.public_images and b.image=object_path)
 or exists(select 1 from public.spatial_floors f join public.spatial_buildings b on b.id=f.building_id
  where b.public_published and f.public_published and f.public_images and f.image=object_path)
 or exists(select 1 from public.spatial_spaces s join public.spatial_buildings b on b.id=s.building_id
  join public.spatial_floors f on f.id=s.floor_id and f.building_id=b.id
  where b.public_published and f.public_published and s.public_published
   and s.archived_at is null and s.public_images and object_path=any(s.photos));
$$;
revoke all on function spatial_private.published_image(text) from public;
grant execute on function spatial_private.published_image(text) to anon,authenticated;
create policy spatial_published_images on storage.objects for select to anon,authenticated
 using(bucket_id='spatial-images' and spatial_private.published_image(name));
comment on function public.spatial_public_experience(boolean) is
 'Read-only anonymous publication projection. No owner records, notes, assignment history, audit data or contact fields.';
notify pgrst, 'reload schema';
commit;
