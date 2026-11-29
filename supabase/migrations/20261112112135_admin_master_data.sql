-- Admin-managed master catalogs. Supersedes the unapplied space-options draft.
-- DDL + DML seed: preserve existing room values and ownership boundaries.
begin;
set local lock_timeout = '5s';

alter table public.spatial_spaces
  drop constraint if exists spatial_spaces_category_check,
  drop constraint if exists spatial_spaces_type_check;

create table public.spatial_space_categories (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.spatial_buildings(id) on delete cascade,
  name text not null check (
    length(name) between 1 and 80 and name = btrim(name) and lower(name) <> 'all categories'
  ),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, building_id)
);
create unique index spatial_space_categories_building_name_key
  on public.spatial_space_categories(building_id, lower(name));

create table public.spatial_space_types (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.spatial_buildings(id) on delete cascade,
  category_id uuid not null,
  name text not null check (
    length(name) between 1 and 80 and name = btrim(name) and lower(name) <> 'all categories'
  ),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (category_id, building_id)
    references public.spatial_space_categories(id, building_id)
    on delete cascade
);
create unique index spatial_space_types_category_name_key
  on public.spatial_space_types(building_id, category_id, lower(name));

alter table public.spatial_space_categories enable row level security;
alter table public.spatial_space_types enable row level security;
revoke all on public.spatial_space_categories, public.spatial_space_types
  from public, anon, authenticated;
grant select, insert, update, delete
  on public.spatial_space_categories, public.spatial_space_types
  to authenticated;

create policy space_categories_select on public.spatial_space_categories
  for select to authenticated
  using (spatial_private.can_access(building_id));
create policy space_categories_insert on public.spatial_space_categories
  for insert to authenticated
  with check (spatial_private.can_access(building_id, true));
create policy space_categories_update on public.spatial_space_categories
  for update to authenticated
  using (spatial_private.can_access(building_id, true))
  with check (spatial_private.can_access(building_id, true));
create policy space_categories_delete on public.spatial_space_categories
  for delete to authenticated
  using (spatial_private.can_access(building_id, true));

create policy space_types_select on public.spatial_space_types
  for select to authenticated
  using (spatial_private.can_access(building_id));
create policy space_types_insert on public.spatial_space_types
  for insert to authenticated
  with check (spatial_private.can_access(building_id, true));
create policy space_types_update on public.spatial_space_types
  for update to authenticated
  using (spatial_private.can_access(building_id, true))
  with check (spatial_private.can_access(building_id, true));
create policy space_types_delete on public.spatial_space_types
  for delete to authenticated
  using (spatial_private.can_access(building_id, true));

create trigger set_updated_at before update on public.spatial_space_categories
  for each row execute function spatial_private.updated_at();
create trigger set_updated_at before update on public.spatial_space_types
  for each row execute function spatial_private.updated_at();

create function spatial_private.seed_space_options()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  category_row record;
begin
  insert into public.spatial_space_categories(building_id, name)
  values
    (new.id, 'Lab'),
    (new.id, 'Office'),
    (new.id, 'Common'),
    (new.id, 'Support / circulation');
  for category_row in
    select id from public.spatial_space_categories
    where building_id = new.id
  loop
    insert into public.spatial_space_types(building_id, category_id, name)
    values
      (new.id, category_row.id, 'Private office'),
      (new.id, category_row.id, 'Shared office'),
      (new.id, category_row.id, 'Dedicated desk'),
      (new.id, category_row.id, 'Hot desk zone'),
      (new.id, category_row.id, 'Meeting room'),
      (new.id, category_row.id, 'Conference room'),
      (new.id, category_row.id, 'Coworking area'),
      (new.id, category_row.id, 'Other');
  end loop;
  return new;
end;
$$;
revoke all on function spatial_private.seed_space_options() from public, anon, authenticated;
create trigger seed_space_options_after_building
  after insert on public.spatial_buildings
  for each row execute function spatial_private.seed_space_options();

create function spatial_private.guard_space_option_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  category_name text;
begin
  if tg_table_name = 'spatial_space_categories' then
    if exists(select 1 from public.spatial_buildings where id=old.building_id) and exists (
      select 1 from public.spatial_spaces s
      where s.building_id = old.building_id and s.category = old.name
    ) then
      raise exception 'Category is used by existing spaces and cannot be deleted.'
        using errcode = '23503';
    end if;
  else
    select c.name into category_name
    from public.spatial_space_categories c
    where c.id = old.category_id and c.building_id = old.building_id;
    if exists(select 1 from public.spatial_buildings where id=old.building_id) and exists (
      select 1 from public.spatial_spaces s
      where s.building_id = old.building_id
        and (s.category = category_name or s.category is null)
        and s.type = old.name
    ) then
      raise exception 'Space type is used by existing spaces and cannot be deleted.'
        using errcode = '23503';
    end if;
  end if;
  return old;
end;
$$;
revoke all on function spatial_private.guard_space_option_delete()
  from public, anon, authenticated;
create trigger guard_space_category_delete
  before delete on public.spatial_space_categories
  for each row execute function spatial_private.guard_space_option_delete();
create trigger guard_space_type_delete
  before delete on public.spatial_space_types
  for each row execute function spatial_private.guard_space_option_delete();

create function spatial_private.propagate_space_option_rename()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  category_name text;
begin
  if tg_table_name = 'spatial_space_categories' then
    update public.spatial_spaces
    set category = new.name
    where building_id = new.building_id and category = old.name;
  else
    select c.name into category_name
    from public.spatial_space_categories c
    where c.id = new.category_id and c.building_id = new.building_id;
    update public.spatial_spaces
    set type = new.name
    where building_id = new.building_id
      and category = category_name
      and type = old.name;
  end if;
  return new;
end;
$$;
revoke all on function spatial_private.propagate_space_option_rename()
  from public, anon, authenticated;
create trigger propagate_space_category_rename
  after update of name on public.spatial_space_categories
  for each row when (old.name is distinct from new.name)
  execute function spatial_private.propagate_space_option_rename();
create trigger propagate_space_type_rename
  after update of name on public.spatial_space_types
  for each row when (old.name is distinct from new.name)
  execute function spatial_private.propagate_space_option_rename();

create function spatial_private.validate_space_option_values()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  category_option_id uuid;
begin
  -- Preserve explicitly unclassified legacy records; never guess a Category.
  if new.category is null then
    perform 1 from public.spatial_space_types t
      where t.building_id=new.building_id and t.name=new.type for share;
    if not found then raise exception 'Choose a Space Type available for this building.' using errcode='23514'; end if;
    return new;
  end if;
  select c.id into category_option_id
  from public.spatial_space_categories c
  where c.building_id = new.building_id and c.name = new.category
   and (c.is_active or (tg_op='UPDATE' and old.category=new.category and old.building_id=new.building_id) or pg_trigger_depth()>1) for share;
  if category_option_id is null then
    raise exception 'Choose a Category available for this building.'
      using errcode = '23514';
  end if;
  perform 1 from public.spatial_space_types t
    where t.building_id = new.building_id
      and t.category_id = category_option_id
      and t.name = new.type and (t.is_active or (tg_op='UPDATE' and old.type=new.type and old.category=new.category and old.building_id=new.building_id) or pg_trigger_depth()>1) for share;
  if not found then
    raise exception 'Choose a Space Type available for this Category.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function spatial_private.validate_space_option_values()
  from public, anon, authenticated;
create trigger validate_space_option_values
  before insert or update of building_id, category, type
  on public.spatial_spaces
  for each row execute function spatial_private.validate_space_option_values();

-- Existing defaults remain available for every category. Existing data values
-- are also retained as options so no room loses its current category or type.
with default_categories(name) as (
  values ('Lab'), ('Office'), ('Common'), ('Support / circulation')
), all_categories as (
  select b.id as building_id, defaults.name
  from public.spatial_buildings b
  cross join default_categories defaults
  union
  select s.building_id, btrim(s.category)
  from public.spatial_spaces s
  where nullif(btrim(s.category), '') is not null
)
insert into public.spatial_space_categories(building_id, name)
select building_id, name
from all_categories
on conflict do nothing;

with default_types(name) as (
  values
    ('Private office'),
    ('Shared office'),
    ('Dedicated desk'),
    ('Hot desk zone'),
    ('Meeting room'),
    ('Conference room'),
    ('Coworking area'),
    ('Other')
), existing_types as (
  select distinct s.building_id, c.id as category_id, btrim(s.type) as name
  from public.spatial_spaces s
  join public.spatial_space_categories c
    on c.building_id = s.building_id
   and c.name = coalesce(nullif(btrim(s.category), ''), 'Lab')
  where nullif(btrim(s.type), '') is not null
), all_types as (
  select c.building_id, c.id as category_id, defaults.name
  from public.spatial_space_categories c
  cross join default_types defaults
  union
  select building_id, category_id, name from existing_types
)
insert into public.spatial_space_types(building_id, category_id, name)
select building_id, category_id, name
from all_types
on conflict do nothing;



create function spatial_private.master_option_parent_guard()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
 if new.building_id is distinct from old.building_id then
  raise exception 'Catalog entries cannot be moved between buildings.' using errcode='23514';
 end if;
 if tg_table_name = 'spatial_space_types' and to_jsonb(new)->>'category_id' is distinct from to_jsonb(old)->>'category_id' then
  raise exception 'Space types cannot be moved between categories. Create a new type instead.' using errcode='23514';
 end if;
 return new;
end $$;
revoke all on function spatial_private.master_option_parent_guard() from public,anon,authenticated;
create trigger immutable_category_parent before update on public.spatial_space_categories
 for each row execute function spatial_private.master_option_parent_guard();
create trigger immutable_type_parent before update on public.spatial_space_types
 for each row execute function spatial_private.master_option_parent_guard();
create index spatial_space_types_category_id_idx on public.spatial_space_types(category_id,building_id);

comment on table public.spatial_space_categories is
  'Owner-managed Connect Labs categories, scoped to a spatial building.';
comment on table public.spatial_space_types is
  'Owner-managed Connect Labs space types scoped to a category and building.';

alter table public.spatial_spaces drop constraint if exists spatial_spaces_confirmed_status_check;
create function spatial_private.confirmed_status_on_change()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
 if (tg_op='INSERT' or new.status is distinct from old.status)
    and new.status not in ('Available','Occupied','Reserved') then
   raise exception 'Choose Available, Occupied or Reserved.' using errcode='23514';
 end if;
 return new;
end $$;
revoke all on function spatial_private.confirmed_status_on_change() from public,anon,authenticated;
create trigger confirmed_status_on_change before insert or update of status on public.spatial_spaces
 for each row execute function spatial_private.confirmed_status_on_change();

create table public.spatial_amenities (
 id uuid primary key default gen_random_uuid(),
 building_id uuid not null references public.spatial_buildings(id) on delete cascade,
 name text not null check(length(name) between 1 and 80 and name=btrim(name)),
 is_active boolean not null default true,
 sort_order integer not null default 0,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index spatial_amenities_building_name_key on public.spatial_amenities(building_id,lower(name));
alter table public.spatial_amenities enable row level security;
revoke all on public.spatial_amenities from public,anon,authenticated;
grant select,insert,update,delete on public.spatial_amenities to authenticated;
create policy amenities_owner on public.spatial_amenities for all to authenticated
 using(spatial_private.can_access(building_id,true)) with check(spatial_private.can_access(building_id,true));
create trigger amenities_updated before update on public.spatial_amenities for each row execute function spatial_private.updated_at();
create trigger amenities_parent before update on public.spatial_amenities for each row execute function spatial_private.master_option_parent_guard();
create function spatial_private.amenity_change_guard()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then
  if exists(select 1 from public.spatial_buildings where id=old.building_id) and exists(select 1 from public.spatial_spaces where building_id=old.building_id and old.name=any(amenities)) then
   raise exception 'Amenity is used by existing spaces and cannot be deleted.' using errcode='23503';
  end if;
  return old;
 end if;
 update public.spatial_spaces set amenities=array_replace(amenities,old.name,new.name)
 where building_id=new.building_id and old.name=any(amenities);
 return new;
end $$;
revoke all on function spatial_private.amenity_change_guard() from public,anon,authenticated;
create trigger amenity_delete_guard before delete on public.spatial_amenities for each row execute function spatial_private.amenity_change_guard();
create trigger amenity_rename after update of name on public.spatial_amenities for each row when(old.name is distinct from new.name) execute function spatial_private.amenity_change_guard();

create function spatial_private.seed_master_defaults(bid uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 insert into public.spatial_space_categories(building_id,name)
 select bid,name from (values ('Lab'),('Office'),('Common'),('Support / circulation')) d(name) on conflict do nothing;
 insert into public.spatial_space_types(building_id,category_id,name)
 select bid,c.id,d.name from public.spatial_space_categories c
 join (values ('Lab','Core Lab'),
('Lab','Small Lab'),
('Lab','Medium Lab'),
('Lab','Flex Lab'),
('Lab','Shared Support Lab'),
('Lab','Large Lab'),
('Lab','Glass Wash / AutoClave'),
('Lab','Equipment'),
('Office','Office'),
('Common','Lobby / Management'),
('Common','Conference'),
('Common','Cafe'),
('Common','Wellness'),
('Common','Phone'),
('Support / circulation','Women'),
('Support / circulation','Men'),
('Support / circulation','AV / IT'),
('Support / circulation','Electrical'),
('Support / circulation','Elevator Lobby'),
('Support / circulation','Corridor'),
('Support / circulation','Mail'),
('Support / circulation','Gas'),
('Support / circulation','Shared Work Space'),
('Support / circulation','Copy'),
('Support / circulation','IT'),
('Support / circulation','Collaboration'),
('Support / circulation','Closet'),
('Support / circulation','Office')) d(category,name) on d.category=c.name
 where c.building_id=bid on conflict do nothing;
 insert into public.spatial_amenities(building_id,name)
 select distinct bid,btrim(value) from public.spatial_spaces s cross join lateral unnest(s.amenities) value
 where s.building_id=bid and length(btrim(value)) between 1 and 80 on conflict do nothing;
end $$;
revoke all on function spatial_private.seed_master_defaults(uuid) from public,anon,authenticated;
create function spatial_private.seed_extra_master_defaults()
returns trigger language plpgsql security definer set search_path='' as $$
begin perform spatial_private.seed_master_defaults(new.id); return new; end $$;
revoke all on function spatial_private.seed_extra_master_defaults() from public,anon,authenticated;
create trigger zz_seed_master_defaults after insert on public.spatial_buildings for each row execute function spatial_private.seed_extra_master_defaults();
do $$ declare b record; begin for b in select id from public.spatial_buildings loop perform spatial_private.seed_master_defaults(b.id); end loop; end $$;

create function public.spatial_seed_master_data(p_building_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not spatial_private.can_access(p_building_id,true) then raise exception 'Building unavailable or permission denied.' using errcode='42501'; end if;
 perform spatial_private.seed_master_defaults(p_building_id);
end $$;
revoke all on function public.spatial_seed_master_data(uuid) from public,anon,authenticated;
grant execute on function public.spatial_seed_master_data(uuid) to authenticated;

-- Only schema descriptions for application records; no schema editing or SQL execution.
create function public.spatial_master_data_schema(p_building_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if not spatial_private.can_access(p_building_id,true) then raise exception 'Building unavailable or permission denied.' using errcode='42501'; end if;
 select jsonb_build_object('version',1,'tables',jsonb_agg(t.definition order by t.name)) into result from (
 select c.table_name name,jsonb_build_object('name',replace(c.table_name,'spatial_',''),'fields',jsonb_agg(jsonb_build_object(
  'name',c.column_name,'type',c.data_type,'required',c.is_nullable='NO' and c.column_default is null,
  'default',c.column_default,'nullable',c.is_nullable='YES',
  'editable',c.column_name not in ('id','building_id','owner_id','created_at','updated_at','archived_at','archived_by','revision') and c.column_name not like 'public_%',
  'reference',(select replace(fc.table_name,'spatial_','') from information_schema.key_column_usage k
    join information_schema.referential_constraints rc on rc.constraint_schema=k.constraint_schema and rc.constraint_name=k.constraint_name
    join information_schema.key_column_usage fc on fc.constraint_schema=rc.unique_constraint_schema and fc.constraint_name=rc.unique_constraint_name and fc.ordinal_position=k.position_in_unique_constraint
    where k.table_schema='public' and k.table_name=c.table_name and k.column_name=c.column_name
    order by (fc.table_name='spatial_buildings') desc limit 1)
 ) order by c.ordinal_position)) definition
 from information_schema.columns c where c.table_schema='public'
 and c.table_name in ('spatial_buildings','spatial_floors','spatial_scans','spatial_scan_floors','spatial_spaces','spatial_companies','spatial_occupancies','spatial_equipment','spatial_markers','spatial_room_viewpoints','spatial_blueprints','spatial_room_polygons','spatial_building_experiences','spatial_space_categories','spatial_space_types','spatial_amenities')
 group by c.table_name) t;
 return result;
end $$;
revoke all on function public.spatial_master_data_schema(uuid) from public,anon,authenticated;
grant execute on function public.spatial_master_data_schema(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
