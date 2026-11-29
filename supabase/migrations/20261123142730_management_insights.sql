-- Add read-only management context to the existing scoped analytics access.
-- No inventory, publication, contact, assignment or tracking records are changed.
begin;
set local lock_timeout = '5s';

create function spatial_private.management_insights(p_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
 snapshot_at timestamptz := now();
 since_at timestamptz;
 previous_since_at timestamptz;
 first_at timestamptz;
 building_first_at timestamptz;
 building record;
 result jsonb := '[]'::jsonb;
 spaces jsonb;
 desks jsonb;
 equipment jsonb;
 enquiries jsonb;
 enquiry_stats jsonb;
 visit_stats jsonb;
 daily jsonb;
 visits_table regclass := to_regclass('spatial_private.space_visit_events');
 enquiries_table regclass := to_regclass('public.spatial_enquiries');
 desks_table regclass := to_regclass('public.spatial_desks');
 equipment_table regclass := to_regclass('public.spatial_equipment');
begin
 if auth.uid() is null then
  raise exception using errcode = '42501', message = 'Authentication required.';
 end if;
 if p_days is null or p_days not in (7, 30, 90) then
  raise exception using errcode = '22023', message = 'Choose a 7, 30 or 90 day analytics range.';
 end if;
 since_at := snapshot_at - make_interval(hours => p_days * 24);
 previous_since_at := since_at - make_interval(hours => p_days * 24);

 for building in
  select b.id, b.name, b.public_published from public.spatial_buildings b
  where spatial_private.section_access(b.id, 'analytics') order by b.name, b.id
 loop
  -- A missing module is reported explicitly. Dynamic SQL here is confined to
  -- server-resolved table identifiers and bound values, never caller SQL.
  visit_stats := jsonb_build_object('first_recorded_at', null,
   'activity', jsonb_build_object('inspections',0,'previous_inspections',0,'arrivals',0,'previous_arrivals',0),
   'spaces','{}'::jsonb,'daily','{}'::jsonb,'countries','[]'::jsonb,'languages','[]'::jsonb);
  if visits_table is not null then
   execute format($query$
    with events as materialized (
     select e.space_id, e.event, e.country, to_jsonb(e)->>'language_code' as language_code, e.recorded_at
     from %s e where e.building_id=$1 and e.recorded_at <= $4
    ), recent as materialized (
     select * from events where recorded_at >= $3
    ), room_totals as (
     select space_id, count(*) filter(where event='inspection' and recorded_at >= $2) as inspections,
      count(*) filter(where event='inspection' and recorded_at < $2) as previous_inspections,
      count(*) filter(where event='arrival' and recorded_at >= $2) as arrivals,
      count(*) filter(where event='arrival' and recorded_at < $2) as previous_arrivals
     from recent group by space_id
    ), date_totals as (
     select (recorded_at at time zone 'UTC')::date as day,
      count(*) filter(where event='inspection') as inspections,
      count(*) filter(where event='arrival') as arrivals
     from recent where recorded_at >= $2 group by 1
    ), countries as (
     select country as code, count(*) as count from recent
     where event='inspection' and recorded_at >= $2 group by country
    ), languages as (
     select language_code as code, count(*) as count from recent
     where event='inspection' and recorded_at >= $2 group by language_code
    )
    select jsonb_build_object(
     'first_recorded_at',(select min(recorded_at) from events),
     'activity',jsonb_build_object(
      'inspections',count(*) filter(where event='inspection' and recorded_at >= $2),
      'previous_inspections',count(*) filter(where event='inspection' and recorded_at < $2),
      'arrivals',count(*) filter(where event='arrival' and recorded_at >= $2),
      'previous_arrivals',count(*) filter(where event='arrival' and recorded_at < $2)),
     'spaces',coalesce((select jsonb_object_agg(space_id::text,jsonb_build_object(
      'inspections',inspections,'previous_inspections',previous_inspections,
      'arrivals',arrivals,'previous_arrivals',previous_arrivals)) from room_totals),'{}'::jsonb),
     'daily',coalesce((select jsonb_object_agg(day::text,jsonb_build_object(
      'inspections',inspections,'arrivals',arrivals)) from date_totals),'{}'::jsonb),
     'countries',coalesce((select jsonb_agg(jsonb_build_object('code',code,'count',count)
      order by count desc,code nulls last) from countries),'[]'::jsonb),
     'languages',coalesce((select jsonb_agg(jsonb_build_object('code',code,'count',count)
      order by count desc,code nulls last) from languages),'[]'::jsonb)
    ) from recent
   $query$, visits_table) into visit_stats using building.id,since_at,previous_since_at,snapshot_at;
  end if;
  building_first_at := (visit_stats->>'first_recorded_at')::timestamptz;
  if first_at is null or building_first_at < first_at then first_at := building_first_at; end if;

  enquiry_stats := jsonb_build_object('enquiries',jsonb_build_object(
   'current',0,'previous',0,'new_backlog',0,'new_older_7d',0,'oldest_new_at',null,
   'current_new',0,'current_contacted',0,'current_closed',0,
   'by_interest','[]'::jsonb,'by_referral','[]'::jsonb),'spaces','{}'::jsonb,'daily','{}'::jsonb);
  if enquiries_table is not null then
   execute format($query$
    with enquiries as materialized (
     select e.space_id,e.submitted_at,e.status,e.interest,e.referral from %s e
     where e.building_id=$1 and e.submitted_at <= $4
    ), current_period as materialized (
     select * from enquiries where submitted_at >= $2
    ), room_totals as (
     select space_id,count(*) as count from current_period where space_id is not null group by space_id
    ), date_totals as (
     select (submitted_at at time zone 'UTC')::date as day,count(*) as count from current_period group by 1
    ), interests as (select interest as label,count(*) as count from current_period group by interest),
    referrals as (select referral as label,count(*) as count from current_period group by referral)
    select jsonb_build_object('enquiries',jsonb_build_object(
     'current',count(*) filter(where submitted_at >= $2),
     'previous',count(*) filter(where submitted_at >= $3 and submitted_at < $2),
     'new_backlog',count(*) filter(where status='new'),
     'new_older_7d',count(*) filter(where status='new' and submitted_at < $4 - interval '7 days'),
     'oldest_new_at',min(submitted_at) filter(where status='new'),
     'current_new',count(*) filter(where submitted_at >= $2 and status='new'),
     'current_contacted',count(*) filter(where submitted_at >= $2 and status='contacted'),
     'current_closed',count(*) filter(where submitted_at >= $2 and status='closed'),
     'by_interest',coalesce((select jsonb_agg(jsonb_build_object('label',label,'count',count)
      order by count desc,label) from interests),'[]'::jsonb),
     'by_referral',coalesce((select jsonb_agg(jsonb_build_object('label',label,'count',count)
      order by count desc,label) from referrals),'[]'::jsonb)),
     'spaces',coalesce((select jsonb_object_agg(space_id::text,count) from room_totals),'{}'::jsonb),
     'daily',coalesce((select jsonb_object_agg(day::text,count) from date_totals),'{}'::jsonb)
    ) from enquiries
   $query$, enquiries_table) into enquiry_stats using building.id,since_at,previous_since_at,snapshot_at;
  end if;
  enquiries := enquiry_stats->'enquiries';

  -- Same dated-assignment resolver as client_analytics. Stored inventory is
  -- authoritative; unsupported legacy states stay Unknown, never Available.
  with rooms as (
   select s.id,s.office_number as number,s.name,to_jsonb(s)->>'category' as category,s.type,
    case
     when s.status='Common' then 'Common'
     when to_jsonb(s)->>'occupancy_source'='inventory' then
      case when s.status in ('Occupied','Available','Reserved') then s.status else 'Unknown' end
     when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id
      and to_jsonb(o)->>'ended_at' is null and o.starts_on <= (snapshot_at at time zone 'UTC')::date
      and (o.ends_on is null or o.ends_on > (snapshot_at at time zone 'UTC')::date)) then 'Occupied'
     when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id
      and to_jsonb(o)->>'ended_at' is null and o.starts_on > (snapshot_at at time zone 'UTC')::date) then 'Reserved'
     when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id) then 'Available'
     when s.status in ('Occupied','Available','Reserved') then s.status else 'Unknown'
    end as status,
    case when (to_jsonb(s)->>'area_sf')::numeric > 0 then (to_jsonb(s)->>'area_sf')::numeric
     when s.area > 0 then s.area * 10.7639 else null end as area_sf,
    s.public_published and building.public_published and exists(
     select 1 from public.spatial_floors f
     where f.id=s.floor_id and f.building_id=s.building_id and f.public_published
    ) as published,
    exists(select 1 from public.spatial_room_viewpoints v
     join public.spatial_scans sc on sc.id=v.scan_id and sc.building_id=v.building_id and sc.model_id=v.model_id
     join public.spatial_scan_floors sf on sf.scan_id=sc.id and sf.building_id=sc.building_id and sf.floor_id=s.floor_id
     where v.space_id=s.id and v.building_id=s.building_id
    ) as has_viewpoint,
    coalesce((visit_stats->'spaces'->s.id::text->>'inspections')::bigint,0) as inspections,
    coalesce((visit_stats->'spaces'->s.id::text->>'previous_inspections')::bigint,0) as previous_inspections,
    coalesce((visit_stats->'spaces'->s.id::text->>'arrivals')::bigint,0) as arrivals,
    coalesce((visit_stats->'spaces'->s.id::text->>'previous_arrivals')::bigint,0) as previous_arrivals,
    coalesce((enquiry_stats->'spaces'->>s.id::text)::bigint,0) as enquiries_period
   from public.spatial_spaces s
   where s.building_id=building.id and to_jsonb(s)->>'archived_at' is null
  ) select coalesce(jsonb_agg(to_jsonb(r) order by r.number,r.name,r.id),'[]'::jsonb) into spaces from rooms r;

  desks := jsonb_build_object('total',0,'occupied',0,'available',0,'reserved',0,'unconfirmed',0);
  if desks_table is not null then
   execute format($query$
    select jsonb_build_object('total',count(*),
     'occupied',count(*) filter(where d.availability_verified and d.status='Occupied'),
     'available',count(*) filter(where d.availability_verified and d.status='Available'),
     'reserved',count(*) filter(where d.availability_verified and d.status='Reserved'),
     'unconfirmed',count(*) filter(where not d.availability_verified or d.status is null
      or d.status not in ('Occupied','Available','Reserved')))
    from %s d join public.spatial_spaces s on s.id=d.space_id and s.building_id=d.building_id
    where d.building_id=$1 and to_jsonb(s)->>'archived_at' is null
   $query$, desks_table) into desks using building.id;
  end if;
  equipment := jsonb_build_object('total',0,'approved',0,'published',0,'pending',0);
  if equipment_table is not null then
   execute format($query$
    select jsonb_build_object('total',count(*),
     'approved',count(*) filter(where e.review_status='Approved'),
     'published',count(*) filter(where spatial_private.equipment_is_public(e.id)),
     'pending',count(*) filter(where e.review_status='Pending'))
    from %s e where e.building_id=$1
   $query$, equipment_table) into equipment using building.id;
  end if;

  -- UTC calendar buckets cover a rolling range, so first/last dates can be
  -- partial days. No event before since_at is included in these buckets.
  select jsonb_agg(jsonb_build_object('date',d.day::date,
   'inspections',coalesce((visit_stats->'daily'->d.day::date::text->>'inspections')::bigint,0),
   'arrivals',coalesce((visit_stats->'daily'->d.day::date::text->>'arrivals')::bigint,0),
   'enquiries',coalesce((enquiry_stats->'daily'->>d.day::date::text)::bigint,0)) order by d.day)
  into daily from generate_series((since_at at time zone 'UTC')::date::timestamp,
   (snapshot_at at time zone 'UTC')::date::timestamp,interval '1 day') as d(day);

  result := result || jsonb_build_array(jsonb_build_object('id',building.id,'name',building.name,
   'first_recorded_at',building_first_at,'activity',visit_stats->'activity',
   'spaces',spaces,'desks',desks,'equipment',equipment,'enquiries',enquiries,
   'daily',daily,'countries',visit_stats->'countries','languages',visit_stats->'languages'));
 end loop;
 return jsonb_build_object('generated_at',snapshot_at,'days',p_days,'since',since_at,
  'previous_since',previous_since_at,'first_recorded_at',first_at,'buildings',result,
  'modules',jsonb_build_object('equipment',equipment_table is not null,'desks',desks_table is not null,
   'enquiries',enquiries_table is not null,'visits',visits_table is not null));
end;
$$;

create function public.spatial_management_insights(p_days integer default 30)
returns jsonb language sql stable security invoker set search_path = '' as $$
 select spatial_private.management_insights(p_days);
$$;
revoke all on function spatial_private.management_insights(integer), public.spatial_management_insights(integer)
 from public,anon,authenticated;
grant execute on function spatial_private.management_insights(integer), public.spatial_management_insights(integer)
 to authenticated;
comment on function public.spatial_management_insights(integer) is
 'Read-only analytics for explicitly authorized properties. Current inventory, rolling event counts, and contact-free enquiry aggregates; not unique people, conversions, occupancy history, or financial reporting.';
notify pgrst, 'reload schema';
commit;
