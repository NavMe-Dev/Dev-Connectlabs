-- One application account type: Superadmin of the account's own workspace.
-- Preserve the legacy table for migration compatibility; it no longer grants access.
begin;
alter policy buildings_select on public.spatial_buildings
 using (owner_id = (select auth.uid()));

-- Compatibility booleans remain for existing policies/RPC signatures, but no
-- read/write tiers or membership roles participate in authorization anymore.
-- The building SELECT policy is direct, so this invoker lookup is non-recursive.
create or replace function spatial_private.can_access(
 bid uuid, write_access boolean default false, owner_only boolean default false
) returns boolean language sql stable security invoker set search_path = '' as $$
 select auth.uid() is not null and exists (
  select 1 from public.spatial_buildings b where b.id=bid and b.owner_id=auth.uid()
 );
$$;
revoke all on function spatial_private.can_access(uuid,boolean,boolean) from public;
grant execute on function spatial_private.can_access(uuid,boolean,boolean) to authenticated;
revoke all privileges on public.spatial_building_members from authenticated, anon, public;
comment on table public.spatial_building_members is
 'Retired legacy membership records. Spatial Studio uses one Superadmin account type with account-scoped workspace access.';
alter policy building_members_select on public.spatial_building_members using (false);
alter policy building_members_insert on public.spatial_building_members with check (false);
alter policy building_members_update on public.spatial_building_members using (false) with check (false);
alter policy building_members_delete on public.spatial_building_members using (false);
commit;
