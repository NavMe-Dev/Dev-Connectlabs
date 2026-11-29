begin;
set local lock_timeout = '5s';

alter table public.spatial_scans
  add column guided_amenity_space_ids uuid[],
  add constraint spatial_scans_guided_amenity_space_ids_list
    check (coalesce(array_ndims(guided_amenity_space_ids), 1) = 1);

comment on column public.spatial_scans.guided_amenity_space_ids is
  'Owner-managed ordered Amenity Tour space IDs. NULL uses automatic eligible amenities; an empty array disables all stops.';

-- Extend the reviewed projection. Reuse its visibility rules, including owner
-- authorization for draft preview, before returning any configured space ID.
alter function spatial_private.published_experience(boolean)
  rename to published_experience_before_guided_tours;
revoke all on function spatial_private.published_experience_before_guided_tours(boolean)
  from public, anon, authenticated, service_role;

create function spatial_private.published_experience(preview boolean default false)
returns jsonb language sql stable security definer set search_path = '' as $$
  with payload as materialized (
    select spatial_private.published_experience_before_guided_tours(preview) as value
  ), visible_rooms as materialized (
    select room.id, room.building_id
    from payload
    cross join lateral jsonb_to_recordset(payload.value -> 'spaces')
      as room(id uuid, building_id uuid)
  ), visible_viewpoints as materialized (
    select viewpoint.space_id, viewpoint.building_id, viewpoint.scan_id, viewpoint.model_id
    from payload
    cross join lateral jsonb_to_recordset(payload.value -> 'room_viewpoints')
      as viewpoint(space_id uuid, building_id uuid, scan_id uuid, model_id text, sweep_id text)
    where nullif(btrim(viewpoint.sweep_id), '') is not null
  )
  select jsonb_set(payload.value, '{scans}', coalesce((
    select jsonb_agg(
      scan.value || jsonb_build_object(
        'guided_amenity_space_ids',
        case when s.guided_amenity_space_ids is not null then to_jsonb(array(
          select stop.space_id
          from unnest(s.guided_amenity_space_ids) with ordinality as stop(space_id, ordinality)
          join visible_rooms r on r.id = stop.space_id and r.building_id = s.building_id
          join visible_viewpoints v on v.space_id = r.id and v.building_id = r.building_id
            and v.scan_id = s.id and v.model_id = s.model_id
          group by stop.space_id
          order by min(stop.ordinality)
        )) end
      ) order by scan.ordinality
    )
    from jsonb_array_elements(payload.value -> 'scans') with ordinality as scan(value, ordinality)
    left join public.spatial_scans s on s.id = (scan.value ->> 'id')::uuid
      and s.building_id = (scan.value ->> 'building_id')::uuid
      and s.model_id = scan.value ->> 'model_id'
  ), '[]'::jsonb))
  from payload;
$$;

revoke all on function spatial_private.published_experience(boolean)
  from public, anon, authenticated;
grant execute on function spatial_private.published_experience(boolean)
  to anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
