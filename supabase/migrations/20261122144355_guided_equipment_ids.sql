begin;
set local lock_timeout = '5s';

alter table public.spatial_scans
  add column guided_equipment_ids uuid[],
  add constraint spatial_scans_guided_equipment_ids_list
    check (coalesce(array_ndims(guided_equipment_ids), 1) = 1);

comment on column public.spatial_scans.guided_equipment_ids is
  'Owner-managed ordered Equipment Tour IDs. NULL uses automatic eligible equipment; an empty array disables all equipment stops.';

-- Retain the existing public scan projection and its owner-preview scope.
-- Apply the equipment publication rule even in previews, as both tours use the
-- same published equipment destinations.
alter function spatial_private.published_experience(boolean)
  rename to published_experience_before_equipment_tours;
revoke all on function spatial_private.published_experience_before_equipment_tours(boolean)
  from public, anon, authenticated, service_role;

create function spatial_private.published_experience(preview boolean default false)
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
            and e.matterport_tag_id !~ '^[[:space:]]*(connectlabs:|$)'
            and e.position_x > '-Infinity'::double precision and e.position_x < 'Infinity'::double precision
            and e.position_y > '-Infinity'::double precision and e.position_y < 'Infinity'::double precision
            and e.position_z > '-Infinity'::double precision and e.position_z < 'Infinity'::double precision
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

revoke all on function spatial_private.published_experience(boolean)
  from public, anon, authenticated;
grant execute on function spatial_private.published_experience(boolean)
  to anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
