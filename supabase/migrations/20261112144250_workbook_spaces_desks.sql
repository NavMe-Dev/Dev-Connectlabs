begin;
set local lock_timeout='5s';
alter table public.spatial_spaces drop constraint if exists spatial_spaces_status_check;
alter table public.spatial_spaces add constraint spatial_spaces_status_check check(status in ('Available','Occupied','Reserved','Common','Maintenance','Inactive'));
alter table public.spatial_spaces add column area_sf numeric check(area_sf>=0), add column workbook_metadata jsonb not null default '{}', add column inventory_member_label text, add column inventory_company_id uuid;
alter table public.spatial_spaces add constraint spatial_spaces_inventory_company_fk foreign key(inventory_company_id,building_id) references public.spatial_companies(id,building_id);
create or replace function spatial_private.confirmed_status_on_change()
returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if (tg_op='INSERT' or new.status is distinct from old.status) and new.status not in ('Available','Occupied','Reserved','Common') then raise exception 'Choose Occupied, Available, Reserved or Common.' using errcode='23514'; end if; return new; end $$;
create function spatial_private.sync_space_area() returns trigger language plpgsql set search_path='' as $$ begin
 if tg_op='INSERT' then
  if new.area_sf is not null then new.area=new.area_sf/10.7639104167; end if;
 elsif new.area_sf is distinct from old.area_sf then new.area=coalesce(new.area_sf/10.7639104167,0);
 elsif new.area is distinct from old.area then new.area_sf=null; end if;return new; end $$;
revoke all on function spatial_private.sync_space_area() from public,anon,authenticated;
create trigger sync_space_area before insert or update of area,area_sf on public.spatial_spaces for each row execute function spatial_private.sync_space_area();
alter table public.spatial_companies add column public_logo_url text check(public_logo_url is null or public_logo_url ~ '^https://[^[:space:]]+$'),add column branding_source text,add column public_branding boolean not null default false;
alter table public.spatial_equipment add column manufacturer text not null default '',add column equipment_model text not null default '',add column inventory_key text;
grant select(manufacturer,equipment_model) on public.spatial_equipment to anon;
create index spaces_inventory_company on public.spatial_spaces(inventory_company_id,building_id);
create unique index equipment_inventory_key on public.spatial_equipment(building_id,inventory_key) where inventory_key is not null;
create table public.spatial_desks(
 id uuid primary key default gen_random_uuid(),building_id uuid not null references public.spatial_buildings(id) on delete cascade,
 space_id uuid not null,desk_number integer not null check(desk_number>0),company_id uuid,member_label text,
 status text check(status in ('Occupied','Available','Reserved','Common')),availability_verified boolean not null default false,
 public_published boolean not null default false,source_metadata jsonb not null default '{}',
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 foreign key(space_id,building_id) references public.spatial_spaces(id,building_id) on delete cascade,
 foreign key(company_id,building_id) references public.spatial_companies(id,building_id),unique(space_id,desk_number),
 check(not availability_verified or status is not null)
);
create index desks_building on public.spatial_desks(building_id);
create index desks_company on public.spatial_desks(company_id,building_id);
alter table public.spatial_desks enable row level security;
revoke all on public.spatial_desks from public,anon,authenticated;
grant select,insert,update,delete on public.spatial_desks to authenticated;
create policy desks_owner on public.spatial_desks for all to authenticated using(spatial_private.can_access(building_id,true)) with check(spatial_private.can_access(building_id,true));
create trigger desks_updated before update on public.spatial_desks for each row execute function spatial_private.updated_at();
-- Keep building/parent identities immutable; moving a desk requires a deliberate new record.
create function spatial_private.desk_parent_guard() returns trigger language plpgsql set search_path='' as $$ begin
 if new.building_id<>old.building_id or new.space_id<>old.space_id then raise exception 'Desk parent cannot be changed.' using errcode='23514'; end if; return new; end $$;
revoke all on function spatial_private.desk_parent_guard() from public,anon,authenticated;
create trigger desk_parent_guard before update on public.spatial_desks for each row execute function spatial_private.desk_parent_guard();
alter function spatial_private.published_experience(boolean) rename to published_experience_before_workbook;
revoke all on function spatial_private.published_experience_before_workbook(boolean) from public,anon,authenticated;
create function spatial_private.published_experience(preview boolean default false)
returns jsonb language sql stable security definer set search_path='' as $$
 with payload as materialized(select spatial_private.published_experience_before_workbook(preview) value),
 spaces as materialized(select room.value || jsonb_build_object(
  'published_status',case when s.public_occupancy and s.status='Common' then 'Common' else room.value->>'published_status' end,
  'area_sf',s.area_sf,'workbook_area',s.workbook_metadata ? 'source_file',
  'inventory_member_label',case when s.public_company then s.inventory_member_label end,
  'published_company',case when s.workbook_metadata ? 'source_file' then case when s.public_company and c.public_published then c.public_display_name end else room.value->>'published_company' end,
  'published_company_description',case when s.workbook_metadata ? 'source_file' then case when s.public_company and c.public_published and c.public_description then c.description end else room.value->>'published_company_description' end,
  'published_company_website',case when s.public_company and c.public_published then c.website end,
  'published_company_logo',case when s.public_company and c.public_published and c.public_branding then c.public_logo_url end
 ) value from payload,jsonb_array_elements(payload.value->'spaces') room(value)
 join public.spatial_spaces s on s.id::text=room.value->>'id' and s.building_id::text=room.value->>'building_id'
 left join public.spatial_companies c on c.id=s.inventory_company_id and c.building_id=s.building_id and c.archived_at is null),
 desks as (select jsonb_build_object('id',d.id,'building_id',d.building_id,'space_id',d.space_id,'desk_number',d.desk_number,
 'status',case when d.availability_verified then d.status end,'availability_verified',d.availability_verified,
 'company',case when c.public_published then c.public_display_name end,
 'member_label',case when s.public_company then d.member_label end,
 'company_logo',case when c.public_published and c.public_branding then c.public_logo_url end,
 'company_website',case when c.public_published then c.website end) value
 from public.spatial_desks d join spaces r on r.value->>'id'=d.space_id::text
 join public.spatial_spaces s on s.id=d.space_id
 left join public.spatial_companies c on c.id=d.company_id and c.building_id=d.building_id and c.archived_at is null and s.public_company
 where d.public_published or preview)
 select jsonb_set(payload.value,'{spaces}',coalesce((select jsonb_agg(value) from spaces),'[]')) || jsonb_build_object('desks',coalesce((select jsonb_agg(value order by (value->>'desk_number')::int) from desks),'[]')) from payload;
$$;
revoke all on function spatial_private.published_experience(boolean) from public,anon,authenticated;
grant execute on function spatial_private.published_experience(boolean) to anon,authenticated,service_role;
-- Extend the allowlisted owner-only schema registry with the desk editor.
alter function public.spatial_master_data_schema(uuid) rename to spatial_master_data_schema_before_desks;
revoke all on function public.spatial_master_data_schema_before_desks(uuid) from public,anon,authenticated;
create function public.spatial_master_data_schema(p_building_id uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; fields jsonb; begin
 result=public.spatial_master_data_schema_before_desks(p_building_id);
 select jsonb_agg(jsonb_build_object('name',column_name,'type',data_type,'required',is_nullable='NO' and column_default is null,'default',column_default,'nullable',is_nullable='YES','editable',column_name not in ('id','building_id','created_at','updated_at','source_metadata'), 'reference',case column_name when 'space_id' then 'spaces' when 'company_id' then 'companies' end) order by ordinal_position) into fields from information_schema.columns where table_schema='public' and table_name='spatial_desks';
 return jsonb_set(result,'{tables}',(result->'tables')||jsonb_build_array(jsonb_build_object('name','desks','fields',fields)));
end $$;
revoke all on function public.spatial_master_data_schema(uuid) from public,anon,authenticated;
grant execute on function public.spatial_master_data_schema(uuid) to authenticated;
alter table public.spatial_enquiries add column desk_id uuid references public.spatial_desks(id) on delete set null,add column desk_number integer,add column space_category text;
create index enquiry_desk on public.spatial_enquiries(desk_id);
alter function public.spatial_submit_enquiry(uuid,jsonb,jsonb,text,text,text) rename to spatial_submit_enquiry_before_desks;
revoke all on function public.spatial_submit_enquiry_before_desks(uuid,jsonb,jsonb,text,text,text) from public,anon,authenticated;
grant execute on function public.spatial_submit_enquiry_before_desks(uuid,jsonb,jsonb,text,text,text) to service_role;
alter table public.spatial_enquiries drop constraint if exists spatial_enquiries_company_check;
alter table public.spatial_enquiries add constraint spatial_enquiries_company_check check(length(trim(company)) between 0 and 200);
grant select on public.spatial_desks to service_role;
grant select(id,category) on public.spatial_spaces to service_role;
create or replace function public.spatial_submit_enquiry_before_desks(
 submission_id uuid, submitted_values jsonb, submitted_context jsonb,
 submission_hash text, network_hash text, sender_hash text
) returns jsonb language plpgsql security invoker set search_path = '' as $enquiry$
declare
 existing_hash text;
 visible jsonb;
 building jsonb;
 scan jsonb;
 room jsonb;
 bid uuid;
 sid uuid;
 rid uuid;
 item text;
 window_started timestamptz := date_trunc('hour', now());
 used integer;
begin
 if submission_id is null or submission_hash is null or submission_hash !~ '^[0-9a-f]{64}$'
  or network_hash is null or network_hash !~ '^[0-9a-f]{64}$'
  or sender_hash is null or sender_hash !~ '^[0-9a-f]{64}$' then
  raise exception using errcode='22023', message='Invalid submission metadata';
 end if;
 if jsonb_typeof(submitted_values) is distinct from 'object'
  or jsonb_typeof(submitted_context) is distinct from 'object' then
  raise exception using errcode='22023', message='Invalid enquiry fields';
 end if;
 foreach item in array array['firstName','lastName','company','email','phone','interest','referral','message'] loop
  if jsonb_typeof(submitted_values->item) is distinct from 'string'
   or (submitted_values->>item) <> trim(submitted_values->>item)
   or (submitted_values->>item) ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]' then
   raise exception using errcode='22023', message='Invalid enquiry fields';
  end if;
 end loop;
 if (select count(*) from jsonb_object_keys(submitted_values)) <> 8
  or length(submitted_values->>'firstName') not between 1 and 100
  or length(submitted_values->>'lastName') not between 1 and 100
  or length(submitted_values->>'company') not between 0 and 200
  or length(submitted_values->>'email') not between 3 and 254
  or (submitted_values->>'email') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  or length(submitted_values->>'phone') > 40
  or (submitted_values->>'interest') not in ('General Information','Leasing Information','Taking a Tour','Media Inquiry')
  or (submitted_values->>'referral') not in ('Broker','Event','Internet Search','Social Media','Word of Mouth','Other')
  or length(submitted_values->>'message') not between 1 and 5000 then
  raise exception using errcode='22023', message='Invalid enquiry fields';
 end if;
 if submitted_context->>'source' not in ('general','space') or submitted_context->>'source' is null then
  raise exception using errcode='22023', message='Invalid enquiry source';
 end if;
 bid := (submitted_context->>'buildingId')::uuid;
 sid := (submitted_context->>'scanId')::uuid;
 rid := (submitted_context->>'spaceId')::uuid;
 if bid is null or ((submitted_context->>'source' = 'space') <> (rid is not null)) then
  raise exception using errcode='22023', message='Invalid enquiry context';
 end if;

 -- Serialize identical request IDs. Receipt replay precedes publication/rate
 -- checks so a lost response can be retried even after a space is unpublished.
 perform pg_advisory_xact_lock(hashtextextended('enquiry-request:' || submission_id::text, 0));
 select e.request_hash into existing_hash from public.spatial_enquiries e where e.id=submission_id;
 if found then
  if existing_hash <> submission_hash then
   raise exception using errcode='P0001', message='enquiry_conflict';
  end if;
  return jsonb_build_object('enquiryId',submission_id);
 end if;

 visible := public.spatial_public_experience(false);
 select value into building from jsonb_array_elements(visible->'buildings') where value->>'id'=bid::text;
 if building is null then raise exception using errcode='P0001', message='enquiry_context_unavailable'; end if;
 if sid is not null then
  select value into scan from jsonb_array_elements(visible->'scans')
   where value->>'id'=sid::text and value->>'building_id'=bid::text;
  if scan is null then raise exception using errcode='P0001', message='enquiry_context_unavailable'; end if;
 end if;
 if rid is not null then
  select value into room from jsonb_array_elements(visible->'spaces')
   where value->>'id'=rid::text and value->>'building_id'=bid::text;
  if room is null or (sid is not null and not exists(
   select 1 from jsonb_array_elements(visible->'scan_floors') link
   where link->>'scan_id'=sid::text and link->>'floor_id'=room->>'floor_id'
    and link->>'building_id'=bid::text
  )) then raise exception using errcode='P0001', message='enquiry_context_unavailable'; end if;
 end if;

 -- Consistent lock order prevents concurrent requests from bypassing limits.
 perform pg_advisory_xact_lock(hashtextextended('enquiry-network:' || network_hash, 0));
 perform pg_advisory_xact_lock(hashtextextended('enquiry-sender:' || sender_hash, 0));
 delete from spatial_private.enquiry_limits where window_start < now() - interval '2 days';
 select count into used from spatial_private.enquiry_limits
  where bucket_key='network:' || network_hash and window_start=window_started;
 if coalesce(used,0) >= 20 then raise exception using errcode='P0001', message='enquiry_rate_limited'; end if;
 select count into used from spatial_private.enquiry_limits
  where bucket_key='sender:' || sender_hash and window_start=window_started;
 if coalesce(used,0) >= 5 then raise exception using errcode='P0001', message='enquiry_rate_limited'; end if;
 insert into spatial_private.enquiry_limits(bucket_key,window_start,count)
 values ('network:' || network_hash,window_started,1),('sender:' || sender_hash,window_started,1)
 on conflict(bucket_key,window_start) do update set count=enquiry_limits.count+1;

 insert into public.spatial_enquiries(
  id,building_id,scan_id,space_id,room_number,model_id,source,
  first_name,last_name,company,email,phone,interest,referral,message,request_hash
 ) values (
  submission_id,bid,sid,rid,room->>'office_number',scan->>'model_id',submitted_context->>'source',
  submitted_values->>'firstName',submitted_values->>'lastName',submitted_values->>'company',
  submitted_values->>'email',submitted_values->>'phone',submitted_values->>'interest',
  submitted_values->>'referral',submitted_values->>'message',submission_hash
 );
 return jsonb_build_object('enquiryId',submission_id);
end;
$enquiry$;
create function public.spatial_submit_enquiry(submission_id uuid,submitted_values jsonb,submitted_context jsonb,submission_hash text,network_hash text,sender_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare receipt jsonb; did uuid; dn integer; begin
 did=nullif(submitted_context->>'deskId','')::uuid;
 if did is not null and not exists(select 1 from public.spatial_enquiries where id=submission_id) then
  select d.desk_number into dn from public.spatial_desks d where d.id=did and d.building_id::text=submitted_context->>'buildingId' and d.space_id::text=submitted_context->>'spaceId' and d.public_published;
  if dn is null then raise exception 'enquiry_context_unavailable'; end if;
 end if;
 receipt=public.spatial_submit_enquiry_before_desks(submission_id,submitted_values,submitted_context,submission_hash,network_hash,sender_hash);
 update public.spatial_enquiries e set desk_id=coalesce(e.desk_id,did),desk_number=coalesce(e.desk_number,dn),space_category=coalesce(e.space_category,(select category from public.spatial_spaces where id=e.space_id)) where e.id=submission_id;
 return receipt;
end $$;
revoke all on function public.spatial_submit_enquiry(uuid,jsonb,jsonb,text,text,text) from public,anon,authenticated;
grant execute on function public.spatial_submit_enquiry(uuid,jsonb,jsonb,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
