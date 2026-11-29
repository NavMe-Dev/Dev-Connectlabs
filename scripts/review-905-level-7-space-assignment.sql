-- READ-ONLY REVIEW. This script does not assign floors or publish anything.
-- Run as a database owner in Supabase SQL Editor, inspect every returned row,
-- then obtain owner approval before preparing a separate data migration.
begin read only;

do $$
begin
  if (select count(*) from public.spatial_buildings where name='905 Pearl Park') <> 1 then
    raise exception 'Expected exactly one 905 Pearl Park building';
  end if;
  if (
    select count(*)
    from public.spatial_floors f
    join public.spatial_buildings b on b.id=f.building_id
    where b.name='905 Pearl Park' and f.floor_number=7
  ) <> 1 then
    raise exception 'Expected exactly one Level 7 floor';
  end if;
  if (
    select count(*)
    from public.spatial_scan_floors sf
    join public.spatial_scans s on s.id=sf.scan_id
    join public.spatial_floors f on f.id=sf.floor_id
    join public.spatial_buildings b on b.id=sf.building_id
    where b.name='905 Pearl Park' and f.floor_number=7
      and s.model_id='dAEG5d4UhFo'
  ) <> 1 then
    raise exception 'Expected Level 7 to use the existing dAEG5d4UhFo scan';
  end if;
end $$;

with building as (
  select id from public.spatial_buildings where name='905 Pearl Park'
), spaces as (
  select s.* from public.spatial_spaces s join building b on b.id=s.building_id
)
select jsonb_build_object(
  'spaces',count(*),
  'unassigned',count(*) filter(where floor_id is null),
  'marked',count(*) filter(where exists(select 1 from public.spatial_markers m where m.space_id=spaces.id)),
  'viewpoints',count(*) filter(where exists(select 1 from public.spatial_room_viewpoints v where v.space_id=spaces.id)),
  'polygons',count(*) filter(where exists(select 1 from public.spatial_room_polygons p where p.space_id=spaces.id)),
  'occupancy_history',count(*) filter(where exists(select 1 from public.spatial_occupancies o where o.space_id=spaces.id)),
  'room_publish_selected',count(*) filter(where public_published),
  'company_field_selected',count(*) filter(where public_company),
  'duplicate_numbers',(
    select coalesce(jsonb_agg(jsonb_build_object('office_number',office_number,'space_ids',ids)),'[]'::jsonb)
    from (
      select office_number,jsonb_agg(id order by id) ids
      from spaces group by office_number having count(*)>1
    ) duplicates
  )
) as assignment_review_summary
from spaces;

with target as (
  select b.id building_id,f.id floor_id
  from public.spatial_buildings b
  join public.spatial_floors f on f.building_id=b.id and f.floor_number=7
  where b.name='905 Pearl Park'
)
select s.id as space_id,s.office_number,s.name,s.type,s.status,
  s.floor_id as current_floor_id,t.floor_id as proposed_floor_id,
  m.id as marker_id,m.floor_id as marker_floor_id,m.visible as marker_visible,
  v.id as viewpoint_id,p.id as polygon_id,p.approved as polygon_approved,
  s.public_published,s.public_description,s.public_images,
  s.public_occupancy,s.public_company
from target t
join public.spatial_spaces s on s.building_id=t.building_id
left join public.spatial_markers m on m.space_id=s.id and m.building_id=s.building_id
left join public.spatial_room_viewpoints v on v.space_id=s.id and v.building_id=s.building_id
left join public.spatial_room_polygons p on p.space_id=s.id and p.building_id=s.building_id
order by s.office_number collate "C",s.id;

-- These fingerprints exclude only the two fields an approved assignment is
-- expected to change. Use them before and after the future transaction.
with building as (
  select id from public.spatial_buildings where name='905 Pearl Park'
)
select
  md5(coalesce(jsonb_agg(to_jsonb(s)-'floor_id'-'updated_at' order by s.id)::text,'[]')) as spaces_preserved_fingerprint,
  (select md5(coalesce(jsonb_agg(to_jsonb(m)-'floor_id'-'updated_at' order by m.id)::text,'[]'))
   from public.spatial_markers m join building b on b.id=m.building_id) as markers_preserved_fingerprint,
  (select md5(coalesce(jsonb_agg(to_jsonb(v) order by v.id)::text,'[]'))
   from public.spatial_room_viewpoints v join building b on b.id=v.building_id) as viewpoints_fingerprint,
  (select md5(coalesce(jsonb_agg(to_jsonb(p) order by p.id)::text,'[]'))
   from public.spatial_room_polygons p join building b on b.id=p.building_id) as polygons_fingerprint,
  (select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.id)::text,'[]'))
   from public.spatial_occupancies o join building b on b.id=o.building_id) as occupancy_fingerprint
from public.spatial_spaces s join building b on b.id=s.building_id;

rollback;
