begin;
insert into auth.users(id,email,aud,role) values ('a4000000-0000-4000-8000-000000000001','room-life-owner@test.invalid','authenticated','authenticated'),('a4000000-0000-4000-8000-000000000002','room-life-other@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name) values ('b4000000-0000-4000-8000-000000000001','a4000000-0000-4000-8000-000000000001','Room lifecycle fixture');
set local role authenticated;
select set_config('request.jwt.claim.sub','a4000000-0000-4000-8000-000000000001',true);
do $$
declare bid uuid='b4000000-0000-4000-8000-000000000001'; sid uuid; room uuid; marker uuid; company uuid; assignment uuid; second uuid;
begin
 sid=public.spatial_save_scan(null,bid,'Fixture scan','3fQTGVuERsL','https://my.matterport.com/show/?m=3fQTGVuERsL','',array[]::uuid[]);
 insert into public.spatial_spaces(building_id,office_number,type,status) values(bid,'TEST-AVAILABLE','Private office','Available') returning id into room;
 assert (select name='' from public.spatial_spaces where id=room),'Optional name did not remain empty';
 begin
  insert into public.spatial_spaces(building_id,name,type) values(bid,'No number','Private office');
  raise exception 'Numberless room accepted';
 exception when check_violation then null;end;
 insert into public.spatial_markers(building_id,scan_id,space_id,title,position_x,position_y,position_z) values(bid,sid,room,'TEST-AVAILABLE',1,2,3) returning id into marker;
 begin
  insert into public.spatial_markers(building_id,scan_id,space_id,title,position_x,position_y,position_z) values(bid,sid,room,'TEST-AVAILABLE-DUPLICATE',4,5,6);
  raise exception 'Duplicate marker accepted for the same scan and room';
 exception when unique_violation then null;end;
 assert (select count(*) from public.spatial_markers where scan_id=sid and space_id=room)=1,'Unique scan-room marker guard failed';
 insert into public.spatial_companies(building_id,name) values(bid,'Lifecycle tenant fixture') returning id into company;
 insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on) values(bid,room,company,current_date) returning id into assignment;
 update public.spatial_spaces set status='Occupied' where id=room;
 perform public.spatial_end_assignment(assignment,current_date);
 assert (select status='Available' from public.spatial_spaces where id=room),'Move-out did not confirm vacancy';
 assert (select ended_at is not null and ends_on=starts_on from public.spatial_occupancies where id=assignment),'Same-day history was not retained';
 assert (select office_number='TEST-AVAILABLE' and name='' from public.spatial_spaces where id=room),'Identification changed';
 assert (select position_x=1 and position_y=2 and position_z=3 from public.spatial_markers where id=marker),'Coordinates changed';
 assert (select count(*) from public.spatial_markers where space_id=room)=1,'Marker duplicated';
 insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on) values(bid,room,company,current_date) returning id into second;
 update public.spatial_spaces set status='Occupied' where id=room;
 perform public.spatial_end_assignment(assignment,current_date);
 assert (select status='Occupied' from public.spatial_spaces where id=room),'Retry of old ending altered new occupancy';
 perform public.spatial_end_assignment(second,current_date);
 assert (select count(*) from public.spatial_occupancies where space_id=room)=2,'History deleted or duplicated';
 assert not has_function_privilege('anon','public.spatial_end_assignment(uuid,date)','EXECUTE'),'Anonymous execution allowed';
end $$;
select set_config('request.jwt.claim.sub','a4000000-0000-4000-8000-000000000002',true);
do $$ begin
 assert not exists(select 1 from public.spatial_spaces),'Another account sees rooms';
 begin
  perform public.spatial_end_assignment((select id from public.spatial_occupancies limit 1),current_date);
  raise exception 'Unauthorized ending allowed';
 exception when insufficient_privilege then null;end;
end $$;
reset role;
select 'Room-number-only lifecycle, same-day endings, history, coordinates, idempotency and RLS passed' as result;
rollback;
