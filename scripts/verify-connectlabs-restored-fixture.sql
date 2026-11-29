-- Local restored-snapshot smoke test: synthetic fixtures only; always ROLLBACK.
-- Production write verification was not authorized. Run only in PGlite.
-- No existing rows, auth users, stored files or publication flags are changed.
begin;
select set_config('request.jwt.claim.sub',(select owner_id::text from public.spatial_buildings where id='4db5f210-a003-4408-abfd-dfbf3beb94ad'),true);
insert into public.spatial_buildings(id,owner_id,name,public_published)
values ('b8100000-0000-4000-8000-000000000001',auth.uid(),'Equipment fixture',true);
insert into public.spatial_floors(id,building_id,name,floor_number,public_published)
values ('f8100000-0000-4000-8000-000000000001','b8100000-0000-4000-8000-000000000001','Fixture',7,true);
set local role authenticated;

do $$
declare bid uuid='b8100000-0000-4000-8000-000000000001';
fid uuid='f8100000-0000-4000-8000-000000000001'; sid uuid; rid uuid; eid uuid; cid uuid; oid uuid;
begin
 sid=public.spatial_save_scan(null,bid,'Equipment scan','dAEG5d4UhFo','https://my.matterport.com/show/?m=dAEG5d4UhFo','',array[fid]);
 insert into public.spatial_spaces(building_id,floor_id,office_number,name,type,status,category,public_published)
 values(bid,fid,'E-1','E-1','Other','Available','Common',true) returning id into rid;
 insert into public.spatial_equipment(building_id,scan_id,space_id,floor_id,matterport_tag_id,name,position_x,position_y,position_z,stem_vector_x,stem_vector_y,stem_vector_z,media,attachments,review_status,public_published,private_notes)
 values(bid,sid,rid,fid,'original-tag','Fixture equipment',1,2,3,0,1,0,'{"type":"image"}','[{"id":"attachment"}]','Approved',true,'PRIVATE NOTE') returning id into eid;
 assert (select model_id='dAEG5d4UhFo' and position_x=1 and stem_vector_y=1 and attachments->0->>'id'='attachment' from public.spatial_equipment where id=eid),'Equipment metadata lost';
 update public.spatial_equipment set description='Edited fixture' where id=eid;
 assert (select matterport_tag_id='original-tag' and description='Edited fixture' from public.spatial_equipment where id=eid),'Equipment edit changed source ID';
 begin
  insert into public.spatial_equipment(building_id,scan_id,matterport_tag_id,name) values(bid,sid,'original-tag','Duplicate');
  raise exception 'Duplicate native tag accepted';
 exception when unique_violation then null; end;
 begin
  insert into public.spatial_equipment(building_id,scan_id,matterport_tag_id,name,model_id) values(bid,sid,'bad-model','Bad','wrong');
  raise exception 'Model mismatch accepted';
 exception when check_violation then null; end;
 insert into public.spatial_equipment(building_id,scan_id,matterport_tag_id,name) values(bid,sid,'private-tag','Private fixture');
 update public.spatial_spaces set category='Office' where id=rid;
 assert (select category='Office' from public.spatial_spaces where id=rid),'Category edit failed';
 insert into public.spatial_companies(building_id,name,website,contact_phone,status,description,logo)
 values(bid,'Compatibility fixture','https://example.invalid/fixture','PRIVATE_TEST_PHONE','Active','PRIVATE_TEST_DESCRIPTION',bid::text||'/fixture-logo.webp') returning id into cid;
 update public.spatial_companies set website='https://example.invalid/edited' where id=cid;
 assert (select website='https://example.invalid/edited' and contact_phone='PRIVATE_TEST_PHONE' and status='Active' from public.spatial_companies where id=cid),'Company website/phone/status persistence failed';
 insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on,move_in_on,lease_starts_on,lease_ends_on,private_notes)
 values(bid,rid,cid,current_date-1,current_date-1,current_date-1,current_date+30,'PRIVATE_TEST_NOTE') returning id into oid;
 perform public.spatial_end_assignment(oid,current_date);
 assert (select actual_move_out_on=current_date and ended_at is not null from public.spatial_occupancies where id=oid),'Assignment closure failed';
 update public.spatial_companies set status='Inactive',archived_at=now() where id=cid;
 assert (select count(*)=1 from public.spatial_occupancies where id=oid),'Assignment history lost';
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 assert (select count(*)=1 from public.spatial_equipment),'Public equipment publication gate failed';
 assert (select name='Fixture equipment' and model_id='dAEG5d4UhFo' from public.spatial_equipment),'Approved metadata not readable';
 begin perform private_notes from public.spatial_equipment; raise exception 'Private equipment notes exposed';
 exception when insufficient_privilege then null; end;
 begin perform attachments from public.spatial_equipment; raise exception 'Private attachments exposed';
 exception when insufficient_privilege then null; end;
 begin insert into public.spatial_equipment(building_id,scan_id,matterport_tag_id,name) values(gen_random_uuid(),gen_random_uuid(),'anon','Invalid');
 raise exception 'Anonymous write allowed'; exception when insufficient_privilege then null; end;
 assert public.spatial_public_experience(false)::text not like '%PRIVATE_TEST_%','Private company or assignment details exposed';
end $$;
reset role;
update public.spatial_floors set public_published=false where id='f8100000-0000-4000-8000-000000000001';
set local role anon;
do $$ begin assert (select count(*)=0 from public.spatial_equipment),'Unpublished floor equipment leaked'; end $$;
reset role;
rollback;
