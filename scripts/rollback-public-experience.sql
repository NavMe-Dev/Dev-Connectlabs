-- Emergency rollback for 20261108071957_public_experience.sql.
-- This removes only the public publication API and its additive metadata.
-- It does not delete or change buildings, scans, rooms, markers, assignments,
-- viewpoints, blueprints, polygons, images, or existing owner RLS policies.
-- Review any saved publication choices before running: dropping the columns
-- also drops those choices, although canonical private records remain intact.
begin;

drop policy if exists spatial_published_images on storage.objects;

drop function if exists public.spatial_public_experience(boolean);
drop function if exists spatial_private.published_image(text);
drop function if exists spatial_private.published_experience(boolean);
drop function if exists spatial_private.published_experience_before_google_maps(boolean);
revoke usage on schema spatial_private from anon;

alter table public.spatial_companies
 drop column if exists public_published,
 drop column if exists public_display_name;
alter table public.spatial_spaces
 drop column if exists public_images,
 drop column if exists public_occupancy,
 drop column if exists public_company,
 drop column if exists public_description,
 drop column if exists public_published;
alter table public.spatial_floors
 drop column if exists public_images,
 drop column if exists public_published;
alter table public.spatial_buildings
 drop column if exists public_images,
 drop column if exists public_published;

notify pgrst, 'reload schema';
commit;
