begin;
set local lock_timeout = '5s';

create table spatial_private.space_visit_events (
 building_id uuid not null,
 space_id uuid not null,
 event text not null check (event in ('inspection', 'arrival')),
 session_key bytea not null check (octet_length(session_key) = 32),
 country text check (country collate pg_catalog."C" ~ '^[A-Z]{2}$' and country <> 'XX'),
 recorded_at timestamptz not null default now(),
 primary key (space_id, event, session_key),
 foreign key (space_id, building_id)
  references public.spatial_spaces(id, building_id) on delete cascade
);
alter table spatial_private.space_visit_events enable row level security;
revoke all on spatial_private.space_visit_events from public, anon, authenticated;
create index space_visit_events_building_recorded
 on spatial_private.space_visit_events(building_id, recorded_at);

create function spatial_private.record_space_visit(p_space_id uuid, p_session_id uuid, p_event text, p_country text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
 country_code text;
begin
 if auth.uid() is not null or p_space_id is null or p_session_id is null
  or p_session_id = '00000000-0000-0000-0000-000000000000'::uuid
  or p_event is null or p_event not in ('inspection', 'arrival') then
  return false;
 end if;

 -- Prefer the gateway country. When it is unavailable, the client can relay
 -- the same-origin Cloudflare country code. Neither value affects access.
 select upper(candidate.code collate pg_catalog."C") into country_code
 from (values
  (1, nullif(current_setting('request.headers', true), '')::jsonb ->> 'cf-ipcountry'),
  (2, p_country)
 ) as candidate(priority, code)
 where candidate.code collate pg_catalog."C" ~ '^[A-Za-z]{2}$'
  and upper(candidate.code collate pg_catalog."C") <> 'XX'
 order by candidate.priority
 limit 1;

 insert into spatial_private.space_visit_events (building_id, space_id, event, session_key, country)
 select s.building_id, s.id, p_event,
  sha256(convert_to(s.id::text || ':' || p_event || ':' || p_session_id::text, 'UTF8')),
  country_code
 from public.spatial_spaces s
 join public.spatial_buildings b on b.id = s.building_id
 join public.spatial_floors f on f.id = s.floor_id and f.building_id = s.building_id
 where s.id = p_space_id and s.archived_at is null
  and s.public_published and b.public_published and f.public_published
  and (p_event = 'inspection' or exists (
   select 1 from public.spatial_room_viewpoints v
   join public.spatial_scans sc on sc.id = v.scan_id
    and sc.building_id = v.building_id and sc.model_id = v.model_id
   join public.spatial_scan_floors sf on sf.scan_id = sc.id
    and sf.building_id = sc.building_id and sf.floor_id = s.floor_id
   where v.space_id = s.id and v.building_id = s.building_id
  ))
 on conflict (space_id, event, session_key) do nothing;

 return found;
end;
$$;
revoke all on function spatial_private.record_space_visit(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function spatial_private.record_space_visit(uuid, uuid, text, text) to anon;

create function public.spatial_record_space_visit(p_space_id uuid, p_session_id uuid, p_event text, p_country text default null)
returns boolean language sql security invoker set search_path = '' as $$
 select spatial_private.record_space_visit(p_space_id, p_session_id, p_event, p_country);
$$;
revoke all on function public.spatial_record_space_visit(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.spatial_record_space_visit(uuid, uuid, text, text) to anon;

create function spatial_private.space_visit_analytics(p_building_id uuid, p_days integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
 since timestamptz;
begin
 if not spatial_private.can_access(p_building_id, true) then
  raise exception using errcode = '42501', message = 'This building is unavailable in your workspace.';
 end if;
 if p_days is null or p_days not in (7, 30, 90) then
  raise exception using errcode = '22023', message = 'Choose a 7, 30 or 90 day analytics range.';
 end if;

 since := now() - make_interval(hours => p_days * 24);
 return (
  with by_country as (
   select e.space_id, e.country,
    count(*) filter (where e.event = 'inspection') as inspections,
    count(*) filter (where e.event = 'arrival') as visits
   from spatial_private.space_visit_events e
   where e.building_id = p_building_id and e.recorded_at >= since
   group by e.space_id, e.country
  ), space_totals as (
   select c.space_id, sum(c.inspections) as inspections, sum(c.visits) as visits,
    jsonb_agg(jsonb_build_object('country', c.country, 'inspections', c.inspections, 'visits', c.visits)
     order by c.inspections desc, c.visits desc, c.country nulls last) as countries
   from by_country c
   group by c.space_id
  ), spaces as (
   select s.id as space_id, s.office_number, s.name,
    coalesce(a.inspections, 0) as inspections, coalesce(a.visits, 0) as visits,
    coalesce(a.countries, '[]'::jsonb) as countries
   from public.spatial_spaces s
   left join space_totals a on a.space_id = s.id
   where s.building_id = p_building_id and s.archived_at is null
  )
  select jsonb_build_object(
   'days', p_days,
   'since', since,
   'spaces', coalesce(jsonb_agg(to_jsonb(r)
    order by r.inspections desc, r.visits desc, r.office_number, r.name, r.space_id), '[]'::jsonb)
  ) from spaces r
 );
end;
$$;
revoke all on function spatial_private.space_visit_analytics(uuid, integer) from public, anon, authenticated;
grant execute on function spatial_private.space_visit_analytics(uuid, integer) to authenticated;

create function public.spatial_space_visit_analytics(p_building_id uuid, p_days integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
 select spatial_private.space_visit_analytics(p_building_id, p_days);
$$;
revoke all on function public.spatial_space_visit_analytics(uuid, integer) from public, anon, authenticated;
grant execute on function public.spatial_space_visit_analytics(uuid, integer) to authenticated;

comment on table spatial_private.space_visit_events is
 'Space analytics deduplicated by room, event type and anonymous browser session. Stores a room-specific session digest, server timestamp and optional approximate country code.';
notify pgrst, 'reload schema';
commit;
