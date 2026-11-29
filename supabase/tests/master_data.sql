-- Local-only transactional CRUD, cross-account and catalog consistency checks.
begin;
insert into auth.users(id,email,aud,role) values
 ('a5100000-0000-4000-8000-000000000001','master-owner@test.invalid','authenticated','authenticated'),
 ('a5100000-0000-4000-8000-000000000002','master-other@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name) values
 ('b5100000-0000-4000-8000-000000000001','a5100000-0000-4000-8000-000000000001','Master fixture'),
 ('b5100000-0000-4000-8000-000000000002','a5100000-0000-4000-8000-000000000002','Other fixture');
set local role authenticated;
select set_config('request.jwt.claim.sub','a5100000-0000-4000-8000-000000000001',true);
do $$
declare bid uuid='b5100000-0000-4000-8000-000000000001'; other_bid uuid='b5100000-0000-4000-8000-000000000002'; cid uuid; tid uuid; rid uuid;
begin
 assert jsonb_array_length(public.spatial_master_data_schema(bid)->'tables')=17,'Incomplete schema registry';
 assert (select count(*)=4 from public.spatial_space_categories where building_id=bid),'Missing category seeds';
 assert exists(select 1 from public.spatial_space_types where building_id=bid and name='Core Lab'),'Inventory type seed missing';
 insert into public.spatial_space_categories(building_id,name) values(bid,'Custom category') returning id into cid;
 insert into public.spatial_space_types(building_id,category_id,name) values(bid,cid,'Custom type') returning id into tid;
 insert into public.spatial_spaces(building_id,office_number,type,category,status) values(bid,'MASTER-1','Custom type','Custom category','Available') returning id into rid;
 update public.spatial_space_categories set name='Renamed category' where id=cid;
 update public.spatial_space_types set name='Renamed type' where id=tid;
 assert exists(select 1 from public.spatial_spaces where id=rid and category='Renamed category' and type='Renamed type'),'Rename did not propagate';
 begin delete from public.spatial_space_categories where id=cid; raise exception 'Used category deleted'; exception when foreign_key_violation then null; end;
 begin delete from public.spatial_space_types where id=tid; raise exception 'Used type deleted'; exception when foreign_key_violation then null; end;
 begin update public.spatial_space_types set category_id=(select id from public.spatial_space_categories where building_id=bid and name='Lab') where id=tid; raise exception 'Parent moved'; exception when check_violation then null; end;
 begin insert into public.spatial_space_categories(building_id,name) values(bid,'RENAMED CATEGORY'); raise exception 'Duplicate accepted'; exception when unique_violation then null; end;
 update public.spatial_space_categories set is_active=false where id=cid;
 update public.spatial_spaces set description='Existing selection remains valid' where id=rid;
 begin insert into public.spatial_spaces(building_id,office_number,type,category,status) values(bid,'MASTER-2','Renamed type','Renamed category','Available'); raise exception 'Inactive selection accepted'; exception when check_violation then null; end;
 update public.spatial_space_categories set name='Retired category' where id=cid;
 assert exists(select 1 from public.spatial_spaces where id=rid and category='Retired category'),'Retired rename failed';
 insert into public.spatial_amenities(building_id,name) values(bid,'Custom amenity');
 update public.spatial_spaces set amenities=array['Custom amenity'] where id=rid;
 update public.spatial_amenities set name='Renamed amenity' where building_id=bid and name='Custom amenity';
 assert exists(select 1 from public.spatial_spaces where id=rid and amenities=array['Renamed amenity']),'Amenity rename failed';
 begin delete from public.spatial_amenities where building_id=bid and name='Renamed amenity'; raise exception 'Used amenity deleted'; exception when foreign_key_violation then null; end;
 assert not exists(select 1 from public.spatial_space_categories where building_id=other_bid),'Cross-account read';
 begin insert into public.spatial_space_categories(building_id,name) values(other_bid,'Forbidden'); raise exception 'Cross-account write'; exception when insufficient_privilege then null; end;
 begin perform public.spatial_master_data_schema(other_bid); raise exception 'Cross-account schema RPC'; exception when insufficient_privilege then null; end;
 begin perform public.spatial_seed_master_data(other_bid); raise exception 'Cross-account seed RPC'; exception when insufficient_privilege then null; end;
 delete from public.spatial_spaces where id=rid;
 delete from public.spatial_space_types where id=tid;
 delete from public.spatial_space_categories where id=cid;
 delete from public.spatial_amenities where building_id=bid and name='Renamed amenity';
 perform public.spatial_seed_master_data(bid); perform public.spatial_seed_master_data(bid);
 assert (select count(*)=4 from public.spatial_space_categories where building_id=bid),'Seed not idempotent';
 delete from public.spatial_buildings where id=bid;
 assert not exists(select 1 from public.spatial_space_categories where building_id=bid),'Cascade cleanup failed';
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.spatial_master_data_schema('b5100000-0000-4000-8000-000000000002'); raise exception 'Anonymous schema RPC'; exception when insufficient_privilege then null; end;
 begin perform * from public.spatial_space_categories; raise exception 'Anonymous catalog read'; exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
