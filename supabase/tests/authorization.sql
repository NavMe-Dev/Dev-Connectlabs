-- Transactional tests: all fixtures, including Auth identities, roll back.
-- Execute as postgres in the selected test database. No production data is changed.
begin;
insert into auth.users(id,email,aud,role) values
 ('a1000000-0000-4000-8000-000000000001','spatial-superadmin@test.invalid','authenticated','authenticated'),
 ('a1000000-0000-4000-8000-000000000002','spatial-second-account@test.invalid','authenticated','authenticated'),
 ('a1000000-0000-4000-8000-000000000003','spatial-third-account@test.invalid','authenticated','authenticated'),
 ('a1000000-0000-4000-8000-000000000004','spatial-outsider@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name,total_floors) values
 ('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000001','Test A',5),
 ('b1000000-0000-4000-8000-000000000002','a1000000-0000-4000-8000-000000000004','Test B',5);
-- Legacy rows are deliberately seeded as postgres to prove they no longer grant access.
insert into public.spatial_building_members(building_id,user_id,role) values
 ('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000002','Manager'),
 ('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000003','Viewer');
insert into public.spatial_floors(id,building_id,name,floor_number) values
 ('f1000000-0000-4000-8000-000000000003','b1000000-0000-4000-8000-000000000001','Floor 3',3),
 ('f1000000-0000-4000-8000-000000000004','b1000000-0000-4000-8000-000000000001','Floor 4',4),
 ('f1000000-0000-4000-8000-000000000005','b1000000-0000-4000-8000-000000000002','Other floor',3);
set local role authenticated;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000001',true);
do $$
declare sid uuid; sid2 uuid; created_bid uuid; n int;
begin
 assert (select count(*) from public.spatial_buildings)=1,'Owner isolation failed';
 -- Exercise the same INSERT ... RETURNING used by the Supabase browser client.
 insert into public.spatial_buildings(owner_id,name,total_floors)
 values (auth.uid(),'Owner-created building',2) returning id into created_bid;
 assert created_bid is not null,'Owner building insert returning failed';
 assert exists(select 1 from public.spatial_buildings where id=created_bid),'New owner building is unreadable';
 delete from public.spatial_buildings where id=created_bid;
 begin
 insert into public.spatial_buildings(owner_id,name)
 values ('a1000000-0000-4000-8000-000000000004','Spoofed owner') returning id into created_bid;
 raise exception 'Creating a building for another owner was allowed';
 exception when insufficient_privilege then null; end;
 assert (select count(*) from public.spatial_floors)=2,'Independent floors failed';
 insert into public.spatial_profiles(id,name) values ('a1000000-0000-4000-8000-000000000001','Owner profile');
 assert (select count(*) from public.spatial_profiles)=1,'Profile ownership failed';
 update public.spatial_buildings set description='Updated building' where id='b1000000-0000-4000-8000-000000000001';
 assert (select description from public.spatial_buildings where id='b1000000-0000-4000-8000-000000000001')='Updated building','Building update failed';
 update public.spatial_floors set name='Third floor',display_order=10 where id='f1000000-0000-4000-8000-000000000003';
 assert (select display_order from public.spatial_floors where id='f1000000-0000-4000-8000-000000000003')=10,'Floor reorder failed';
 insert into storage.objects(bucket_id,name) values ('spatial-images','b1000000-0000-4000-8000-000000000001/test.webp');
 assert (select count(*) from storage.objects where bucket_id='spatial-images')=1,'Owner image access failed';
 begin
 insert into public.spatial_scans(building_id,name,model_id,original_url) values ('b1000000-0000-4000-8000-000000000001','Unsafe URL','abcdefghijk','https://myXmatterportXcom/show/?m=abcdefghijk');
 raise exception 'Unsafe scan host accepted';
 exception when check_violation then null; end;
 begin
 insert into public.spatial_scans(building_id,name,model_id,original_url) values ('b1000000-0000-4000-8000-000000000001','Wrong model','abcdefghijk','https://my.matterport.com/show/?m=zyxwvutsrqp');
 raise exception 'Model and URL mismatch accepted';
 exception when check_violation then null; end;
 sid:=public.spatial_save_scan(null,'b1000000-0000-4000-8000-000000000001','Floor scan','abcdefghijk','https://my.matterport.com/show/?m=abcdefghijk','',array['f1000000-0000-4000-8000-000000000003','f1000000-0000-4000-8000-000000000004']::uuid[]);
 assert (select count(*) from public.spatial_scan_floors where scan_id=sid)=2,'Multi-floor save failed';
 sid2:=public.spatial_save_scan(sid,'b1000000-0000-4000-8000-000000000001','Renamed','abcdefghijk','https://my.matterport.com/show/?m=abcdefghijk','',array['f1000000-0000-4000-8000-000000000003','f1000000-0000-4000-8000-000000000004']::uuid[]);
 assert sid=sid2,'Scan edit changed identity';
 assert (select name from public.spatial_scans where id=sid)='Renamed','Reopening persisted scan failed';
 begin
 perform public.spatial_save_scan(null,'b1000000-0000-4000-8000-000000000001','Duplicate','abcdefghijk','https://my.matterport.com/show/?m=abcdefghijk','',array[]::uuid[]);
 raise exception 'Duplicate accepted';
 exception when unique_violation then null; end;
 begin
 perform public.spatial_save_scan(sid,'b1000000-0000-4000-8000-000000000001','Bad update','abcdefghijk','https://my.matterport.com/show/?m=abcdefghijk','',array['f1000000-0000-4000-8000-000000000005']::uuid[]);
 raise exception 'Cross-building association accepted';
 exception when foreign_key_violation then null; end;
 assert (select name from public.spatial_scans where id=sid)='Renamed','Failed scan transaction did not roll back';
 insert into public.spatial_spaces(id,building_id,floor_id,name,type,office_number) values ('c1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000003','Office A-301','Private office','TEST-A-301');
 insert into public.spatial_companies(id,building_id,name) values ('d1000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','Tenant');
 insert into public.spatial_markers(building_id,scan_id,space_id,floor_id,title,position_x,position_y,position_z) values ('b1000000-0000-4000-8000-000000000001',sid,'c1000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000003','Office A-301',1,2,3);
 assert (select position_x from public.spatial_markers where scan_id=sid)=1,'Marker persistence failed';
 update public.spatial_markers set position_x=4,visible=false,title='Updated marker' where scan_id=sid;
 assert (select position_x=4 and not visible and title='Updated marker' from public.spatial_markers where scan_id=sid),'Marker update failed';
 insert into public.spatial_spaces(id,building_id,floor_id,name,type,office_number) values ('c1000000-0000-4000-8000-000000000002','b1000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000003','Temporary space','Other','TEST-TEMP');
 delete from public.spatial_spaces where id='c1000000-0000-4000-8000-000000000002';
 assert not exists(select 1 from public.spatial_spaces where id='c1000000-0000-4000-8000-000000000002'),'Space delete failed';
 begin
 update public.spatial_markers set floor_id='f1000000-0000-4000-8000-000000000004' where scan_id=sid;
 raise exception 'Marker linked to unrelated space floor';
 exception when foreign_key_violation then null; end;
 insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on,ends_on) values ('b1000000-0000-4000-8000-000000000001','c1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','2026-01-01','2026-02-01');
 begin
 insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on) values ('b1000000-0000-4000-8000-000000000001','c1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','2026-01-20');
 raise exception 'Overlap accepted';
 exception when exclusion_violation then null; end;
 insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on) values ('b1000000-0000-4000-8000-000000000001','c1000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','2026-02-01');
 begin
 update public.spatial_buildings set owner_id='a1000000-0000-4000-8000-000000000004' where id='b1000000-0000-4000-8000-000000000001';
 raise exception 'Owner reassignment accepted';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000002',true);
do $$ declare n int; own_building uuid; own_floor uuid; begin
 assert (select count(*) from public.spatial_buildings)=0,'Legacy manager membership still grants access';
 assert (select count(*) from public.spatial_spaces)=0,'Another workspace exposes spaces';
 update public.spatial_spaces set capacity=100; get diagnostics n=row_count;
 assert n=0,'Cross-account space update allowed';
 delete from public.spatial_spaces; get diagnostics n=row_count;
 assert n=0,'Cross-account space delete allowed';
 begin
 insert into public.spatial_floors(building_id,name,floor_number) values ('b1000000-0000-4000-8000-000000000001','Forbidden',10);
 raise exception 'Cross-account floor insert allowed';
 exception when insufficient_privilege then null; end;
 begin
 perform count(*) from public.spatial_building_members;
 raise exception 'Retired membership table remains exposed';
 exception when insufficient_privilege then null; end;
 begin
 insert into public.spatial_building_members(building_id,user_id,role) values ('b1000000-0000-4000-8000-000000000001','a1000000-0000-4000-8000-000000000004','Owner');
 raise exception 'Retired role assignment API remains writable';
 exception when insufficient_privilege then null; end;
 insert into public.spatial_buildings(owner_id,name) values (auth.uid(),'Second private workspace') returning id into own_building;
 insert into public.spatial_floors(building_id,name,floor_number) values (own_building,'Managed floor',1) returning id into own_floor;
 update public.spatial_floors set name='Updated floor' where id=own_floor; get diagnostics n=row_count;
 assert n=1,'Superadmin cannot update own floor';
 delete from public.spatial_buildings where id=own_building; get diagnostics n=row_count;
 assert n=1,'Superadmin cannot delete own building';
end $$;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000003',true);
do $$ begin
 assert (select count(*) from public.spatial_spaces)=0,'Legacy viewer membership still grants access';
 assert (select count(*) from storage.objects where bucket_id='spatial-images')=0,'Cross-account image read allowed';
 begin
 insert into storage.objects(bucket_id,name) values ('spatial-images','b1000000-0000-4000-8000-000000000001/forbidden.webp');
 raise exception 'Cross-account image upload allowed';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','a1000000-0000-4000-8000-000000000004',true);
do $$ begin
 assert (select count(*) from public.spatial_spaces)=0,'Outsider space access';
 assert (select count(*) from public.spatial_markers)=0,'Outsider marker access';
 assert (select count(*) from public.spatial_companies)=0,'Outsider company access';
 assert (select count(*) from public.spatial_occupancies)=0,'Outsider tenant access';
 assert (select count(*) from public.spatial_profiles)=0,'Outsider profile access';
 assert (select count(*) from storage.objects where bucket_id='spatial-images')=0,'Outsider image access';
end $$;
reset role;
set local role anon;
do $$ begin
 begin
 perform count(*) from public.spatial_buildings;
 raise exception 'Anonymous table privilege remains';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Spatial Studio single-Superadmin access, account isolation, scan persistence, marker integrity, and occupancy checks passed' as result;
rollback;
