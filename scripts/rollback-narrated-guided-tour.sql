-- Manual rollback proposal. Review all tour records and audio before running.
-- This file is not invoked by the app or build.
begin;
set local lock_timeout = '5s';
drop policy if exists guided_tour_audio_owner_delete on storage.objects;
drop policy if exists guided_tour_audio_owner_update on storage.objects;
drop policy if exists guided_tour_audio_owner_insert on storage.objects;
drop policy if exists guided_tour_audio_owner_select on storage.objects;
-- Storage objects must be archived and removed by an operator before the
-- bucket can be deleted. Leave the private bucket intact if it has objects.
delete from storage.buckets where id = 'guided-tour-audio'
  and not exists (select 1 from storage.objects where bucket_id = 'guided-tour-audio');
drop table if exists public.guided_tour_camera_cues;
drop table if exists public.guided_tour_translations;
drop table if exists public.guided_tour_stops;
drop table if exists public.guided_tour_media;
alter table if exists public.guided_tours
  drop constraint if exists guided_tours_published_version_fk;
drop table if exists public.guided_tour_versions;
drop table if exists public.guided_tours;
drop function if exists spatial_private.can_manage_guided_tour(uuid);
notify pgrst, 'reload schema';
commit;
