-- Recoverable room archival plus an owner-authorized, transactional hard delete.
-- Existing rooms remain active; no room, assignment, marker or mapping is backfilled.
begin;

alter table public.spatial_spaces
  add column archived_at timestamptz,
  add column archived_by uuid references auth.users(id) on delete set null;

create index spatial_spaces_archived_idx
  on public.spatial_spaces(building_id, archived_at);

-- Protect occupancy history even if an owner attempts a direct table delete.
-- Property deletion still cascades normally because the parent building row has
-- already left the visible relation when its child cascade runs.
create function spatial_private.protect_space_history() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if exists(select 1 from public.spatial_buildings where id=old.building_id)
     and exists(select 1 from public.spatial_occupancies where space_id=old.id) then
    raise exception 'Space has occupancy history; archive it instead.'
      using errcode='P0001';
  end if;
  return old;
end $$;
revoke all on function spatial_private.protect_space_history() from public,anon,authenticated;
create trigger protect_space_history
  before delete on public.spatial_spaces
  for each row execute function spatial_private.protect_space_history();

create function public.spatial_manage_space(target_space_id uuid, requested_action text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  room public.spatial_spaces%rowtype;
  marker_count integer := 0;
  polygon_count integer := 0;
  viewpoint_count integer := 0;
begin
  if requested_action not in ('archive','restore','delete') then
    raise exception 'Unknown space action.' using errcode='22023';
  end if;

  select * into room
  from public.spatial_spaces
  where id=target_space_id
  for update;

  if not found or not spatial_private.can_access(room.building_id,true,true) then
    raise exception 'Space unavailable.' using errcode='42501';
  end if;

  if requested_action='archive' then
    update public.spatial_spaces
      set archived_at=coalesce(archived_at,now()), archived_by=auth.uid()
      where id=room.id;
    return jsonb_build_object('action','archived','space_id',room.id);
  end if;

  if requested_action='restore' then
    update public.spatial_spaces
      set archived_at=null, archived_by=null
      where id=room.id;
    return jsonb_build_object('action','restored','space_id',room.id);
  end if;

  if exists(select 1 from public.spatial_occupancies where space_id=room.id) then
    raise exception 'Space has occupancy history; archive it instead.'
      using errcode='P0001';
  end if;

  -- Keep the architectural source polygon, but remove its active room mapping.
  update public.spatial_room_polygons
    set space_id=null, approved=false, revision=revision+1
    where space_id=room.id;
  get diagnostics polygon_count=row_count;

  delete from public.spatial_room_viewpoints where space_id=room.id;
  get diagnostics viewpoint_count=row_count;
  delete from public.spatial_markers where space_id=room.id;
  get diagnostics marker_count=row_count;
  delete from public.spatial_spaces where id=room.id;

  return jsonb_build_object(
    'action','deleted',
    'space_id',room.id,
    'markers_removed',marker_count,
    'polygons_unlinked',polygon_count,
    'viewpoints_removed',viewpoint_count
  );
end $$;

revoke all on function public.spatial_manage_space(uuid,text) from public,anon;
grant execute on function public.spatial_manage_space(uuid,text) to authenticated;

comment on column public.spatial_spaces.archived_at is
  'Recoverable owner archive. Archived rooms retain assignments and linked visual metadata.';
comment on function public.spatial_manage_space(uuid,text) is
  'Owner-only security-invoker transaction for room archive, restore, or eligible hard delete.';

commit;
