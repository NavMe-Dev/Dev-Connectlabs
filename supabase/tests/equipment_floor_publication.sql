-- Isolated fixture only: explicitly published equipment needs a verified floor,
-- and a published room only when room association is present. Always roll back.
begin;

insert into auth.users(id,email)
values ('a8200000-0000-4000-8000-000000000001','equipment-floor@test.invalid');
insert into public.spatial_buildings(id,owner_id,name,public_published)
values ('b8200000-0000-4000-8000-000000000001','a8200000-0000-4000-8000-000000000001','Equipment floor fixture',true);
insert into public.spatial_floors(id,building_id,name,floor_number,public_published)
values
 ('f8200000-0000-4000-8000-000000000001','b8200000-0000-4000-8000-000000000001','Published floor',7,true),
 ('f8200000-0000-4000-8000-000000000002','b8200000-0000-4000-8000-000000000001','Other floor',8,true),
 ('f8200000-0000-4000-8000-000000000003','b8200000-0000-4000-8000-000000000001','Private floor',9,false);

set local role authenticated;
select set_config('request.jwt.claim.sub','a8200000-0000-4000-8000-000000000001',true);
do $$
declare
 bid uuid='b8200000-0000-4000-8000-000000000001';
 fid uuid='f8200000-0000-4000-8000-000000000001';
 other_fid uuid='f8200000-0000-4000-8000-000000000002';
 private_fid uuid='f8200000-0000-4000-8000-000000000003';
 sid uuid;
 rid uuid;
begin
 sid=public.spatial_save_scan(null,bid,'Equipment floor scan','dAEG5d4UhFo','https://my.matterport.com/show/?m=dAEG5d4UhFo','',array[fid,other_fid,private_fid]);
 insert into public.spatial_spaces(id,building_id,floor_id,office_number,name,type,status,category,public_published)
 values('d8200000-0000-4000-8000-000000000001',bid,fid,'FIXTURE-1','Fixture room','Other','Available','Common',true)
 returning id into rid;
 insert into public.spatial_equipment(building_id,scan_id,model_id,floor_id,space_id,matterport_tag_id,name,review_status,public_published,private_notes,source_metadata)
 select bid,sid,'dAEG5d4UhFo',
  case when tag='no-floor' then null when tag='private-floor' then private_fid else fid end,
  case when tag='with-room' then rid end,
  tag,tag,case when tag='pending' then 'Pending' else 'Approved' end,
  tag not in ('private','pending'),'PRIVATE NOTE','{"private_source":true}'::jsonb
 from unnest(array['no-room','with-room','pending','private','hidden','no-floor','private-floor']) tag;
 update public.spatial_equipment set visible=false where matterport_tag_id='hidden';
 begin
  insert into public.spatial_equipment(building_id,scan_id,model_id,floor_id,space_id,matterport_tag_id,name)
  values(bid,sid,'dAEG5d4UhFo',other_fid,rid,'mismatched-room-floor','Invalid');
  raise exception 'Mismatched room/floor accepted';
 exception when foreign_key_violation then null; end;
 assert (select count(*)=7 from public.spatial_equipment),'Owner equipment access changed';
end $$;

reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 assert (select count(*)=2 from public.spatial_equipment),'Explicit floor-only and room equipment should be public';
 assert (select count(*)=1 from public.spatial_equipment where space_id is null),'Verified public floor equipment requires no room';
 assert not exists(select 1 from public.spatial_equipment where matterport_tag_id in ('pending','private','hidden','no-floor','private-floor')),'Unapproved/private equipment leaked';
 begin perform source_metadata from public.spatial_equipment; raise exception 'Private source metadata exposed'; exception when insufficient_privilege then null; end;
 begin perform private_notes from public.spatial_equipment; raise exception 'Private notes exposed'; exception when insufficient_privilege then null; end;
 begin update public.spatial_equipment set name='Anonymous edit'; raise exception 'Anonymous edit allowed'; exception when insufficient_privilege then null; end;
 begin delete from public.spatial_equipment; raise exception 'Anonymous delete allowed'; exception when insufficient_privilege then null; end;
end $$;

reset role;
update public.spatial_spaces set public_published=false where id='d8200000-0000-4000-8000-000000000001';
set local role anon;
do $$ begin assert (select count(*)=1 from public.spatial_equipment),'Equipment in unpublished room leaked'; end $$;
reset role;
update public.spatial_spaces set public_published=true,archived_at=now() where id='d8200000-0000-4000-8000-000000000001';
set local role anon;
do $$ begin assert (select count(*)=1 from public.spatial_equipment),'Equipment in archived room leaked'; end $$;
reset role;
update public.spatial_spaces set archived_at=null where id='d8200000-0000-4000-8000-000000000001';
update public.spatial_floors set public_published=false where id='f8200000-0000-4000-8000-000000000001';
set local role anon;
do $$ begin assert (select count(*)=0 from public.spatial_equipment),'Unpublished floor equipment leaked'; end $$;
reset role;
update public.spatial_floors set public_published=true where id='f8200000-0000-4000-8000-000000000001';
update public.spatial_buildings set public_published=false where id='b8200000-0000-4000-8000-000000000001';
set local role anon;
do $$ begin assert (select count(*)=0 from public.spatial_equipment),'Unpublished building equipment leaked'; end $$;
reset role;
update public.spatial_buildings set public_published=true where id='b8200000-0000-4000-8000-000000000001';
delete from public.spatial_scan_floors where floor_id='f8200000-0000-4000-8000-000000000001';
set local role anon;
do $$ begin assert (select count(*)=0 from public.spatial_equipment),'Equipment on a floor unlinked from its scan leaked'; end $$;
reset role;

rollback;
