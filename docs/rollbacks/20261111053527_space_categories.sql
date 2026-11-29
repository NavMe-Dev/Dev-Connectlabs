-- Manual rollback for 20261111053527_space_categories.sql.
-- Export category values first if owners have begun editing them.
-- Existing rooms, assignments, geometry and publication flags are preserved.
begin;
drop function spatial_private.published_experience(boolean);
alter function spatial_private.published_experience_before_categories(boolean)
  rename to published_experience;
revoke all on function spatial_private.published_experience(boolean) from public;
grant execute on function spatial_private.published_experience(boolean) to anon, authenticated;
alter table public.spatial_spaces drop column category;
notify pgrst, 'reload schema';
commit;
