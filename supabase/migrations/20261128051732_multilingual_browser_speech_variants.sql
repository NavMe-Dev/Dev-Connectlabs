-- Prepared only: requires owner review before application or publication.
-- Keep existing English-only publications immutable. New browser-speech versions
-- may include any explicitly selected, validated language/voice variants.
-- The existing tour_variants function validates the language set and duplicates;
-- tour_validate_version still blocks missing scripts before tour_publish commits.
create or replace function spatial_private.tour_validate_version(p_tour_id uuid,p_version_id uuid,p_variants jsonb,p_check_fresh boolean default true)
 returns jsonb language plpgsql stable security definer set search_path='' as $$
declare t public.guided_tours%rowtype; v public.guided_tour_versions%rowtype; s public.guided_tour_stops%rowtype;
 blockers jsonb:='[]'; variant jsonb; track jsonb; a public.guided_tour_media%rowtype; source jsonb; stop jsonb;
 point jsonb; timing jsonb; lang text; voice text; sid text; hash text; reason text; item jsonb;
 locations int:=0; sequences int:=0; scripts int:=0; assets int:=0; total int:=0; location_ok boolean; sequence_ok boolean; scripts_ok boolean;
begin
 select * into t from public.guided_tours where id=p_tour_id;
 select * into v from public.guided_tour_versions where id=p_version_id and tour_id=p_tour_id;
 if v.id is null or v.document is null then
  return jsonb_build_object('ready',false,'blockers',jsonb_build_array(jsonb_build_object('code','draft_missing','message','Save a shared tour draft first.')),
   'counts',jsonb_build_object('stops',0,'locations_ready',0,'sequences_valid',0,'scripts_ready',0,'required_assets',0,'approved_assets',0),'variants',p_variants);
 end if;
 if not exists(select 1 from public.spatial_buildings where id=t.building_id and public_published)
  or not exists(select 1 from public.spatial_scans where id=t.scan_id and building_id=t.building_id and model_id=t.model_id) then
  blockers:=blockers||jsonb_build_array(jsonb_build_object('code','scan_not_public','message','Publish the existing building and verify the selected Matterport scan.'));
 end if;
 if not exists(select 1 from spatial_private.guided_tour_model_catalog where scan_id=t.scan_id and model_id=t.model_id
   and (not p_check_fresh or verified_at>now()-interval '24 hours')) then
  blockers:=blockers||jsonb_build_array(jsonb_build_object('code','sweep_verification_required',
   'message','Verify the current Matterport model through the trusted verification service before publishing.'));
 end if;
 if coalesce(v.document#>>'{draft,tourState}','') in ('deleted','removed') then
  blockers:=blockers||jsonb_build_array(jsonb_build_object('code','tour_deleted','message','Restore this tour from the Deleted bin first.'));
 end if;
 for s in select * from public.guided_tour_stops where version_id=v.id and is_enabled and deleted_at is null order by sequence loop
  total:=total+1; stop:=s.payload; sid:=s.stable_stop_id; location_ok:=true; sequence_ok:=true; scripts_ok:=true;
  source:=spatial_private.tour_source(t.id,stop); reason:=null;
  if s.sequence<>total or coalesce(stop->>'sequence','')<>total::text then reason:='Stop order does not match its saved sequence.'; end if;
  if not s.location_approved or stop->'locationReviewed' is distinct from 'true'::jsonb then reason:='Review the captured viewpoint for this stop.'; end if;
  if not spatial_private.tour_pose_valid(t.id,stop) then reason:='The saved viewpoint must match this scan, linked floor and an enabled verified Matterport sweep.'; end if;
  if not exists(select 1 from public.spatial_floors where id=s.floor_id and building_id=t.building_id and public_published) then reason:='This stop needs an approved public floor.'; end if;
  if source is null or source is distinct from s.source_snapshot then reason:='The selected location changed; reload and review its current mapping.'; end if;
  if source->>'type'='existing_space' and (source->'public_published' is distinct from 'true'::jsonb
   or source->>'archived_at' is not null or source->>'floor_id' is distinct from s.floor_id::text) then reason:='The selected space is private, archived or on another floor.'; end if;
  if source->>'type'='existing_equipment' and (source->'public' is distinct from 'true'::jsonb
   or source->>'scan_id' is distinct from t.scan_id::text or source->>'model_id' is distinct from t.model_id
   or source->>'floor_id' is distinct from s.floor_id::text) then reason:='The selected equipment is private or no longer matches this scan and floor.'; end if;
  if stop->>'roomId' is not null and not exists(select 1 from public.spatial_spaces where id=spatial_private.tour_uuid(stop->>'roomId')
   and building_id=t.building_id and floor_id=s.floor_id and public_published and archived_at is null) then reason:='The saved room is private, archived or outside this floor.'; end if;
  if jsonb_typeof(stop#>'{source,equipmentIds}')='array' then
   for item in select value from jsonb_array_elements(stop#>'{source,equipmentIds}') loop
    if not exists(select 1 from public.spatial_equipment where id=spatial_private.tour_uuid(item#>>'{}') and building_id=t.building_id
     and scan_id=t.scan_id and model_id=t.model_id and spatial_private.equipment_is_public(id)) then reason:='A selected equipment subject is private or no longer available.'; end if;
   end loop;
  end if;
  if reason is not null then
   location_ok:=false;
   blockers:=blockers||jsonb_build_array(jsonb_build_object('stop_id',sid,'code','location_not_ready','message',reason));
  end if;
  if not spatial_private.tour_sequence_valid(t.id,stop) then
   sequence_ok:=false;
   blockers:=blockers||jsonb_build_array(jsonb_build_object('stop_id',sid,'code','camera_sequence_invalid',
    'message','Review this camera sequence, its verified viewpoints, action references and movement limits.'));
  end if;
  for variant in select value from jsonb_array_elements(p_variants) loop
   lang:=variant->>'language'; voice:=variant->>'voice'; track:=stop#>array['tracks',lang]; reason:=null;
   hash:=spatial_private.tour_sha256(track->>'narration');
   if coalesce(trim(track->>'title'),'')='' or coalesce(trim(track->>'narration'),'')='' then
    scripts_ok:=false;
    blockers:=blockers||jsonb_build_array(jsonb_build_object('stop_id',sid,'language',lang,'voice',voice,'code','script_missing','message','Provide and review this language script and title.'));
   end if;
   if v.document#>>'{draft,playbackMode}'='browser-speech' then continue; end if;
   select * into a from public.guided_tour_media where id=spatial_private.tour_uuid(stop#>>array['media',lang,voice])
    and tour_id=t.id and stable_stop_id=sid and language_code=lang and voice_profile=voice;
   if a.id is null then reason:='Upload, verify and approve this language and voice recording.';
   elsif a.script_sha256 is distinct from hash then reason:='This script changed after recording approval; replace or review a matching recording.';
   elsif not spatial_private.tour_asset_content_approved(a.id,spatial_private.tour_content_hash(track)) then reason:='Localized content changed after approval; review this narration and its metadata again.';
   elsif a.approval_status<>'approved' or a.approved_by is null or a.approved_at is null or a.revoked_at is not null then reason:='Approve this exact recording after review.';
   elsif a.file_verified_at is null or a.playback_validated_at is null or coalesce(a.byte_length,0)<=0
    or a.checksum !~ '^[0-9a-f]{64}$' then reason:='Verify the uploaded bytes, duration and playback through the trusted media service.';
   elsif a.license->>'status' is distinct from 'permitted' or coalesce(trim(a.license->>'evidence'),'')='' then reason:='Confirm permitted public usage rights for this recording.';
   elsif not spatial_private.tour_captions_valid(a.captions,a.duration_ms)
    or a.captions_sha256 is distinct from spatial_private.tour_sha256(a.captions::text) then reason:='Review complete captions against this recording.';
   elsif not spatial_private.tour_track_cues_valid(track->'cues',a.duration_ms) then reason:='This narration track has an invalid or out-of-range camera cue.';
   elsif not exists(select 1 from storage.objects where bucket_id=a.storage_bucket and name=a.storage_path)
    or not exists(select 1 from storage.objects where bucket_id=a.published_storage_bucket and name=a.published_storage_path)
    then reason:='The approved recording file or immutable verified playback copy is missing from private storage.';
   end if;
   if reason is null then
    if jsonb_array_length(coalesce(track->'cues','[]'))>0 then
     timing:=track#>array['cueBindings',voice];
     if timing->'reviewed' is distinct from 'true'::jsonb or timing->>'assetId' is distinct from a.id::text
      or timing->>'assetChecksum' is distinct from a.checksum or timing->>'scriptHash' is distinct from a.script_sha256 then
      reason:='Review the track camera cues against this exact language and voice recording.';
     end if;
    end if;
    -- Cue review belongs to the exact approved recording, never another voice/language.
    for point in select value from jsonb_array_elements(case when jsonb_typeof(stop#>'{cameraSequence,points}')='array' then stop#>'{cameraSequence,points}' else '[]' end)
      union all select value from jsonb_array_elements(case when jsonb_typeof(stop#>'{cameraSequence,actions}')='array' then stop#>'{cameraSequence,actions}' else '[]' end) loop
     if point ? 'cueTimings' or point->>'type'='wait-cue' or point->>'sync'='timestamp' or point ? 'cueMs' then
      timing:=point#>array['cueTimings',lang,voice];
      if timing->'reviewed' is distinct from 'true'::jsonb or not spatial_private.tour_number(timing->'atMs',0,a.duration_ms)
       or timing->>'assetId' is distinct from a.id::text or timing->>'assetChecksum' is distinct from a.checksum
       or timing->>'scriptHash' is distinct from a.script_sha256 then
       reason:='Review this narration cue against the selected approved recording and its duration.';
       blockers:=blockers||jsonb_build_array(jsonb_build_object('stop_id',sid,'language',lang,'voice',voice,
        'code','cue_asset_review_required','message',reason)); exit;
      end if;
     end if;
    end loop;
   end if;
   if reason is not null then
    blockers:=blockers||jsonb_build_array(jsonb_build_object('stop_id',sid,'language',lang,'voice',voice,'code','narration_not_ready','message',reason));
   else assets:=assets+1; end if;
  end loop;
  if location_ok then locations:=locations+1; end if;
  if sequence_ok then sequences:=sequences+1; end if;
  if scripts_ok then scripts:=scripts+1; end if;
 end loop;
 if total=0 then blockers:=blockers||jsonb_build_array(jsonb_build_object('code','no_active_stops','message','Add at least one active tour stop.')); end if;
 return jsonb_build_object('ready',jsonb_array_length(blockers)=0,'revision',t.draft_revision,'blockers',blockers,
  'validated_variant_count',jsonb_array_length(p_variants),
  'counts',jsonb_build_object('stops',total,'locations_ready',locations,'sequences_valid',sequences,'scripts_ready',scripts,
   'required_assets',case when v.document#>>'{draft,playbackMode}'='browser-speech' then 0 else total*jsonb_array_length(p_variants) end,'approved_assets',assets),'variants',p_variants);
end $$;

create or replace function spatial_private.tour_build_manifest(p_tour_id uuid,p_version_id uuid,p_variants jsonb) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare t public.guided_tours%rowtype; v public.guided_tour_versions%rowtype; s public.guided_tour_stops%rowtype;
 stops jsonb:='[]'; result jsonb; variants jsonb; variant jsonb; track jsonb; a public.guided_tour_media%rowtype; lang text; voice text;
begin
 select * into t from public.guided_tours where id=p_tour_id;
 select * into v from public.guided_tour_versions where id=p_version_id and tour_id=t.id;
 for s in select * from public.guided_tour_stops where version_id=v.id and deleted_at is null and is_enabled order by sequence loop
  -- Deliberate public projection: no raw draft, deleted bin, fingerprints, private
  -- inventory descriptions, approval actors or storage paths are returned.
  result:=jsonb_build_object('id',s.stable_stop_id,'sequence',s.sequence,'buildingId',s.building_id,
   'scanId',s.scan_id,'floorId',s.floor_id,'modelId',s.model_id,'sweepId',s.sweep_id,
   'rotationX',s.rotation_x,'rotationY',s.rotation_y,'locationStatus','verified');
  if s.room_id is not null then result:=result||jsonb_build_object('roomId',s.room_id); end if;
  if s.equipment_id is not null then result:=result||jsonb_build_object('equipmentId',s.equipment_id); end if;
  if s.payload ? 'cameraSequence' then result:=result||jsonb_build_object('cameraSequence',spatial_private.tour_public_sequence(s.payload->'cameraSequence',p_variants)); end if;
  if s.payload ? 'camera' then result:=result||jsonb_build_object('camera',spatial_private.tour_project(s.payload->'camera',
   array['preset','pointADegrees','pointBDegrees','direction','rotationDurationMs','finalHoldMs','transitionDurationMs','pauseMs'])); end if;
  if s.payload ? 'oppositeViewpoint' then result:=result||jsonb_build_object('oppositeViewpoint',spatial_private.tour_project(s.payload->'oppositeViewpoint',
   array['sweepId','rotationX','rotationY'])); end if;
  variants:='{}';
  for variant in select value from jsonb_array_elements(p_variants) loop
   lang:=variant->>'language'; voice:=variant->>'voice';
   select * into a from public.guided_tour_media where id=spatial_private.tour_uuid(s.payload#>>array['media',lang,voice]);
   track:=s.payload#>array['tracks',lang];
   if not variants ? lang then variants:=jsonb_set(variants,array[lang],'{}'); end if;
   if v.document#>>'{draft,playbackMode}'='browser-speech' then
    variants:=jsonb_set(variants,array[lang,voice],jsonb_build_object('title',track->>'title','description',track->>'narration','narration',track->>'narration','scriptHash',spatial_private.tour_sha256(track->>'narration'),'durationMs',0,'captions','[]'::jsonb,'cues',coalesce(track->'cues','[]'::jsonb)));
    continue;
   end if;
   variants:=jsonb_set(variants,array[lang,voice],jsonb_build_object('assetId',a.id,'scriptHash',a.script_sha256,
    'checksum',a.checksum,'storagePath','proxy:'||a.id::text,'durationMs',a.duration_ms,
    'title',track->>'title','description',coalesce(track->>'description',''),'narration',track->>'narration',
    'audioDescription',coalesce(track->>'audioDescription',''),'captions',
     (select coalesce(jsonb_agg(spatial_private.tour_project(c,array['startMs','endMs','text'])),'[]') from jsonb_array_elements(a.captions) c),
    'cues',(select coalesce(jsonb_agg(spatial_private.tour_project(c,array['atMs','segmentIndex','horizontalDegrees','verticalDegrees','speedDegreesPerSecond'])||
     case when c ? 'zoom' then jsonb_build_object('zoom',spatial_private.tour_project(c->'zoom',array['level','inMs','holdMs','outMs'])) else '{}' end),'[]')
     from jsonb_array_elements(coalesce(track->'cues','[]')) c)));
  end loop;
  stops:=stops||jsonb_build_array(result||jsonb_build_object('variants',variants));
 end loop;
 return jsonb_build_object('playbackMode',coalesce(v.document#>>'{draft,playbackMode}','recorded'),'tourId',t.id,'versionId',v.id,'versionNumber',v.version_number,'mode',t.mode,'title',t.title,
  'scanId',t.scan_id,'modelId',t.model_id,'publishedAt',v.published_at,'variants',p_variants,'stops',stops);
end $$;
