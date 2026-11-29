-- Isolated transactional fixtures only. No hosted project or actual recordings.
-- File verification receipts below model the trusted Edge service; real decoding
-- and Matterport calls are exercised separately and are not claimed by this test.
begin;
insert into auth.users(id,email,aud,role) values
 ('a7100000-0000-4000-8000-000000000001','tour-owner@test.invalid','authenticated','authenticated'),
 ('a7100000-0000-4000-8000-000000000002','tour-outsider@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name,public_published) values
 ('b7100000-0000-4000-8000-000000000001','a7100000-0000-4000-8000-000000000001','Tour fixture',true),
 ('b7100000-0000-4000-8000-000000000002','a7100000-0000-4000-8000-000000000002','Other workspace',true);
insert into public.spatial_floors(id,building_id,name,floor_number,public_published) values
 ('f7100000-0000-4000-8000-000000000001','b7100000-0000-4000-8000-000000000001','Tour floor',1,true);
insert into public.spatial_scans(id,building_id,name,model_id,original_url) values
 ('c7100000-0000-4000-8000-000000000001','b7100000-0000-4000-8000-000000000001','Tour scan','dAEG5d4UhFo','https://my.matterport.com/show/?m=dAEG5d4UhFo');
insert into public.spatial_scan_floors(building_id,scan_id,floor_id) values
 ('b7100000-0000-4000-8000-000000000001','c7100000-0000-4000-8000-000000000001','f7100000-0000-4000-8000-000000000001');
insert into public.spatial_spaces(id,building_id,floor_id,name,office_number,type,status,public_published) values
 ('e7100000-0000-4000-8000-000000000001','b7100000-0000-4000-8000-000000000001','f7100000-0000-4000-8000-000000000001','Reviewed public room','Test-1','Private office','Available',true);
create temp table tour_test_state(k text primary key,v jsonb);
grant all on tour_test_state to authenticated,anon,service_role;
create function public.tour_fixture_fail_publish() returns trigger language plpgsql as $$
begin
 if current_setting('connectlabs.test_publish_fail',true)='1'
  and new.published_version_id is distinct from old.published_version_id then
  raise exception 'Injected isolated publication transaction failure' using errcode='P0199';
 end if;
 return new;
end $$;
create trigger tour_fixture_fail_publish before update on public.guided_tours
 for each row execute function public.tour_fixture_fail_publish();
set local role authenticated;
select set_config('request.jwt.claim.sub','a7100000-0000-4000-8000-000000000001',true);
do $$
declare response jsonb; tid uuid; doc jsonb; raw text; active jsonb:='[]'; edits jsonb:='{}'; custom jsonb:='{}';
 stop jsonb; view jsonb; tracks jsonb; scripts jsonb; lang text; n int; deleted jsonb; second jsonb;
begin
 response:=public.guided_tour_get_draft('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo');
 assert response->'document'='null' and response->>'revision'='0','Read must not create or seed a tour';
 assert (select count(*) from public.guided_tours)=0,'Empty read unexpectedly created a tour';
 response:=public.guided_tour_create('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo','Configured tour','d7100000-0000-4000-8000-000000000001');
 tid:=(response->>'tour_id')::uuid;
 assert response->>'revision'='1' and response#>>'{document,draft,itinerary}'='custom','Explicit create must start empty';
 assert response#>'{document,resolved_stops}'='[]','Explicit create seeded reference stops';
 assert public.guided_tour_create('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo','Configured tour','d7100000-0000-4000-8000-000000000001')=response,'Create retry was not idempotent';
 second:=public.guided_tour_create('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo','Second independent tour','d7100000-0000-4000-8000-000000000002');
 assert second->>'tour_id'<>tid::text and jsonb_array_length(second->'tours')=2,'Multiple tours per scan not supported';
 assert public.guided_tour_get_draft('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo')->>'tour_id'=tid::text,'Default selection changed on create';
 view:=jsonb_build_object('buildingId','b7100000-0000-4000-8000-000000000001','scanId','c7100000-0000-4000-8000-000000000001',
  'floorId','f7100000-0000-4000-8000-000000000001','modelId','dAEG5d4UhFo','sweepId','verified-sweep',
  'rotationX',0,'rotationY',25,'positionX',1,'positionY',2,'positionZ',3);
 for n in 1..14 loop
  tracks:='{}'; scripts:='{}';
  foreach lang in array array['en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR'] loop
   tracks:=jsonb_set(tracks,array[lang],jsonb_build_object('title','Stop '||n,'description','Public approved description',
    'narration','Narration '||n||' '||lang,'audioDescription','','captions','[]'::jsonb,'cues','[]'::jsonb,'storagePath','','durationMs',0));
   scripts:=jsonb_set(scripts,array[lang],to_jsonb('Narration '||n||' '||lang));
  end loop;
  stop:=view||jsonb_build_object('id','stop-'||n,'sequence',n,'locationReviewed',true,'sequenceReviewed',true,
   'source',jsonb_build_object('type','captured_viewpoint'),'tracks',tracks,'viewpoint',view,'media','{}'::jsonb);
  if n=1 then stop:=stop||jsonb_build_object('cameraSequence',jsonb_build_object('movementType','static',
    'points',jsonb_build_array(jsonb_build_object('id','p1','name','Primary','viewpoint',view,'reviewed',true,'holdMs',0,'transition','smooth')),
    'actions',jsonb_build_array(jsonb_build_object('id','a1','type','navigate','pointId','p1','transition','smooth')))); end if;
  active:=active||jsonb_build_array(stop);
  edits:=jsonb_set(edits,array['stop-'||n],jsonb_build_object('viewpoint',view,'locationReviewed',true,'scripts',scripts));
  custom:=jsonb_set(custom,array['stop-'||n],jsonb_build_object('id','stop-'||n,'title','Stop '||n,'scripts',scripts));
 end loop;
 deleted:=jsonb_build_object('deleted-15',jsonb_build_object('stop',jsonb_build_object('id','deleted-15','title','Deleted 15','scripts',scripts),
  'edit',jsonb_build_object('viewpoint',view,'locationReviewed',true),'index',14,'deletedAt','2026-11-26T10:00:00Z'),
  'deleted-16',jsonb_build_object('stop',jsonb_build_object('id','deleted-16','title','Deleted 16','scripts',scripts),'index',15,'deletedAt','2026-11-26T11:00:00Z'));
 doc:=jsonb_build_object('format','connectlabs-guided-tour-server-draft','version',1,'draft',jsonb_build_object('itinerary','custom',
  'order',(select jsonb_agg('stop-'||i) from generate_series(1,14) i),'stops',edits,'customStops',custom,'deletedStops',deleted,
  'removedStopIds',jsonb_build_array('deleted-15','deleted-16'),'updatedAt','2026-11-26T12:00:00Z','unknownFutureField',jsonb_build_object('preserve',true)),
  'resolved_stops',active);
 raw:=jsonb_build_object('format','connectlabs-guided-tour-draft','version',1,'scanId','c7100000-0000-4000-8000-000000000001',
  'modelId','dAEG5d4UhFo','exportedAt','2026-11-27T00:00:00Z','draft',doc->'draft')::text;
 response:=public.guided_tour_import_draft(tid,1,doc,raw,14,2,'d7100000-0000-4000-8000-000000000003');
 assert response->>'status'='saved' and response#>>'{snapshot,revision}'='2','Import not saved';
 assert response#>'{snapshot,document}'=doc,'Import changed original draft or unknown fields';
 assert jsonb_array_length(response#>'{snapshot,document,resolved_stops}')=14,'Import restored16';
 assert public.guided_tour_import_draft(tid,1,doc,raw,14,2,'d7100000-0000-4000-8000-000000000003')->>'replayed'='true','Repeated import not idempotent';
 assert (select count(*) from public.guided_tour_stops s join public.guided_tour_versions v on v.id=s.version_id where v.tour_id=tid)=14,'Import duplicated stops';
 assert (select source_export from public.guided_tour_versions where id=(select draft_version_id from public.guided_tours where id=tid))=raw,'Exact original export not retained';
 begin
  perform public.guided_tour_save_draft(tid,2,doc,'d7100000-0000-4000-8000-000000000003');
  assert false,'Reused request ID accepted different operation'; exception when invalid_parameter_value then null; end;
 response:=public.guided_tour_save_draft(tid,1,doc,'d7100000-0000-4000-8000-000000000004');
 assert response->>'status'='conflict' and response#>>'{snapshot,revision}'='2','Stale editor overwrote authoritative draft';
 begin
  perform public.guided_tour_import_draft(tid,2,doc,raw,16,0,'d7100000-0000-4000-8000-000000000005');
  assert false,'Wrong import counts accepted'; exception when invalid_parameter_value then null; end;
 begin
  perform public.guided_tour_save_draft(tid,2,'{}','d7100000-0000-4000-8000-000000000006');
  assert false,'Malformed document accepted'; exception when invalid_parameter_value then null; end;
 assert public.guided_tour_get_draft('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo',tid)->>'revision'='2','Failed import partially changed revision';
 response:=public.guided_tour_validate(tid,2);
 assert response#>>'{counts,stops}'='14' and response#>>'{counts,required_assets}'='196','Readiness counts must reflect14x7x2';
 assert response->'ready'='false' and exists(select 1 from jsonb_array_elements(response->'blockers') b where b->>'code'='sweep_verification_required'),'Unverified live sweeps were accepted';
 begin
  perform public.guided_tour_validate(tid,2,'[{"language":"en-US","voice":"female"}]',false);
  assert false,'Language subset silently accepted'; exception when invalid_parameter_value then null; end;
 response:=public.guided_tour_publish(tid,2);
 assert response->>'status'='blocked' and (select published_version_id from public.guided_tours where id=tid) is null,'Incomplete draft published';
 insert into tour_test_state values('tour_id',to_jsonb(tid)),('document',doc),('raw',to_jsonb(raw));
end $$;

-- Ordinary owners cannot forge verification receipts, write publication tables,
-- read another owner's drafts, or grant themselves admin rights.
do $$ begin
 begin perform public.guided_tour_record_verification('sweeps','{}'); assert false,'Owner forged trusted evidence'; exception when insufficient_privilege then null; end;
 begin update public.guided_tours set published_version_id=null; assert false,'Direct pointer mutation accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','a7100000-0000-4000-8000-000000000002',true);
do $$ declare tid uuid:=(select v#>>'{}' from tour_test_state where k='tour_id')::uuid; begin
 assert (select count(*) from public.guided_tours)=0,'Other owner can read private tour';
 begin perform public.guided_tour_save_draft(tid,2,(select v from tour_test_state where k='document'),gen_random_uuid()); assert false,'Other owner saved draft'; exception when insufficient_privilege then null; end;
 begin perform public.guided_tour_publish(tid,2); assert false,'Other owner published'; exception when insufficient_privilege then null; end;
 begin perform public.guided_tour_get_draft('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo',tid); assert false,'Other owner loaded draft'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 assert public.guided_tour_published('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo') is null,'Unpublished draft leaked';
 begin perform count(*) from public.guided_tour_versions; assert false,'Anonymous draft table read'; exception when insufficient_privilege then null; end;
 begin perform public.guided_tour_create('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo','No',gen_random_uuid()); assert false,'Anonymous create'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Trusted server model catalog enables real sweep membership checks.
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select public.guided_tour_record_verification('sweeps','{"scan_id":"c7100000-0000-4000-8000-000000000001","model_id":"dAEG5d4UhFo","provider":"matterport-model-api","sweeps":[{"id":"verified-sweep","enabled":true,"floor_id":"f7100000-0000-4000-8000-000000000001"}]}');
reset role;
select set_config('request.jwt.claim.role','',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','a7100000-0000-4000-8000-000000000001',true);
-- Invalid sequence/model/sweep and current source privacy must produce exact
-- blockers. These nested test transactions deliberately roll back every edit.
do $$ declare tid uuid:=(select (v#>>'{}')::uuid from tour_test_state where k='tour_id'); doc jsonb; r jsonb; begin
 doc:=(select v from tour_test_state where k='document');
 r:=public.guided_tour_save_poi('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo','shared-poi',
  '{"id":"shared-poi","title":"Shared subject","category":"Artwork","description":"","buildingId":"b7100000-0000-4000-8000-000000000001","scanId":"c7100000-0000-4000-8000-000000000001","modelId":"dAEG5d4UhFo","floorId":"f7100000-0000-4000-8000-000000000001","viewpoints":[]}',0);
 assert r->>'status'='saved' and r->>'revision'='1','Shared POI create failed';
 r:=public.guided_tour_get_draft('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo',tid);
 assert r#>>'{poi_library,shared-poi,title}'='Shared subject','Shared POI library not returned';
 assert r->'document'=doc,'Shared POI library was merged into preserved raw draft';
 r:=public.guided_tour_save_poi('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo','shared-poi',r#>'{poi_library,shared-poi}',0);
 assert r->>'status'='conflict','POI overwrite ignored its revision';
 r:=public.guided_tour_save_poi('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo','shared-poi',
  jsonb_set(r->'payload','{viewpoints}',doc#>'{resolved_stops,0,cameraSequence,points}'),1);
 assert r->>'status'='saved' and r->>'revision'='2','Valid captured POI viewpoints rejected';
 begin
  perform public.guided_tour_save_poi('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo','shared-poi',
   jsonb_set(r->'payload','{viewpoints,0,viewpoint,rotationX}','120'),2);
  assert false,'Malformed POI viewpoint poisoned shared library'; exception when invalid_parameter_value then null; end;
 begin
  perform public.guided_tour_save_poi('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo','broken-poi','{"id":"broken-poi","title":"Missing metadata"}',0);
  assert false,'Malformed POI poisoned shared library'; exception when invalid_parameter_value then null; end;
 begin
  perform public.guided_tour_save_draft(tid,2,jsonb_set(doc,'{resolved_stops,0,modelId}','"wrong-model"'),gen_random_uuid());
  r:=public.guided_tour_validate(tid,3);
  assert exists(select 1 from jsonb_array_elements(r->'blockers') b where b->>'stop_id'='stop-1' and b->>'code'='location_not_ready'),'Wrong model not blocked';
  raise sqlstate 'P0099'; exception when sqlstate 'P0099' then null; end;
 begin
  perform public.guided_tour_save_draft(tid,2,jsonb_set(doc,'{resolved_stops,0,sweepId}','"invented-sweep"'),gen_random_uuid());
  r:=public.guided_tour_validate(tid,3);
  assert exists(select 1 from jsonb_array_elements(r->'blockers') b where b->>'stop_id'='stop-1' and b->>'code'='location_not_ready'),'Invented sweep not blocked';
  raise sqlstate 'P0099'; exception when sqlstate 'P0099' then null; end;
 begin
  perform public.guided_tour_save_draft(tid,2,jsonb_set(doc,'{resolved_stops,0,cameraSequence,actions,0,pointId}','"missing-point"'),gen_random_uuid());
  r:=public.guided_tour_validate(tid,3);
  assert exists(select 1 from jsonb_array_elements(r->'blockers') b where b->>'stop_id'='stop-1' and b->>'code'='camera_sequence_invalid'),'Bad action reference not blocked';
  raise sqlstate 'P0099'; exception when sqlstate 'P0099' then null; end;
 begin
  doc:=jsonb_set(doc,'{resolved_stops,0,source}','{"type":"existing_space","id":"e7100000-0000-4000-8000-000000000001"}');
  perform public.guided_tour_save_draft(tid,2,doc,gen_random_uuid());
  r:=public.guided_tour_validate(tid,3);
  assert r#>>'{counts,locations_ready}'='14','Public source mapping rejected';
  update public.spatial_spaces set public_published=false where id='e7100000-0000-4000-8000-000000000001';
  r:=public.guided_tour_validate(tid,3);
  assert exists(select 1 from jsonb_array_elements(r->'blockers') b where b->>'stop_id'='stop-1' and b->>'code'='location_not_ready'),'Private source did not invalidate review';
  raise sqlstate 'P0099'; exception when sqlstate 'P0099' then null; end;
 assert public.guided_tour_get_draft('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo',tid)->>'revision'='2','Failed validation transactions changed authoritative draft';
end $$;
do $$
declare tid uuid:=(select v#>>'{}' from tour_test_state where k='tour_id')::uuid; response jsonb; doc jsonb; p jsonb; asset jsonb;
 variant record; stop jsonb; path text; n int:=0; sha text; lang text; voice text; aid uuid;
begin
 response:=public.guided_tour_validate(tid,2);
 assert response#>>'{counts,locations_ready}'='14','Valid single-point locations rejected';
 assert response#>>'{counts,sequences_valid}'='14','Valid single-point sequence rejected';
 -- Register all196 variants through the same owner RPC; actual file decoding is
 -- represented by trusted receipts in the next phase of this isolated test.
 doc:=(select v from tour_test_state where k='document');
 for stop in select value from jsonb_array_elements(doc->'resolved_stops') loop
  n:=n+1;
  for variant in select l,v from unnest(array['en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR']) l cross join unnest(array['female','male']) v loop
   lang:=variant.l; voice:=variant.v;
   sha:=encode(sha256(convert_to(stop#>>array['tracks',lang,'narration'],'UTF8')),'hex');
   path:='b7100000-0000-4000-8000-000000000001/'||tid||'/'||(stop->>'id')||'/'||lang||'/'||voice||'.wav';
   insert into storage.objects(bucket_id,name) values('guided-tour-drafts',path);
   p:=jsonb_build_object('stop_id',stop->>'id','language',lang,'voice',voice,'storage_bucket','guided-tour-drafts','storage_path',path,
    'mime_type','audio/wav','duration_ms',1000,'checksum',repeat('a',64),'script_sha256',sha,
    'captions',jsonb_build_array(jsonb_build_object('startMs',0,'endMs',1000,'text',stop#>>array['tracks',lang,'narration'])),
    'provider','test-fixture-only','license',jsonb_build_object('status','permitted','evidence','Synthetic test fixture'));
   asset:=public.guided_tour_register_media(tid,p); aid:=(asset->>'id')::uuid;
   begin perform public.guided_tour_review_media(aid,true,repeat('a',64),sha); assert false,'Unverified recording approved'; exception when invalid_parameter_value then null; end;
   if not (doc#>array['resolved_stops',(n-1)::text,'media']) ? lang then
    doc:=jsonb_set(doc,array['resolved_stops',(n-1)::text,'media',lang],'{}'); end if;
   doc:=jsonb_set(doc,array['resolved_stops',(n-1)::text,'media',lang,voice],to_jsonb(aid));
  end loop;
 end loop;
 response:=public.guided_tour_save_draft(tid,2,doc,'d7100000-0000-4000-8000-000000000007');
 assert response->>'status'='saved','Media bindings not saved';
 update tour_test_state set v=doc where k='document';
 assert jsonb_array_length(public.guided_tour_list_media(tid))=196,'Variant metadata count incorrect';
 -- Registered objects are immutable. Replacement must get a fresh path and ID.
 update storage.objects set name=name||'.replaced' where bucket_id='guided-tour-drafts';
 assert not exists(select 1 from storage.objects where name like '%.replaced'),'Registered media file could be overwritten';
end $$;
reset role;

-- Test-only service fixtures stand in for the independently tested verifier.
insert into storage.objects(bucket_id,name)
 select 'guided-tour-published',split_part(storage_path,'/',1)||'/'||tour_id||'/'||id||'/'||checksum||'.wav'
 from public.guided_tour_media where tour_id=(select (v#>>'{}')::uuid from tour_test_state where k='tour_id');
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
do $$ declare a record; begin
 for a in select * from public.guided_tour_media where tour_id=(select (v#>>'{}')::uuid from tour_test_state where k='tour_id') loop
  perform public.guided_tour_record_verification('media',jsonb_build_object('asset_id',a.id,'checksum',a.checksum,'byte_length',2044,
   'duration_ms',1000,'mime_type','audio/wav','playback_validated',true,'verification_provider','connectlabs-wav-decoder-v1',
   'published_storage_bucket','guided-tour-published','published_storage_path',split_part(a.storage_path,'/',1)||'/'||a.tour_id||'/'||a.id||'/'||a.checksum||'.wav'));
 end loop;
end $$;
reset role;
select set_config('request.jwt.claim.role','',true);
set local role authenticated;
select set_config('request.jwt.claim.sub','a7100000-0000-4000-8000-000000000001',true);
do $$ declare a record; tid uuid:=(select (v#>>'{}')::uuid from tour_test_state where k='tour_id'); r jsonb; vid uuid; doc jsonb; snapshot jsonb; old_vid uuid; old_snapshot jsonb; before_versions integer; begin
 for a in select * from public.guided_tour_media where tour_id=tid loop
  perform public.guided_tour_review_media(a.id,true,a.checksum,a.script_sha256);
 end loop;
 r:=public.guided_tour_validate(tid,3);
 assert r->'ready'='true' and r#>>'{counts,approved_assets}'='196','Fully approved test draft not ready: '||r::text;
 begin
  r:=public.guided_tour_publish(tid,3,'[{"language":"en-US","voice":"female"},{"language":"en-US","voice":"male"}]',true);
  assert r->>'status'='published' and jsonb_array_length(r#>'{manifest,variants}')=2,'Explicit phased publication failed';
  assert not (r#>'{manifest,stops,0,variants}') ? 'fr-FR','Phased release exposed unavailable language';
  raise sqlstate 'P0099'; exception when sqlstate 'P0099' then null; end;
 begin
  doc:=(select v from tour_test_state where k='document');
  doc:=jsonb_set(doc,'{resolved_stops,0,tracks,en-US,description}','"Changed metadata"');
  perform public.guided_tour_save_draft(tid,3,doc,gen_random_uuid());
  r:=public.guided_tour_validate(tid,4,'[{"language":"en-US","voice":"female"}]',true);
  assert r->'ready'='false','Localized content edits kept prior approval';
  select * into a from public.guided_tour_media where id=(doc#>>'{resolved_stops,0,media,en-US,female}')::uuid;
  perform public.guided_tour_review_media(a.id,true,a.checksum,a.script_sha256);
  r:=public.guided_tour_validate(tid,4,'[{"language":"en-US","voice":"female"}]',true);
  assert r->'ready'='true','Explicit metadata re-review could not reuse unchanged recording';
  raise sqlstate 'P0099'; exception when sqlstate 'P0099' then null; end;
 r:=public.guided_tour_publish(tid,3);
 assert r->>'status'='published','Approved test draft not published: '||r::text;
 vid:=(r->>'version_id')::uuid; snapshot:=r->'manifest';
 assert jsonb_array_length(snapshot->'stops')=14 and jsonb_array_length(snapshot->'variants')=14,'Published count mismatch';
 assert not (snapshot#>'{stops,0}') ? 'source' and not snapshot::text like '%deleted-15%','Private or deleted data leaked';
 insert into tour_test_state values('version_id',to_jsonb(vid)),('manifest',snapshot);
 begin
  doc:=(select v from tour_test_state where k='document');
  doc:=jsonb_set(doc,'{resolved_stops,0,tracks,en-US,description}','"Re-reviewed metadata for next release"');
  perform public.guided_tour_save_draft(tid,3,doc,gen_random_uuid());
  select * into a from public.guided_tour_media where id=(doc#>>'{resolved_stops,0,media,en-US,female}')::uuid;
  perform public.guided_tour_review_media(a.id,true,a.checksum,a.script_sha256);
  assert public.guided_tour_published('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo',vid)=snapshot,
   'Re-reviewing metadata for a future draft invalidated historical approved content';
  raise sqlstate 'P0099'; exception when sqlstate 'P0099' then null; end;
 -- Fault after snapshot creation but before pointer update must roll back the
 -- whole publication transaction, including newly materialized version rows.
 select count(*) into before_versions from public.guided_tour_versions where tour_id=tid;
 perform set_config('connectlabs.test_publish_fail','1',true);
 begin
  perform public.guided_tour_publish(tid,3);
  assert false,'Injected publication fault was not propagated'; exception when sqlstate 'P0199' then null; end;
 perform set_config('connectlabs.test_publish_fail','0',true);
 assert (select count(*) from public.guided_tour_versions where tour_id=tid)=before_versions,'Failed publication retained a partial snapshot';
 assert (select published_version_id from public.guided_tours where id=tid)=vid,'Failed transaction changed the prior public pointer';
 -- A real second publication changes only the default snapshot. The first
 -- visitor's explicit version pin remains the original immutable manifest.
 old_vid:=vid; old_snapshot:=snapshot;
 r:=public.guided_tour_publish(tid,3);
 assert r->>'status'='published' and r->>'version_id'<>old_vid::text,'Republish did not create a new immutable version';
 vid:=(r->>'version_id')::uuid; snapshot:=r->'manifest';
 assert public.guided_tour_published('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo')=snapshot,'Republish did not switch public default';
 assert public.guided_tour_published('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo',old_vid)=old_snapshot,'Republish changed an active visitor pin';
 update tour_test_state set v=to_jsonb(vid) where k='version_id';
 update tour_test_state set v=snapshot where k='manifest';
 insert into tour_test_state values('previous_version_id',to_jsonb(old_vid)),('previous_manifest',old_snapshot);
 begin
  update public.spatial_floors set public_published=false where id='f7100000-0000-4000-8000-000000000001';
  assert public.guided_tour_published('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo') is null,'Private floor still exposed published content';
  assert public.guided_tour_public_status(vid)->'available'='false','Private floor did not withdraw playback status';
  assert public.guided_tour_playback_asset(vid,(snapshot#>>'{stops,0,variants,en-US,female,assetId}')::uuid) is null,'Private floor still authorized media';
  raise sqlstate 'P0099'; exception when sqlstate 'P0099' then null; end;
 begin
  select * into a from public.guided_tour_media where id=(snapshot#>>'{stops,0,variants,en-US,female,assetId}')::uuid;
  perform public.guided_tour_review_media(a.id,false,a.checksum,a.script_sha256);
  assert public.guided_tour_published('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo') is null,'Withdrawn recording still exposed published content';
  assert public.guided_tour_playback_asset(vid,a.id) is null,'Withdrawn recording still authorized private bytes';
  raise sqlstate 'P0099'; exception when sqlstate 'P0099' then null; end;
 -- Script edit invalidates approval of this draft only. Pinned published data
 -- remains the old immutable script and does not follow draft mutations.
 doc:=(select v from tour_test_state where k='document');
 doc:=jsonb_set(doc,'{resolved_stops,0,tracks,en-US,narration}','"Changed narration"');
 r:=public.guided_tour_save_draft(tid,3,doc,'d7100000-0000-4000-8000-000000000008');
 assert r->>'status'='saved','Draft editing after publication failed';
 assert public.guided_tour_published('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo')=snapshot,'Draft edit changed public version';
 r:=public.guided_tour_publish(tid,4);
 assert r->>'status'='blocked' and (select published_version_id from public.guided_tours where id=tid)=vid,'Failed publish changed previous pointer';
 r:=public.guided_tour_unpublish(tid,4);
 assert r->>'status'='unpublished','Unpublish failed';
 assert public.guided_tour_published('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo') is null,'Unpublish still starts new tours';
 assert public.guided_tour_public_list('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo')='[]'::jsonb,'Unpublished tour remained in visitor picker';
 assert public.guided_tour_published('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo',vid)=snapshot,'Normal unpublish broke pinned tour';
 assert public.guided_tour_public_status(vid)->'available'='true','Status unexpectedly broke existing pin after normal unpublish';
 r:=public.guided_tour_rollback(tid,vid,4);
 assert r->>'status'='rolled_back','Rollback failed: '||r::text;
 assert jsonb_array_length(public.guided_tour_history(tid))=2,'History lost an immutable published snapshot';
end $$;
reset role;

-- Even privileged accidental SQL cannot rewrite the immutable saved version.
do $$ declare vid uuid:=(select (v#>>'{}')::uuid from tour_test_state where k='version_id'); begin
 begin update public.guided_tour_versions set document='{}' where id=vid; assert false,'Published document mutable'; exception when object_not_in_prerequisite_state then null; end;
 begin update public.guided_tour_stops set sweep_id='different' where version_id=vid; assert false,'Published stop mutable'; exception when object_not_in_prerequisite_state then null; end;
end $$;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ declare m jsonb; asset uuid; vid uuid:=(select (v#>>'{}')::uuid from tour_test_state where k='version_id'); begin
 m:=public.guided_tour_published('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo');
 assert m=(select v from tour_test_state where k='manifest'),'Anonymous public projection mismatch';
 assert jsonb_array_length(public.guided_tour_public_list('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo'))=1,'Visitor picker did not list current publication';
 assert public.guided_tour_public_list('c7100000-0000-4000-8000-000000000001','other-model')='[]'::jsonb,'Visitor picker crossed Matterport model';
 asset:=(m#>>'{stops,0,variants,en-US,female,assetId}')::uuid;
 assert public.guided_tour_playback_asset(vid,asset)->>'bucket'='guided-tour-published','Approved media proxy authorization failed';
 assert public.guided_tour_playback_asset(vid,gen_random_uuid()) is null,'Unrelated media exposed';
 assert (select count(*) from storage.objects where bucket_id in ('guided-tour-drafts','guided-tour-published'))=0,'Private narration bucket exposed';
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a7100000-0000-4000-8000-000000000001',true);
do $$ declare tid uuid:=(select (v#>>'{}')::uuid from tour_test_state where k='tour_id'); vid uuid:=(select (v#>>'{}')::uuid from tour_test_state where k='version_id'); begin
 perform public.guided_tour_revoke_version(tid,vid,'Urgent test withdrawal');
 assert public.guided_tour_published('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo',vid) is null,'Revoked pinned tour remained public';
 assert public.guided_tour_public_list('c7100000-0000-4000-8000-000000000001','dAEG5d4UhFo')='[]'::jsonb,'Revoked tour remained in visitor picker';
 assert public.guided_tour_public_status(vid)->'available'='false','Revocation status remained available';
 begin perform public.guided_tour_rollback(tid,vid,4); assert false,'Revoked version rolled back'; exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ begin
 assert not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relname like 'guided_tour%' and c.relkind='r' and not c.relrowsecurity),'Exposed tour table lacks RLS';
 assert not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname like 'guided_tour_%' and p.prosecdef),'Public RPC unexpectedly runs as definer';
 assert not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='spatial_private' and p.proname like 'tour_%' and p.prosecdef
   and not coalesce(p.proconfig,'{}') @> array['search_path=""']),'Definer function lacks fixed search path';
 assert not has_function_privilege('anon','public.guided_tour_save_draft(uuid,bigint,jsonb,uuid)','execute'),'Anonymous save grant';
 assert not has_function_privilege('authenticated','public.guided_tour_record_verification(text,jsonb)','execute'),'Owner verification receipt grant';
 assert not has_table_privilege('anon','public.guided_tour_versions','select'),'Anonymous version grant';
 assert not has_table_privilege('authenticated','public.guided_tours','update'),'Direct publication pointer grant';
end $$;
rollback;
