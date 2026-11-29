begin;
insert into auth.users(id,email,aud,role,raw_app_meta_data) values
 ('aa250000-0000-4000-8000-000000000001','insights-owner@test.invalid','authenticated','authenticated','{}'),
 ('aa250000-0000-4000-8000-000000000002','insights-other-owner@test.invalid','authenticated','authenticated','{}'),
 ('aa250000-0000-4000-8000-000000000003','insights-client@test.invalid','authenticated','authenticated','{"connectlabs_managed_created_by":"aa250000-0000-4000-8000-000000000001"}'),
 ('aa250000-0000-4000-8000-000000000004','insights-no-analytics@test.invalid','authenticated','authenticated','{"connectlabs_managed_created_by":"aa250000-0000-4000-8000-000000000001"}'),
 ('aa250000-0000-4000-8000-000000000005','insights-legacy@test.invalid','authenticated','authenticated','{"connectlabs_analytics_created_by":"aa250000-0000-4000-8000-000000000001"}'),
 ('aa250000-0000-4000-8000-000000000006','insights-outsider@test.invalid','authenticated','authenticated','{}');
insert into public.spatial_buildings(id,owner_id,name,public_published) values
 ('ba250000-0000-4000-8000-000000000001','aa250000-0000-4000-8000-000000000001','Management sample',true),
 ('ba250000-0000-4000-8000-000000000002','aa250000-0000-4000-8000-000000000001','Unshared sample',false),
 ('ba250000-0000-4000-8000-000000000003','aa250000-0000-4000-8000-000000000002','Other owner secret',true);
insert into public.spatial_floors(id,building_id,name,floor_number,public_published) values
 ('fa250000-0000-4000-8000-000000000001','ba250000-0000-4000-8000-000000000001','Published floor',1,true),
 ('fa250000-0000-4000-8000-000000000002','ba250000-0000-4000-8000-000000000001','Hidden floor',2,false);
insert into public.spatial_scans(id,building_id,name,model_id,original_url) values
 ('ca250000-0000-4000-8000-000000000001','ba250000-0000-4000-8000-000000000001','Management scan','abcdefghijk','https://my.matterport.com/show/?m=abcdefghijk');
insert into public.spatial_scan_floors(building_id,scan_id,floor_id) values
 ('ba250000-0000-4000-8000-000000000001','ca250000-0000-4000-8000-000000000001','fa250000-0000-4000-8000-000000000001');
insert into public.spatial_spaces(id,building_id,floor_id,office_number,name,category,type,status,occupancy_source,area_sf,area,public_published,description,monthly_rent) values
 ('da250000-0000-4000-8000-000000000001','ba250000-0000-4000-8000-000000000001','fa250000-0000-4000-8000-000000000001','INS-1','Inventory occupied','Lab','Other','Occupied','inventory',250,0,true,'Private room description',98765),
 ('da250000-0000-4000-8000-000000000002','ba250000-0000-4000-8000-000000000001','fa250000-0000-4000-8000-000000000001','INS-2','Active assignment','Office','Other','Available','assignment',null,10,true,'Private room description',98765),
 ('da250000-0000-4000-8000-000000000003','ba250000-0000-4000-8000-000000000001','fa250000-0000-4000-8000-000000000002','INS-3','Future assignment','Lab','Other','Available','assignment',0,0,true,'Private room description',98765),
 ('da250000-0000-4000-8000-000000000004','ba250000-0000-4000-8000-000000000001',null,'INS-4','Ended assignment','Office','Other','Occupied','assignment',null,0,true,'Private room description',98765),
 ('da250000-0000-4000-8000-000000000005','ba250000-0000-4000-8000-000000000001','fa250000-0000-4000-8000-000000000001','INS-5','Shared amenity','Common','Other','Common','inventory',100,0,false,'Private room description',98765),
 ('da250000-0000-4000-8000-000000000006','ba250000-0000-4000-8000-000000000001','fa250000-0000-4000-8000-000000000001','INS-6','Inventory overrides dates','Lab','Other','Available','inventory',0,0,false,'Private room description',98765),
 ('da250000-0000-4000-8000-000000000007','ba250000-0000-4000-8000-000000000001',null,'INS-7','Unconfirmed legacy','Lab','Other','Available','assignment',null,0,false,'Private room description',98765),
 ('da250000-0000-4000-8000-000000000008','ba250000-0000-4000-8000-000000000001',null,'INS-8','Archived inventory','Lab','Other','Available','inventory',null,0,false,'Private room description',98765),
 ('da250000-0000-4000-8000-000000000009','ba250000-0000-4000-8000-000000000003',null,'OTHER-SECRET','Other owner room','Lab','Other','Occupied','inventory',99999,0,true,'Other secret description',98765);
-- Model a preserved unsupported legacy state without weakening production guards.
alter table public.spatial_spaces disable trigger confirmed_status_on_change;
update public.spatial_spaces set status='Inactive' where id='da250000-0000-4000-8000-000000000007';
alter table public.spatial_spaces enable trigger confirmed_status_on_change;
update public.spatial_spaces set archived_at=now() where id='da250000-0000-4000-8000-000000000008';
insert into public.spatial_companies(id,building_id,name,contact_email) values
 ('ea250000-0000-4000-8000-000000000001','ba250000-0000-4000-8000-000000000001','Private tenant name','private-tenant@test.invalid');
insert into public.spatial_occupancies(building_id,space_id,company_id,starts_on,ends_on,ended_at) values
 ('ba250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000002','ea250000-0000-4000-8000-000000000001',(now() at time zone 'UTC')::date-2,null,null),
 ('ba250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000003','ea250000-0000-4000-8000-000000000001',(now() at time zone 'UTC')::date+2,null,null),
 ('ba250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000004','ea250000-0000-4000-8000-000000000001',(now() at time zone 'UTC')::date-9,(now() at time zone 'UTC')::date-1,now()),
 ('ba250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000006','ea250000-0000-4000-8000-000000000001',(now() at time zone 'UTC')::date-2,null,null);
insert into public.spatial_room_viewpoints(building_id,scan_id,space_id,model_id,sweep_id,position_x,position_y,position_z,rotation_x,rotation_y) values
 ('ba250000-0000-4000-8000-000000000001','ca250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000001','abcdefghijk','valid-sweep',1,2,3,0,0),
 ('ba250000-0000-4000-8000-000000000001','ca250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000003','abcdefghijk','unlinked-floor-sweep',1,2,3,0,0);
insert into public.spatial_desks(building_id,space_id,desk_number,status,availability_verified,member_label) values
 ('ba250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000001',1,'Occupied',true,'Private desk member'),
 ('ba250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000001',2,'Available',true,'Private desk member'),
 ('ba250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000001',3,'Reserved',true,'Private desk member'),
 ('ba250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000001',4,'Available',false,'Private desk member'),
 ('ba250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000001',5,'Common',true,'Private desk member'),
 ('ba250000-0000-4000-8000-000000000001','da250000-0000-4000-8000-000000000008',1,'Occupied',true,'Private archived desk');
insert into public.spatial_equipment(building_id,floor_id,scan_id,model_id,space_id,matterport_tag_id,name,review_status,public_published,private_notes) values
 ('ba250000-0000-4000-8000-000000000001','fa250000-0000-4000-8000-000000000001','ca250000-0000-4000-8000-000000000001','abcdefghijk','da250000-0000-4000-8000-000000000001','ins-1','Private equipment1','Approved',true,'Private source notes'),
 ('ba250000-0000-4000-8000-000000000001','fa250000-0000-4000-8000-000000000001','ca250000-0000-4000-8000-000000000001','abcdefghijk','da250000-0000-4000-8000-000000000006','ins-2','Private equipment2','Approved',true,'Private source notes'),
 ('ba250000-0000-4000-8000-000000000001','fa250000-0000-4000-8000-000000000001','ca250000-0000-4000-8000-000000000001','abcdefghijk',null,'ins-3','Private equipment3','Pending',false,'Private source notes');
insert into spatial_private.space_visit_events(building_id,space_id,event,session_key,country,language_code,recorded_at)
select building_id,space_id,event,sha256(convert_to(key,'UTF8')),country,language_code,recorded_at
from (values
 ('ba250000-0000-4000-8000-000000000001'::uuid,'da250000-0000-4000-8000-000000000001'::uuid,'inspection','event-history','IN','en',now()-interval '100 days'),
 ('ba250000-0000-4000-8000-000000000001'::uuid,'da250000-0000-4000-8000-000000000001'::uuid,'inspection','event-previous-start','IN','en',now()-interval '14 days'),
 ('ba250000-0000-4000-8000-000000000001'::uuid,'da250000-0000-4000-8000-000000000001'::uuid,'inspection','event-previous-end','IN','en',now()-interval '7 days 1 millisecond'),
 ('ba250000-0000-4000-8000-000000000001'::uuid,'da250000-0000-4000-8000-000000000001'::uuid,'inspection','event-current-start','IN','fr',now()-interval '7 days'),
 ('ba250000-0000-4000-8000-000000000001'::uuid,'da250000-0000-4000-8000-000000000001'::uuid,'arrival','event-arrival','US',null,now()-interval '1 day'),
 ('ba250000-0000-4000-8000-000000000001'::uuid,'da250000-0000-4000-8000-000000000001'::uuid,'inspection','event-now',null,null,now()),
 ('ba250000-0000-4000-8000-000000000001'::uuid,'da250000-0000-4000-8000-000000000001'::uuid,'inspection','event-future','US','en',now()+interval '1 hour'),
 ('ba250000-0000-4000-8000-000000000001'::uuid,'da250000-0000-4000-8000-000000000002'::uuid,'inspection','event-room2','IN','fr',now()-interval '1 day'),
 ('ba250000-0000-4000-8000-000000000001'::uuid,'da250000-0000-4000-8000-000000000008'::uuid,'inspection','event-archived','GB','en',now()-interval '1 day'),
 ('ba250000-0000-4000-8000-000000000003'::uuid,'da250000-0000-4000-8000-000000000009'::uuid,'inspection','event-other','US','en',now()-interval '1000 days')
) as fixture(building_id,space_id,event,key,country,language_code,recorded_at);
insert into public.spatial_enquiries(id,building_id,space_id,source,first_name,last_name,company,email,interest,referral,message,status,request_hash,submitted_at)
select gen_random_uuid(),'ba250000-0000-4000-8000-000000000001',space_id,'general','Private','Person','Private enquiry company','private-enquiry@test.invalid',interest,referral,'Private enquiry message',status,repeat('a',64),submitted_at
from (values
 (null::uuid,'General Information','Other','new',now()-interval '20 days'),
 ('da250000-0000-4000-8000-000000000001'::uuid,'Leasing Information','Broker','new',now()-interval '8 days'),
 ('da250000-0000-4000-8000-000000000001'::uuid,'Leasing Information','Broker','new',now()-interval '7 days'),
 ('da250000-0000-4000-8000-000000000001'::uuid,'Taking a Tour','Internet Search','contacted',now()-interval '2 days'),
 (null::uuid,'General Information','Other','closed',now()),
 (null::uuid,'General Information','Other','new',now()+interval '1 day')
) as fixture(space_id,interest,referral,status,submitted_at);

set local role authenticated;
select set_config('request.jwt.claim.sub','aa250000-0000-4000-8000-000000000001',true);
select public.spatial_save_user_access('aa250000-0000-4000-8000-000000000003',array['ba250000-0000-4000-8000-000000000001']::uuid[],'{"analytics":"view"}');
select public.spatial_save_user_access('aa250000-0000-4000-8000-000000000004',array['ba250000-0000-4000-8000-000000000001']::uuid[],'{"spaces":"view","analytics":"none"}');
select public.spatial_grant_analytics('aa250000-0000-4000-8000-000000000005',array['ba250000-0000-4000-8000-000000000001']::uuid[]);
do $$ declare payload jsonb; begin
 payload := public.spatial_management_insights(7);
 assert jsonb_array_length(payload->'buildings')=2,'Owner lost own buildings or gained another owner';
 assert payload->>'days'='7' and (payload->>'since')::timestamptz=now()-interval '7 days';
 assert (payload->>'previous_since')::timestamptz=now()-interval '14 days';
 assert (payload->>'first_recorded_at')::timestamptz=now()-interval '100 days','Other workspace leaked baseline date';
 begin perform public.spatial_management_insights(1); raise exception 'Invalid range accepted'; exception when invalid_parameter_value then null; end;
 begin perform public.spatial_management_insights(null); raise exception 'NULL range accepted'; exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub','aa250000-0000-4000-8000-000000000003',true);
do $$ declare payload jsonb; b jsonb; s jsonb; count_value bigint; begin
 payload := public.spatial_management_insights(7);
 assert jsonb_array_length(payload->'buildings')=1,'Managed account received an unselected property';
 b := payload->'buildings'->0;
 assert b->>'id'='ba250000-0000-4000-8000-000000000001';
 assert jsonb_array_length(b->'spaces')=7,'Archived space included in current inventory';
 assert (select count(*) from jsonb_array_elements(b->'spaces') r where r->>'status'='Occupied')=2;
 assert (select count(*) from jsonb_array_elements(b->'spaces') r where r->>'status'='Available')=2;
 assert (select count(*) from jsonb_array_elements(b->'spaces') r where r->>'status'='Reserved')=1;
 assert (select count(*) from jsonb_array_elements(b->'spaces') r where r->>'status'='Common')=1;
 assert (select count(*) from jsonb_array_elements(b->'spaces') r where r->>'status'='Unknown')=1;
 select r into s from jsonb_array_elements(b->'spaces') r where r->>'number'='INS-1';
 assert s->>'area_sf'='250' and (s->>'published')::boolean and (s->>'has_viewpoint')::boolean;
 assert s->>'inspections'='2' and s->>'previous_inspections'='2' and s->>'arrivals'='1' and s->>'previous_arrivals'='0';
 assert s->>'enquiries_period'='2','Space enquiry count boundary wrong';
 select r into s from jsonb_array_elements(b->'spaces') r where r->>'number'='INS-2';
 assert (s->>'area_sf')::numeric=107.6390 and s->>'status'='Occupied','Metric-area conversion or active assignment failed';
 select r into s from jsonb_array_elements(b->'spaces') r where r->>'number'='INS-3';
 assert s->'area_sf'='null'::jsonb and not (s->>'published')::boolean and not (s->>'has_viewpoint')::boolean,'Unlinked floor advertised as navigable/published';
 assert b->'desks'='{"total":5,"occupied":1,"available":1,"reserved":1,"unconfirmed":2}'::jsonb,'Unverified/Common desks treated as assignable';
 assert b->'equipment'='{"total":3,"approved":2,"published":1,"pending":1}'::jsonb,'Equipment publication ignored parent-room gate';
 assert b->'activity'='{"inspections":4,"previous_inspections":2,"arrivals":1,"previous_arrivals":0}'::jsonb,'Exact adjacent event windows failed';
 assert (b->>'first_recorded_at')::timestamptz=now()-interval '100 days';
 assert jsonb_array_length(b->'daily')=8,'Rolling UTC range must include partial first/last days';
 select sum((r->>'inspections')::bigint) into count_value from jsonb_array_elements(b->'daily') r;
 assert count_value=4,'Daily inspection series lost archived historical activity or included out-of-window events';
 assert (select sum((r->>'arrivals')::bigint) from jsonb_array_elements(b->'daily') r)=1;
 assert (select count(*) from jsonb_array_elements(b->'daily') r where r->>'date'=((now()-interval '3 days') at time zone 'UTC')::date::text and r->>'inspections'='0')=1,'Missing days not zero filled';
 assert (select sum((r->>'count')::bigint) from jsonb_array_elements(b->'countries') r)=4;
 assert not exists(select 1 from jsonb_array_elements(b->'countries') r where r->>'code'='US'),'Arrival location counted as inspection';
 assert (select count(*) from jsonb_array_elements(b->'countries') r where r->'code'='null'::jsonb)=1,'Unknown country bucket dropped';
 assert (select sum((r->>'count')::bigint) from jsonb_array_elements(b->'languages') r)=4;
 assert b->'enquiries'->>'current'='3' and b->'enquiries'->>'previous'='1';
 assert b->'enquiries'->>'new_backlog'='3' and b->'enquiries'->>'new_older_7d'='2';
 assert (b->'enquiries'->>'oldest_new_at')::timestamptz=now()-interval '20 days';
 assert b->'enquiries'->>'current_new'='1' and b->'enquiries'->>'current_contacted'='1' and b->'enquiries'->>'current_closed'='1';
 assert (select sum((r->>'count')::bigint) from jsonb_array_elements(b->'enquiries'->'by_interest') r)=3;
 assert (select sum((r->>'enquiries')::bigint) from jsonb_array_elements(b->'daily') r)=3;
 assert not (payload::text like any(array['%private-tenant%','%Private tenant name%','%private-enquiry%','%Private enquiry%','%Private desk member%','%Private room description%','%Private source notes%','%98765%','%99999%','%OTHER-SECRET%','%session_key%','%request_hash%','%event-now%','%monthly_rent%'])),'Private or ungranted data leaked';
 assert (select count(*) from public.spatial_spaces)=0 and (select count(*) from public.spatial_enquiries)=0,'Insights endpoint loosened raw access';
 assert has_function_privilege('authenticated','public.spatial_management_insights(integer)','EXECUTE');
 assert not has_function_privilege('anon','public.spatial_management_insights(integer)','EXECUTE');
 assert not has_function_privilege('anon','spatial_private.management_insights(integer)','EXECUTE');
end $$;
select set_config('request.jwt.claim.sub','aa250000-0000-4000-8000-000000000004',true);
do $$ begin assert public.spatial_management_insights()->'buildings'='[]'::jsonb,'Spaces access granted analytics'; end $$;
select set_config('request.jwt.claim.sub','aa250000-0000-4000-8000-000000000005',true);
do $$ begin assert jsonb_array_length(public.spatial_management_insights()->'buildings')=1,'Legacy analytics grant lost'; end $$;
select set_config('request.jwt.claim.sub','aa250000-0000-4000-8000-000000000006',true);
do $$ begin assert public.spatial_management_insights()->'buildings'='[]'::jsonb,'Outsider received analytics'; end $$;
select set_config('request.jwt.claim.sub','aa250000-0000-4000-8000-000000000001',true);
select public.spatial_revoke_user_access('aa250000-0000-4000-8000-000000000003');
select set_config('request.jwt.claim.sub','aa250000-0000-4000-8000-000000000003',true);
do $$ begin
 assert public.spatial_management_insights()->'buildings'='[]'::jsonb,'Revocation did not immediately remove analytics';
 assert public.spatial_management_insights()->'first_recorded_at'='null'::jsonb,'Revoked property leaked history';
end $$;
reset role;

-- Module absence must say unavailable instead of pretending collection exists.
alter table public.spatial_desks rename to insights_test_desks;
alter table public.spatial_equipment rename to insights_test_equipment;
alter table public.spatial_enquiries rename to insights_test_enquiries;
alter table spatial_private.space_visit_events rename to insights_test_events;
set local role authenticated;
select set_config('request.jwt.claim.sub','aa250000-0000-4000-8000-000000000001',true);
do $$ declare payload jsonb; begin
 payload:=public.spatial_management_insights(7);
 assert payload->'modules'='{"equipment":false,"desks":false,"enquiries":false,"visits":false}'::jsonb;
 assert jsonb_array_length(payload->'buildings')=2,'Missing optional modules broke current inventory';
 assert payload->'first_recorded_at'='null'::jsonb;
 assert payload->'buildings'->0->'activity'->>'inspections'='0';
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform public.spatial_management_insights(); raise exception 'Anonymous analytics access'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Scoped management insights: time boundaries, effective inventory, readiness, safe aggregates, missing modules and revocation passed' as result;
rollback;
