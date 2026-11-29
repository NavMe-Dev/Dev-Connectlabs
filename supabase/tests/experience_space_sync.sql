-- Real owner writes followed by anonymous RPC reads; all fixtures roll back.
begin;
insert into auth.users(id,email) values('a8100000-0000-4000-8000-000000000001','sync@test.invalid');
insert into public.spatial_buildings(id,owner_id,name,public_published) values
 ('b8100000-0000-4000-8000-000000000001','a8100000-0000-4000-8000-000000000001','Sync fixture',true);
insert into public.spatial_floors(id,building_id,name,floor_number,public_published) values
 ('f8100000-0000-4000-8000-000000000001','b8100000-0000-4000-8000-000000000001','Floor',7,true);
set local role authenticated;
select set_config('request.jwt.claim.sub','a8100000-0000-4000-8000-000000000001',true);
insert into public.spatial_spaces(id,building_id,floor_id,name,office_number,category,type,status,area,capacity,amenities,description,monthly_rent,public_published,public_description,public_occupancy)
 values('d8100000-0000-4000-8000-000000000001','b8100000-0000-4000-8000-000000000001','f8100000-0000-4000-8000-000000000001','Before edit','O-8','Office','Office','Available',10,2,array['WiFi'],'Before description',9999,true,true,true);
-- The save uses the same RLS-protected record path as the admin form.
update public.spatial_spaces set name='Edited room',office_number='O-8A',category='Lab',type='Small Lab',status='Reserved',area=20,capacity=8,amenities=array['Accessible'],description='Saved description'
 where id='d8100000-0000-4000-8000-000000000001';
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ declare r jsonb; begin
 select value into r from jsonb_array_elements(public.spatial_public_experience(false)->'spaces') where value->>'id'='d8100000-0000-4000-8000-000000000001';
 assert r->>'office_number'='O-8A' and r->>'name'='Edited room','Saved room identity/name did not sync';
 assert r->>'category'='Lab' and r->>'type'='Small Lab','Catalog selection did not sync';
 assert r->>'published_status'='Reserved','Saved status did not sync';
 assert r->>'area'='20' and r->>'capacity'='8','Saved numeric fields did not sync';
 assert r->'amenities'='["Accessible"]'::jsonb and r->>'description'='Saved description','Saved approved details did not sync';
 assert not r ? 'monthly_rent' and not r ? 'owner_id','Private fields leaked';
end $$;
reset role;
-- Ended assignments must resolve to Available in both portals even with a stale flag.
insert into public.spatial_companies(id,building_id,name) values('c8100000-0000-4000-8000-000000000001','b8100000-0000-4000-8000-000000000001','Company');
insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on,ends_on,ended_at) values
 ('b8100000-0000-4000-8000-000000000001','d8100000-0000-4000-8000-000000000001','c8100000-0000-4000-8000-000000000001',current_date-10,current_date-1,now());
do $$ begin
 assert public.spatial_public_experience()->'spaces'->0->>'published_status'='Available','Ended assignment remained reserved';
end $$;
update public.spatial_spaces set public_description=false,public_occupancy=false where id='d8100000-0000-4000-8000-000000000001';
set local role anon;
do $$ declare r jsonb=public.spatial_public_experience()->'spaces'->0; begin
 assert r->>'name'='O-8A' and r->>'description' is null and r->'amenities'='[]'::jsonb,'Private description metadata leaked';
 assert r->>'published_status' is null,'Hidden status exposed';
end $$;
reset role;
update public.spatial_spaces set public_published=false where id='d8100000-0000-4000-8000-000000000001';
do $$ begin assert public.spatial_public_experience()->'spaces'='[]'::jsonb,'Unpublished edit leaked'; end $$;
rollback;
