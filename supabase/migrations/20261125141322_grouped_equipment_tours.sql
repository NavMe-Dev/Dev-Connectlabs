begin;
set local lock_timeout = '5s';
-- Preserve the existing approved-public projection, including explicit owner order.
-- A verified room overview or equipment camera can establish a room chapter
-- without fabricating an individual instrument marker.
create or replace function spatial_private.published_experience(preview boolean default false)
returns jsonb language sql stable security definer set search_path = '' as $$
  with payload as materialized (
    select spatial_private.published_experience_before_equipment_tours(preview) as value
  )
  select jsonb_set(payload.value, '{scans}', coalesce((
    select jsonb_agg(
      scan.value || jsonb_build_object(
        'guided_equipment_ids',
        case when s.guided_equipment_ids is not null then to_jsonb(array(
          select stop.equipment_id
          from unnest(s.guided_equipment_ids) with ordinality as stop(equipment_id, ordinality)
          join public.spatial_equipment e on e.id = stop.equipment_id
            and e.scan_id = s.id and e.building_id = s.building_id and e.model_id = s.model_id
          where spatial_private.equipment_is_public(e.id)
            and (
              (e.matterport_tag_id !~ '^[[:space:]]*(connectlabs:|$)'
                and e.position_x > '-Infinity'::double precision and e.position_x < 'Infinity'::double precision
                and e.position_y > '-Infinity'::double precision and e.position_y < 'Infinity'::double precision
                and e.position_z > '-Infinity'::double precision and e.position_z < 'Infinity'::double precision)
              or (e.viewpoint_sweep_id is not null and e.viewpoint_model_id = e.model_id)
              or exists (select 1 from public.spatial_room_viewpoints v
                where v.space_id=e.space_id and v.scan_id=e.scan_id
                  and v.model_id=e.model_id and v.building_id=e.building_id)
            )
          group by stop.equipment_id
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
notify pgrst, 'reload schema';
commit;
