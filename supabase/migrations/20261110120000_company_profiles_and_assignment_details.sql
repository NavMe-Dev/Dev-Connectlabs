begin;

-- Add only owner profile and per-room assignment metadata. Existing rows and
-- the occupancy exclusion constraint remain intact. RLS policies are unchanged.
alter table public.spatial_companies
 add column website text,
 add column archived_at timestamptz,
 add column public_description boolean not null default false,
 add constraint spatial_companies_website_check check (
   website is null or website = '' or website ~* '^https://[^[:space:]]+$'
 );

alter table public.spatial_occupancies
 add column move_in_on date,
 add column lease_starts_on date,
 add column lease_ends_on date,
 add column expected_move_out_on date,
 add column actual_move_out_on date,
 add column private_notes text not null default '',
 add constraint spatial_occupancies_lease_dates_check check (
   lease_ends_on is null or lease_starts_on is null or lease_ends_on >= lease_starts_on
 ),
 add constraint spatial_occupancies_move_out_check check (
   actual_move_out_on is null or ended_at is not null
 );

-- An archived profile cannot receive a new assignment. The same building is
-- already enforced by the existing composite foreign key.
create function spatial_private.check_company_assignment_active()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
 if tg_op = 'UPDATE' and new.company_id is not distinct from old.company_id
    and new.building_id is not distinct from old.building_id then
  return new;
 end if;
 if not exists (
  select 1 from public.spatial_companies c
  where c.id = new.company_id and c.building_id = new.building_id
   and c.status = 'Active' and c.archived_at is null
 ) then
  raise exception 'Choose an active company profile for this assignment' using errcode = '23514';
 end if;
 return new;
end $$;
create trigger check_company_assignment_active
before insert or update of company_id, building_id on public.spatial_occupancies
for each row execute function spatial_private.check_company_assignment_active();

create function spatial_private.check_company_archive()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
 if ((new.archived_at is not null and old.archived_at is null)
     or (new.status = 'Inactive' and old.status = 'Active')) and exists (
  select 1 from public.spatial_occupancies o
  where o.company_id = new.id and o.building_id = new.building_id
   and o.ended_at is null and (o.ends_on is null or o.ends_on > current_date)
 ) then
  raise exception 'End current and upcoming assignments before archiving or deactivating this company' using errcode = '23514';
 end if;
 return new;
end $$;
create trigger check_company_archive
before update of archived_at, status on public.spatial_companies
for each row execute function spatial_private.check_company_archive();

-- Keep the established authenticated, invoker-rights vacancy workflow. Record
-- the actual move-out date in the same transaction as its historical closure.
create or replace function public.spatial_end_assignment(assignment_id uuid,end_date date)
returns uuid language plpgsql security invoker set search_path='' as $$
declare entry public.spatial_occupancies%rowtype;
begin
 select * into entry from public.spatial_occupancies o where o.id=assignment_id for update;
 if not found then raise exception 'Assignment unavailable' using errcode='42501'; end if;
 if entry.ended_at is not null then return entry.id; end if;
 if end_date is null or end_date<entry.starts_on or end_date>greatest(entry.starts_on,current_date) then
  raise exception 'Choose an end date between the assignment start and today (or the start date to cancel a future reservation)' using errcode='23514';
 end if;
 update public.spatial_occupancies set ends_on=end_date,actual_move_out_on=end_date,ended_at=now() where id=entry.id;
 update public.spatial_spaces set status='Available' where id=entry.space_id and building_id=entry.building_id;
 if not found then raise exception 'Room unavailable' using errcode='42501'; end if;
 return entry.id;
end $$;

-- Description publication is a separate owner approval. Update only the base
-- projection; the existing Google Maps wrapper remains intact. Contacts,
-- lease terms, notes and logo paths never appear in the public projection.
create or replace function spatial_private.published_experience_before_google_maps(preview boolean default false)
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
   case when s.public_company and c.public_published then nullif(c.public_display_name,'') end as published_company,
   case when s.public_company and c.public_published and c.public_description then nullif(c.description,'') end as published_company_description
  from public.spatial_spaces s join floors f on f.id=s.floor_id and f.building_id=s.building_id
  left join lateral (select o.id,o.company_id from public.spatial_occupancies o
   where o.space_id=s.id and o.ended_at is null and o.starts_on <= (now() at time zone 'UTC')::date
    and (o.ends_on is null or o.ends_on > (now() at time zone 'UTC')::date) limit 1) live on true
  left join lateral (select o.id,o.company_id from public.spatial_occupancies o
   where o.space_id=s.id and o.ended_at is null and o.starts_on > (now() at time zone 'UTC')::date
   order by o.starts_on limit 1) future on true
  left join public.spatial_companies c on c.id=coalesce(live.company_id,future.company_id) and c.building_id=s.building_id and c.archived_at is null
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

-- Explicit table privileges and owner-only RLS policies from earlier migrations
-- remain in force; anonymous access stays confined to the approved RPC.
notify pgrst, 'reload schema';
commit;
