begin;
insert into auth.users(id,email) values ('a8200000-0000-4000-8000-000000000001','equipment-view@test.invalid');
insert into public.spatial_buildings(id,owner_id,name,public_published)
 values ('b8200000-0000-4000-8000-000000000001','a8200000-0000-4000-8000-000000000001','Viewpoint fixture',true);
insert into public.spatial_floors(id,building_id,name,floor_number,public_published)
 values ('f8200000-0000-4000-8000-000000000001','b8200000-0000-4000-8000-000000000001','Fixture',7,true);
set local role authenticated;
select set_config('request.jwt.claim.sub','a8200000-0000-4000-8000-000000000001',true);
do $$
declare bid uuid='b8200000-0000-4000-8000-000000000001'; fid uuid='f8200000-0000-4000-8000-000000000001'; sid uuid; eid uuid; rid uuid; inventory_id uuid;
begin
 sid=public.spatial_save_scan(null,bid,'Viewpoint scan','dAEG5d4UhFo','https://my.matterport.com/show/?m=dAEG5d4UhFo','',array[fid]);
 insert into public.spatial_equipment(building_id,scan_id,floor_id,matterport_tag_id,name,position_x,position_y,position_z,review_status,public_published)
 values(bid,sid,fid,'viewpoint-fixture','Viewpoint equipment',1,2,3,'Approved',true) returning id into eid;
 update public.spatial_equipment set viewpoint_sweep_id='captured',viewpoint_model_id='dAEG5d4UhFo',viewpoint_rotation_x=12,viewpoint_rotation_y=45 where id=eid;
 assert (select position_x=1 and position_y=2 and position_z=3 and matterport_tag_id='viewpoint-fixture' from public.spatial_equipment where id=eid),'Camera adjustment moved equipment marker';
 begin update public.spatial_equipment set viewpoint_model_id='wrong' where id=eid; raise exception 'Wrong model accepted'; exception when check_violation then null; end;
 begin update public.spatial_equipment set viewpoint_rotation_x='NaN'::float8 where id=eid; raise exception 'Nonfinite pitch accepted'; exception when check_violation then null; end;
 begin update public.spatial_equipment set viewpoint_sweep_id=null where id=eid; raise exception 'Partial viewpoint accepted'; exception when check_violation then null; end;
 insert into public.spatial_spaces(building_id,floor_id,office_number,name,type,status,category,public_published)
 values(bid,fid,'VIEW-ROOM','View room','Other','Available','Common',true) returning id into rid;
 insert into public.spatial_room_viewpoints(building_id,scan_id,space_id,model_id,sweep_id,position_x,position_y,position_z,rotation_x,rotation_y)
 values(bid,sid,rid,'dAEG5d4UhFo','room-overview',4,5,6,0,0);
 insert into public.spatial_equipment(building_id,scan_id,floor_id,space_id,matterport_tag_id,name,review_status,public_published)
 values(bid,sid,fid,rid,'connectlabs:inventory','Unpinned room instrument','Approved',true) returning id into inventory_id;
 update public.spatial_scans set guided_equipment_ids=array[inventory_id] where id=sid;
 assert exists(select 1 from jsonb_array_elements(public.spatial_public_experience(false)->'scans') as item
   where item->>'id'=sid::text and item->'guided_equipment_ids' @> to_jsonb(array[inventory_id])), 'Verified room inventory was lost from the curated tour';
 assert (select position_x is null and position_y is null and position_z is null from public.spatial_equipment where id=inventory_id), 'A room overview fabricated an instrument anchor';
end $$;
select set_config('request.jwt.claim.sub','a8200000-0000-4000-8000-000000000002',true);
do $$ begin update public.spatial_equipment set viewpoint_rotation_y=90 where matterport_tag_id='viewpoint-fixture'; assert not found,'Another owner changed framing'; end $$;
reset role;
set local role anon;
do $$ begin
 assert (select viewpoint_sweep_id='captured' and viewpoint_rotation_y=45 from public.spatial_equipment where matterport_tag_id='viewpoint-fixture'),'Published framing inaccessible';
 begin perform private_notes from public.spatial_equipment; raise exception 'Private metadata exposed'; exception when insufficient_privilege then null; end;
 begin update public.spatial_equipment set viewpoint_rotation_y=90 where matterport_tag_id='viewpoint-fixture'; raise exception 'Anonymous framing write accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
