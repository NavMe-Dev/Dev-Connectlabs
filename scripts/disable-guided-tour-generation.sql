-- Non-destructive production rollback for automated narration.
-- FIRST set GUIDED_TOUR_GENERATION_ENABLED, AZURE_SPEECH_ENABLED and
-- AZURE_TRANSLATOR_ENABLED=false in the Edge runtime, then stop the worker.
-- Allow an in-flight provider unit to checkpoint before executing this file.
-- This intentionally keeps all jobs, content, media, reviews, Storage objects,
-- RLS policies, caption immutability and WAV/MP3 verification support.
begin;
do $$
begin
 if exists(select 1 from spatial_private.guided_tour_generation_jobs
  where status='running' and lease_until>clock_timestamp()) then
  raise exception 'Generation still has a live lease. Disable enqueue, stop scheduling, and let the current unit finish before revoking access.'
   using errcode='55000';
 end if;
end $$;
revoke all on function public.guided_tour_generation(text,jsonb),
 spatial_private.tour_generation(text,jsonb) from public,anon,authenticated,service_role;
notify pgrst, 'reload schema';
commit;
