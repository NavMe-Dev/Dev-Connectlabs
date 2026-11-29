-- Transactional room archive/delete coverage. All fixtures roll back.
begin;

insert into auth.users(id,email,aud,role) values
 ('ad000000-0000-4000-8000-000000000001','space-owner@test.invalid','authenticated','authenticated'),
 ('ad000000-0000-4000-8000-000000000002','space-outsider@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name) values
 ('bd000000-0000-4000-8000-000000000001','ad000000-0000-4000-8000-000000000001','Archive test');
insert into public.spatial_floors(id,building_id,name,floor_number) values
 ('fd000000-0000-4000-8000-000000000001','bd000000-0000-4000-8000-000000000001','Level 7',7);
insert into public.spatial_scans(id,building_id,name,model_id,original_url) values
 ('5d000000-0000-4000-8000-000000000001','bd000000-0000-4000-8000-000000000001','Test scan','abcdefghijk','https://my.matterport.com/show/?m=abcdefghijk');
insert into public.spatial_scan_floors(building_id,scan_id,floor_id) values
 ('bd000000-0000-4000-8000-000000000001','5d000000-0000-4000-8000-000000000001','fd000000-0000-4000-8000-000000000001');
insert into public.spatial_spaces(id,building_id,floor_id,office_number,type,status) values
 ('cd000000-0000-4000-8000-000000000001','bd000000-0000-4000-8000-000000000001','fd000000-0000-4000-8000-000000000001','TEST-HISTORY','Private office','Occupied'),
 ('cd000000-0000-4000-8000-000000000002','bd000000-0000-4000-8000-000000000001','fd000000-0000-4000-8000-000000000001','TEST-DELETE','Private office','Available');
insert into public.spatial_companies(id,building_id,name) values
 ('dd000000-0000-4000-8000-000000000001','bd000000-0000-4000-8000-000000000001','Historical tenant');
insert into public.spatial_occupancies(id,building_id,space_id,company_id,starts_on) values
 ('ed000000-0000-4000-8000-000000000001','bd000000-0000-4000-8000-000000000001','cd000000-0000-4000-8000-000000000001','dd000000-0000-4000-8000-000000000001',current_date);
insert into public.spatial_markers(id,building_id,scan_id,space_id,floor_id,title,position_x,position_y,position_z) values
 ('6d000000-0000-4000-8000-000000000001','bd000000-0000-4000-8000-000000000001','5d000000-0000-4000-8000-000000000001','cd000000-0000-4000-8000-000000000001','fd000000-0000-4000-8000-000000000001','TEST-HISTORY',1,2,3),
 ('6d000000-0000-4000-8000-000000000002','bd000000-0000-4000-8000-000000000001','5d000000-0000-4000-8000-000000000001','cd000000-0000-4000-8000-000000000002','fd000000-0000-4000-8000-000000000001','TEST-DELETE',4,5,6);
insert into public.spatial_blueprints(id,building_id,scan_id,source_key,asset_path,source_sha256,width,height) values
 ('7d000000-0000-4000-8000-000000000001','bd000000-0000-4000-8000-000000000001','5d000000-0000-4000-8000-000000000001','pearl-l7','/blueprints/pearl-l7.webp',repeat('a',64),3024,2160);
insert into public.spatial_room_polygons(id,building_id,blueprint_id,source_room_key,room_number,points,rentable,approved,space_id) values
 ('8d000000-0000-4000-8000-000000000001','bd000000-0000-4000-8000-000000000001','7d000000-0000-4000-8000-000000000001','history','TEST-HISTORY','[[1,1],[20,1],[20,20]]',true,true,'cd000000-0000-4000-8000-000000000001'),
 ('8d000000-0000-4000-8000-000000000002','bd000000-0000-4000-8000-000000000001','7d000000-0000-4000-8000-000000000001','delete','TEST-DELETE','[[30,30],[50,30],[50,50]]',true,true,'cd000000-0000-4000-8000-000000000002');
insert into public.spatial_room_viewpoints(id,building_id,scan_id,space_id,model_id,sweep_id,position_x,position_y,position_z,rotation_x,rotation_y) values
 ('9d000000-0000-4000-8000-000000000001','bd000000-0000-4000-8000-000000000001','5d000000-0000-4000-8000-000000000001','cd000000-0000-4000-8000-000000000001','abcdefghijk','history-sweep',1,2,3,0,0),
 ('9d000000-0000-4000-8000-000000000002','bd000000-0000-4000-8000-000000000001','5d000000-0000-4000-8000-000000000001','cd000000-0000-4000-8000-000000000002','abcdefghijk','delete-sweep',4,5,6,0,0);

set local role authenticated;
select set_config('request.jwt.claim.sub','ad000000-0000-4000-8000-000000000001',true);

do $$
declare result jsonb;
begin
  begin
    perform public.spatial_manage_space('cd000000-0000-4000-8000-000000000001','delete');
    raise exception 'Historical room was permanently deleted';
  exception when raise_exception then
    assert sqlerrm='Space has occupancy history; archive it instead.','Unexpected history error';
  end;
  assert exists(select 1 from public.spatial_spaces where id='cd000000-0000-4000-8000-000000000001'),'Blocked delete changed room';
  assert exists(select 1 from public.spatial_occupancies where space_id='cd000000-0000-4000-8000-000000000001'),'Blocked delete changed history';

  result:=public.spatial_manage_space('cd000000-0000-4000-8000-000000000001','archive');
  assert result->>'action'='archived','Archive result missing';
  assert (select archived_at is not null and archived_by=auth.uid() from public.spatial_spaces where id='cd000000-0000-4000-8000-000000000001'),'Archive metadata missing';
  assert exists(select 1 from public.spatial_occupancies where space_id='cd000000-0000-4000-8000-000000000001'),'Archive removed history';
  assert exists(select 1 from public.spatial_markers where space_id='cd000000-0000-4000-8000-000000000001'),'Archive removed marker';
  assert exists(select 1 from public.spatial_room_polygons where space_id='cd000000-0000-4000-8000-000000000001' and approved),'Archive removed mapping';
  assert exists(select 1 from public.spatial_room_viewpoints where space_id='cd000000-0000-4000-8000-000000000001'),'Archive removed viewpoint';

  result:=public.spatial_manage_space('cd000000-0000-4000-8000-000000000001','restore');
  assert result->>'action'='restored','Restore result missing';
  assert (select archived_at is null and archived_by is null from public.spatial_spaces where id='cd000000-0000-4000-8000-000000000001'),'Restore failed';

  result:=public.spatial_manage_space('cd000000-0000-4000-8000-000000000002','delete');
  assert result->>'action'='deleted','Delete result missing';
  assert not exists(select 1 from public.spatial_spaces where id='cd000000-0000-4000-8000-000000000002'),'Eligible room remains';
  assert not exists(select 1 from public.spatial_markers where space_id='cd000000-0000-4000-8000-000000000002'),'Custom marker remains';
  assert not exists(select 1 from public.spatial_room_viewpoints where space_id='cd000000-0000-4000-8000-000000000002'),'Viewpoint remains';
  assert exists(select 1 from public.spatial_room_polygons where id='8d000000-0000-4000-8000-000000000002' and space_id is null and not approved and revision=2),'Source polygon was not safely unlinked';
  assert exists(select 1 from public.spatial_blueprints where id='7d000000-0000-4000-8000-000000000001'),'Blueprint was deleted';
  assert exists(select 1 from public.spatial_scans where id='5d000000-0000-4000-8000-000000000001'),'Scan was deleted';

  begin
    delete from public.spatial_spaces where id='cd000000-0000-4000-8000-000000000001';
    raise exception 'Direct delete removed occupancy history';
  exception when raise_exception then
    assert sqlerrm='Space has occupancy history; archive it instead.','Unexpected direct-delete error';
  end;
end $$;

select set_config('request.jwt.claim.sub','ad000000-0000-4000-8000-000000000002',true);
do $$ begin
  begin
    perform public.spatial_manage_space('cd000000-0000-4000-8000-000000000001','archive');
    raise exception 'Outsider archived owner room';
  exception when insufficient_privilege then null; end;
  assert not exists(select 1 from public.spatial_spaces),'Outsider reads owner rooms';
end $$;

reset role;
set local role anon;
do $$ begin
  begin
    perform public.spatial_manage_space('cd000000-0000-4000-8000-000000000001','archive');
    raise exception 'Anonymous archive accepted';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','ad000000-0000-4000-8000-000000000001',true);
select public.spatial_manage_space('cd000000-0000-4000-8000-000000000001','archive');
delete from public.spatial_buildings where id='bd000000-0000-4000-8000-000000000001';
do $$ begin
  assert not exists(select 1 from public.spatial_buildings where id='bd000000-0000-4000-8000-000000000001'),'Property cascade failed';
end $$;

rollback;
select 'Space archive/delete transaction, history protection, visual cleanup and RLS passed' as result;
