-- Reverse ONLY the non-destructive queue-access rollback.
-- Keep all three provider/generation enable flags false. Restoring SQL access
-- does not authorize credentials, charges, job replay, publication or activation.
begin;
revoke all on function public.guided_tour_generation(text,jsonb),
 spatial_private.tour_generation(text,jsonb) from public,anon,authenticated;
grant execute on function public.guided_tour_generation(text,jsonb),
 spatial_private.tour_generation(text,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
