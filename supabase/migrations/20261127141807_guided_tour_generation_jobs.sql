-- REVIEW ONLY: additive durable orchestration; existing content/review/version tables are reused.
-- No provider credentials, scheduler, publication, or existing tour rows are changed.
update storage.buckets set allowed_mime_types=array_append(allowed_mime_types,'application/json')
where id='guided-tour-drafts' and not ('application/json'=any(allowed_mime_types));
create or replace function spatial_private.tour_storage_mutable(p_bucket text,p_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select spatial_private.tour_storage_owner(p_path) and not exists(
  select 1 from public.guided_tour_media
  where storage_bucket=p_bucket and (storage_path=p_path or license->>'captions_storage_path'=p_path))
$$;

create table spatial_private.guided_tour_generation_jobs (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null,
 tour_id uuid not null references public.guided_tours(id),
 actor_id uuid not null references auth.users(id),
 stop_id text not null,
 source_hash text not null check(source_hash ~ '^[0-9a-f]{64}$'),
 source_content_hash text not null,
 source_track jsonb not null,
 expected_tracks jsonb not null,
 input_hash text not null,
 voices jsonb not null check(voices in ('["female"]'::jsonb,'["male"]'::jsonb,'["female","male"]'::jsonb)),
 status text not null default 'queued' check(status in ('queued','running','completed','failed','needs_attention','stale')),
 translated boolean not null default false,
 completed_units integer not null default 0,
 total_units integer not null,
 assets jsonb not null default '{}',
 lease_token uuid,
 lease_until timestamptz,
 current_unit text,
 provider_started boolean not null default false,
 speech_characters integer not null default 0,
 translation_characters integer not null default 0,
 usage_day date not null default (now() at time zone 'utc')::date,
 billable_units jsonb not null default '[]',
 error text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(actor_id,request_id)
);
alter table spatial_private.guided_tour_generation_jobs enable row level security;
revoke all on spatial_private.guided_tour_generation_jobs from public,anon,authenticated;
create index guided_tour_generation_queue on spatial_private.guided_tour_generation_jobs(created_at) where status='queued';
create index guided_tour_generation_tour on spatial_private.guided_tour_generation_jobs(tour_id,created_at);
create index guided_tour_generation_usage_day on spatial_private.guided_tour_generation_jobs(usage_day);

-- One service-only dispatcher keeps the queue private. Actor identity is obtained
-- with Auth.getUser at the Edge boundary and checked again against current permissions.
create function spatial_private.tour_generation(p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j spatial_private.guided_tour_generation_jobs%rowtype; prior spatial_private.guided_tour_generation_jobs%rowtype;
 t public.guided_tours%rowtype; actor uuid; old_sub text; doc jsonb; stop jsonb; english jsonb; tracks jsonb;
 selected_voices jsonb; expected jsonb; content_hash text; idx integer; lang text; voice text; track jsonb; edit jsonb;
 result jsonb; unit text; chars integer; used bigint; cap integer; item record;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role'
  and coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','')<>'service_role'
  and coalesce(current_setting('role',true),'')<>'service_role'
  and current_user<>'service_role' and session_user<>'service_role' then
  raise exception 'Trusted generation service required.' using errcode='42501'; end if;
 old_sub:=coalesce(current_setting('request.jwt.claim.sub',true),'');
 if p_action in ('enqueue','status') then
  actor:=(p_payload->>'actor_id')::uuid;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  select * into t from public.guided_tours where id=(p_payload->>'tour_id')::uuid for update;
  if not found or not spatial_private.tour_owner(t.id) then
   raise exception 'Tour unavailable.' using errcode='42501'; end if;
  if p_action='status' then
   result:=coalesce((select jsonb_agg(to_jsonb(q)-array['source_track','expected_tracks','lease_token','actor_id'] order by q.created_at desc)
    from (select * from spatial_private.guided_tour_generation_jobs where tour_id=t.id order by created_at desc limit 100) q),'[]');
  else
   selected_voices:=p_payload->'voices';
   if selected_voices not in ('["female"]'::jsonb,'["male"]'::jsonb,'["female","male"]'::jsonb)
    or coalesce(p_payload->>'source_hash','')!~'^[0-9a-f]{64}$' or p_payload->>'request_id' is null then
    raise exception 'Invalid generation request.' using errcode='22023'; end if;
   select document into doc from public.guided_tour_versions where id=t.draft_version_id;
   select s into stop from jsonb_array_elements(doc->'resolved_stops') s where s->>'id'=p_payload->>'stop_id';
   english:=stop#>'{tracks,en-US}';
   if stop is null or coalesce(trim(english->>'narration'),'')='' or length(english->>'narration')>2400
    or spatial_private.tour_sha256(english->>'narration')<>p_payload->>'source_hash' then
    raise exception 'Save the current English narration first (maximum 2400 characters).' using errcode='22023'; end if;
   content_hash:=spatial_private.tour_content_hash(english);
   select * into j from spatial_private.guided_tour_generation_jobs where actor_id=actor and request_id=(p_payload->>'request_id')::uuid;
   if found and (j.tour_id<>t.id or j.stop_id<>p_payload->>'stop_id' or j.source_content_hash<>content_hash or j.voices<>selected_voices) then
    raise exception 'Request ID already used for different narration.' using errcode='22023'; end if;
   select coalesce(jsonb_object_agg(key,spatial_private.tour_content_hash(value)),'{}') into expected from jsonb_each(stop->'tracks');
   if j.id is null then select * into j from spatial_private.guided_tour_generation_jobs q
    where q.tour_id=t.id and q.stop_id=p_payload->>'stop_id' and q.source_content_hash=content_hash and q.voices=selected_voices
     and q.status in ('queued','running','completed','needs_attention')
     and (q.expected_tracks=expected or (q.status='needs_attention' and q.input_hash=spatial_private.tour_sha256(expected::text)))
     order by q.created_at desc limit 1; end if;
   if j.id is not null then result:=jsonb_build_object('job',to_jsonb(j),'reused',true);
   else
    select coalesce(jsonb_object_agg(key,spatial_private.tour_content_hash(value)),'{}') into expected from jsonb_each(stop->'tracks');
    -- Reuse translations generated for this exact source when requesting another voice.
    select * into prior from spatial_private.guided_tour_generation_jobs q where q.tour_id=t.id
     and q.stop_id=p_payload->>'stop_id' and q.source_content_hash=content_hash and q.translated
     and q.expected_tracks=expected order by q.created_at desc limit 1;
    if exists(select 1 from spatial_private.guided_tour_generation_jobs q where q.tour_id=t.id and q.stop_id=p_payload->>'stop_id' and q.status in ('queued','running','needs_attention')) then
     raise exception 'A job for this stop is pending. Resolve it before requesting another source or voice selection.' using errcode='55000'; end if;
    insert into spatial_private.guided_tour_generation_jobs(request_id,tour_id,actor_id,stop_id,source_hash,source_content_hash,source_track,expected_tracks,input_hash,voices,total_units,translated,completed_units)
     values((p_payload->>'request_id')::uuid,t.id,actor,p_payload->>'stop_id',p_payload->>'source_hash',content_hash,english,expected,spatial_private.tour_sha256(expected::text),selected_voices,1+7*jsonb_array_length(selected_voices),prior.id is not null,case when prior.id is not null then 1 else 0 end) returning * into j;
    result:=jsonb_build_object('job',to_jsonb(j),'reused',false);
   end if;
  end if;
  perform set_config('request.jwt.claim.sub',old_sub,true); return result;
 end if;
 if p_action='claim' then
  -- Serialize claims across ALL Edge instances; only one provider unit runs globally.
  perform pg_catalog.pg_advisory_xact_lock(71827141807);
  update spatial_private.guided_tour_generation_jobs set status=case when provider_started then 'needs_attention' else 'queued' end,
   error=case when provider_started then 'Worker stopped after a provider reservation. Inspect provider usage and stored objects before retrying to avoid a second charge.' end,
   lease_token=null,lease_until=null,updated_at=now() where status='running' and lease_until<now();
  if exists(select 1 from spatial_private.guided_tour_generation_jobs where status='running') then return null; end if;
  select * into j from spatial_private.guided_tour_generation_jobs where status='queued' order by created_at for update skip locked limit 1;
  if not found then return null; end if;
  update spatial_private.guided_tour_generation_jobs set status='running',lease_token=gen_random_uuid(),lease_until=now()+interval '10 minutes',updated_at=now()
   where id=j.id returning * into j;
  return to_jsonb(j);
 end if;
 select * into j from spatial_private.guided_tour_generation_jobs where id=(p_payload->>'job_id')::uuid for update;
 if not found or j.status<>'running' or j.lease_token is distinct from (p_payload->>'lease_token')::uuid or j.lease_until<now() then
  raise exception 'Generation lease unavailable.' using errcode='55000'; end if;
 perform set_config('request.jwt.claim.sub',j.actor_id::text,true);
 select * into t from public.guided_tours where id=j.tour_id for update;
 if not spatial_private.tour_owner(t.id) then
  update spatial_private.guided_tour_generation_jobs set status='stale',error='Building permission changed.',lease_token=null,lease_until=null where id=j.id;
  perform set_config('request.jwt.claim.sub',old_sub,true); return jsonb_build_object('status','stale'); end if;
 select document into doc from public.guided_tour_versions where id=t.draft_version_id;
 select s,ord::integer-1 into stop,idx from jsonb_array_elements(doc->'resolved_stops') with ordinality a(s,ord) where s->>'id'=j.stop_id;
 select coalesce(jsonb_object_agg(key,spatial_private.tour_content_hash(value)),'{}') into expected from jsonb_each(coalesce(stop->'tracks','{}'));
 if stop is null or expected<>j.expected_tracks then
  update spatial_private.guided_tour_generation_jobs set status='stale',error='Stop content changed. Existing edits and recordings were preserved.',lease_token=null,lease_until=null where id=j.id;
  perform set_config('request.jwt.claim.sub',old_sub,true); return jsonb_build_object('status','stale'); end if;
 if p_action='start' then
  unit:=p_payload->>'unit'; chars:=(p_payload->>'characters')::integer; cap:=(p_payload->>'daily_limit')::integer;
  if j.provider_started or unit is null or chars not between 1 and 100000 or cap not between 1 and 1000000 then
   raise exception 'Invalid provider reservation.' using errcode='22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(71827141808);
  select coalesce(sum((u->>'characters')::integer),0) into used
   from spatial_private.guided_tour_generation_jobs q, jsonb_array_elements(q.billable_units) u
   where q.usage_day=(now() at time zone 'utc')::date
    and u->>'day'=((now() at time zone 'utc')::date)::text and u->>'kind'=case when unit='translate' then 'translation' else 'speech' end;
  if unit<>'translate' and to_regclass('spatial_private.guided_tour_speech_usage') is not null then
   execute 'select $1+coalesce(sum(billable_characters),0) from spatial_private.guided_tour_speech_usage where created_at >= $2'
    into used using used,date_trunc('day',now() at time zone 'utc') at time zone 'utc';
  end if;
  if used+chars>cap then raise exception 'Daily generation character limit reached.' using errcode='22023'; end if;
  update spatial_private.guided_tour_generation_jobs set provider_started=true,current_unit=unit,
   translation_characters=translation_characters+case when unit='translate' then chars else 0 end,
   speech_characters=speech_characters+case when unit='translate' then 0 else chars end,
   billable_units=billable_units||jsonb_build_array(jsonb_build_object('unit',unit,'characters',chars,'kind',case when unit='translate' then 'translation' else 'speech' end,'day',(now() at time zone 'utc')::date,'reserved_at',now())),
   usage_day=(now() at time zone 'utc')::date,updated_at=now() where id=j.id;
  result:=jsonb_build_object('status','reserved');
 elsif p_action='translations' then
  tracks:=p_payload->'tracks';
  if j.translated or not j.provider_started or j.current_unit<>'translate' or jsonb_typeof(tracks)<>'object' or (select count(*) from jsonb_object_keys(tracks))<>7
   or tracks->'en-US' is distinct from j.source_track then raise exception 'Invalid translated tracks.' using errcode='22023'; end if;
  edit:=coalesce(doc#>array['draft','stops',j.stop_id],'{}');
  foreach lang in array array['en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR'] loop
   track:=tracks->lang;
   if coalesce(trim(track->>'title'),'')='' or coalesce(trim(track->>'narration'),'')='' then raise exception 'All seven translations required.' using errcode='22023'; end if;
   if lang<>'en-US' then
    track:=jsonb_build_object('title',track->>'title','description',coalesce(track->>'description',''),'narration',track->>'narration','audioDescription',coalesce(track->>'audioDescription',''),
     'captions','[]'::jsonb,'cues','[]'::jsonb,'storagePath','','durationMs',0);
    tracks:=jsonb_set(tracks,array[lang],track);
    for item in select * from (values('scripts','narration'),('titles','title'),('descriptions','description'),('audioDescriptions','audioDescription')) x(field,key) loop
     edit:=jsonb_set(edit,array[item.field],coalesce(edit->item.field,'{}')||jsonb_build_object(lang,track->>item.key));
    end loop;
   end if;
  end loop;
  doc:=jsonb_set(doc,array['resolved_stops',idx::text,'tracks'],tracks);
  doc:=jsonb_set(doc,'{draft,stops}',coalesce(doc#>'{draft,stops}','{}')||jsonb_build_object(j.stop_id,edit));
  result:=spatial_private.tour_save(t.id,t.draft_revision,doc,gen_random_uuid());
  if result->>'status'<>'saved' then raise exception 'Draft revision conflict.' using errcode='40001'; end if;
  select jsonb_object_agg(key,spatial_private.tour_content_hash(value)) into expected from jsonb_each(tracks);
  update spatial_private.guided_tour_generation_jobs set translated=true,expected_tracks=expected,completed_units=1,status='queued',provider_started=false,current_unit=null,lease_token=null,lease_until=null,updated_at=now() where id=j.id;
 elsif p_action='register' then
  lang:=p_payload#>>'{asset,language}'; voice:=p_payload#>>'{asset,voice}';
  if not j.translated or not j.provider_started or j.current_unit is distinct from lang||':'||voice or not (j.voices ? voice) or lang not in ('en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR')
   or p_payload#>>'{asset,stop_id}' is distinct from j.stop_id or p_payload#>>'{asset,mime_type}' is distinct from 'audio/mpeg'
   then raise exception 'Invalid generated variant.' using errcode='22023'; end if;
  result:=spatial_private.tour_register_media(j.tour_id,p_payload->'asset');
 elsif p_action='asset' then
  lang:=p_payload->>'language'; voice:=p_payload->>'voice';
  if not j.translated or not j.provider_started or j.current_unit is distinct from lang||':'||voice or j.assets ? (lang||':'||voice)
   or not exists(select 1 from public.guided_tour_media where id=(p_payload#>>'{verification,asset_id}')::uuid and tour_id=j.tour_id
    and stable_stop_id=j.stop_id and language_code=lang and voice_profile=voice)
   then raise exception 'Invalid generated variant receipt.' using errcode='22023'; end if;
  result:=spatial_private.tour_record_verification('media',p_payload->'verification');
  update spatial_private.guided_tour_generation_jobs set assets=assets||jsonb_build_object(lang||':'||voice,result->>'id'),completed_units=completed_units+1,
   status=case when completed_units+1=total_units then 'completed' else 'queued' end,provider_started=false,current_unit=null,lease_token=null,lease_until=null,updated_at=now() where id=j.id;
 elsif p_action='reuse' then
  lang:=p_payload->>'language'; voice:=p_payload->>'voice';
  select to_jsonb(m) into result from public.guided_tour_media m where id=(p_payload->>'asset_id')::uuid
   and tour_id=j.tour_id and stable_stop_id=j.stop_id and language_code=lang and voice_profile=voice
   and script_sha256=spatial_private.tour_sha256(stop#>>array['tracks',lang,'narration']) and content_sha256=spatial_private.tour_content_hash(stop#>array['tracks',lang])
   and revoked_at is null and approval_status<>'rejected' and media_type='audio/mpeg'
   and file_verified_at is not null and playback_validated_at is not null and published_storage_bucket='guided-tour-published' and published_storage_path is not null;
  if result is null or not j.translated or not (j.voices ? voice) or j.assets ? (lang||':'||voice) then raise exception 'Reusable asset unavailable.' using errcode='22023'; end if;
  update spatial_private.guided_tour_generation_jobs set assets=assets||jsonb_build_object(lang||':'||voice,result->>'id'),completed_units=completed_units+1,
   status=case when completed_units+1=total_units then 'completed' else 'queued' end,provider_started=false,current_unit=null,lease_token=null,lease_until=null,updated_at=now() where id=j.id;
 elsif p_action='fail' then
  update spatial_private.guided_tour_generation_jobs set status=case when provider_started then 'needs_attention' else 'failed' end,
   error=left(coalesce(p_payload->>'error','Generation failed.'),500),lease_token=null,lease_until=null,updated_at=now() where id=j.id;
  result:=jsonb_build_object('status','failed');
 else raise exception 'Unsupported generation action.' using errcode='22023'; end if;
 perform set_config('request.jwt.claim.sub',old_sub,true); return result;
end $$;
create function public.guided_tour_generation(p_action text,p_payload jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$ select spatial_private.tour_generation(p_action,p_payload) $$;
revoke all on function spatial_private.tour_generation(text,jsonb),public.guided_tour_generation(text,jsonb) from public,anon,authenticated;
grant execute on function spatial_private.tour_generation(text,jsonb),public.guided_tour_generation(text,jsonb) to service_role;
-- Existing trusted receipt validation: preserve the WAV path and admit measured MP3.
CREATE OR REPLACE FUNCTION spatial_private.tour_record_verification(p_kind text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a public.guided_tour_media%rowtype; sid uuid; model text; provider text; sweep jsonb; ids text[]:='{}';
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role'
  and coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role','')<>'service_role'
  and coalesce(current_setting('role',true),'')<>'service_role'
  and session_user<>'service_role' and current_user<>'service_role'
  then raise exception 'Trusted verification service required.' using errcode='42501'; end if;
 if p_kind='media' then
  select * into a from public.guided_tour_media where id=spatial_private.tour_uuid(p_payload->>'asset_id') for update;
  if not found or a.revoked_at is not null or a.checksum is distinct from p_payload->>'checksum'
   or a.media_type is distinct from p_payload->>'mime_type'
   or not spatial_private.tour_number(p_payload->'duration_ms',1,3600000)
   or abs(a.duration_ms-(p_payload->>'duration_ms')::integer)>100
   or not spatial_private.tour_number(p_payload->'byte_length',1,30000000)
   or p_payload->'playback_validated' is distinct from 'true'::jsonb
   or a.media_type not in ('audio/wav','audio/mpeg')
   or p_payload->>'verification_provider' is distinct from (case when a.media_type='audio/mpeg' then 'connectlabs-mp3-frames-v1' else 'connectlabs-wav-decoder-v1' end)
   or p_payload->>'published_storage_bucket' is distinct from 'guided-tour-published'
   or split_part(p_payload->>'published_storage_path','/',1) is distinct from split_part(a.storage_path,'/',1)
   or split_part(p_payload->>'published_storage_path','/',2) is distinct from a.tour_id::text
   or split_part(p_payload->>'published_storage_path','/',3) is distinct from a.id::text
   or split_part(p_payload->>'published_storage_path','/',4) is distinct from a.checksum||(case when a.media_type='audio/mpeg' then '.mp3' else '.wav' end)
   or not exists(select 1 from storage.objects where bucket_id='guided-tour-published' and name=p_payload->>'published_storage_path')
   or not exists(select 1 from storage.objects where bucket_id=a.storage_bucket and name=a.storage_path)
   then raise exception 'Verified bytes do not match the registered recording.' using errcode='22023'; end if;
  update public.guided_tour_media set byte_length=(p_payload->>'byte_length')::bigint,
   file_verified_at=now(),playback_validated_at=now(),verification_provider=p_payload->>'verification_provider',
   published_storage_bucket=p_payload->>'published_storage_bucket',published_storage_path=p_payload->>'published_storage_path'
   where id=a.id returning * into a;
  return to_jsonb(a);
 elsif p_kind='sweeps' then
  sid:=spatial_private.tour_uuid(p_payload->>'scan_id'); model:=p_payload->>'model_id'; provider:=p_payload->>'provider';
  if provider is distinct from 'matterport-model-api' or not exists(select 1 from public.spatial_scans where id=sid and model_id=model)
   or jsonb_typeof(p_payload->'sweeps') is distinct from 'array' or jsonb_array_length(p_payload->'sweeps')=0
   or jsonb_array_length(p_payload->'sweeps')>100000 then
   raise exception 'Trusted Matterport model evidence is required.' using errcode='22023'; end if;
  for sweep in select value from jsonb_array_elements(p_payload->'sweeps') loop
   if coalesce(sweep->>'id','')='' or length(sweep->>'id')>200 or sweep->>'id'=any(ids)
    or jsonb_typeof(sweep->'enabled') is distinct from 'boolean' then raise exception 'Invalid verified sweep catalog.' using errcode='22023'; end if;
   ids:=array_append(ids,sweep->>'id');
  end loop;
  insert into spatial_private.guided_tour_model_catalog(scan_id,model_id,sweeps,provider,verified_at)
   values(sid,model,p_payload->'sweeps',provider,now()) on conflict(scan_id) do update
   set model_id=excluded.model_id,sweeps=excluded.sweeps,provider=excluded.provider,verified_at=excluded.verified_at;
  return jsonb_build_object('scan_id',sid,'model_id',model,'count',jsonb_array_length(p_payload->'sweeps'),'verified_at',now());
 end if;
 raise exception 'Unknown verification kind.' using errcode='22023';
end $function$
;
notify pgrst, 'reload schema';
