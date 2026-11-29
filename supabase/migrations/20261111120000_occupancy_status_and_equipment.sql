-- Reviewed schema-only activation. Preserve legacy values and constrain future
-- occupancy writes; introduce owner-reviewed equipment records.

begin;

-- Schema-only activation. Preserve all legacy statuses (including four active
-- Inactive rooms). Owners explicitly select a confirmed status when editing.
-- Keep the prior constraint and enforce three statuses on future writes.
alter table public.spatial_spaces
  add constraint spatial_spaces_confirmed_status_check
  check (status in ('Available', 'Occupied', 'Reserved')) not valid;

create table if not exists public.spatial_equipment (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.spatial_buildings(id) on delete cascade,
  floor_id uuid references public.spatial_floors(id) on delete set null,
  scan_id uuid not null references public.spatial_scans(id) on delete cascade,
  model_id text not null,
  space_id uuid references public.spatial_spaces(id) on delete set null,
  matterport_tag_id text not null,
  name text not null,
  description text not null default '',
  keywords text[] not null default '{}',
  position_x double precision,
  position_y double precision,
  position_z double precision,
  stem_vector_x double precision,
  stem_vector_y double precision,
  stem_vector_z double precision,
  visible boolean not null default true,
  media jsonb not null default '{}'::jsonb,
  attachments jsonb not null default '[]'::jsonb,
  source_metadata jsonb not null default '{}'::jsonb,
  matterport_room_id text,
  review_status text not null default 'Pending'
    check (review_status in ('Pending', 'Approved', 'Rejected')),
  public_published boolean not null default false,
  private_notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (scan_id, matterport_tag_id),
  check (length(trim(matterport_tag_id)) > 0 and length(trim(name)) > 0),
  check (jsonb_typeof(media) in ('object', 'array')),
  check (jsonb_typeof(attachments) = 'array'),
  check (jsonb_typeof(source_metadata) = 'object'),
  check (not public_published or review_status = 'Approved')
);

create index if not exists spatial_equipment_building_idx
  on public.spatial_equipment(building_id);
create index if not exists spatial_equipment_space_idx
  on public.spatial_equipment(space_id);
create index if not exists spatial_equipment_scan_idx
  on public.spatial_equipment(scan_id);
create index if not exists spatial_equipment_public_idx
  on public.spatial_equipment(space_id)
  where review_status = 'Approved' and public_published;

alter table public.spatial_equipment enable row level security;

-- Model identity is resolved from the referenced scan; source IDs are never
-- regenerated. Validate all associations under the caller's existing RLS.
create function spatial_private.check_equipment_associations()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare scan_model text; room_floor uuid;
begin
 select s.model_id into scan_model from public.spatial_scans s
 where s.id=new.scan_id and s.building_id=new.building_id;
 if not found then raise exception 'Choose a scan in this workspace' using errcode='23503'; end if;
 if new.model_id is null or new.model_id='' then new.model_id=scan_model; end if;
 if new.model_id<>scan_model then raise exception 'Equipment model does not match its scan' using errcode='23514'; end if;
 if new.space_id is not null then
  select s.floor_id into room_floor from public.spatial_spaces s
  where s.id=new.space_id and s.building_id=new.building_id;
  if not found then raise exception 'Choose a room in this workspace' using errcode='23503'; end if;
  if new.floor_id is distinct from room_floor then
   raise exception 'Equipment floor must match its room' using errcode='23503';
  end if;
 end if;
 if new.floor_id is not null and not exists(
  select 1 from public.spatial_scan_floors sf where sf.scan_id=new.scan_id
   and sf.floor_id=new.floor_id and sf.building_id=new.building_id
 ) then raise exception 'Choose a floor linked to this scan' using errcode='23503'; end if;
 return new;
end $$;
revoke all on function spatial_private.check_equipment_associations() from public,anon,authenticated;
create trigger check_equipment_associations before insert or update on public.spatial_equipment
 for each row execute function spatial_private.check_equipment_associations();
create trigger set_updated_at before update on public.spatial_equipment
 for each row execute function spatial_private.updated_at();

-- Anonymous roles cannot read canonical room/floor/building tables. Resolve
-- only this boolean public gate in the private schema, exposing no other data.
create function spatial_private.equipment_is_public(equipment_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
  select 1 from public.spatial_equipment e
  join public.spatial_spaces s on s.id=e.space_id and s.building_id=e.building_id
  join public.spatial_floors f on f.id=s.floor_id and f.building_id=e.building_id
  join public.spatial_buildings b on b.id=e.building_id
  join public.spatial_scans scan on scan.id=e.scan_id and scan.building_id=e.building_id and scan.model_id=e.model_id
  join public.spatial_scan_floors sf on sf.scan_id=e.scan_id and sf.floor_id=f.id and sf.building_id=e.building_id
  where e.id=equipment_id and e.review_status='Approved' and e.public_published
   and e.visible and s.archived_at is null and s.public_published
   and f.public_published and b.public_published
 );
$$;
revoke all on function spatial_private.equipment_is_public(uuid) from public,anon,authenticated;
grant execute on function spatial_private.equipment_is_public(uuid) to anon,authenticated;

drop policy if exists equipment_owner_select on public.spatial_equipment;
drop policy if exists equipment_owner_insert on public.spatial_equipment;
drop policy if exists equipment_owner_update on public.spatial_equipment;
drop policy if exists equipment_owner_delete on public.spatial_equipment;
drop policy if exists equipment_public_select on public.spatial_equipment;

create policy equipment_owner_select on public.spatial_equipment
  for select to authenticated
  using (spatial_private.can_access(building_id));
create policy equipment_owner_insert on public.spatial_equipment
  for insert to authenticated
  with check (spatial_private.can_access(building_id, true));
create policy equipment_owner_update on public.spatial_equipment
  for update to authenticated
  using (spatial_private.can_access(building_id, true))
  with check (spatial_private.can_access(building_id, true));
create policy equipment_owner_delete on public.spatial_equipment
  for delete to authenticated
  using (spatial_private.can_access(building_id, true));

-- Anonymous visitors can read only explicitly reviewed/published equipment for
-- a room, floor, and building that are all already public.
create policy equipment_public_select on public.spatial_equipment
  for select to anon
  using (
    spatial_private.equipment_is_public(id)
  );

revoke all on public.spatial_equipment from anon;
-- Do not grant private_notes, audit timestamps, or other owner-only fields to
-- the anonymous role. Public navigation needs only these approved fields.
grant select (
  id,
  building_id,
  floor_id,
  scan_id,
  model_id,
  space_id,
  matterport_tag_id,
  name,
  description,
  keywords,
  position_x,
  position_y,
  position_z,
  matterport_room_id,
  review_status,
  public_published
) on public.spatial_equipment to anon;
grant select, insert, update, delete on public.spatial_equipment to authenticated;

commit;
