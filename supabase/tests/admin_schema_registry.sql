begin;
insert into auth.users(id,email,aud,role) values
 ('a5900000-0000-4000-8000-000000000001','schema-owner@test.invalid','authenticated','authenticated'),
 ('a5900000-0000-4000-8000-000000000002','schema-outsider@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name) values
 ('b5900000-0000-4000-8000-000000000001','a5900000-0000-4000-8000-000000000001','Schema fixture');
set local role authenticated;
select set_config('request.jwt.claim.sub','a5900000-0000-4000-8000-000000000001',true);
set local statement_timeout = '3s';
do $$
declare payload jsonb; fields jsonb;
begin
 payload = public.spatial_master_data_schema('b5900000-0000-4000-8000-000000000001');
 assert payload->>'version' = '1';
 assert jsonb_array_length(payload->'tables') = 17;
 select t->'fields' into fields from jsonb_array_elements(payload->'tables') t where t->>'name'='spaces';
 assert exists(select 1 from jsonb_array_elements(fields) f where f->>'name'='floor_id' and f->>'reference'='floors');
 assert exists(select 1 from jsonb_array_elements(fields) f where f->>'name'='inventory_company_id' and f->>'reference'='companies');
 assert exists(select 1 from jsonb_array_elements(fields) f where f->>'name'='building_id' and f->>'reference'='buildings' and f->>'editable'='false');
 assert exists(select 1 from jsonb_array_elements(fields) f where f->>'name'='public_company' and f->>'editable'='false');
 assert exists(select 1 from jsonb_array_elements(fields) f where f->>'name'='amenities' and f->>'type'='ARRAY');
 select t->'fields' into fields from jsonb_array_elements(payload->'tables') t where t->>'name'='desks';
 assert exists(select 1 from jsonb_array_elements(fields) f where f->>'name'='space_id' and f->>'reference'='spaces' and f->>'required'='true');
 assert exists(select 1 from jsonb_array_elements(fields) f where f->>'name'='source_metadata' and f->>'editable'='false');
 assert not exists(select 1 from jsonb_array_elements(payload->'tables') t where t->>'name' in ('users','enquiries','building_members'));
end $$;
select set_config('request.jwt.claim.sub','a5900000-0000-4000-8000-000000000002',true);
do $$ begin
 begin perform public.spatial_master_data_schema('b5900000-0000-4000-8000-000000000001');
 raise exception 'Outsider accessed schema'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.spatial_master_data_schema('b5900000-0000-4000-8000-000000000001');
 raise exception 'Anonymous accessed schema'; exception when insufficient_privilege then null; end;
end $$;
rollback;
