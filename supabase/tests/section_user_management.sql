begin;
insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data) values
 ('aa240000-0000-4000-8000-000000000001','sections-owner@test.invalid','authenticated','authenticated','{}','{}'),
 ('aa240000-0000-4000-8000-000000000002','sections-other-owner@test.invalid','authenticated','authenticated','{}','{}'),
 ('aa240000-0000-4000-8000-000000000003','sections-client@test.invalid','authenticated','authenticated','{"connectlabs_managed_created_by":"aa240000-0000-4000-8000-000000000001"}','{}'),
 ('aa240000-0000-4000-8000-000000000004','sections-viewer@test.invalid','authenticated','authenticated','{"connectlabs_managed_created_by":"aa240000-0000-4000-8000-000000000001"}','{}'),
 ('aa240000-0000-4000-8000-000000000005','sections-pending@test.invalid','authenticated','authenticated','{"connectlabs_managed_created_by":"aa240000-0000-4000-8000-000000000001"}','{}'),
 ('aa240000-0000-4000-8000-000000000006','sections-spoof@test.invalid','authenticated','authenticated','{}','{"connectlabs_managed_created_by":"aa240000-0000-4000-8000-000000000001"}');
insert into public.spatial_buildings(id,owner_id,name) values
 ('ba240000-0000-4000-8000-000000000001','aa240000-0000-4000-8000-000000000001','Section granted property'),
 ('ba240000-0000-4000-8000-000000000002','aa240000-0000-4000-8000-000000000001','Section unshared property'),
 ('ba240000-0000-4000-8000-000000000003','aa240000-0000-4000-8000-000000000002','Other owner property');
insert into public.spatial_scans(id,building_id,name,model_id,original_url) values
 ('ca240000-0000-4000-8000-000000000001','ba240000-0000-4000-8000-000000000001','Section scan','abcdefghijk','https://my.matterport.com/show/?m=abcdefghijk');
insert into public.spatial_spaces(id,building_id,name,office_number,type,status,description,monthly_rent) values
 ('da240000-0000-4000-8000-000000000001','ba240000-0000-4000-8000-000000000001','Granted room','SECTION-1','Other','Available','Only spaces may read this description',9999),
 ('da240000-0000-4000-8000-000000000002','ba240000-0000-4000-8000-000000000002','Unshared room','SECTION-2','Other','Available','Unshared private room',8888);
insert into public.spatial_companies(id,building_id,name,contact_email,contact_phone) values
 ('ea240000-0000-4000-8000-000000000001','ba240000-0000-4000-8000-000000000001','Section company','sections-private@test.invalid','555-PRIVATE');
insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on) values
 ('ba240000-0000-4000-8000-000000000001','da240000-0000-4000-8000-000000000001','ea240000-0000-4000-8000-000000000001',(now() at time zone 'UTC')::date-1);
insert into public.spatial_equipment(id,building_id,scan_id,model_id,matterport_tag_id,name,private_notes) values
 ('ab240000-0000-4000-8000-000000000001','ba240000-0000-4000-8000-000000000001','ca240000-0000-4000-8000-000000000001','abcdefghijk','section-equipment','Section equipment','Private source notes');
insert into public.spatial_enquiries(id,building_id,source,first_name,last_name,company,email,interest,referral,message,status,request_hash) values
 ('ac240000-0000-4000-8000-000000000001','ba240000-0000-4000-8000-000000000001','general','Client','Contact','Private organisation','sections-enquiry@test.invalid','General Information','Other','Permission scoped enquiry','new',repeat('a',64));
do $$ begin
 if to_regclass('spatial_private.space_visit_events') is not null then
  execute 'insert into spatial_private.space_visit_events(building_id,space_id,event,session_key,country,language_code) values($1,$2,''inspection'',decode(repeat(''ab'',32),''hex''),''IN'',''fr'')'
   using 'ba240000-0000-4000-8000-000000000001'::uuid,'da240000-0000-4000-8000-000000000001'::uuid;
 end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','aa240000-0000-4000-8000-000000000001',true);
do $$ declare payload jsonb; begin
 payload:=public.spatial_workspace_access();
 assert not (payload->>'analytics_only')::boolean and not (payload->>'managed_user')::boolean,'Owner was restricted';
 assert payload->'sections'->>'spaces'='manage';
 assert (select count(*) from public.spatial_buildings)=2,'Owner raw records changed';
 begin
  perform public.spatial_save_user_access('aa240000-0000-4000-8000-000000000003',array['ba240000-0000-4000-8000-000000000003']::uuid[],'{"spaces":"view"}');
  raise exception 'Cross-owner properties were granted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.spatial_save_user_access('aa240000-0000-4000-8000-000000000006',array['ba240000-0000-4000-8000-000000000001']::uuid[],'{"spaces":"view"}');
  raise exception 'User metadata spoof accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform public.spatial_save_user_access('aa240000-0000-4000-8000-000000000001',array['ba240000-0000-4000-8000-000000000001']::uuid[],'{"spaces":"manage"}');
  raise exception 'Owner demoted self';
 exception when invalid_parameter_value then null; end;
 begin
  perform public.spatial_save_user_access('aa240000-0000-4000-8000-000000000003',array['ba240000-0000-4000-8000-000000000001']::uuid[],'{"users":"manage"}');
  raise exception 'Unknown section accepted';
 exception when invalid_parameter_value then null; end;
 begin
  perform public.spatial_save_user_access('aa240000-0000-4000-8000-000000000003',array['ba240000-0000-4000-8000-000000000001']::uuid[],'{"analytics":"manage"}');
  raise exception 'Analytics editing accepted';
 exception when invalid_parameter_value then null; end;
 perform public.spatial_save_user_access('aa240000-0000-4000-8000-000000000003',array['ba240000-0000-4000-8000-000000000001']::uuid[],
  '{"analytics":"none","spaces":"manage","companies":"view","equipment":"view","enquiries":"manage"}');
 perform public.spatial_save_user_access('aa240000-0000-4000-8000-000000000004',array['ba240000-0000-4000-8000-000000000001']::uuid[],
  '{"analytics":"view","spaces":"view"}');
 payload:=public.spatial_list_managed_users();
 assert jsonb_array_length(payload)=2 and payload::text like '%sections-client@test.invalid%','Owner client directory incorrect';
 assert not payload::text like '%sections-other-owner%','Owner directory exposed unrelated identity';
end $$;

select set_config('request.jwt.claim.sub','aa240000-0000-4000-8000-000000000003',true);
do $$ declare payload jsonb; record jsonb; changed integer; begin
 payload:=public.spatial_workspace_access();
 assert (payload->>'managed_user')::boolean and not (payload->>'analytics_only')::boolean;
 assert payload->'sections'->>'spaces'='manage' and payload->'sections'->>'analytics'='none';
 assert public.spatial_client_analytics()->'buildings'='[]'::jsonb,'No-analytics user received aggregate data';
 assert (select count(*) from public.spatial_spaces)=0 and (select count(*) from public.spatial_companies)=0,'Client read canonical rows';
 update public.spatial_spaces set capacity=999; get diagnostics changed=row_count;
 assert changed=0,'Client directly edited raw room';
 begin insert into public.spatial_buildings(owner_id,name) values(auth.uid(),'Escalated workspace'); raise exception 'Client created workspace'; exception when insufficient_privilege then null; end;
 payload:=public.spatial_user_section('spaces');
 assert payload->>'access'='manage' and jsonb_array_length(payload->'records')=1 and jsonb_array_length(payload->'buildings')=1;
 assert payload->'records'->0->>'id'='da240000-0000-4000-8000-000000000001';
 assert not (payload::text like '%9999%' or payload::text like '%sections-private%' or payload::text like '%Unshared%'),'Space projection leaked another section or property';
 record:=public.spatial_save_section_record('spaces','ba240000-0000-4000-8000-000000000001','da240000-0000-4000-8000-000000000001','{"name":"Managed room edit","capacity":4}');
 assert record->>'name'='Managed room edit' and record->>'capacity'='4','Allowed space edit failed';
 record:=public.spatial_save_section_record('spaces','ba240000-0000-4000-8000-000000000001','da240000-0000-4000-8000-000000000001','{"name":""}');
 assert record->>'name'='' and record->>'office_number'='SECTION-1' and record->>'capacity'='4','Number-only room edit lost its identity';
 assert not record?'monthly_rent','Number-only room edit exposed private rent';
 begin
  perform public.spatial_save_section_record('spaces','ba240000-0000-4000-8000-000000000002','da240000-0000-4000-8000-000000000002','{"name":"Cross property edit"}');
  raise exception 'Client edited unshared property'; exception when insufficient_privilege then null; end;
 begin
  perform public.spatial_save_section_record('spaces','ba240000-0000-4000-8000-000000000001','da240000-0000-4000-8000-000000000002','{"name":"ID mismatch"}');
  raise exception 'Client edited mismatched record'; exception when insufficient_privilege then null; end;
 begin
  perform public.spatial_save_section_record('spaces','ba240000-0000-4000-8000-000000000001','da240000-0000-4000-8000-000000000001','{"building_id":"ba240000-0000-4000-8000-000000000002"}');
  raise exception 'Client reassigned ownership'; exception when invalid_parameter_value then null; end;
 begin
  perform public.spatial_save_section_record('spaces','ba240000-0000-4000-8000-000000000001','da240000-0000-4000-8000-000000000001','{"status":"Occupied"}');
  raise exception 'Client bypassed occupancy lifecycle'; exception when invalid_parameter_value then null; end;
 begin
  perform public.spatial_save_section_record('spaces','ba240000-0000-4000-8000-000000000001','da240000-0000-4000-8000-000000000001','{"capacity":-1}');
  raise exception 'Negative capacity accepted'; exception when invalid_parameter_value then null; end;
 payload:=public.spatial_user_section('companies');
 assert payload->>'access'='view' and payload::text like '%sections-private@test.invalid%','Explicit company view missing';
 begin
  perform public.spatial_save_section_record('companies','ba240000-0000-4000-8000-000000000001','ea240000-0000-4000-8000-000000000001','{"name":"Forbidden company edit"}');
  raise exception 'View user edited company'; exception when insufficient_privilege then null; end;
 record:=public.spatial_save_section_record('enquiries','ba240000-0000-4000-8000-000000000001','ac240000-0000-4000-8000-000000000001','{"status":"contacted"}');
 assert record->>'status'='contacted','Enquiry status edit failed';
 begin
  perform public.spatial_save_section_record('enquiries','ba240000-0000-4000-8000-000000000001','ac240000-0000-4000-8000-000000000001','{"email":"tampered@test.invalid"}');
  raise exception 'Client changed original enquiry'; exception when invalid_parameter_value then null; end;
 begin perform public.spatial_user_section('analytics'); raise exception 'Forbidden analytics accessed'; exception when insufficient_privilege then null; end;
 if to_regprocedure('public.spatial_space_visit_analytics(uuid,integer)') is not null then
  begin
   execute 'select public.spatial_space_visit_analytics($1,30)' using 'ba240000-0000-4000-8000-000000000001'::uuid;
   raise exception 'Visitor analytics bypassed section grant'; exception when insufficient_privilege then null; end;
 end if;
 begin perform public.spatial_list_managed_users(); raise exception 'Client listed users'; exception when insufficient_privilege then null; end;
 begin perform public.spatial_revoke_user_access('aa240000-0000-4000-8000-000000000004'); raise exception 'Client revoked another user'; exception when insufficient_privilege then null; end;
 begin perform public.spatial_save_user_access(auth.uid(),array['ba240000-0000-4000-8000-000000000001']::uuid[],'{"analytics":"view"}'); raise exception 'Client escalated own permissions'; exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','aa240000-0000-4000-8000-000000000004',true);
do $$ declare payload jsonb; begin
 payload:=public.spatial_user_section('analytics');
 assert payload->>'access'='view' and jsonb_array_length(payload->'records')=1;
 assert payload->'records'->0->>'status'='Occupied','Analytics metadata used stale saved occupancy';
 assert not (payload::text like '%description%' or payload::text like '%sections-private%' or payload::text like '%monthly_rent%'),'Analytics metadata leaked private fields';
 assert jsonb_array_length(public.spatial_client_analytics()->'buildings')=1,'Explicit Analytics grant missing';
 if to_regprocedure('public.spatial_space_visit_analytics(uuid,integer)') is not null then
  execute 'select public.spatial_space_visit_analytics($1,30)' into payload using 'ba240000-0000-4000-8000-000000000001'::uuid;
  assert payload->>'days'='30' and payload->'spaces'->0->>'inspections'='1','Granted visitor analytics missing';
  assert payload->'spaces'->0->'inspection_breakdown'->0->>'country'='IN' and payload->'spaces'->0->'inspection_breakdown'->0->>'language'='fr','Visitor country/language data was lost';
  begin
   execute 'select public.spatial_space_visit_analytics($1,30)' using 'ba240000-0000-4000-8000-000000000002'::uuid;
   raise exception 'Visitor analytics leaked unshared property'; exception when insufficient_privilege then null; end;
 end if;
 begin perform public.spatial_user_section('companies'); raise exception 'Viewer read ungranted companies'; exception when insufficient_privilege then null; end;
 begin perform public.spatial_user_section('enquiries'); raise exception 'Viewer read ungranted enquiry contacts'; exception when insufficient_privilege then null; end;
 begin perform public.spatial_save_section_record('spaces','ba240000-0000-4000-8000-000000000001','da240000-0000-4000-8000-000000000001','{"name":"View edit"}'); raise exception 'View-only user edited space'; exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','aa240000-0000-4000-8000-000000000001',true);
select public.spatial_save_user_access('aa240000-0000-4000-8000-000000000003',array['ba240000-0000-4000-8000-000000000001']::uuid[],
 '{"analytics":"view","spaces":"view","companies":"manage","equipment":"manage","enquiries":"none"}');
select set_config('request.jwt.claim.sub','aa240000-0000-4000-8000-000000000003',true);
do $$ declare record jsonb; begin
 assert public.spatial_workspace_access()->'sections'->>'spaces'='view','Updated grant was stale';
 begin perform public.spatial_save_section_record('spaces','ba240000-0000-4000-8000-000000000001','da240000-0000-4000-8000-000000000001','{"name":"Old manage grant"}'); raise exception 'Removed edit permission remained active'; exception when insufficient_privilege then null; end;
 record:=public.spatial_save_section_record('companies','ba240000-0000-4000-8000-000000000001','ea240000-0000-4000-8000-000000000001','{"contact_name":"Approved contact","status":"Active"}');
 assert record->>'contact_name'='Approved contact' and record->>'status'='Active';
 begin perform public.spatial_save_section_record('companies','ba240000-0000-4000-8000-000000000001','ea240000-0000-4000-8000-000000000001','{"name":""}'); raise exception 'Empty company name accepted'; exception when invalid_parameter_value then null; end;
 record:=public.spatial_save_section_record('equipment','ba240000-0000-4000-8000-000000000001','ab240000-0000-4000-8000-000000000001','{"name":"Reviewed equipment","keywords":["centrifuge"],"visible":false}');
 assert record->>'name'='Reviewed equipment' and record->'keywords'='["centrifuge"]'::jsonb and record->>'visible'='false';
 begin perform public.spatial_save_section_record('equipment','ba240000-0000-4000-8000-000000000001','ab240000-0000-4000-8000-000000000001','{"name":""}'); raise exception 'Empty equipment name accepted'; exception when invalid_parameter_value then null; end;
 assert not record::text like '%Private source notes%','Equipment source notes leaked';
 begin perform public.spatial_save_section_record('equipment','ba240000-0000-4000-8000-000000000001','ab240000-0000-4000-8000-000000000001','{"public_published":true}'); raise exception 'Delegate published equipment'; exception when invalid_parameter_value then null; end;
 begin perform public.spatial_save_section_record('equipment','ba240000-0000-4000-8000-000000000001','ab240000-0000-4000-8000-000000000001','{"keywords":[42]}'); raise exception 'Invalid keywords accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.spatial_user_section('enquiries'); raise exception 'Removed enquiry permission remained active'; exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','aa240000-0000-4000-8000-000000000002',true);
do $$ begin
 assert public.spatial_list_managed_users()='[]'::jsonb,'Other owner listed client identities';
 begin perform public.spatial_revoke_user_access('aa240000-0000-4000-8000-000000000003'); raise exception 'Other owner revoked client'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','aa240000-0000-4000-8000-000000000001',true);
select public.spatial_revoke_user_access('aa240000-0000-4000-8000-000000000003');
select set_config('request.jwt.claim.sub','aa240000-0000-4000-8000-000000000003',true);
do $$ declare payload jsonb; begin
 payload:=public.spatial_workspace_access();
 assert (payload->>'managed_user')::boolean and payload->'sections'->>'analytics'='none' and payload->'sections'->>'spaces'='none','Revoked client became unrestricted';
 assert public.spatial_client_analytics()->'buildings'='[]'::jsonb,'Revoked client retained aggregate grants';
 if to_regprocedure('public.spatial_space_visit_analytics(uuid,integer)') is not null then
  begin
   execute 'select public.spatial_space_visit_analytics($1,30)' using 'ba240000-0000-4000-8000-000000000001'::uuid;
   raise exception 'Revoked visitor analytics remained accessible'; exception when insufficient_privilege then null; end;
 end if;
 begin perform public.spatial_user_section('spaces'); raise exception 'Revoked section still readable'; exception when insufficient_privilege then null; end;
 begin insert into public.spatial_buildings(owner_id,name) values(auth.uid(),'Revoked owner'); raise exception 'Revoked user became owner'; exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','aa240000-0000-4000-8000-000000000005',true);
do $$ declare payload jsonb; begin
 payload:=public.spatial_workspace_access();
 assert (payload->>'managed_user')::boolean and payload->'sections'->>'spaces'='none','Pending client not restricted';
 assert (select count(*) from public.spatial_buildings)=0,'Pending client read private workspace';
 begin insert into public.spatial_buildings(owner_id,name) values(auth.uid(),'Pending owner'); raise exception 'Pending client became owner'; exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','aa240000-0000-4000-8000-000000000001',true);
do $$ begin
 assert (select name from public.spatial_spaces where id='da240000-0000-4000-8000-000000000001')='';
 assert (select office_number from public.spatial_spaces where id='da240000-0000-4000-8000-000000000001')='SECTION-1','Number-only room number changed';
 assert (select monthly_rent from public.spatial_spaces where id='da240000-0000-4000-8000-000000000001')=9999,'Private financial value changed';
 assert (select name from public.spatial_spaces where id='da240000-0000-4000-8000-000000000002')='Unshared room','Unshared room changed';
 assert (select email from public.spatial_enquiries where id='ac240000-0000-4000-8000-000000000001')='sections-enquiry@test.invalid','Enquiry contact changed';
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.spatial_user_section('spaces'); raise exception 'Anonymous section read'; exception when insufficient_privilege then null; end;
 begin perform public.spatial_list_managed_users(); raise exception 'Anonymous user listing'; exception when insufficient_privilege then null; end;
 begin perform public.spatial_save_section_record('spaces','ba240000-0000-4000-8000-000000000001','da240000-0000-4000-8000-000000000001','{"name":"Anonymous edit"}'); raise exception 'Anonymous section edit'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Section-scoped user management, read/edit separation, safe projections, revocation and owner preservation passed' as result;
rollback;
