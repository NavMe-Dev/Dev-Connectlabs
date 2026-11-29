-- DML: restore missing inventory defaults in buildings owned by the current user.
-- Run in an authenticated owner session, or use Master Data > Restore missing defaults.
-- Idempotent: no existing entries are overwritten or deleted.
begin;
select public.spatial_seed_master_data(id)
from public.spatial_buildings
where owner_id = (select auth.uid());
commit;
