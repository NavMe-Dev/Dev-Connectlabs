-- Explicit, owner-scoped section access. Delegates never receive raw table access.
begin;
set local lock_timeout = '5s';

create table spatial_private.managed_accounts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 created_by uuid not null references auth.users(id),
 sections jsonb not null,
 disabled boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(user_id <> created_by), check(jsonb_typeof(sections)='object')
);
create index managed_accounts_created_by on spatial_private.managed_accounts(created_by);
create table spatial_private.managed_buildings (
 user_id uuid not null references spatial_private.managed_accounts(user_id) on delete cascade,
 building_id uuid not null references public.spatial_buildings(id) on delete cascade,
 primary key(user_id,building_id)
);
create index managed_buildings_building on spatial_private.managed_buildings(building_id);
alter table spatial_private.managed_accounts enable row level security;
alter table spatial_private.managed_buildings enable row level security;
revoke all on spatial_private.managed_accounts,spatial_private.managed_buildings from public,anon,authenticated;

create function spatial_private.is_managed_user()
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (
  exists(select 1 from spatial_private.managed_accounts a where a.user_id=auth.uid())
  or exists(select 1 from auth.users u where u.id=auth.uid()
   and coalesce(u.raw_app_meta_data->>'connectlabs_managed_created_by','')<>'')
 );
$$;
revoke all on function spatial_private.is_managed_user() from public,anon,authenticated;
grant execute on function spatial_private.is_managed_user() to authenticated;

-- The existing restrictive policies also cover pending/disabled section users.
create or replace function spatial_private.is_analytics_only()
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (
  exists(select 1 from spatial_private.analytics_accounts a where a.user_id=auth.uid())
  or spatial_private.is_managed_user()
  or exists(select 1 from auth.users u where u.id=auth.uid()
   and coalesce(u.raw_app_meta_data->>'connectlabs_analytics_created_by','')<>'')
 );
$$;

create function spatial_private.section_access(p_building_id uuid,p_section text,p_manage boolean default false)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
  select 1 from public.spatial_buildings b where b.id=p_building_id and (
   (not spatial_private.is_analytics_only() and b.owner_id=auth.uid()) or (
    p_section='analytics' and not p_manage and not spatial_private.is_managed_user() and exists(
     select 1 from spatial_private.analytics_grants g join spatial_private.analytics_accounts a on a.user_id=g.user_id
     where g.user_id=auth.uid() and g.building_id=b.id and a.created_by=b.owner_id
    )
   ) or exists(
    select 1 from spatial_private.managed_accounts a
    join spatial_private.managed_buildings g on g.user_id=a.user_id
    where a.user_id=auth.uid() and not a.disabled and a.created_by=b.owner_id
     and g.building_id=b.id
     and a.sections->>p_section=any(case when p_manage then array['manage'] else array['view','manage'] end)
   )
  )
 );
$$;
revoke all on function spatial_private.section_access(uuid,text,boolean) from public,anon,authenticated;
grant execute on function spatial_private.section_access(uuid,text,boolean) to authenticated;

create or replace function spatial_private.workspace_access()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare managed boolean; permissions jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required.' using errcode='42501'; end if;
 managed:=spatial_private.is_managed_user();
 permissions:=jsonb_build_object('analytics','none','spaces','none','companies','none','equipment','none','enquiries','none');
 if managed then
  select a.sections into permissions from spatial_private.managed_accounts a
   where a.user_id=auth.uid() and not a.disabled and exists(
    select 1 from spatial_private.managed_buildings g join public.spatial_buildings b on b.id=g.building_id
    where g.user_id=a.user_id and b.owner_id=a.created_by
   );
  permissions:=coalesce(permissions,jsonb_build_object('analytics','none','spaces','none','companies','none','equipment','none','enquiries','none'));
 elsif spatial_private.is_analytics_only() then
  permissions:=permissions||jsonb_build_object('analytics','view');
 else
  permissions:=jsonb_build_object('analytics','view','spaces','manage','companies','manage','equipment','manage','enquiries','manage');
 end if;
 return jsonb_build_object('analytics_only',spatial_private.is_analytics_only() and not managed,'managed_user',managed,'sections',permissions);
end $$;

create function spatial_private.save_user_access(p_user_id uuid,p_building_ids uuid[],p_sections jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare caller uuid:=auth.uid(); selected_ids uuid[]; normalized jsonb; key text; mode text;
begin
 if caller is null or spatial_private.is_analytics_only() then raise exception 'Owner access required.' using errcode='42501'; end if;
 if p_user_id is null or p_user_id=caller or cardinality(p_building_ids) is null or cardinality(p_building_ids) not between 1 and 100
  or array_position(p_building_ids,null) is not null or jsonb_typeof(p_sections) is distinct from 'object' then
  raise exception 'Choose a client account, properties and section permissions.' using errcode='22023';
 end if;
 normalized:=jsonb_build_object('analytics','none','spaces','none','companies','none','equipment','none','enquiries','none');
 for key,mode in select k,v#>>'{}' from jsonb_each(p_sections) as e(k,v) loop
  if key<>all(array['analytics','spaces','companies','equipment','enquiries']) or mode is null
   or jsonb_typeof(p_sections->key)<>'string' or mode<>all(array['none','view','manage']) or (key='analytics' and mode='manage') then
   raise exception 'Unsupported section permission.' using errcode='22023';
  end if;
  normalized:=normalized||jsonb_build_object(key,mode);
 end loop;
 if not exists(select 1 from jsonb_each_text(normalized) e where e.value<>'none') then
  raise exception 'Select at least one section.' using errcode='22023';
 end if;
 select array_agg(distinct bid order by bid) into selected_ids from unnest(p_building_ids) bid;
 if exists(select 1 from unnest(selected_ids) bid where not exists(select 1 from public.spatial_buildings b where b.id=bid and b.owner_id=caller)) then
  raise exception 'Choose properties from your own workspace.' using errcode='42501';
 end if;
 if not exists(select 1 from auth.users u where u.id=p_user_id and (
   u.raw_app_meta_data->>'connectlabs_managed_created_by'=caller::text
   or u.raw_app_meta_data->>'connectlabs_analytics_created_by'=caller::text))
  or exists(select 1 from public.spatial_buildings b where b.owner_id=p_user_id)
  or exists(select 1 from spatial_private.managed_accounts a where a.user_id=p_user_id and a.created_by<>caller)
  or exists(select 1 from spatial_private.analytics_accounts a where a.user_id=p_user_id and a.created_by<>caller) then
  raise exception 'This is not a client account created by you.' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('analytics-client:'||p_user_id::text,0));
 insert into spatial_private.managed_accounts(user_id,created_by,sections) values(p_user_id,caller,normalized)
  on conflict(user_id) do update set sections=excluded.sections,disabled=false,updated_at=now();
 delete from spatial_private.managed_buildings where user_id=p_user_id;
 insert into spatial_private.managed_buildings(user_id,building_id) select p_user_id,bid from unnest(selected_ids) bid;
 -- Reuse the existing aggregate projection without broadening its raw-row rules.
 insert into spatial_private.analytics_accounts(user_id,created_by) values(p_user_id,caller) on conflict do nothing;
 delete from spatial_private.analytics_grants where user_id=p_user_id;
 if normalized->>'analytics'='view' then
  insert into spatial_private.analytics_grants(user_id,building_id) select p_user_id,bid from unnest(selected_ids) bid;
 end if;
 return jsonb_build_object('user_id',p_user_id,'building_ids',to_jsonb(selected_ids),'sections',normalized,'disabled',false);
end $$;
create function public.spatial_save_user_access(p_user_id uuid,p_building_ids uuid[],p_sections jsonb)
returns jsonb language sql security invoker set search_path='' as $$ select spatial_private.save_user_access(p_user_id,p_building_ids,p_sections); $$;

create function spatial_private.list_managed_users()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or spatial_private.is_analytics_only() then raise exception 'Owner access required.' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',a.user_id,'email',u.email,'created_at',a.created_at,
  'building_ids',coalesce((select jsonb_agg(g.building_id order by g.building_id) from spatial_private.managed_buildings g where g.user_id=a.user_id),'[]'::jsonb),
  'sections',a.sections,'disabled',a.disabled) order by lower(u.email),a.user_id)
  from spatial_private.managed_accounts a join auth.users u on u.id=a.user_id where a.created_by=auth.uid()),'[]'::jsonb);
end $$;
create function public.spatial_list_managed_users()
returns jsonb language sql stable security invoker set search_path='' as $$ select spatial_private.list_managed_users(); $$;

create function spatial_private.revoke_user_access(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or spatial_private.is_analytics_only() or not exists(
  select 1 from spatial_private.managed_accounts a where a.user_id=p_user_id and a.created_by=auth.uid()
 ) then raise exception 'Client account unavailable.' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('analytics-client:'||p_user_id::text,0));
 update spatial_private.managed_accounts set disabled=true,updated_at=now() where user_id=p_user_id;
 delete from spatial_private.managed_buildings where user_id=p_user_id;
 delete from spatial_private.analytics_grants where user_id=p_user_id;
 return jsonb_build_object('user_id',p_user_id,'disabled',true);
end $$;
create function public.spatial_revoke_user_access(p_user_id uuid)
returns jsonb language sql security invoker set search_path='' as $$ select spatial_private.revoke_user_access(p_user_id); $$;

-- Resolve the same assignment/inventory modes as the canonical owner interface
-- without returning company identities or assignment history to a delegate.
create function spatial_private.section_room_status(p_space_id uuid)
returns text language sql stable security invoker set search_path='' as $$
 select case
  when s.status='Common' then 'Common'
  when to_jsonb(s)->>'occupancy_source'='inventory' then case when s.status in ('Occupied','Available','Reserved') then s.status else 'Reserved' end
  when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id
   and to_jsonb(o)->>'ended_at' is null and o.starts_on<=(now() at time zone 'UTC')::date
   and (o.ends_on is null or o.ends_on>(now() at time zone 'UTC')::date)) then 'Occupied'
  when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id
   and to_jsonb(o)->>'ended_at' is null and o.starts_on>(now() at time zone 'UTC')::date) then 'Reserved'
  when exists(select 1 from public.spatial_occupancies o where o.space_id=s.id) then 'Available'
  when s.status in ('Occupied','Available','Reserved') then s.status else 'Reserved' end
 from public.spatial_spaces s where s.id=p_space_id;
$$;
revoke all on function spatial_private.section_room_status(uuid) from public,anon,authenticated;

create function spatial_private.user_section(p_section text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ids uuid[]; buildings jsonb; records jsonb; mode text; relation regclass; projection text; extra text:='';
begin
 if auth.uid() is null or p_section is null or p_section<>all(array['analytics','spaces','companies','equipment','enquiries']) then
  raise exception 'Section access denied.' using errcode='42501';
 end if;
 select array_agg(b.id order by b.id),jsonb_agg(jsonb_build_object('id',b.id,'name',b.name) order by b.name,b.id)
  into ids,buildings from public.spatial_buildings b where spatial_private.section_access(b.id,p_section);
 if ids is null then raise exception 'Section access denied.' using errcode='42501'; end if;
 mode:=case when exists(select 1 from unnest(ids) bid where spatial_private.section_access(bid,p_section,true)) then 'manage' else 'view' end;
 case p_section
 when 'analytics' then
  mode:='view';
  relation:=to_regclass('public.spatial_spaces');
  projection:='jsonb_build_object(''id'',r.id,''building_id'',r.building_id,''name'',r.name,''office_number'',r.office_number,''type'',r.type,''category'',to_jsonb(r)->>''category'',''capacity'',r.capacity,''status'',spatial_private.section_room_status(r.id))';
  extra:=' and to_jsonb(r)->>''archived_at'' is null';
 when 'spaces' then
  relation:=to_regclass('public.spatial_spaces');
  projection:='jsonb_build_object(''id'',r.id,''building_id'',r.building_id,''name'',r.name,''office_number'',r.office_number,''type'',r.type,''category'',to_jsonb(r)->>''category'',''capacity'',r.capacity,''area'',r.area,''status'',spatial_private.section_room_status(r.id),''description'',r.description)';
  extra:=' and to_jsonb(r)->>''archived_at'' is null';
 when 'companies' then
  relation:=to_regclass('public.spatial_companies');
  projection:='jsonb_build_object(''id'',r.id,''building_id'',r.building_id,''name'',r.name,''description'',r.description,''contact_name'',r.contact_name,''contact_email'',r.contact_email,''contact_phone'',r.contact_phone,''status'',r.status)';
 when 'equipment' then
  relation:=to_regclass('public.spatial_equipment');
  projection:='jsonb_build_object(''id'',r.id,''building_id'',r.building_id,''name'',r.name,''description'',r.description,''keywords'',r.keywords,''visible'',r.visible,''review_status'',r.review_status)';
 when 'enquiries' then
  relation:=coalesce(to_regclass('public.spatial_enquiries'),to_regclass('spatial_private.enquiries'));
  projection:='jsonb_build_object(''id'',r.id,''building_id'',r.building_id,''room_number'',r.room_number,''first_name'',r.first_name,''last_name'',r.last_name,''company'',r.company,''email'',r.email,''phone'',r.phone,''interest'',r.interest,''referral'',r.referral,''message'',r.message,''status'',r.status,''submitted_at'',r.submitted_at)';
 end case;
 records:='[]'::jsonb;
 if relation is not null then
  execute format('select coalesce(jsonb_agg(%s order by r.id),''[]''::jsonb) from %s r where r.building_id=any($1)%s',projection,relation,extra)
   into records using ids;
 end if;
 return jsonb_build_object('section',p_section,'access',mode,'buildings',coalesce(buildings,'[]'::jsonb),'records',records,'configured',relation is not null);
end $$;
create function public.spatial_user_section(p_section text)
returns jsonb language sql stable security invoker set search_path='' as $$ select spatial_private.user_section(p_section); $$;

create function spatial_private.save_section_record(p_section text,p_building_id uuid,p_record_id uuid,p_values jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare allowed text[]; key text; value jsonb; assignments text:=''; relation regclass; result jsonb; changed integer;
begin
 if p_section is null or p_section<>all(array['spaces','companies','equipment','enquiries'])
  or not spatial_private.section_access(p_building_id,p_section,true) then
  raise exception 'Editing access denied.' using errcode='42501';
 end if;
 if p_record_id is null or jsonb_typeof(p_values) is distinct from 'object' or p_values='{}'::jsonb or octet_length(p_values::text)>32768 then
  raise exception 'Choose a record and valid changes.' using errcode='22023';
 end if;
 case p_section
 when 'spaces' then allowed:=array['name','office_number','category','type','capacity','description']; relation:=to_regclass('public.spatial_spaces');
 when 'companies' then allowed:=array['name','description','contact_name','contact_email','contact_phone','status']; relation:=to_regclass('public.spatial_companies');
 when 'equipment' then allowed:=array['name','description','keywords','visible']; relation:=to_regclass('public.spatial_equipment');
 when 'enquiries' then allowed:=array['status']; relation:=coalesce(to_regclass('public.spatial_enquiries'),to_regclass('spatial_private.enquiries'));
 end case;
 if relation is null then raise exception 'This section is not configured.' using errcode='55000'; end if;
 for key,value in select k,v from jsonb_each(p_values) as e(k,v) loop
  if key<>all(allowed) then raise exception 'This field cannot be edited in this section.' using errcode='22023'; end if;
  if key='capacity' then
   if jsonb_typeof(value)<>'number' or (value#>>'{}')::numeric not between 0 and 100000
    or trunc((value#>>'{}')::numeric)<>(value#>>'{}')::numeric then raise exception 'Capacity must be a whole number.' using errcode='22023'; end if;
   assignments:=assignments||format('%I=($1->>%L)::integer,',key,key);
  elsif key='visible' then
   if jsonb_typeof(value)<>'boolean' then raise exception 'Visibility must be true or false.' using errcode='22023'; end if;
   assignments:=assignments||format('%I=($1->>%L)::boolean,',key,key);
  elsif key='keywords' then
   if jsonb_typeof(value)<>'array' or jsonb_array_length(value)>50 then raise exception 'Use a list of at most 50 keywords.' using errcode='22023'; end if;
   if exists(select 1 from jsonb_array_elements(value) v where jsonb_typeof(v)<>'string' or length(v#>>'{}')>80) then
    raise exception 'Keywords must be short text values.' using errcode='22023';
   end if;
   assignments:=assignments||'keywords=array(select jsonb_array_elements_text($1->''keywords'')),';
  else
   if jsonb_typeof(value)<>'string' or length(value#>>'{}')>(case when key='description' then 5000 when key='contact_email' then 254 else 160 end) then
    raise exception 'A text field is invalid or too long.' using errcode='22023';
   end if;
   if key='name' and trim(value#>>'{}')='' then raise exception 'Name is required.' using errcode='22023'; end if;
   if key='status' and ((p_section='companies' and (value#>>'{}')<>all(array['Active','Inactive']))
    or (p_section='enquiries' and (value#>>'{}')<>all(array['new','contacted','closed']))) then
    raise exception 'Choose a supported status.' using errcode='22023';
   end if;
   assignments:=assignments||format('%I=$1->>%L,',key,key);
  end if;
 end loop;
 execute format('update %s set %s where id=$2 and building_id=$3',relation,left(assignments,-1)) using p_values,p_record_id,p_building_id;
 get diagnostics changed=row_count;
 if changed<>1 then raise exception 'Record unavailable in this property.' using errcode='42501'; end if;
 result:=spatial_private.user_section(p_section);
 return (select r from jsonb_array_elements(result->'records') r where r->>'id'=p_record_id::text);
end $$;
create function public.spatial_save_section_record(p_section text,p_building_id uuid,p_record_id uuid,p_values jsonb)
returns jsonb language sql security invoker set search_path='' as $$ select spatial_private.save_section_record(p_section,p_building_id,p_record_id,p_values); $$;

revoke all on function spatial_private.save_user_access(uuid,uuid[],jsonb),public.spatial_save_user_access(uuid,uuid[],jsonb),
 spatial_private.list_managed_users(),public.spatial_list_managed_users(),spatial_private.revoke_user_access(uuid),public.spatial_revoke_user_access(uuid),
 spatial_private.user_section(text),public.spatial_user_section(text),spatial_private.save_section_record(text,uuid,uuid,jsonb),public.spatial_save_section_record(text,uuid,uuid,jsonb)
 from public,anon,authenticated;
grant execute on function spatial_private.save_user_access(uuid,uuid[],jsonb),public.spatial_save_user_access(uuid,uuid[],jsonb),
 spatial_private.list_managed_users(),public.spatial_list_managed_users(),spatial_private.revoke_user_access(uuid),public.spatial_revoke_user_access(uuid),
 spatial_private.user_section(text),public.spatial_user_section(text),spatial_private.save_section_record(text,uuid,uuid,jsonb),public.spatial_save_section_record(text,uuid,uuid,jsonb)
 to authenticated;

-- Preserve the live visitor analytics implementation (including country and
-- language buckets). Change only its authorization predicate when installed.
-- Older projects without visitor analytics keep their existing feature set.
do $$ declare definition text; old_predicate text:='if not spatial_private.can_access(p_building_id, true) then'; begin
 if to_regprocedure('spatial_private.space_visit_analytics(uuid,integer)') is not null then
  definition:=pg_get_functiondef(to_regprocedure('spatial_private.space_visit_analytics(uuid,integer)'));
  if strpos(definition,old_predicate)=0 then
   raise exception 'Visitor analytics authorization differs from the reviewed implementation; review before activation.';
  end if;
  definition:=replace(definition,old_predicate,'if not spatial_private.section_access(p_building_id, ''analytics'') then');
  execute definition;
 end if;
end $$;

notify pgrst,'reload schema';
commit;
