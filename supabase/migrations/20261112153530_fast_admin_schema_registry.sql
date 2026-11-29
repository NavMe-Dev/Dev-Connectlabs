begin;
set local lock_timeout = '5s';

-- The correlated information_schema FK joins exceeded PostgREST's statement
-- timeout on the hosted catalog. Read the allowlisted catalog once instead.
create or replace function public.spatial_master_data_schema(p_building_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not spatial_private.can_access(p_building_id, true) then
    raise exception 'Building unavailable or permission denied.' using errcode = '42501';
  end if;
  with columns as materialized (
    select t.oid table_oid, t.relname table_name, a.attnum, a.attname column_name,
      case when ty.typcategory = 'A' then 'ARRAY'
           when ty.typtype in ('e','c') then 'USER-DEFINED'
           else pg_catalog.format_type(a.atttypid, null) end data_type,
      not a.attnotnull nullable, pg_catalog.pg_get_expr(d.adbin, d.adrelid) column_default
    from pg_catalog.pg_class t
    join pg_catalog.pg_namespace n on n.oid = t.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
    join pg_catalog.pg_type ty on ty.oid = a.atttypid
    left join pg_catalog.pg_attrdef d on d.adrelid = t.oid and d.adnum = a.attnum
    where n.nspname = 'public' and t.relkind in ('r','p')
      and t.relname in ('spatial_buildings','spatial_floors','spatial_scans',
        'spatial_scan_floors','spatial_spaces','spatial_companies','spatial_occupancies',
        'spatial_equipment','spatial_markers','spatial_room_viewpoints','spatial_blueprints',
        'spatial_room_polygons','spatial_building_experiences','spatial_space_categories',
        'spatial_space_types','spatial_amenities','spatial_desks')
  ), foreign_keys as materialized (
    select k.conrelid, key.attnum,
      replace(target.relname, 'spatial_', '') reference,
      row_number() over (partition by k.conrelid, key.attnum
        order by (target.relname = 'spatial_buildings') desc, target.relname) priority
    from pg_catalog.pg_constraint k
    join pg_catalog.pg_class target on target.oid = k.confrelid
    cross join lateral unnest(k.conkey) key(attnum)
    where k.contype = 'f' and k.conrelid in (select table_oid from columns)
  ), definitions as (
    select c.table_name, jsonb_build_object(
      'name', replace(c.table_name, 'spatial_', ''),
      'fields', jsonb_agg(jsonb_build_object(
        'name', c.column_name, 'type', c.data_type,
        'required', not c.nullable and c.column_default is null,
        'default', c.column_default, 'nullable', c.nullable,
        'editable', case when c.table_name = 'spatial_desks' then
          c.column_name not in ('id','building_id','created_at','updated_at','source_metadata')
          else c.column_name not in ('id','building_id','owner_id','created_at','updated_at','archived_at','archived_by','revision')
            and c.column_name not like 'public_%' end,
        'reference', case when c.table_name = 'spatial_desks' then
          case c.column_name when 'space_id' then 'spaces' when 'company_id' then 'companies' end
          else fk.reference end
      ) order by c.attnum)
    ) definition
    from columns c left join foreign_keys fk
      on fk.conrelid = c.table_oid and fk.attnum = c.attnum and fk.priority = 1
    group by c.table_name
  )
  select jsonb_build_object('version', 1, 'tables', jsonb_agg(definition order by table_name))
    into result from definitions;
  return result;
end $$;
revoke all on function public.spatial_master_data_schema(uuid) from public, anon, authenticated;
grant execute on function public.spatial_master_data_schema(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
