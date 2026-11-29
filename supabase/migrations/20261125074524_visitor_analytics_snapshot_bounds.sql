-- Keep visitor detail on a fixed, bounded reporting snapshot.
-- Preserve the existing section-scoped authorization and event definitions.
begin;
set local lock_timeout = '5s';

create or replace function spatial_private.space_visit_analytics(p_building_id uuid, p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
 snapshot_at timestamptz := now();
 since timestamptz;
begin
 if not spatial_private.section_access(p_building_id, 'analytics') then
  raise exception using errcode = '42501', message = 'This building is unavailable in your workspace.';
 end if;
 if p_days is null or p_days not in (7, 30, 90) then
  raise exception using errcode = '22023', message = 'Choose a 7, 30 or 90 day analytics range.';
 end if;

 since := snapshot_at - make_interval(hours => p_days * 24);
 return (
  with by_bucket as (
   select e.space_id, e.country, e.language_code,
    count(*) filter (where e.event = 'inspection') as inspections,
    count(*) filter (where e.event = 'arrival') as visits
   from spatial_private.space_visit_events e
   where e.building_id = p_building_id and e.recorded_at >= since and e.recorded_at <= snapshot_at
   group by e.space_id, e.country, e.language_code
  ), by_country as (
   select c.space_id, c.country, sum(c.inspections) as inspections, sum(c.visits) as visits
   from by_bucket c
   group by c.space_id, c.country
  ), by_inspection as (
   select b.space_id,
    jsonb_agg(jsonb_build_object('country', b.country, 'language', b.language_code, 'inspections', b.inspections)
     order by b.inspections desc, b.country nulls last, b.language_code nulls last) as inspection_breakdown
   from by_bucket b
   where b.inspections > 0
   group by b.space_id
  ), space_totals as (
   select c.space_id, sum(c.inspections) as inspections, sum(c.visits) as visits,
    jsonb_agg(jsonb_build_object('country', c.country, 'inspections', c.inspections, 'visits', c.visits)
     order by c.inspections desc, c.visits desc, c.country nulls last) as countries
   from by_country c
   group by c.space_id
  ), spaces as (
   select s.id as space_id, s.office_number, s.name,
    coalesce(a.inspections, 0) as inspections, coalesce(a.visits, 0) as visits,
    coalesce(a.countries, '[]'::jsonb) as countries,
    coalesce(i.inspection_breakdown, '[]'::jsonb) as inspection_breakdown
   from public.spatial_spaces s
   left join space_totals a on a.space_id = s.id
   left join by_inspection i on i.space_id = s.id
   where s.building_id = p_building_id and s.archived_at is null
  )
  select jsonb_build_object(
   'generated_at', snapshot_at,
   'time_zone', 'UTC',
   'days', p_days,
   'since', since,
   'spaces', coalesce(jsonb_agg(to_jsonb(r)
    order by r.inspections desc, r.visits desc, r.office_number, r.name, r.space_id), '[]'::jsonb)
  ) from spaces r
 );
end;
$$;

comment on function spatial_private.space_visit_analytics(uuid,integer) is
 'Read-only current-space digital selections by browser-tab session within a bounded rolling UTC snapshot; not unique visitors or onsite inspections.';
notify pgrst, 'reload schema';
commit;
