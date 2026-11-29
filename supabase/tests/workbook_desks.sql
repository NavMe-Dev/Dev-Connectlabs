begin;
insert into auth.users(id,email) values('a8200000-0000-4000-8000-000000000001','desks@test.invalid'),('a8200000-0000-4000-8000-000000000002','outsider@test.invalid');
insert into public.spatial_buildings(id,owner_id,name,public_published) values('b8200000-0000-4000-8000-000000000001','a8200000-0000-4000-8000-000000000001','Shared fixture',true);
insert into public.spatial_floors(id,building_id,name,floor_number,public_published) values('f8200000-0000-4000-8000-000000000001','b8200000-0000-4000-8000-000000000001','L7',7,true);
insert into public.spatial_companies(id,building_id,name,public_display_name,public_published,public_branding,public_logo_url,website,contact_email)
 values('c8200000-0000-4000-8000-000000000001','b8200000-0000-4000-8000-000000000001','PRIVATE LEGAL','Public member',true,true,'https://example.test/logo.png','https://example.test/','PRIVATE EMAIL');
insert into public.spatial_spaces(id,building_id,floor_id,office_number,name,type,status,occupancy_source,inventory_company_id,public_published,public_company,public_occupancy,area_sf,workbook_metadata)
 values('d8200000-0000-4000-8000-000000000001','b8200000-0000-4000-8000-000000000001','f8200000-0000-4000-8000-000000000001','SHARED','Shared','Other','Common','inventory','c8200000-0000-4000-8000-000000000001',true,true,true,622,'{"source_file":"fixture"}');
insert into public.spatial_desks(id,building_id,space_id,desk_number,company_id,member_label,status,availability_verified,public_published,source_metadata)
 values('e8200000-0000-4000-8000-000000000001','b8200000-0000-4000-8000-000000000001','d8200000-0000-4000-8000-000000000001',1,'c8200000-0000-4000-8000-000000000001','Public member','Occupied',true,true,'{"private":"PRIVATE SOURCE"}');
insert into public.spatial_desks(building_id,space_id,desk_number,public_published) values('b8200000-0000-4000-8000-000000000001','d8200000-0000-4000-8000-000000000001',2,true);
set local role anon;
do $$ declare p jsonb=public.spatial_public_experience(); begin
 assert jsonb_array_length(p->'desks')=2,'Public desks missing';
 assert p->'spaces'->0->>'published_status'='Common','Common state lost';
 assert p->'spaces'->0->>'area_sf'='622','Workbook square feet lost';
 assert p->'spaces'->0->>'published_company_logo'='https://example.test/logo.png','Approved logo missing';
 assert p->'desks'->0->>'status'='Occupied','Desk assignment lost';
 assert p->'desks'->1->>'status' is null,'Unconfirmed desk advertised as available';
 assert p::text not like '%PRIVATE%','Private company or source fields leaked';
 begin perform * from public.spatial_desks; raise exception 'Anonymous raw desk access';exception when insufficient_privilege then null;end;
end $$;
reset role;
update public.spatial_companies set public_branding=false where id='c8200000-0000-4000-8000-000000000001';
do $$ begin assert public.spatial_public_experience()->'desks'->0->>'company_logo' is null,'Logo sharing disabled but still exposed';end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub','a8200000-0000-4000-8000-000000000002',true);
do $$ begin assert not exists(select 1 from public.spatial_desks),'Cross-account desk read';
 update public.spatial_desks set desk_number=99;assert not found,'Cross-account desk write';end $$;
reset role;
-- Valid desk context is persisted by the same service-only submission transaction.
do $$ declare r jsonb; begin
 r=public.spatial_submit_enquiry('e8200000-0000-4000-8000-000000000099',jsonb_build_object('firstName','Desk','lastName','Visitor','company','','email','desk@test.invalid','phone','','interest','Leasing Information','referral','Internet Search','message','Please confirm this desk.'),jsonb_build_object('buildingId','b8200000-0000-4000-8000-000000000001','spaceId','d8200000-0000-4000-8000-000000000001','deskId','e8200000-0000-4000-8000-000000000001','source','space'),repeat('a',64),repeat('b',64),repeat('c',64));
 assert exists(select 1 from public.spatial_enquiries where id='e8200000-0000-4000-8000-000000000099' and desk_number=1 and company=''),'Desk enquiry snapshot or optional company failed';
 begin
 perform public.spatial_submit_enquiry('e8200000-0000-4000-8000-000000000098','{}',jsonb_build_object('buildingId','b8200000-0000-4000-8000-000000000001','spaceId','d8200000-0000-4000-8000-000000000001','deskId','e8200000-0000-4000-8000-000000000098','source','space'),repeat('d',64),repeat('b',64),repeat('c',64));
 raise exception 'Missing desk accepted';exception when raise_exception then assert sqlerrm='enquiry_context_unavailable';end;
end $$;
update public.spatial_spaces set public_published=false where id='d8200000-0000-4000-8000-000000000001';
do $$ begin assert public.spatial_public_experience()->'desks'='[]','Unpublished parent exposed desks';end $$;
rollback;
