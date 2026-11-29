begin;
insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data) values
 ('aa230000-0000-4000-8000-000000000001','analytics-owner@test.invalid','authenticated','authenticated','{}','{}'),
 ('aa230000-0000-4000-8000-000000000002','analytics-other-owner@test.invalid','authenticated','authenticated','{}','{}'),
 ('aa230000-0000-4000-8000-000000000003','analytics-client@test.invalid','authenticated','authenticated','{"connectlabs_analytics_created_by":"aa230000-0000-4000-8000-000000000001"}','{}'),
 ('aa230000-0000-4000-8000-000000000004','analytics-ungranted@test.invalid','authenticated','authenticated','{}','{}'),
 ('aa230000-0000-4000-8000-000000000005','analytics-pending@test.invalid','authenticated','authenticated','{"connectlabs_analytics_created_by":"aa230000-0000-4000-8000-000000000001"}','{}'),
 ('aa230000-0000-4000-8000-000000000006','analytics-spoof@test.invalid','authenticated','authenticated','{}','{"connectlabs_analytics_created_by":"aa230000-0000-4000-8000-000000000001"}');
insert into public.spatial_buildings(id,owner_id,name) values
 ('ba230000-0000-4000-8000-000000000001','aa230000-0000-4000-8000-000000000001','Granted client building'),
 ('ba230000-0000-4000-8000-000000000002','aa230000-0000-4000-8000-000000000001','Ungrantable until selected'),
 ('ba230000-0000-4000-8000-000000000003','aa230000-0000-4000-8000-000000000002','Other owner private building');
insert into public.spatial_floors(id,building_id,name,floor_number) values
 ('fa230000-0000-4000-8000-000000000001','ba230000-0000-4000-8000-000000000001','Level 1',1);
insert into public.spatial_scans(id,building_id,name,model_id,original_url) values
 ('ca230000-0000-4000-8000-000000000001','ba230000-0000-4000-8000-000000000001','Granted scan','abcdefghijk','https://my.matterport.com/show/?m=abcdefghijk');
insert into public.spatial_scan_floors(building_id,scan_id,floor_id) values
 ('ba230000-0000-4000-8000-000000000001','ca230000-0000-4000-8000-000000000001','fa230000-0000-4000-8000-000000000001');
insert into public.spatial_spaces(id,building_id,name,office_number,type,status,occupancy_source) values
 ('da230000-0000-4000-8000-000000000001','ba230000-0000-4000-8000-000000000001','Private room label','TEST-1','Other','Available','assignment'),
 ('da230000-0000-4000-8000-000000000002','ba230000-0000-4000-8000-000000000001','','TEST-2','Other','Available','assignment'),
 ('da230000-0000-4000-8000-000000000003','ba230000-0000-4000-8000-000000000001','','TEST-3','Other','Available','assignment'),
 ('da230000-0000-4000-8000-000000000004','ba230000-0000-4000-8000-000000000001','','TEST-4','Other','Common','assignment'),
 ('da230000-0000-4000-8000-000000000005','ba230000-0000-4000-8000-000000000001','','TEST-5','Other','Reserved','inventory'),
 ('da230000-0000-4000-8000-000000000006','ba230000-0000-4000-8000-000000000001','','TEST-6','Other','Available','assignment'),
 ('da230000-0000-4000-8000-000000000007','ba230000-0000-4000-8000-000000000002','','TEST-7','Other','Occupied','assignment');
update public.spatial_spaces set archived_at=now() where id='da230000-0000-4000-8000-000000000006';
insert into public.spatial_companies(id,building_id,name,contact_email,contact_phone) values
 ('ea230000-0000-4000-8000-000000000001','ba230000-0000-4000-8000-000000000001','Private tenant','secret-contact@test.invalid','555-PRIVATE');
insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on,ends_on) values
 ('ba230000-0000-4000-8000-000000000001','da230000-0000-4000-8000-000000000002','ea230000-0000-4000-8000-000000000001',(now() at time zone 'UTC')::date-1,null),
 ('ba230000-0000-4000-8000-000000000001','da230000-0000-4000-8000-000000000003','ea230000-0000-4000-8000-000000000001',(now() at time zone 'UTC')::date+7,null),
 ('ba230000-0000-4000-8000-000000000001','da230000-0000-4000-8000-000000000005','ea230000-0000-4000-8000-000000000001',(now() at time zone 'UTC')::date-1,null);
insert into public.spatial_equipment(building_id,scan_id,model_id,matterport_tag_id,name) values
 ('ba230000-0000-4000-8000-000000000001','ca230000-0000-4000-8000-000000000001','abcdefghijk','secret-tag','Private equipment label');
insert into public.spatial_desks(building_id,space_id,desk_number,status,availability_verified) values
 ('ba230000-0000-4000-8000-000000000001','da230000-0000-4000-8000-000000000001',1,'Available',true);
insert into public.spatial_enquiries(id,building_id,source,first_name,last_name,company,email,interest,referral,message,status,request_hash) values
 ('ab230000-0000-4000-8000-000000000001','ba230000-0000-4000-8000-000000000001','general','Private','Contact','Hidden organisation','private-enquiry@test.invalid','General Information','Other','Private enquiry message','new',repeat('a',64)),
 ('ab230000-0000-4000-8000-000000000002','ba230000-0000-4000-8000-000000000001','general','Private','Contact','Hidden organisation','private-enquiry2@test.invalid','General Information','Other','Private enquiry message','contacted',repeat('b',64));

set local role authenticated;
select set_config('request.jwt.claim.sub','aa230000-0000-4000-8000-000000000001',true);
do $$ declare payload jsonb; begin
 assert not (public.spatial_workspace_access()->>'analytics_only')::boolean,'Owner classified as client';
 assert (select count(*) from public.spatial_buildings)=2,'Owner raw access changed';
 payload := public.spatial_client_analytics();
 assert jsonb_array_length(payload->'buildings')=2,'Owner analytics must stay in own workspace';
 begin
  perform public.spatial_grant_analytics('aa230000-0000-4000-8000-000000000003',array['ba230000-0000-4000-8000-000000000003']::uuid[]);
  raise exception 'Cross-owner grant accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.spatial_grant_analytics('aa230000-0000-4000-8000-000000000004',array['ba230000-0000-4000-8000-000000000001']::uuid[]);
  raise exception 'Unmarked existing account demoted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.spatial_grant_analytics('aa230000-0000-4000-8000-000000000006',array['ba230000-0000-4000-8000-000000000001']::uuid[]);
  raise exception 'User metadata spoof accepted';
 exception when insufficient_privilege then null; end;
 perform public.spatial_grant_analytics('aa230000-0000-4000-8000-000000000003',array['ba230000-0000-4000-8000-000000000001','ba230000-0000-4000-8000-000000000001']::uuid[]);
end $$;

select set_config('request.jwt.claim.sub','aa230000-0000-4000-8000-000000000003',true);
do $$ declare payload jsonb; building jsonb; rows_changed integer; relation record; begin
 assert (public.spatial_workspace_access()->>'analytics_only')::boolean,'Client not classified';
 payload := public.spatial_client_analytics();
 assert jsonb_array_length(payload->'buildings')=1,'Client received ungranted building';
 building := payload->'buildings'->0;
 assert building->>'id'='ba230000-0000-4000-8000-000000000001';
 assert building->>'spaces'='5' and building->>'occupied'='1' and building->>'available'='1'
  and building->>'reserved'='2' and building->>'common'='1' and building->>'unknown'='0','Status aggregation drifted';
 assert building->>'floors'='1' and building->>'scans'='1' and building->>'equipment'='1' and building->>'desks'='1';
 assert building->'enquiries'=jsonb_build_object('total',2,'new',1,'contacted',1,'closed',0),'Enquiry counts incorrect';
 assert (payload->'modules'->>'enquiries')::boolean and (payload->'modules'->>'desks')::boolean;
 assert not (payload::text like '%secret-contact%' or payload::text like '%private-enquiry%' or payload::text like '%Private tenant%' or payload::text like '%Private room label%' or payload::text like '%Private equipment label%' or payload::text like '%Private enquiry message%'),'Private fields leaked in aggregate';
 assert (select count(*) from public.spatial_buildings)=0,'Client read raw building rows';
 assert (select count(*) from public.spatial_spaces)=0,'Client read raw space rows';
 assert (select count(*) from public.spatial_companies)=0,'Client read private company contacts';
 assert (select count(*) from public.spatial_occupancies)=0,'Client read occupancy history';
 assert (select count(*) from public.spatial_enquiries)=0,'Client read enquiry contacts';
 assert (select count(*) from public.spatial_equipment)=0,'Client read equipment rows';
 assert (select count(*) from storage.objects where bucket_id='spatial-images')=0,'Client read private storage';
 update public.spatial_spaces set capacity=999; get diagnostics rows_changed=row_count;
 assert rows_changed=0,'Client updated space';
 delete from public.spatial_buildings; get diagnostics rows_changed=row_count;
 assert rows_changed=0,'Client deleted building';
 begin
  insert into public.spatial_buildings(owner_id,name) values(auth.uid(),'Client cannot become owner');
  raise exception 'Client created own owner workspace';
 exception when insufficient_privilege then null; end;
 begin
  perform public.spatial_save_scan(null,'ba230000-0000-4000-8000-000000000001','Forbidden','123456789ab','https://my.matterport.com/show/?m=123456789ab','',array[]::uuid[]);
  raise exception 'Client used scan mutation RPC';
 exception when raise_exception then
  if sqlerrm='Client used scan mutation RPC' then raise; end if;
 end;
 begin
  perform public.spatial_manage_space('da230000-0000-4000-8000-000000000001','archive');
  raise exception 'Client used archive mutation RPC';
 exception when insufficient_privilege then null; end;
 begin
  perform public.spatial_grant_analytics('aa230000-0000-4000-8000-000000000005',array['ba230000-0000-4000-8000-000000000001']::uuid[]);
  raise exception 'Client granted another client';
 exception when insufficient_privilege then null; end;
 begin
  perform count(*) from spatial_private.analytics_grants;
  raise exception 'Client read private grants';
 exception when insufficient_privilege then null; end;
 for relation in select c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and c.relrowsecurity and c.relname like 'spatial\_%' escape '\'
 loop
  assert exists(select 1 from pg_catalog.pg_policy p join pg_catalog.pg_class c on c.oid=p.polrelid join pg_catalog.pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relname=relation.relname and p.polname='analytics_only_no_raw_access' and not p.polpermissive),'Missing restrictive policy';
 end loop;
end $$;

select set_config('request.jwt.claim.sub','aa230000-0000-4000-8000-000000000005',true);
do $$ begin
 assert (public.spatial_workspace_access()->>'analytics_only')::boolean,'Pending provisioning account became Superadmin';
 assert public.spatial_client_analytics()->'buildings'='[]'::jsonb,'Pending account received analytics';
 begin
  insert into public.spatial_buildings(owner_id,name) values(auth.uid(),'Pending account owner');
  raise exception 'Pending account created owner workspace';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','aa230000-0000-4000-8000-000000000004',true);
do $$ begin
 assert public.spatial_client_analytics()->'buildings'='[]'::jsonb,'Unrelated account received client data';
end $$;
select set_config('request.jwt.claim.sub','aa230000-0000-4000-8000-000000000002',true);
do $$ begin
 begin
  perform public.spatial_revoke_analytics('aa230000-0000-4000-8000-000000000003');
  raise exception 'Other owner revoked client';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','aa230000-0000-4000-8000-000000000001',true);
select public.spatial_revoke_analytics('aa230000-0000-4000-8000-000000000003');
select set_config('request.jwt.claim.sub','aa230000-0000-4000-8000-000000000003',true);
do $$ begin
 assert (public.spatial_workspace_access()->>'analytics_only')::boolean,'Revoked account became owner';
 assert public.spatial_client_analytics()->'buildings'='[]'::jsonb,'Revocation did not immediately remove analytics';
 begin
  insert into public.spatial_buildings(owner_id,name) values(auth.uid(),'Revoked account owner');
  raise exception 'Revoked account created own workspace';
 exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Module availability is explicit on older deployments, never a fabricated
-- claim that an absent module has collected zero enquiries or desk records.
alter table public.spatial_desks rename to analytics_test_desks;
alter table public.spatial_enquiries rename to analytics_test_enquiries;
alter table public.spatial_spaces rename column occupancy_source to analytics_test_occupancy_source;
set local role authenticated;
select set_config('request.jwt.claim.sub','aa230000-0000-4000-8000-000000000001',true);
do $$ declare payload jsonb; begin
 payload := public.spatial_client_analytics();
 assert not (payload->'modules'->>'desks')::boolean and not (payload->'modules'->>'enquiries')::boolean,'Absent modules not reported';
 assert jsonb_array_length(payload->'buildings')=2,'Older deployment analytics failed';
 assert payload->'buildings'->0->>'occupied'='2' and payload->'buildings'->0->>'reserved'='1','Pre-inventory dated occupancy failed';
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.spatial_workspace_access(); raise exception 'Anonymous access classifier'; exception when insufficient_privilege then null; end;
 begin perform public.spatial_client_analytics(); raise exception 'Anonymous analytics'; exception when insufficient_privilege then null; end;
 begin perform public.spatial_grant_analytics('aa230000-0000-4000-8000-000000000003',array['ba230000-0000-4000-8000-000000000001']::uuid[]); raise exception 'Anonymous grant'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Analytics-only access, aggregates, private-field redaction, revocation and owner preservation passed' as result;
rollback;
