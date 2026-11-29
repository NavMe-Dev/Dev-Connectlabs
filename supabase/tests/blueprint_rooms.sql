begin;
insert into auth.users(id,email,aud,role) values
 ('a5000000-0000-4000-8000-000000000001','blueprint-owner@test.invalid','authenticated','authenticated'),
 ('a5000000-0000-4000-8000-000000000002','blueprint-other@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name) values
 ('b5000000-0000-4000-8000-000000000001','a5000000-0000-4000-8000-000000000001','Blueprint fixture'),
 ('b5000000-0000-4000-8000-000000000002','a5000000-0000-4000-8000-000000000002','Other blueprint fixture');
set local role authenticated;
select set_config('request.jwt.claim.sub','a5000000-0000-4000-8000-000000000001',true);
do $$
declare bid uuid='b5000000-0000-4000-8000-000000000001'; scan uuid; bp uuid; room uuid; poly uuid; marker uuid; co uuid; stay uuid;
begin
 scan=public.spatial_save_scan(null,bid,'Blueprint scan','3fQTGVuERsL','https://my.matterport.com/show/?m=3fQTGVuERsL','',array[]::uuid[]);
 insert into public.spatial_blueprints(building_id,scan_id,source_key,asset_path,source_sha256,width,height)
 values(bid,scan,'pearl-l7','/blueprints/pearl-l7.webp','978fc33f677a708964198d5615e5047a71acba031738c5079d6417e87d25fe39',3024,2160) returning id into bp;
 insert into public.spatial_spaces(building_id,office_number,type,status) values(bid,'L-30','Other','Available') returning id into room;
 insert into public.spatial_room_polygons(building_id,blueprint_id,source_room_key,room_number,points,space_id,approved,rentable)
 values(bid,bp,'pearl-l7-l-30','L-30','[[2326,885],[2682,885],[2739,909],[2693,1017],[2632,989.52],[2326,989.52]]',room,true,true) returning id into poly;
 insert into public.spatial_markers(building_id,scan_id,space_id,title,position_x,position_y,position_z) values(bid,scan,room,'L-30',1,2,3) returning id into marker;
 insert into public.spatial_companies(building_id,name) values(bid,'Isolated blueprint tenant') returning id into co;
 insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on) values(bid,room,co,current_date) returning id into stay;
 begin
  insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on) values(bid,room,co,current_date);
  raise exception 'Overlapping assignment accepted';
 exception when exclusion_violation then null;end;
 perform public.spatial_end_assignment(stay,current_date);
 assert (select space_id=room and approved from public.spatial_room_polygons where id=poly),'Move-out changed the mapping';
 assert (select position_x=1 and position_y=2 and position_z=3 from public.spatial_markers where id=marker),'Coordinates changed';
 assert (select status='Available' from public.spatial_spaces where id=room),'Vacancy not confirmed';
 begin
  update public.spatial_room_polygons set revision=revision+1,points='[[1,2],[4000,2],[20,30]]' where id=poly;
  raise exception 'Out of bounds accepted';exception when check_violation then null;end;
 begin
  update public.spatial_room_polygons set revision=revision+1,room_number='L-31' where id=poly;
  raise exception 'Wrong room mapping accepted';exception when check_violation then null;end;
 begin
  update public.spatial_room_polygons set rentable=false where id=poly;
  raise exception 'Revision bypass accepted';exception when serialization_failure then null;end;
 update public.spatial_room_polygons set revision=revision+1 where id=poly;
 begin
  insert into public.spatial_room_polygons(building_id,blueprint_id,source_room_key,room_number,points,space_id)
  values(bid,bp,'duplicate','L-30','[[1,1],[100,1],[100,100]]',room);
  raise exception 'Duplicate mapping accepted';exception when unique_violation then null;end;
 assert not has_table_privilege('anon','public.spatial_blueprints','SELECT'),'Anonymous blueprint access';
 assert not has_table_privilege('anon','public.spatial_room_polygons','SELECT'),'Anonymous polygon access';
end $$;
select set_config('request.jwt.claim.sub','a5000000-0000-4000-8000-000000000002',true);
do $$ begin
 assert not exists(select 1 from public.spatial_blueprints),'Other owner reads blueprint';
 assert not exists(select 1 from public.spatial_room_polygons),'Other owner reads polygons';
 begin
  insert into public.spatial_room_polygons(building_id,blueprint_id,source_room_key,room_number,points)
  values('b5000000-0000-4000-8000-000000000001','c5000000-0000-4000-8000-000000000001','no','L-30','[[1,1],[100,1],[100,100]]');
  raise exception 'Unauthorized write';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub','a5000000-0000-4000-8000-000000000001',true);
delete from public.spatial_buildings where id='b5000000-0000-4000-8000-000000000001';
set constraints all immediate;
do $$ begin
 assert not exists(select 1 from public.spatial_blueprints),'Property cascade left blueprint';
 assert not exists(select 1 from public.spatial_room_polygons),'Property cascade left polygons';
end $$;
reset role;
select 'Blueprint owner RLS, anonymous denial, geometry, mapping, concurrency, history and stable marker passed' as result;
rollback;
