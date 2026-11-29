-- Connect Labs-only configurable Category and Space Type options.
-- Prepared for approval; do not apply until explicitly approved.
begin;

alter table public.spatial_spaces
  drop constraint if exists spatial_spaces_category_check,
  drop constraint if exists spatial_spaces_type_check;

create table public.spatial_space_categories (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.spatial_buildings(id) on delete cascade,
  name text not null check (
    length(name) between 1 and 80 and name = btrim(name)
  ),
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
    length(name) between 1 and 80 and name = btrim(name)
  ),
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
    if exists (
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
    if exists (
      select 1 from public.spatial_spaces s
      where s.building_id = old.building_id
        and s.category = category_name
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
  select c.id into category_option_id
  from public.spatial_space_categories c
  where c.building_id = new.building_id and c.name = new.category;
  if category_option_id is null then
    raise exception 'Choose a Category available for this building.'
      using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.spatial_space_types t
    where t.building_id = new.building_id
      and t.category_id = category_option_id
      and t.name = new.type
  ) then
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

comment on table public.spatial_space_categories is
  'Owner-managed Connect Labs categories, scoped to a spatial building.';
comment on table public.spatial_space_types is
  'Owner-managed Connect Labs space types scoped to a category and building.';

notify pgrst, 'reload schema';
commit;
