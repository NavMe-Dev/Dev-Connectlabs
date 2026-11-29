-- Client accounts receive aggregates only, never owner permissions or raw rows.
-- Existing owner policies and retired legacy memberships remain intact.
begin;
set local lock_timeout = '5s';

create table spatial_private.analytics_accounts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 check (user_id <> created_by)
);
create table spatial_private.analytics_grants (
 user_id uuid not null references spatial_private.analytics_accounts(user_id) on delete cascade,
 building_id uuid not null references public.spatial_buildings(id) on delete cascade,
 primary key (user_id,building_id)
);
create index analytics_accounts_created_by on spatial_private.analytics_accounts(created_by);
create index analytics_grants_building on spatial_private.analytics_grants(building_id);
alter table spatial_private.analytics_accounts enable row level security;
alter table spatial_private.analytics_grants enable row level security;
revoke all on spatial_private.analytics_accounts, spatial_private.analytics_grants from public,anon,authenticated;

-- Server-controlled app metadata also closes the interval between Auth creation
-- and successful grant creation. A partially provisioned account fails closed.
create function spatial_private.is_analytics_only()
returns boolean language sql stable security definer set search_path = '' as $$
 select auth.uid() is not null and (
  exists(select 1 from spatial_private.analytics_accounts a where a.user_id=auth.uid())
  or exists(select 1 from auth.users u where u.id=auth.uid()
   and coalesce(u.raw_app_meta_data->>'connectlabs_analytics_created_by','') <> '')
 );
$$;
revoke all on function spatial_private.is_analytics_only() from public,anon,authenticated;
grant execute on function spatial_private.is_analytics_only() to authenticated;

-- Restrictive policies intersect existing policies: even an accidentally
-- permissive policy cannot grant an analytics-only account canonical row access.
do $$ declare relation record; begin
 for relation in
  select c.relname from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and c.relrowsecurity
   and c.relname like 'spatial\_%' escape '\'
 loop
  execute format('create policy analytics_only_no_raw_access on public.%I as restrictive for all to authenticated using (not (select spatial_private.is_analytics_only())) with check (not (select spatial_private.is_analytics_only()))',relation.relname);
 end loop;
end $$;

create function spatial_private.workspace_access()
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
 if auth.uid() is null then raise exception 'Authentication required.' using errcode='42501'; end if;
 return jsonb_build_object('analytics_only',spatial_private.is_analytics_only());
end $$;
create function public.spatial_workspace_access()
returns jsonb language sql stable security invoker set search_path = '' as $$
 select spatial_private.workspace_access();
$$;
revoke all on function spatial_private.workspace_access(), public.spatial_workspace_access() from public,anon,authenticated;
grant execute on function spatial_private.workspace_access(), public.spatial_workspace_access() to authenticated;

create function spatial_private.grant_analytics(p_user_id uuid,p_building_ids uuid[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare caller uuid := auth.uid(); created_by_id uuid; selected_ids uuid[];
begin
 if caller is null or spatial_private.is_analytics_only() then
  raise exception 'Owner access required.' using errcode='42501';
 end if;
 if p_user_id is null or p_user_id=caller or cardinality(p_building_ids) is null
  or cardinality(p_building_ids) not between 1 and 100
  or array_position(p_building_ids,null) is not null then
  raise exception 'Choose a new client account and at least one owned building.' using errcode='22023';
 end if;
 select array_agg(distinct bid order by bid) into selected_ids from unnest(p_building_ids) bid;
 if exists(select 1 from unnest(selected_ids) bid where not exists(
  select 1 from public.spatial_buildings b where b.id=bid and b.owner_id=caller
 )) then raise exception 'Choose buildings from your own workspace.' using errcode='42501'; end if;
 -- Auth Admin alone can set this marker. User-editable user_metadata is ignored.
 if not exists(select 1 from auth.users u where u.id=p_user_id
  and u.raw_app_meta_data->>'connectlabs_analytics_created_by'=caller::text)
  or exists(select 1 from public.spatial_buildings b where b.owner_id=p_user_id) then
  raise exception 'This is not a newly provisioned client account.' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('analytics-client:' || p_user_id::text,0));
 select a.created_by into created_by_id from spatial_private.analytics_accounts a where a.user_id=p_user_id;
 if found and created_by_id<>caller then raise exception 'Client account unavailable.' using errcode='42501'; end if;
 insert into spatial_private.analytics_accounts(user_id,created_by) values(p_user_id,caller) on conflict do nothing;
 delete from spatial_private.analytics_grants g where g.user_id=p_user_id;
 insert into spatial_private.analytics_grants(user_id,building_id) select p_user_id,bid from unnest(selected_ids) bid;
 return jsonb_build_object('user_id',p_user_id,'building_ids',to_jsonb(selected_ids));
end $$;
create function public.spatial_grant_analytics(p_user_id uuid,p_building_ids uuid[])
returns jsonb language sql security invoker set search_path = '' as $$
 select spatial_private.grant_analytics(p_user_id,p_building_ids);
$$;
revoke all on function spatial_private.grant_analytics(uuid,uuid[]), public.spatial_grant_analytics(uuid,uuid[]) from public,anon,authenticated;
grant execute on function spatial_private.grant_analytics(uuid,uuid[]), public.spatial_grant_analytics(uuid,uuid[]) to authenticated;

create function spatial_private.revoke_analytics(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare caller uuid := auth.uid();
begin
 if caller is null or spatial_private.is_analytics_only() or not exists(
  select 1 from spatial_private.analytics_accounts a where a.user_id=p_user_id and a.created_by=caller
 ) then raise exception 'Client account unavailable.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('analytics-client:' || p_user_id::text,0));
 delete from spatial_private.analytics_grants g where g.user_id=p_user_id;
 -- Keep the account restricted after revocation, including existing sessions.
 return jsonb_build_object('user_id',p_user_id,'revoked',true);
end $$;
create function public.spatial_revoke_analytics(p_user_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
 select spatial_private.revoke_analytics(p_user_id);
$$;
revoke all on function spatial_private.revoke_analytics(uuid), public.spatial_revoke_analytics(uuid) from public,anon,authenticated;
grant execute on function spatial_private.revoke_analytics(uuid), public.spatial_revoke_analytics(uuid) to authenticated;

create function spatial_private.client_analytics()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
 caller uuid := auth.uid(); viewer boolean; building record; counts record;
 result jsonb := '[]'::jsonb; item jsonb; equipment_count bigint; desk_count bigint;
 enquiries jsonb; enquiry_table regclass;
begin
 if caller is null then raise exception 'Authentication required.' using errcode='42501'; end if;
 viewer := spatial_private.is_analytics_only();
 enquiry_table := coalesce(to_regclass('public.spatial_enquiries'),to_regclass('spatial_private.enquiries'));
 for building in select b.id,b.name from public.spatial_buildings b
  where (not viewer and b.owner_id=caller) or (viewer and exists(
   select 1 from spatial_private.analytics_grants g where g.building_id=b.id and g.user_id=caller
   and exists(select 1 from spatial_private.analytics_accounts a where a.user_id=g.user_id and a.created_by=b.owner_id)
  )) order by b.name,b.id
 loop
  -- JSON access keeps additive analytics compatible with pre-workbook projects;
  -- absent optional fields do not cause runtime column errors.
  with room_status as (
   select case
    when s.status='Common' then 'Common'
    when to_jsonb(s)->>'occupancy_source'='inventory' then case when s.status in ('Occupied','Available','Reserved') then s.status else 'Unknown' end
    when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id
     and to_jsonb(o)->>'ended_at' is null and o.starts_on<=(now() at time zone 'UTC')::date
     and (o.ends_on is null or o.ends_on>(now() at time zone 'UTC')::date)) then 'Occupied'
    when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id
     and to_jsonb(o)->>'ended_at' is null and o.starts_on>(now() at time zone 'UTC')::date) then 'Reserved'
    when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id) then 'Available'
    when s.status in ('Occupied','Available','Reserved') then s.status
    else 'Unknown' end as status
   from public.spatial_spaces s where s.building_id=building.id and to_jsonb(s)->>'archived_at' is null
  ) select count(*) as spaces,count(*) filter(where status='Occupied') as occupied,
   count(*) filter(where status='Available') as available,count(*) filter(where status='Reserved') as reserved,
   count(*) filter(where status='Common') as common,count(*) filter(where status='Unknown') as unknown
  into counts from room_status;
  equipment_count := 0; desk_count := 0;
  if to_regclass('public.spatial_equipment') is not null then
   execute 'select count(*) from public.spatial_equipment where building_id=$1' into equipment_count using building.id;
  end if;
  if to_regclass('public.spatial_desks') is not null then
   execute 'select count(*) from public.spatial_desks d join public.spatial_spaces s on s.id=d.space_id and s.building_id=d.building_id where d.building_id=$1 and to_jsonb(s)->>''archived_at'' is null' into desk_count using building.id;
  end if;
  enquiries := jsonb_build_object('total',0,'new',0,'contacted',0,'closed',0);
  if enquiry_table is not null then
   execute format('select jsonb_build_object(''total'',count(*),''new'',count(*) filter(where status=''new''),''contacted'',count(*) filter(where status=''contacted''),''closed'',count(*) filter(where status=''closed'')) from %s where building_id=$1',enquiry_table)
    into enquiries using building.id;
  end if;
  item := jsonb_build_object('id',building.id,'name',building.name,
   'floors',(select count(*) from public.spatial_floors f where f.building_id=building.id),
   'scans',(select count(*) from public.spatial_scans s where s.building_id=building.id),
   'spaces',counts.spaces,'occupied',counts.occupied,'available',counts.available,
   'reserved',counts.reserved,'common',counts.common,'unknown',counts.unknown,
   'equipment',equipment_count,'desks',desk_count,'enquiries',enquiries);
  result := result || jsonb_build_array(item);
 end loop;
 return jsonb_build_object('generated_at',now(),'buildings',result,'modules',jsonb_build_object(
  'equipment',to_regclass('public.spatial_equipment') is not null,
  'desks',to_regclass('public.spatial_desks') is not null,
  'enquiries',enquiry_table is not null));
end $$;
create function public.spatial_client_analytics()
returns jsonb language sql stable security invoker set search_path = '' as $$
 select spatial_private.client_analytics();
$$;
revoke all on function spatial_private.client_analytics(), public.spatial_client_analytics() from public,anon,authenticated;
grant execute on function spatial_private.client_analytics(), public.spatial_client_analytics() to authenticated;

comment on function public.spatial_client_analytics() is
 'Read-only property and enquiry aggregates for explicitly granted client accounts or the property owner. Never returns contacts, messages, rents, assignments or inventory rows.';
notify pgrst, 'reload schema';
commit;
