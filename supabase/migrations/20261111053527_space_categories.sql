-- Reviewed schema-only activation. Connect Labs tables only; no backfill.
begin;

-- No guessed default. Legacy rooms without a reviewed inventory match remain
-- unclassified until an owner selects Category in Create/Edit Space.
alter table public.spatial_spaces
  add column category text,
  add constraint spatial_spaces_category_check
    check (category in ('Lab', 'Office', 'Common', 'Support / circulation'));

-- Schema-only activation: the owner declined the inventory backfill.
-- Existing rows receive no guessed category; owners select it when editing.

comment on column public.spatial_spaces.category is
 'Inventory Category, separate from Space Type. Required by owner Create/Edit forms; legacy unclassified rows require owner review.';

-- Keep every existing publication gate and approved-field projection intact.
-- Add only Category to room objects already returned by the reviewed API.
alter function spatial_private.published_experience(boolean)
  rename to published_experience_before_categories;
revoke all on function spatial_private.published_experience_before_categories(boolean)
  from public, anon, authenticated;

create function spatial_private.published_experience(preview boolean default false)
returns jsonb language sql stable security definer set search_path = '' as $$
 with payload as materialized (
  select spatial_private.published_experience_before_categories(preview) as value
 )
 select jsonb_set(payload.value, '{spaces}', coalesce((
  select jsonb_agg(
   room.value || jsonb_build_object('category', s.category)
   order by room.ordinality
  )
  from jsonb_array_elements(payload.value -> 'spaces') with ordinality room(value, ordinality)
  left join public.spatial_spaces s
   on s.id::text = room.value ->> 'id'
    and s.building_id::text = room.value ->> 'building_id'
 ), '[]'::jsonb))
 from payload;
$$;
revoke all on function spatial_private.published_experience(boolean)
  from public, anon, authenticated;
grant execute on function spatial_private.published_experience(boolean)
  to anon, authenticated;

-- Existing RLS and public RPC permissions are deliberately unchanged.
notify pgrst, 'reload schema';
commit;
