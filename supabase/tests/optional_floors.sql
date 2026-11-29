-- Test-owned fixtures only; always rolled back.
begin;
insert into auth.users(id,email,aud,role) values
 ('a2000000-0000-4000-8000-000000000001','optional-floor-owner@test.invalid','authenticated','authenticated'),
 ('a2000000-0000-4000-8000-000000000002','optional-floor-other@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name) values
 ('b2000000-0000-4000-8000-000000000001','a2000000-0000-4000-8000-000000000001','Fixture property A'),
 ('b2000000-0000-4000-8000-000000000002','a2000000-0000-4000-8000-000000000001','Fixture property B');
set local role authenticated;
select set_config('request.jwt.claim.sub','a2000000-0000-4000-8000-000000000001',true);
do $$
declare bid uuid='b2000000-0000-4000-8000-000000000001'; other_bid uuid='b2000000-0000-4000-8000-000000000002'; sid uuid; other_sid uuid; room uuid; marker uuid; fid uuid;
begin
 sid=public.spatial_save_scan(null,bid,'Floorless scan','3fQTGVuERsL','https://my.matterport.com/show/?m=3fQTGVuERsL','',array[]::uuid[]);
 other_sid=public.spatial_save_scan(null,other_bid,'Other scan','3fQTGVuERsL','https://my.matterport.com/show/?m=3fQTGVuERsL','',array[]::uuid[]);
 assert not exists(select 1 from public.spatial_floors where building_id=bid),'A floor was invented';
 insert into public.spatial_spaces(building_id,name,type,status,office_number) values(bid,'Unassigned floor room','Private office','Available','TEST-FLOORLESS') returning id into room;
 insert into public.spatial_markers(building_id,scan_id,space_id,title,position_x,position_y,position_z) values(bid,sid,room,'Real-position fixture',1,2,3) returning id into marker;
 assert (select floor_id is null from public.spatial_markers where id=marker),'Marker floor should remain null';
 assert (select floor_id is null from public.spatial_spaces where id=room),'Room floor should remain null';
 begin
  insert into public.spatial_markers(building_id,scan_id,space_id,title,position_x,position_y,position_z) values(bid,other_sid,room,'Forged scan property',1,2,3);
  raise exception 'Cross-property scan accepted';
 exception when foreign_key_violation then null; end;
 begin
  insert into public.spatial_markers(building_id,scan_id,space_id,title,position_x,position_y,position_z) values(other_bid,other_sid,room,'Forged room property',1,2,3);
  raise exception 'Cross-property space accepted';
 exception when foreign_key_violation then null; end;
 insert into public.spatial_floors(building_id,name,floor_number) values(bid,'Explicit test floor',7) returning id into fid;
 begin
  update public.spatial_markers set floor_id=fid where id=marker;
  raise exception 'Marker with different space floor accepted';
 exception when foreign_key_violation then null; end;
 insert into public.spatial_floors(building_id,name,floor_number) values(bid,'Ambiguous second floor',8);
 begin
  update public.spatial_spaces set floor_id=fid where id=room;
  raise exception 'Moving room with existing floorless marker accepted';
 exception when foreign_key_violation then null; end;
 begin
  insert into public.spatial_markers(building_id,scan_id,space_id,title,position_x,position_y,position_z) values(bid,sid,room,'Duplicate',1,2,3);
  raise exception 'Duplicate marker accepted';
 exception when unique_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','a2000000-0000-4000-8000-000000000002',true);
do $$ begin
 assert not exists(select 1 from public.spatial_scans),'Outsider can read scans';
 assert not exists(select 1 from public.spatial_spaces),'Outsider can read rooms';
 assert not exists(select 1 from public.spatial_markers),'Outsider can read markers';
end $$;
reset role;
select 'Optional floors, marker integrity, duplicate protection and owner isolation passed' as result;
rollback;
