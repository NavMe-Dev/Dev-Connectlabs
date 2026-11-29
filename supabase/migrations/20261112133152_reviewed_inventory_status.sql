-- Reviewed inventory can govern status independently of dated company history.
-- Keep raw company/assignment records, contact details and financial fields private.
begin;
set local lock_timeout = '5s';
alter table public.spatial_spaces add column occupancy_source text not null default 'assignment' check(occupancy_source in ('assignment','inventory'));
comment on column public.spatial_spaces.occupancy_source is 'assignment: resolve dates; inventory: owner-reviewed status while preserving company history.';
create or replace function spatial_private.published_experience(preview boolean default false)
returns jsonb language sql stable security definer set search_path = '' as $$
 with payload as materialized (
  select spatial_private.published_experience_before_categories(preview) as value
 )
 select jsonb_set(payload.value, '{spaces}', coalesce((
  select jsonb_agg(
   room.value || jsonb_build_object(
    'category', s.category,
    'name', case when s.public_description then s.name else s.office_number end,
    'area', s.area,
    'capacity', s.capacity,
    'amenities', case when s.public_description then s.amenities else '{}'::text[] end,
    'published_status', case when s.public_occupancy then
     case
      when s.occupancy_source='inventory' then s.status
      when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id and o.ended_at is null
       and o.starts_on <= (now() at time zone 'UTC')::date
       and (o.ends_on is null or o.ends_on > (now() at time zone 'UTC')::date)) then 'Occupied'
      when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id and o.ended_at is null
       and o.starts_on > (now() at time zone 'UTC')::date) then 'Reserved'
      when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id) then 'Available'
      when s.status in ('Available','Occupied','Reserved') then s.status
      else 'Unknown'
     end
    end
   ) order by room.ordinality
  )
  from jsonb_array_elements(payload.value -> 'spaces') with ordinality room(value, ordinality)
  join public.spatial_spaces s on s.id::text=room.value->>'id' and s.building_id::text=room.value->>'building_id'
 ), '[]'::jsonb)) from payload;
$$;
revoke all on function spatial_private.published_experience(boolean) from public,anon,authenticated;
grant execute on function spatial_private.published_experience(boolean) to anon,authenticated,service_role;
notify pgrst, 'reload schema';
commit;
