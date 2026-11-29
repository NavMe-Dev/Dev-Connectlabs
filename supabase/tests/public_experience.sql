-- Rollback-only fixtures: no hosted content is published by this test.
begin;
insert into auth.users(id,email,aud,role) values
 ('a8000000-0000-4000-8000-000000000001','publisher@test.invalid','authenticated','authenticated'),
 ('a8000000-0000-4000-8000-000000000002','outsider@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name,address,image) values
 ('b8000000-0000-4000-8000-000000000001','a8000000-0000-4000-8000-000000000001','Publication fixture','939 Pearl Park Way','b8000000-0000-4000-8000-000000000001/exterior.webp');
insert into public.spatial_floors(id,building_id,name,floor_number,image) values
 ('f8000000-0000-4000-8000-000000000001','b8000000-0000-4000-8000-000000000001','Level 7',7,'b8000000-0000-4000-8000-000000000001/plan.webp');
insert into storage.objects(bucket_id,name) values
 ('spatial-images','b8000000-0000-4000-8000-000000000001/exterior.webp'),
 ('spatial-images','b8000000-0000-4000-8000-000000000001/plan.webp'),
 ('spatial-images','b8000000-0000-4000-8000-000000000001/room.webp'),
 ('spatial-images','b8000000-0000-4000-8000-000000000001/private.webp');
set local role authenticated;
select set_config('request.jwt.claim.sub','a8000000-0000-4000-8000-000000000001',true);
do $$
declare bid uuid='b8000000-0000-4000-8000-000000000001'; fid uuid='f8000000-0000-4000-8000-000000000001'; sid uuid; rid uuid; cid uuid; bp uuid; snapshot jsonb; marker_snapshot jsonb; payload jsonb; r jsonb;
begin
 sid=public.spatial_save_scan(null,bid,'Level 7','3fQTGVuERsL','https://my.matterport.com/show/?m=3fQTGVuERsL','PRIVATE SCAN NOTES',array[fid]);
 insert into public.spatial_spaces(building_id,floor_id,name,office_number,type,status,description,photos)
 select bid,fid,'PRIVATE ROOM NAME','L-'||n,'Private office',case when n=30 then 'Occupied' else 'Available' end,'PRIVATE DESCRIPTION',array[bid||'/room.webp'] from generate_series(1,41) n;
 select id into rid from public.spatial_spaces where building_id=bid and office_number='L-30';
 insert into public.spatial_companies(building_id,name,contact_email,public_display_name) values(bid,'PRIVATE LEGAL NAME','PRIVATE CONTACT','Approved Company') returning id into cid;
 insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on) values(bid,rid,cid,current_date-1);
 insert into public.spatial_markers(building_id,scan_id,space_id,floor_id,title,position_x,position_y,position_z) values(bid,sid,rid,fid,'PRIVATE MARKER TITLE',1,2,3);
 insert into public.spatial_room_viewpoints(building_id,scan_id,space_id,model_id,sweep_id,position_x,position_y,position_z,rotation_x,rotation_y) values(bid,sid,rid,'3fQTGVuERsL','saved-sweep',4,5,6,10,20);
 insert into public.spatial_blueprints(building_id,scan_id,source_key,asset_path,source_sha256,width,height) values(bid,sid,'pearl-l7','/blueprints/pearl-l7.webp',repeat('a',64),3024,2160) returning id into bp;
 insert into public.spatial_room_polygons(building_id,blueprint_id,source_room_key,room_number,points,space_id,approved) values(bid,bp,'L-30','L-30','[[0,0],[10,0],[10,10]]',rid,true);
 select jsonb_agg(to_jsonb(s)-array['public_published','public_description','public_company','public_occupancy','public_images','updated_at'] order by id) into snapshot from public.spatial_spaces s where building_id=bid;
 select to_jsonb(m) into marker_snapshot from public.spatial_markers m where space_id=rid;
 payload=public.spatial_public_experience();
 assert jsonb_array_length(public.spatial_public_experience(true)->'spaces')=41,'Owner cannot preview draft rooms';
 assert not payload->'buildings' @> jsonb_build_array(jsonb_build_object('id',bid)), 'Building public by default';
 update public.spatial_buildings set public_published=true where id=bid;
 assert public.spatial_public_experience()->'floors'='[]'::jsonb,'Private floor leaked';
 update public.spatial_floors set public_published=true where id=fid;
 assert public.spatial_public_experience()->'spaces'='[]'::jsonb,'Private rooms leaked';
 update public.spatial_spaces set public_published=true where id=rid;
 payload=public.spatial_public_experience(); r=payload->'spaces'->0;
 assert r->>'id'=rid::text and r->>'office_number'='L-30','Canonical room ID lost';
 assert r->>'description' is null and r->>'published_status' is null and r->>'published_company' is null,'Sensitive field leaked';
 assert r->'photos'='[]'::jsonb,'Private room photos leaked';
 assert payload->'blueprints'='[]'::jsonb,'Unapproved blueprint exposed';
 assert payload::text not like '%PRIVATE%','Private field or raw name leaked';
 assert jsonb_array_length(payload->'markers')=1 and payload->'markers'->0->>'position_x'='1','Published marker lost';
 assert payload->'room_viewpoints'->0->>'sweep_id'='saved-sweep','Viewpoint lost';
 update public.spatial_spaces set public_description=true,public_company=true,public_occupancy=true,public_images=true where id=rid;
 payload=public.spatial_public_experience();
 assert payload->'spaces'->0->>'description'='PRIVATE DESCRIPTION','Approved description absent';
 assert payload->'spaces'->0->>'published_status'='Occupied','Actual occupancy lost';
 assert payload->'spaces'->0->>'published_company' is null,'Unapproved company leaked';
 update public.spatial_companies set public_published=true where id=cid;
 assert public.spatial_public_experience()->'spaces'->0->>'published_company'='Approved Company','Approved company absent';
 update public.spatial_floors set public_images=true where id=fid;
 assert jsonb_array_length(public.spatial_public_experience()->'polygons')=1,'Approved polygon missing';
 assert spatial_private.published_image(bid||'/plan.webp'),'Approved floor image denied';
 assert not spatial_private.published_image(bid||'/exterior.webp'),'Unapproved exterior readable';
 update public.spatial_buildings set public_images=true where id=bid;
 assert spatial_private.published_image(bid||'/exterior.webp'),'Approved exterior denied';
 update public.spatial_spaces set archived_at=now() where id=rid;
 assert public.spatial_public_experience()->'spaces'='[]'::jsonb,'Archived room leaked';
 assert not spatial_private.published_image(bid||'/room.webp'),'Archived photo leaked';
 update public.spatial_spaces set archived_at=null where id=rid;
 update public.spatial_floors set public_published=false where id=fid;
 assert public.spatial_public_experience()->'scans'='[]'::jsonb and public.spatial_public_experience()->'spaces'='[]'::jsonb,'Unpublished parent leaked descendants';
 assert not spatial_private.published_image(bid||'/plan.webp'),'Unpublished image readable';
 update public.spatial_floors set public_published=true where id=fid;
 assert (select count(*)=41 from public.spatial_spaces where building_id=bid),'Space count changed';
 assert (select snapshot=jsonb_agg(to_jsonb(s)-array['public_published','public_description','public_company','public_occupancy','public_images','updated_at'] order by id) from public.spatial_spaces s where building_id=bid),'Canonical room data changed';
 assert (select to_jsonb(m)=marker_snapshot from public.spatial_markers m where space_id=rid),'Marker geometry changed';
 update public.spatial_buildings set public_published=false where id=bid;
 assert public.spatial_public_experience()->'buildings'='[]'::jsonb and public.spatial_public_experience()->'spaces'='[]'::jsonb,'Private building descendants exposed';
 assert not spatial_private.published_image(bid||'/exterior.webp'),'Private building image readable';
 update public.spatial_buildings set public_published=true where id=bid;
 assert not public.spatial_public_experience() ? 'occupancies' and not public.spatial_public_experience() ? 'companies','Private assignment records leaked';
end $$;
-- Another authenticated account can only consume the public projection.
select set_config('request.jwt.claim.sub','a8000000-0000-4000-8000-000000000002',true);
do $$ begin
 assert public.spatial_public_experience(true)->'spaces'='[]'::jsonb,'Other account can preview drafts';
 assert not exists(select 1 from public.spatial_buildings where id='b8000000-0000-4000-8000-000000000001'),'Other account reads private building';
 update public.spatial_buildings set public_published=false where id='b8000000-0000-4000-8000-000000000001';
 assert not found,'Other account changed publication';
 assert jsonb_array_length(public.spatial_public_experience()->'spaces')>=1,'Authenticated public reader denied';
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ declare tbl text; begin
 assert public.spatial_public_experience(true)->'spaces'='[]'::jsonb,'Anonymous draft access allowed';
 assert jsonb_array_length(public.spatial_public_experience()->'spaces')>=1,'Anonymous publication denied';
 foreach tbl in array array['buildings','floors','scans','spaces','companies','occupancies','markers','room_viewpoints','room_polygons','building_experiences'] loop
  begin execute format('select * from public.spatial_%I',tbl); raise exception 'Anonymous raw read allowed: %',tbl;
  exception when insufficient_privilege then null; end;
  begin execute format('delete from public.spatial_%I',tbl); raise exception 'Anonymous delete allowed: %',tbl;
  exception when insufficient_privilege then null; end;
 end loop;
 begin update public.spatial_buildings set public_published=true; raise exception 'Anonymous publishing allowed';
 exception when insufficient_privilege then null; end;
 assert not spatial_private.published_image('unknown/private.webp'),'Unknown image readable';
 assert (select count(*)=3 from storage.objects where bucket_id='spatial-images'),'Storage policy does not enforce approved paths';
 assert not exists(select 1 from storage.objects where name like '%/private.webp'),'Private object readable';
 begin insert into storage.objects(bucket_id,name) values('spatial-images','forged.webp'); raise exception 'Anonymous image upload allowed';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Public publication, ancestry, field redaction, RLS, image approval and canonical preservation passed' as result;
rollback;
