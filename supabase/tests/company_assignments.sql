-- Transactional owner/public checks for central company profiles and room history.
begin;
insert into auth.users(id,email,aud,role) values
 ('a6100000-0000-4000-8000-000000000001','company-owner@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name,public_published) values
 ('b6100000-0000-4000-8000-000000000001','a6100000-0000-4000-8000-000000000001','Company test',true);
insert into public.spatial_floors(id,building_id,name,floor_number,public_published) values
 ('f6100000-0000-4000-8000-000000000001','b6100000-0000-4000-8000-000000000001','ConnectLabs',7,true);
insert into public.spatial_spaces(id,building_id,floor_id,name,office_number,type,status,public_published,public_company,public_occupancy) values
 ('c6100000-0000-4000-8000-000000000001','b6100000-0000-4000-8000-000000000001','f6100000-0000-4000-8000-000000000001','L-7','L-7','Private office','Occupied',true,true,true),
 ('c6100000-0000-4000-8000-000000000002','b6100000-0000-4000-8000-000000000001','f6100000-0000-4000-8000-000000000001','L-9','L-9','Private office','Occupied',true,true,true);
insert into public.spatial_companies(id,building_id,name,description,contact_name,contact_email,contact_phone,status,public_published,public_display_name,public_description) values
 ('d6100000-0000-4000-8000-000000000001','b6100000-0000-4000-8000-000000000001','Trac Bio','Approved company description','Private contact','private@test.invalid','555-0100','Active',true,'Trac Bio',false);

set local role authenticated;
select set_config('request.jwt.claim.sub','a6100000-0000-4000-8000-000000000001',true);
insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on,move_in_on,lease_starts_on,lease_ends_on,private_notes) values
 ('b6100000-0000-4000-8000-000000000001','c6100000-0000-4000-8000-000000000001','d6100000-0000-4000-8000-000000000001',current_date-10,current_date-10,current_date-10,current_date+365,'Private L-7 lease'),
 ('b6100000-0000-4000-8000-000000000001','c6100000-0000-4000-8000-000000000002','d6100000-0000-4000-8000-000000000001',current_date-5,current_date-5,current_date-5,current_date+365,'Private L-9 lease');
do $$ begin
 assert (select count(*) from public.spatial_occupancies where company_id='d6100000-0000-4000-8000-000000000001')=2,
  'One company cannot occupy multiple rooms';
 begin
  update public.spatial_companies set archived_at=now() where id='d6100000-0000-4000-8000-000000000001';
  raise exception 'Active company was archived';
 exception when check_violation then null; end;
 begin
  update public.spatial_companies set status='Inactive' where id='d6100000-0000-4000-8000-000000000001';
  raise exception 'Company with active rooms was deactivated';
 exception when check_violation then null; end;
end $$;

reset role;
set local role anon;
do $$ declare payload jsonb; begin
 payload:=public.spatial_public_experience(false);
 assert jsonb_array_length(payload->'spaces')=2,'Published rooms are unavailable';
 assert payload->'spaces'->0->>'published_company'='Trac Bio','Approved company name is missing';
 assert payload->'spaces'->0->>'published_company_description' is null,'Unapproved company description leaked';
 assert position('private@test.invalid' in payload::text)=0,'Contact email leaked';
 assert position('Private L-7 lease' in payload::text)=0,'Lease notes leaked';
 assert position('lease_starts_on' in payload::text)=0,'Lease dates leaked';
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','a6100000-0000-4000-8000-000000000001',true);
update public.spatial_companies set description='Updated approved description',public_description=true
 where id='d6100000-0000-4000-8000-000000000001';
reset role;
set local role anon;
do $$ declare payload jsonb; begin
 payload:=public.spatial_public_experience(false);
 assert payload->'spaces'->0->>'published_company_description'='Updated approved description',
  'Approved central profile update did not reach published rooms';
 assert payload->'spaces'->1->>'published_company_description'='Updated approved description',
  'Approved central profile update did not reach the second room';
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','a6100000-0000-4000-8000-000000000001',true);
select public.spatial_end_assignment(id,current_date) from public.spatial_occupancies
 where space_id='c6100000-0000-4000-8000-000000000001';
do $$ begin
 assert (select status from public.spatial_spaces where id='c6100000-0000-4000-8000-000000000001')='Available',
  'Vacated space did not become available';
 assert (select actual_move_out_on from public.spatial_occupancies where space_id='c6100000-0000-4000-8000-000000000001')=current_date,
  'Move-out date was not preserved';
 assert (select count(*) from public.spatial_occupancies where company_id='d6100000-0000-4000-8000-000000000001')=2,
  'Vacancy deleted assignment history';
end $$;
select public.spatial_end_assignment(id,current_date) from public.spatial_occupancies
 where space_id='c6100000-0000-4000-8000-000000000002';
update public.spatial_companies set archived_at=now()
 where id='d6100000-0000-4000-8000-000000000001';
do $$ begin
 begin
  insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on)
  values ('b6100000-0000-4000-8000-000000000001','c6100000-0000-4000-8000-000000000001','d6100000-0000-4000-8000-000000000001',current_date);
  raise exception 'Archived company was assigned';
 exception when check_violation then null; end;
 assert (select count(*) from public.spatial_occupancies where company_id='d6100000-0000-4000-8000-000000000001')=2,
  'Rejected reassignment changed history';
end $$;
reset role;
rollback;
