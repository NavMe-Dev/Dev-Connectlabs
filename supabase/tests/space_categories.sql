-- Local-only, rollback-only category persistence and public access regression.
begin;
insert into auth.users(id,email,aud,role) values
 ('a3100000-0000-4000-8000-000000000001','category-owner@test.invalid','authenticated','authenticated'),
 ('a3100000-0000-4000-8000-000000000002','category-outsider@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name) values
 ('b3100000-0000-4000-8000-000000000001','a3100000-0000-4000-8000-000000000001','Category fixture');
insert into public.spatial_floors(id,building_id,name,floor_number) values
 ('f3100000-0000-4000-8000-000000000001','b3100000-0000-4000-8000-000000000001','Category floor',7);

set local role authenticated;
select set_config('request.jwt.claim.sub','a3100000-0000-4000-8000-000000000001',true);
do $$
declare
 bid uuid = 'b3100000-0000-4000-8000-000000000001';
 fid uuid = 'f3100000-0000-4000-8000-000000000001';
 rid uuid = 'd3100000-0000-4000-8000-000000000001';
 sid uuid; cid uuid; bp uuid; category_value text;
 room_before jsonb; marker_before jsonb; viewpoint_before jsonb;
 polygon_before jsonb; assignment_before jsonb; payload jsonb;
begin
 sid = public.spatial_save_scan(null,bid,'Category scan','dAEG5d4UhFo','https://my.matterport.com/show/?m=dAEG5d4UhFo','',array[fid]);
 insert into public.spatial_spaces(id,building_id,floor_id,office_number,type,status,category,area,description)
 values(rid,bid,fid,'L-1','Private office','Occupied','Office',42,'PRIVATE ROOM NOTES');
 insert into public.spatial_spaces(id,building_id,floor_id,office_number,type,status,category)
 values('d3100000-0000-4000-8000-000000000002',bid,fid,'DRAFT-101','Other','Available','Support / circulation');
 assert (select category='Office' and type='Private office' from public.spatial_spaces where id=rid),
  'Category and Space Type are not independently persisted';

 -- Every exact form value is accepted; the search-only and legacy values fail.
 foreach category_value in array array['Lab','Office','Common','Support / circulation'] loop
  update public.spatial_spaces set category=category_value where id=rid;
  assert (select category=category_value from public.spatial_spaces where id=rid), 'Category save/reload failed';
 end loop;
 foreach category_value in array array['All Categories','lab','Support','Unconfirmed',''] loop
  begin
   update public.spatial_spaces set category=category_value where id=rid;
   raise exception 'Invalid category accepted: %', category_value;
  exception when check_violation then null;
  end;
 end loop;
 update public.spatial_spaces set category='Office' where id=rid;

 insert into public.spatial_companies(building_id,name,contact_email)
 values(bid,'Category company','PRIVATE EMAIL') returning id into cid;
 insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on,private_notes)
 values(bid,rid,cid,current_date-1,'PRIVATE OCCUPANCY NOTES');
 insert into public.spatial_markers(building_id,scan_id,space_id,floor_id,title,position_x,position_y,position_z)
 values(bid,sid,rid,fid,'L-1',1,2,3);
 insert into public.spatial_room_viewpoints(building_id,scan_id,space_id,model_id,sweep_id,position_x,position_y,position_z,rotation_x,rotation_y)
 values(bid,sid,rid,'dAEG5d4UhFo','category-sweep',4,5,6,10,20);
 insert into public.spatial_blueprints(building_id,scan_id,source_key,asset_path,source_sha256,width,height)
 values(bid,sid,'pearl-l7','/blueprints/pearl-l7.webp',repeat('a',64),3024,2160) returning id into bp;
 insert into public.spatial_room_polygons(building_id,blueprint_id,source_room_key,room_number,points,space_id,approved)
 values(bid,bp,'L-1','L-1','[[0,0],[10,0],[10,10]]',rid,true);

 select to_jsonb(s)-array['category','updated_at'] into room_before from public.spatial_spaces s where id=rid;
 select to_jsonb(m) into marker_before from public.spatial_markers m where space_id=rid;
 select to_jsonb(v) into viewpoint_before from public.spatial_room_viewpoints v where space_id=rid;
 select to_jsonb(p) into polygon_before from public.spatial_room_polygons p where space_id=rid;
 select to_jsonb(o) into assignment_before from public.spatial_occupancies o where space_id=rid;
 update public.spatial_spaces set category='Common' where id=rid;
 assert (select to_jsonb(s)-array['category','updated_at']=room_before from public.spatial_spaces s where id=rid),
  'Changing category modified room details, occupancy, or publication settings';
 assert (select to_jsonb(m)=marker_before from public.spatial_markers m where space_id=rid), 'Marker changed with category';
 assert (select to_jsonb(v)=viewpoint_before from public.spatial_room_viewpoints v where space_id=rid), 'Viewpoint changed with category';
 assert (select to_jsonb(p)=polygon_before from public.spatial_room_polygons p where space_id=rid), 'Polygon changed with category';
 assert (select to_jsonb(o)=assignment_before from public.spatial_occupancies o where space_id=rid), 'Company assignment changed with category';

 assert public.spatial_public_experience()->'spaces'='[]'::jsonb, 'Unpublished building category leaked';
 payload=public.spatial_public_experience(true);
 assert jsonb_array_length(payload->'spaces')=2, 'Owner category preview missing draft rooms';
 assert exists(select 1 from jsonb_array_elements(payload->'spaces') r where r->>'id'=rid::text and r->>'category'='Common'),
  'Owner preview omitted saved category override';
 update public.spatial_buildings set public_published=true where id=bid;
 assert public.spatial_public_experience()->'spaces'='[]'::jsonb, 'Unpublished floor category leaked';
 update public.spatial_floors set public_published=true,public_images=true where id=fid;
 assert public.spatial_public_experience()->'spaces'='[]'::jsonb, 'Unpublished room category leaked';
 update public.spatial_spaces set public_published=true,public_occupancy=true where id=rid;
 payload=public.spatial_public_experience();
 assert jsonb_array_length(payload->'spaces')=1, 'Draft category exposed publicly';
 assert payload->'spaces'->0->>'category'='Common', 'Public API returned inventory fallback instead of saved category';
 assert payload->'spaces'->0->>'type'='Private office', 'Public Space Type changed';
 assert payload->'spaces'->0->>'published_status'='Occupied', 'Public occupancy changed';
 assert jsonb_array_length(payload->'markers')=1 and jsonb_array_length(payload->'polygons')=1,
  'Public markers or polygons lost';
 assert payload->'room_viewpoints'->0->>'sweep_id'='category-sweep', 'Public room navigation lost';
 assert payload::text not like '%PRIVATE%', 'Private company, room, or occupancy fields exposed';
end $$;

select set_config('request.jwt.claim.sub','a3100000-0000-4000-8000-000000000002',true);
do $$ begin
 update public.spatial_spaces set category='Lab' where id='d3100000-0000-4000-8000-000000000001';
 assert not found, 'Another owner changed category';
 assert public.spatial_public_experience(true)->'spaces'='[]'::jsonb, 'Another owner read draft categories';
 assert public.spatial_public_experience()->'spaces'->0->>'category'='Common', 'Public category unavailable to another owner';
 begin
  insert into public.spatial_spaces(building_id,floor_id,office_number,type,status,category)
  values('b3100000-0000-4000-8000-000000000001','f3100000-0000-4000-8000-000000000001','FOREIGN-101','Other','Available','Lab');
  raise exception 'Another owner created a room';
 exception when insufficient_privilege then null;
 end;
end $$;

reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 assert public.spatial_public_experience()->'spaces'->0->>'category'='Common', 'Anonymous API omitted category';
 assert public.spatial_public_experience(true)->'spaces'='[]'::jsonb, 'Anonymous draft category access allowed';
 begin
  update public.spatial_spaces set category='Lab' where id='d3100000-0000-4000-8000-000000000001';
  raise exception 'Anonymous category write allowed';
 exception when insufficient_privilege then null;
 end;
 begin
  perform spatial_private.published_experience_before_categories(false);
  raise exception 'Anonymous caller can bypass category API wrapper';
 exception when insufficient_privilege then null;
 end;
end $$;
reset role;

-- Rehearse the reviewed rollback against populated fixtures, inside this
-- transaction only. The final ROLLBACK restores the migrated test schema.
drop function spatial_private.published_experience(boolean);
alter function spatial_private.published_experience_before_categories(boolean)
 rename to published_experience;
revoke all on function spatial_private.published_experience(boolean) from public;
grant execute on function spatial_private.published_experience(boolean) to anon,authenticated;
drop trigger if exists validate_space_option_values on public.spatial_spaces;
alter table public.spatial_spaces drop column category;
do $$ begin
 assert (select count(*)=2 from public.spatial_spaces where building_id='b3100000-0000-4000-8000-000000000001'),
  'Category rollback removed room records';
 assert (select count(*)=1 from public.spatial_occupancies where building_id='b3100000-0000-4000-8000-000000000001'),
  'Category rollback removed company assignments';
 assert (select count(*)=1 from public.spatial_markers where building_id='b3100000-0000-4000-8000-000000000001'),
  'Category rollback removed marker records';
 assert (select count(*)=1 from public.spatial_room_polygons where building_id='b3100000-0000-4000-8000-000000000001'),
  'Category rollback removed polygon records';
 assert (select count(*)=1 from public.spatial_room_viewpoints where building_id='b3100000-0000-4000-8000-000000000001'),
  'Category rollback removed saved viewpoints';
 assert (select relrowsecurity from pg_class where oid='public.spatial_spaces'::regclass),
  'Category rollback disabled RLS';
end $$;
set local role anon;
do $$ begin
 assert jsonb_array_length(public.spatial_public_experience()->'spaces')=1,
  'Public experience did not survive category rollback';
 assert not (public.spatial_public_experience()->'spaces'->0 ? 'category'),
  'Rollback did not restore prior public projection';
end $$;
reset role;
rollback;
