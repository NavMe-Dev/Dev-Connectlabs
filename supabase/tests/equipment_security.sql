-- Local/rollback-only persistence, isolation and approved-public access.
begin;
insert into auth.users(id,email) values ('a8100000-0000-4000-8000-000000000001','equipment@test.invalid');
insert into public.spatial_buildings(id,owner_id,name,public_published)
values ('b8100000-0000-4000-8000-000000000001','a8100000-0000-4000-8000-000000000001','Equipment fixture',true);
insert into public.spatial_floors(id,building_id,name,floor_number,public_published)
values ('f8100000-0000-4000-8000-000000000001','b8100000-0000-4000-8000-000000000001','Fixture',7,true);
set local role authenticated;
select set_config('request.jwt.claim.sub','a8100000-0000-4000-8000-000000000001',true);
do $$
declare bid uuid='b8100000-0000-4000-8000-000000000001';
fid uuid='f8100000-0000-4000-8000-000000000001'; sid uuid; rid uuid; eid uuid;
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
 -- Owner-only media paths; company logos are not made public by room publication.
 insert into storage.objects(bucket_id,name) values('spatial-images',bid::text||'/private-logo.webp');
 assert (select count(*)=1 from storage.objects where name=bid::text||'/private-logo.webp'),'Owner media upload policy failed';
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a8100000-0000-4000-8000-000000000002',true);
do $$ begin
 assert (select count(*)=0 from public.spatial_equipment),'Another owner read equipment';
 update public.spatial_equipment set name='Unauthorized edit' where matterport_tag_id='original-tag';
 assert not found,'Another owner edited equipment';
 begin
  insert into public.spatial_equipment(building_id,scan_id,matterport_tag_id,name)
  select 'b8100000-0000-4000-8000-000000000001',id,'foreign-tag','Invalid'
  from public.spatial_scans where building_id='b8100000-0000-4000-8000-000000000001';
  assert not found,'Another owner inserted equipment using a private scan';
 exception when insufficient_privilege or foreign_key_violation then null; end;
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
 assert (select count(*)=0 from storage.objects where bucket_id='spatial-images'),'Private logo exposed';
end $$;
reset role;
update public.spatial_floors set public_published=false where id='f8100000-0000-4000-8000-000000000001';
set local role anon;
do $$ begin assert (select count(*)=0 from public.spatial_equipment),'Unpublished floor equipment leaked'; end $$;
reset role;
rollback;
