-- Test-only records; all changes roll back.
begin;
insert into auth.users(id,email,aud,role) values
 ('a4000000-0000-4000-8000-000000000001','navigation-owner@test.invalid','authenticated','authenticated'),
 ('a4000000-0000-4000-8000-000000000002','navigation-other@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name) values
 ('b4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001','Navigation fixture');
set local role authenticated;
select set_config('request.jwt.claim.sub','a4000000-0000-4000-8000-000000000001',true);
do $$
declare bid uuid='b4000000-0000-4000-8000-000000000001'; sid uuid; room uuid; vid uuid; mid uuid; before_marker jsonb;
begin
 sid=public.spatial_save_scan(null,bid,'Navigation fixture','3fQTGVuERsL','https://my.matterport.com/show/?m=3fQTGVuERsL','',array[]::uuid[]);
 insert into public.spatial_spaces(building_id,name,type,status,office_number) values(bid,'','Private office','Available','TEST-NAV') returning id into room;
 insert into public.spatial_markers(building_id,scan_id,space_id,title,position_x,position_y,position_z) values(bid,sid,room,'TEST-NAV',1,2,3) returning id into mid;
 select to_jsonb(m) into before_marker from public.spatial_markers m where id=mid;
 insert into public.spatial_room_viewpoints(building_id,scan_id,space_id,model_id,sweep_id,position_x,position_y,position_z,rotation_x,rotation_y)
 values(bid,sid,room,'3fQTGVuERsL','test-only-sweep',4,5,6,15,-45) returning id into vid;
 assert exists(select 1 from public.spatial_room_viewpoints where id=vid),'Owner cannot read saved viewpoint';
 update public.spatial_room_viewpoints set sweep_id='replacement-test-sweep' where id=vid;
 assert (select to_jsonb(m)=before_marker from public.spatial_markers m where id=mid),'Viewpoint changed doorway marker';
 update public.spatial_spaces set status='Occupied' where id=room;
 assert (select sweep_id='replacement-test-sweep' from public.spatial_room_viewpoints where id=vid),'Occupancy changed viewpoint';
 begin
  update public.spatial_room_viewpoints set model_id='aaaaaaaaaaa' where id=vid;
  raise exception 'Wrong model accepted';
 exception when check_violation then null; end;
 begin
  update public.spatial_room_viewpoints set position_x='NaN'::float8 where id=vid;
  raise exception 'Nonfinite position accepted';
 exception when check_violation then null; end;
 begin
  update public.spatial_room_viewpoints set rotation_x=91 where id=vid;
  raise exception 'Invalid pitch accepted';
 exception when check_violation then null; end;
 begin
  insert into public.spatial_room_viewpoints(building_id,scan_id,space_id,model_id,sweep_id,position_x,position_y,position_z,rotation_x,rotation_y)
  values(bid,sid,room,'3fQTGVuERsL','duplicate-test',0,0,0,0,0);
  raise exception 'Duplicate target accepted';
 exception when unique_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub','a4000000-0000-4000-8000-000000000002',true);
do $$ begin
 assert not exists(select 1 from public.spatial_room_viewpoints),'Other account can read viewpoints';
 update public.spatial_room_viewpoints set sweep_id='forged';
 assert not found,'Other account can update viewpoints';
 begin
  insert into public.spatial_room_viewpoints(building_id,scan_id,space_id,model_id,sweep_id,position_x,position_y,position_z,rotation_x,rotation_y)
  values('b4000000-0000-4000-8000-000000000001',gen_random_uuid(),gen_random_uuid(),'3fQTGVuERsL','forged',0,0,0,0,0);
  raise exception 'Other account can write viewpoints';
 exception when insufficient_privilege or check_violation then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform 1 from public.spatial_room_viewpoints; raise exception 'Anonymous access accepted';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
-- Property-wide cascades must remove navigation metadata too.
delete from public.spatial_buildings where id='b4000000-0000-4000-8000-000000000001';

select 'Room navigation authorization, integrity, marker preservation and cleanup passed' as result;
rollback;
