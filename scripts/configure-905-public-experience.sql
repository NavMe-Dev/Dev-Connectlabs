-- Guarded, idempotent setup for the existing 905 Pearl Park public shell.
-- Requires the public_experience migration. This creates only Level 7 and its
-- link to the one working scan. Publication remains an explicit Admin action.
-- It does not create or update scans, rooms, markers, companies, occupancies,
-- viewpoints, blueprints, polygons, images, notes, or room publication flags.
begin;

do $$
begin
  if (select count(*) from public.spatial_buildings where name = '905 Pearl Park') <> 1 then
    raise exception 'Expected exactly one 905 Pearl Park building';
  end if;
  if (select count(*) from public.spatial_scans where model_id = 'dAEG5d4UhFo') <> 1 then
    raise exception 'Expected exactly one working dAEG5d4UhFo scan';
  end if;
  if not exists (
    select 1 from public.spatial_scans s
    join public.spatial_buildings b on b.id = s.building_id
    where b.name = '905 Pearl Park' and s.model_id = 'dAEG5d4UhFo'
  ) then
    raise exception 'The working scan is not owned by 905 Pearl Park';
  end if;
  if (select count(*) from public.spatial_spaces s
      join public.spatial_buildings b on b.id = s.building_id
      where b.name = '905 Pearl Park') <> 40 then
    raise exception 'Expected the existing 40-space inventory';
  end if;
end $$;

create temporary table connectlabs_905_snapshot on commit drop as
select
  (select jsonb_agg(to_jsonb(s) order by s.id)
   from public.spatial_spaces s join public.spatial_buildings b on b.id=s.building_id
   where b.name='905 Pearl Park') as rooms,
  (select jsonb_agg(to_jsonb(m) order by m.id)
   from public.spatial_markers m join public.spatial_buildings b on b.id=m.building_id
   where b.name='905 Pearl Park') as markers;

insert into public.spatial_floors (
  building_id, name, floor_number, display_order, description, status
)
select b.id, 'Level 7', 7, 7, '', 'Available'
from public.spatial_buildings b
where b.name = '905 Pearl Park'
  and not exists (
    select 1 from public.spatial_floors f
    where f.building_id = b.id and f.floor_number = 7
  );

do $$
begin
  if (
    select count(*) from public.spatial_floors f
    join public.spatial_buildings b on b.id = f.building_id
    where b.name = '905 Pearl Park' and f.floor_number = 7
  ) <> 1 then
    raise exception 'Expected exactly one Level 7 floor';
  end if;
end $$;

insert into public.spatial_scan_floors (building_id, scan_id, floor_id)
select b.id, s.id, f.id
from public.spatial_buildings b
join public.spatial_scans s
  on s.building_id = b.id and s.model_id = 'dAEG5d4UhFo'
join public.spatial_floors f
  on f.building_id = b.id and f.floor_number = 7
where b.name = '905 Pearl Park'
on conflict (scan_id, floor_id) do nothing;

do $$
begin
  if not exists (
    select 1 from public.spatial_scan_floors sf
    join public.spatial_scans s on s.id=sf.scan_id
    join public.spatial_floors f on f.id=sf.floor_id
    join public.spatial_buildings b on b.id=sf.building_id
    where b.name='905 Pearl Park' and f.floor_number=7
      and s.model_id='dAEG5d4UhFo'
  ) then
    raise exception 'Level 7 was not linked to the working scan';
  end if;
  if exists (
    select 1 from connectlabs_905_snapshot snap
    where snap.rooms is distinct from (
      select jsonb_agg(to_jsonb(s) order by s.id)
      from public.spatial_spaces s join public.spatial_buildings b on b.id=s.building_id
      where b.name='905 Pearl Park'
    ) or snap.markers is distinct from (
      select jsonb_agg(to_jsonb(m) order by m.id)
      from public.spatial_markers m join public.spatial_buildings b on b.id=m.building_id
      where b.name='905 Pearl Park'
    )
  ) then
    raise exception 'Room or marker data changed during public shell setup';
  end if;
end $$;

commit;
