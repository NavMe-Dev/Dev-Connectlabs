-- Reviewed release candidate. LOCAL/STAGING ONLY until one production release approval.
-- Extends 20261126085817; no templates, browser imports, content, or publication are seeded.
begin;
set local lock_timeout = '5s';

alter table public.guided_tours drop constraint guided_tours_scan_id_mode_key;
alter table public.guided_tours
  add column is_default boolean not null default false,
  add column description text not null default '',
  add column draft_version_id uuid,
  add column draft_revision bigint not null default 0 check (draft_revision >= 0),
  add column updated_by uuid references auth.users(id) on delete set null,
  add column unpublished_at timestamptz;
create unique index guided_tours_default_scan_idx on public.guided_tours(scan_id) where is_default;
alter table public.guided_tour_versions
  add column draft_revision bigint,
  add column document jsonb,
  add column document_sha256 text,
  add column manifest jsonb,
  add column publication_variants jsonb,
  add column source_revision bigint,
  add column revoked_at timestamptz,
  add column revoked_reason text,
  add column source_export text,
  add column source_export_sha256 text;
alter table public.guided_tours add constraint guided_tours_draft_version_fk
  foreign key(draft_version_id,id) references public.guided_tour_versions(id,tour_id)
  deferrable initially immediate;
alter table public.guided_tour_stops
  alter column floor_id drop not null,
  alter column sweep_id drop not null,
  alter column rotation_x drop not null,
  alter column rotation_y drop not null,
  add column stable_stop_id text,
  add column payload jsonb not null default '{}',
  add column source_snapshot jsonb,
  add column source_sha256 text,
  add column deleted_at timestamptz,
  add column presentation_type text;
create unique index guided_tour_stops_stable_idx on public.guided_tour_stops(version_id,stable_stop_id);
alter table public.guided_tour_translations
  add column script_sha256 text,
  add column content_revision bigint,
  add column approved_by uuid references auth.users(id) on delete set null,
  add column approved_at timestamptz;
alter table public.guided_tour_media
  add column stable_stop_id text,
  add column voice_profile text check(voice_profile in ('female','male')),
  add column storage_bucket text not null default 'guided-tour-audio',
  add column script_sha256 text,
  add column captions jsonb not null default '[]' check(jsonb_typeof(captions)='array'),
  add column captions_sha256 text,
  add column provider text not null default '',
  add column license jsonb not null default '{}',
  add column byte_length bigint,
  add column file_verified_at timestamptz,
  add column verification_provider text,
  add column playback_validated_at timestamptz,
  add column approved_by uuid references auth.users(id) on delete set null,
  add column approved_at timestamptz,
  add column approved_revision bigint,
  add column revoked_at timestamptz,
  add column published_storage_bucket text,
  add column published_storage_path text,
  add column content_sha256 text;

create table public.guided_tour_viewpoints (
  id uuid primary key default gen_random_uuid(),
  stop_id uuid not null references public.guided_tour_stops(id) on delete cascade,
  point_key text not null,
  sequence integer not null check(sequence>0),
  payload jsonb not null,
  unique(stop_id,point_key)
);
create table public.guided_tour_actions (
  id uuid primary key default gen_random_uuid(),
  stop_id uuid not null references public.guided_tour_stops(id) on delete cascade,
  action_key text not null,
  sequence integer not null check(sequence>0),
  payload jsonb not null,
  unique(stop_id,action_key)
);
create table public.guided_tour_reviews (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.guided_tours(id) on delete cascade,
  asset_id uuid not null references public.guided_tour_media(id),
  revision bigint not null,
  checksum text not null,
  script_sha256 text not null,
  content_sha256 text,
  captions_sha256 text not null,
  approved boolean not null,
  reviewed_by uuid not null references auth.users(id),
  reviewed_at timestamptz not null default now()
);
create table public.guided_tour_pois (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.spatial_buildings(id) on delete cascade,
  scan_id uuid not null references public.spatial_scans(id) on delete cascade,
  model_id text not null,
  stable_poi_id text not null,
  revision bigint not null default 1 check(revision>0),
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  unique(scan_id,stable_poi_id)
);
create index guided_tours_scan_idx on public.guided_tours(scan_id,created_at);
create index guided_tours_building_idx on public.guided_tours(building_id);
create index guided_tour_reviews_content_idx on public.guided_tour_reviews(asset_id,content_sha256) where approved;
create index guided_tour_reviews_tour_idx on public.guided_tour_reviews(tour_id,reviewed_at);
create index guided_tour_media_variant_idx on public.guided_tour_media(tour_id,stable_stop_id,language_code,voice_profile);
alter table public.guided_tour_pois enable row level security;
revoke all on public.guided_tour_pois from public,anon,authenticated;
grant select on public.guided_tour_pois to authenticated;
create policy guided_tour_pois_owner on public.guided_tour_pois for select to authenticated
 using(spatial_private.can_access(building_id,true,true));
create table spatial_private.guided_tour_requests (
  actor_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  tour_id uuid references public.guided_tours(id) on delete cascade,
  operation text not null,
  payload_sha256 text not null,
  response jsonb not null,
  primary key(actor_id,request_id)
);
create table spatial_private.guided_tour_model_catalog (
  scan_id uuid primary key references public.spatial_scans(id) on delete cascade,
  model_id text not null,
  sweeps jsonb not null check(jsonb_typeof(sweeps)='array'),
  provider text not null,
  verified_at timestamptz not null default now()
);
alter table spatial_private.guided_tour_requests enable row level security;
alter table spatial_private.guided_tour_model_catalog enable row level security;
revoke all on spatial_private.guided_tour_requests,spatial_private.guided_tour_model_catalog from public,anon,authenticated;

-- All writes, including media approvals and publication pointers, pass guarded RPCs.
-- This also removes hosted default grants left unspecified by the original proposal.
revoke all on public.guided_tours,public.guided_tour_versions,public.guided_tour_stops,
 public.guided_tour_translations,public.guided_tour_camera_cues,public.guided_tour_media,
 public.guided_tour_viewpoints,public.guided_tour_actions,public.guided_tour_reviews
 from public,anon,authenticated;
grant select on public.guided_tours,public.guided_tour_versions,public.guided_tour_stops,
 public.guided_tour_translations,public.guided_tour_camera_cues,public.guided_tour_media,
 public.guided_tour_viewpoints,public.guided_tour_actions,public.guided_tour_reviews to authenticated;
alter table public.guided_tour_viewpoints enable row level security;
alter table public.guided_tour_actions enable row level security;
alter table public.guided_tour_reviews enable row level security;
create policy guided_tour_viewpoints_owner on public.guided_tour_viewpoints for select to authenticated
 using(exists(select 1 from public.guided_tour_stops s join public.guided_tour_versions v on v.id=s.version_id
  where s.id=stop_id and spatial_private.can_manage_guided_tour(v.tour_id)));
create policy guided_tour_actions_owner on public.guided_tour_actions for select to authenticated
 using(exists(select 1 from public.guided_tour_stops s join public.guided_tour_versions v on v.id=s.version_id
  where s.id=stop_id and spatial_private.can_manage_guided_tour(v.tour_id)));
create policy guided_tour_reviews_owner on public.guided_tour_reviews for select to authenticated
 using(spatial_private.can_manage_guided_tour(tour_id));

create function spatial_private.tour_sha256(value text) returns text
 language sql immutable set search_path='' as $$
 select encode(sha256(convert_to(coalesce(value,''),'UTF8')),'hex')
$$;
create function spatial_private.tour_content_hash(track jsonb) returns text
 language sql immutable set search_path='' as $$
 select spatial_private.tour_sha256(jsonb_build_array(coalesce(track->>'title',''),coalesce(track->>'description',''),
  coalesce(track->>'narration',''),coalesce(track->>'audioDescription',''))::text)
$$;
create function spatial_private.tour_uuid(value text) returns uuid
 language plpgsql immutable set search_path='' as $$
begin return value::uuid; exception when invalid_text_representation then return null; end $$;
create function spatial_private.tour_number(value jsonb,low_bound double precision,high_bound double precision)
 returns boolean language plpgsql immutable set search_path='' as $$
declare n double precision;
begin
 if jsonb_typeof(value)<>'number' or value is null then return false; end if;
 n:=value::text::double precision;
 return n between low_bound and high_bound and n not in ('Infinity'::float8,'-Infinity'::float8,'NaN'::float8);
exception when others then return false;
end $$;
create function spatial_private.tour_text(value jsonb,max_length integer default 500) returns boolean
 language sql immutable set search_path='' as $$
 select coalesce(jsonb_typeof(value)='string' and length(value#>>'{}') between 1 and max_length,false)
$$;
create function spatial_private.tour_timing_shape(timings jsonb) returns boolean
 language plpgsql immutable set search_path='' as $$
declare language record; voice record; timing jsonb;
begin
 if jsonb_typeof(timings) is distinct from 'object' then return false; end if;
 for language in select key,value from jsonb_each(timings) loop
  if language.key not in ('en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR') or jsonb_typeof(language.value)<>'object' then return false; end if;
  for voice in select key,value from jsonb_each(language.value) loop
   timing:=voice.value;
   if voice.key not in ('female','male') or jsonb_typeof(timing) is distinct from 'object'
    or not spatial_private.tour_number(timing->'atMs',0,3600000) or jsonb_typeof(timing->'reviewed') is distinct from 'boolean'
    or (timing ? 'assetId' and not spatial_private.tour_text(timing->'assetId',100))
    or (timing ? 'assetChecksum' and coalesce(timing->>'assetChecksum','')!~'^[a-f0-9]{64}$')
    or (timing ? 'scriptHash' and coalesce(timing->>'scriptHash','')!~'^[a-f0-9]{64}$') then return false; end if;
  end loop;
 end loop;
 return true;
end $$;
create function spatial_private.tour_poi_shape(p_payload jsonb,p_scan_id uuid,p_model_id text,p_building_id uuid) returns boolean
 language plpgsql stable security definer set search_path='' as $$
declare k text; point jsonb; pose jsonb; script record;
begin
 if jsonb_typeof(p_payload) is distinct from 'object' then return false; end if;
 foreach k in array array['id','title','category','buildingId','scanId','modelId','floorId'] loop
  if not spatial_private.tour_text(p_payload->k) then return false; end if;
 end loop;
 if p_payload->>'buildingId'<>p_building_id::text or p_payload->>'scanId'<>p_scan_id::text or p_payload->>'modelId'<>p_model_id
  or jsonb_typeof(p_payload->'description') is distinct from 'string' or length(p_payload->>'description')>20000
  or not exists(select 1 from public.spatial_scan_floors sf where sf.scan_id=p_scan_id and sf.building_id=p_building_id
   and sf.floor_id=spatial_private.tour_uuid(p_payload->>'floorId'))
  or jsonb_typeof(p_payload->'viewpoints') is distinct from 'array' or jsonb_array_length(p_payload->'viewpoints')>32 then return false; end if;
 for point in select value from jsonb_array_elements(p_payload->'viewpoints') loop
  pose:=point->'viewpoint';
  if not spatial_private.tour_text(point->'id',160) or jsonb_typeof(point->'name') is distinct from 'string' or length(point->>'name')>200
   or jsonb_typeof(point->'reviewed') is distinct from 'boolean' or not spatial_private.tour_number(point->'holdMs',0,300000)
   or coalesce(point->>'transition','') not in ('smooth','direct','fade') or jsonb_typeof(pose) is distinct from 'object'
   or pose->>'buildingId' is distinct from p_building_id::text or pose->>'scanId' is distinct from p_scan_id::text
   or pose->>'modelId' is distinct from p_model_id or pose->>'floorId' is distinct from p_payload->>'floorId'
   or not spatial_private.tour_text(pose->'sweepId')
   or not spatial_private.tour_number(pose->'rotationX',-90,90) or not spatial_private.tour_number(pose->'rotationY',-360,360) then return false; end if;
  if not (spatial_private.tour_number(pose->'positionX',-10000000,10000000)
   and spatial_private.tour_number(pose->'positionY',-10000000,10000000) and spatial_private.tour_number(pose->'positionZ',-10000000,10000000))
   and not coalesce((not pose ? 'positionX' and not pose ? 'positionY' and not pose ? 'positionZ'
    and pose->>'positionSource'='approved-equipment' and spatial_private.tour_text(pose->'sourceEquipmentId')),false) then return false; end if;
  if pose ? 'thumbnailDataUrl' and (jsonb_typeof(pose->'thumbnailDataUrl') is distinct from 'string'
   or length(pose->>'thumbnailDataUrl')>70000 or pose->>'thumbnailDataUrl'!~*'^data:image/(png|jpeg|webp);base64,') then return false; end if;
  if pose ? 'capturedAt' and (jsonb_typeof(pose->'capturedAt') is distinct from 'string' or length(pose->>'capturedAt')>100) then return false; end if;
  if point ? 'startOrientation' and (not spatial_private.tour_number(point#>'{startOrientation,x}',-90,90)
   or not spatial_private.tour_number(point#>'{startOrientation,y}',-360,360)) then return false; end if;
  if point ? 'endOrientation' and (not spatial_private.tour_number(point#>'{endOrientation,x}',-90,90)
   or not spatial_private.tour_number(point#>'{endOrientation,y}',-360,360)) then return false; end if;
  if point ? 'framing' and not spatial_private.tour_number(point#>'{framing,zoom}',1,2) then return false; end if;
  if point ? 'cueMs' and not spatial_private.tour_number(point->'cueMs',0,3600000) then return false; end if;
  if point ? 'cueTimings' and not spatial_private.tour_timing_shape(point->'cueTimings') then return false; end if;
  if point ? 'waitForNarration' and jsonb_typeof(point->'waitForNarration') is distinct from 'boolean' then return false; end if;
  if point ? 'rotation' and (jsonb_typeof(point#>'{rotation,enabled}') is distinct from 'boolean'
   or not spatial_private.tour_number(point#>'{rotation,angle}',0,360)
   or not spatial_private.tour_number(point#>'{rotation,speed}',0.1,45)
   or not spatial_private.tour_number(point#>'{rotation,durationMs}',0,240000)
   or coalesce(point#>>'{rotation,direction}','') not in ('1','-1')) then return false; end if;
 end loop;
 if p_payload ? 'scripts' then
  if jsonb_typeof(p_payload->'scripts') is distinct from 'object' then return false; end if;
  for script in select key,value from jsonb_each(p_payload->'scripts') loop
   if script.key not in ('en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR') or jsonb_typeof(script.value)<>'string' then return false; end if;
  end loop;
 end if;
 return true;
end $$;
create function spatial_private.tour_owner(p_tour_id uuid) returns boolean
 language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from public.guided_tours t
  where t.id=p_tour_id and spatial_private.can_access(t.building_id,true,true))
$$;

create function spatial_private.tour_snapshot(p_tour_id uuid,p_scan_id uuid,p_model_id text) returns jsonb
 language sql stable security definer set search_path='' as $$
 select jsonb_build_object('tour_id',t.id,'revision',coalesce(t.draft_revision,0),
  'updated_at',t.updated_at,'updated_by',t.updated_by,'document',v.document,
  'checksum',v.document_sha256,'published_version_id',t.published_version_id,
  'poi_library',coalesce((select jsonb_object_agg(p.stable_poi_id,p.payload) from public.guided_tour_pois p
   where p.scan_id=p_scan_id and p.model_id=p_model_id and spatial_private.can_access(p.building_id,true,true)),'{}'),
  'tours',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'title',a.title,'description',a.description,
    'is_default',a.is_default,'updated_at',a.updated_at,'draft_revision',a.draft_revision,
    'published_version_id',a.published_version_id,
    'stop_count',coalesce(jsonb_array_length(av.document->'resolved_stops'),0),
    'ready_stop_count',(select count(*) from jsonb_array_elements(coalesce(av.document->'resolved_stops','[]'::jsonb)) st(value)
      where st.value->>'locationStatus'='verified'),
    'script_languages',coalesce((select jsonb_agg(distinct l.code) from
      jsonb_array_elements(coalesce(av.document->'resolved_stops','[]'::jsonb)) st(value)
      cross join lateral jsonb_object_keys(coalesce(st.value->'tracks','{}'::jsonb)) l(code)),'[]'::jsonb),
    'archived',coalesce(av.document#>>'{draft,tourState}','') in ('deleted','removed'))
    order by a.is_default desc,a.created_at,a.id) from public.guided_tours a
    left join public.guided_tour_versions av on av.id=a.draft_version_id
    where a.scan_id=p_scan_id and a.model_id=p_model_id and spatial_private.tour_owner(a.id)),'[]'))
 from (select 1) seed left join public.guided_tours t on t.id=p_tour_id
 left join public.guided_tour_versions v on v.id=t.draft_version_id
$$;
create function public.guided_tour_get_draft(p_scan_id uuid,p_model_id text,p_tour_id uuid default null)
 returns jsonb language plpgsql security invoker set search_path='' as $$
begin return spatial_private.tour_get_draft(p_scan_id,p_model_id,p_tour_id); end $$;
create function spatial_private.tour_get_draft(p_scan_id uuid,p_model_id text,p_tour_id uuid)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare selected_id uuid;
begin
 if auth.uid() is null or not exists(select 1 from public.spatial_scans s
  where s.id=p_scan_id and s.model_id=p_model_id and spatial_private.can_access(s.building_id,true,true))
 then raise exception 'Tour workspace unavailable.' using errcode='42501'; end if;
 if p_tour_id is null then
  select a.id into selected_id from public.guided_tours a
   left join public.guided_tour_versions v on v.id=a.draft_version_id
   where a.scan_id=p_scan_id and a.model_id=p_model_id
    and coalesce(v.document#>>'{draft,tourState}','') not in ('deleted','removed')
   order by a.is_default desc,a.updated_at desc,a.id limit 1;
 else
  select id into selected_id from public.guided_tours where id=p_tour_id
   and scan_id=p_scan_id and model_id=p_model_id and spatial_private.tour_owner(id);
  if selected_id is null then raise exception 'Tour unavailable.' using errcode='42501'; end if;
 end if;
 return spatial_private.tour_snapshot(selected_id,p_scan_id,p_model_id);
end $$;

create function spatial_private.tour_create(p_scan_id uuid,p_model_id text,p_title text,p_request_id uuid,p_description text default '')
 returns jsonb language plpgsql security definer set search_path='' as $$
declare scan public.spatial_scans%rowtype; tid uuid; vid uuid; doc jsonb; response jsonb; fingerprint text; replay spatial_private.guided_tour_requests%rowtype;
begin
 select * into scan from public.spatial_scans where id=p_scan_id and model_id=p_model_id for update;
 if not found or auth.uid() is null or not spatial_private.can_access(scan.building_id,true,true)
 then raise exception 'Tour workspace unavailable.' using errcode='42501'; end if;
 if p_request_id is null or length(trim(coalesce(p_title,''))) not between 1 and 160
  or length(coalesce(p_description,''))>2000 then
  raise exception 'A request ID and tour title are required.' using errcode='22023'; end if;
 fingerprint:=spatial_private.tour_sha256(jsonb_build_array(p_scan_id,p_model_id,p_title,p_description)::text);
 select * into replay from spatial_private.guided_tour_requests where actor_id=auth.uid() and request_id=p_request_id;
 if found then
  if replay.operation<>'create' or replay.payload_sha256<>fingerprint then
   raise exception 'Request ID already used for different content.' using errcode='22023'; end if;
  return replay.response;
 end if;
 insert into public.guided_tours(building_id,scan_id,model_id,mode,title,description,is_default,updated_by)
 values(scan.building_id,scan.id,scan.model_id,'complete',trim(p_title),trim(coalesce(p_description,'')),
   not exists(select 1 from public.guided_tours where scan_id=scan.id and is_default),auth.uid()) returning id into tid;
 doc:=jsonb_build_object('format','connectlabs-guided-tour-server-draft','version',1,
  'draft',jsonb_build_object('itinerary','custom','order','[]'::jsonb,'stops','{}'::jsonb,
   'customStops','{}'::jsonb,'updatedAt',now()),'resolved_stops','[]'::jsonb);
 insert into public.guided_tour_versions(tour_id,version_number,status,created_by,draft_revision,document,document_sha256)
  values(tid,1,'draft',auth.uid(),1,doc,spatial_private.tour_sha256(doc::text)) returning id into vid;
 update public.guided_tours set draft_version_id=vid,draft_revision=1 where id=tid;
 response:=spatial_private.tour_snapshot(tid,scan.id,scan.model_id);
 insert into spatial_private.guided_tour_requests values(auth.uid(),p_request_id,tid,'create',fingerprint,response);
 return response;
end $$;
create function public.guided_tour_create(p_scan_id uuid,p_model_id text,p_title text,p_request_id uuid,p_description text default '')
 returns jsonb language sql security invoker set search_path='' as $$
 select spatial_private.tour_create(p_scan_id,p_model_id,p_title,p_request_id,p_description)
$$;

-- Canonical source projection is server-derived. Client fingerprints are preserved
-- as authoring metadata; they are never used as authorization or freshness proof.
create function spatial_private.tour_source(p_tour_id uuid,stop jsonb) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare t public.guided_tours%rowtype; sid uuid; typ text; value jsonb;
begin
 select * into t from public.guided_tours where id=p_tour_id;
 typ:=coalesce(stop#>>'{source,type}','captured_viewpoint');
 sid:=spatial_private.tour_uuid(stop#>>'{source,id}');
 if typ='existing_space' then
  select jsonb_build_object('type',typ,'id',s.id,'building_id',s.building_id,'floor_id',s.floor_id,
   'public_published',s.public_published,'archived_at',s.archived_at,
   'public_description',s.public_description,'name',case when s.public_description then s.name else s.office_number end,
   'description',case when s.public_description then s.description end,'viewpoint',to_jsonb(v)-'updated_at') into value
  from public.spatial_spaces s left join public.spatial_room_viewpoints v on v.space_id=s.id and v.scan_id=t.scan_id
  where s.id=sid and s.building_id=t.building_id;
 elsif typ='existing_equipment' then
  select jsonb_build_object('type',typ,'id',e.id,'building_id',e.building_id,'floor_id',e.floor_id,
   'scan_id',e.scan_id,'model_id',e.model_id,'space_id',e.space_id,'name',e.name,'description',e.description,
   'public',spatial_private.equipment_is_public(e.id),'sweep_id',e.viewpoint_sweep_id,
   'rotation_x',e.viewpoint_rotation_x,'rotation_y',e.viewpoint_rotation_y) into value
  from public.spatial_equipment e where e.id=sid and e.building_id=t.building_id;
 elsif typ='custom_poi' then
  select jsonb_build_object('type',typ,'id',p.stable_poi_id,'floor_id',p.payload->>'floorId','payload',p.payload)
   into value from public.guided_tour_pois p where p.scan_id=t.scan_id and p.model_id=t.model_id and p.stable_poi_id=stop#>>'{source,id}';
  if value is null then value:=jsonb_build_object('type',typ,'id',stop#>>'{source,id}','floor_id',stop->>'floorId'); end if;
 elsif typ='captured_viewpoint' then
  value:=jsonb_build_object('type',typ,'room_id',stop->>'roomId','floor_id',stop->>'floorId');
 end if;
 if typ='existing_equipment' and value is not null and jsonb_typeof(stop#>'{source,equipmentIds}')='array' then
  value:=value||jsonb_build_object('equipment',(select jsonb_agg(jsonb_build_object('id',item#>>'{}',
   'floor_id',e.floor_id,'model_id',e.model_id,'scan_id',e.scan_id,'space_id',e.space_id,
   'public',spatial_private.equipment_is_public(e.id),'name',e.name,'description',e.description,
   'sweep_id',e.viewpoint_sweep_id,'rotation_x',e.viewpoint_rotation_x,'rotation_y',e.viewpoint_rotation_y) order by ord)
   from jsonb_array_elements(stop#>'{source,equipmentIds}') with ordinality ids(item,ord)
   left join public.spatial_equipment e on e.id=spatial_private.tour_uuid(item#>>'{}') and e.building_id=t.building_id));
 end if;
 return value;
end $$;

create function spatial_private.tour_check_document(doc jsonb) returns void
 language plpgsql immutable set search_path='' as $$
declare stop jsonb; ids text[]:='{}'; sid text;
begin
 if doc is null or jsonb_typeof(doc) is distinct from 'object' or doc->>'format' is distinct from 'connectlabs-guided-tour-server-draft'
  or doc->>'version' is distinct from '1' or jsonb_typeof(doc->'draft') is distinct from 'object'
  or jsonb_typeof(doc#>'{draft,order}') is distinct from 'array' or jsonb_typeof(doc#>'{draft,stops}') is distinct from 'object'
  or jsonb_typeof(doc->'resolved_stops') is distinct from 'array' or jsonb_array_length(doc->'resolved_stops')>256
  or octet_length(doc::text)>12000000 then raise exception 'Invalid guided tour document.' using errcode='22023'; end if;
 for stop in select value from jsonb_array_elements(doc->'resolved_stops') loop
  sid:=stop->>'id';
  if jsonb_typeof(stop)<>'object' or sid is null or length(sid) not between 1 and 200 or sid=any(ids)
   or doc#>'{draft,deletedStops}' ? sid
   or coalesce(doc#>'{draft,removedStopIds}','[]') ? sid
   then raise exception 'Active stops must have unique stable IDs and exclude deleted stops.' using errcode='22023'; end if;
  ids:=array_append(ids,sid);
  if (doc#>array['draft','stops',sid,'cameraSequence']) is not null
   and (doc#>array['draft','stops',sid,'cameraSequence']) is distinct from stop->'sequenceReview' then
   raise exception 'Resolved camera review does not match the saved authoring sequence.' using errcode='22023'; end if;
  if (doc#>array['draft','stops',sid,'locationSource']) is not null
   and (doc#>array['draft','stops',sid,'locationSource']) is distinct from stop->'source' then
   raise exception 'Resolved source does not match the saved location selection.' using errcode='22023'; end if;
 end loop;
end $$;

create function spatial_private.tour_materialize(p_version_id uuid,p_tour_id uuid,p_document jsonb) returns void
 language plpgsql security definer set search_path='' as $$
declare t public.guided_tours%rowtype; stop jsonb; sid uuid; source jsonb; item jsonb; tr record; i int:=0; n int; title text; script text;
begin
 select * into t from public.guided_tours where id=p_tour_id;
 for stop in select value from jsonb_array_elements(p_document->'resolved_stops') loop
  i:=i+1; source:=spatial_private.tour_source(p_tour_id,stop);
  insert into public.guided_tour_stops(version_id,sequence,building_id,scan_id,model_id,floor_id,room_id,equipment_id,
   sweep_id,rotation_x,rotation_y,location_approved,stable_stop_id,payload,source_snapshot,source_sha256,presentation_type)
  values(p_version_id,i,t.building_id,t.scan_id,t.model_id,
   case when exists(select 1 from public.spatial_floors where id=spatial_private.tour_uuid(stop->>'floorId') and building_id=t.building_id)
    then spatial_private.tour_uuid(stop->>'floorId') end,
   case when exists(select 1 from public.spatial_spaces where id=spatial_private.tour_uuid(stop->>'roomId') and building_id=t.building_id)
    then spatial_private.tour_uuid(stop->>'roomId') end,
   case when exists(select 1 from public.spatial_equipment where id=spatial_private.tour_uuid(stop->>'equipmentId') and building_id=t.building_id)
    then spatial_private.tour_uuid(stop->>'equipmentId') end,
   nullif(trim(stop->>'sweepId'),''),
   case when spatial_private.tour_number(stop->'rotationX',-90,90) then (stop->>'rotationX')::float8 end,
   case when spatial_private.tour_number(stop->'rotationY',-360,360) then (stop->>'rotationY')::float8 end,
   stop->'locationReviewed'='true',stop->>'id',stop,source,spatial_private.tour_sha256(source::text),stop->>'presentationType') returning id into sid;
  if jsonb_typeof(stop#>'{cameraSequence,points}')='array' then
   n:=0;
   for item in select value from jsonb_array_elements(stop#>'{cameraSequence,points}') loop
    n:=n+1;
    insert into public.guided_tour_viewpoints(stop_id,point_key,sequence,payload)
     values(sid,coalesce(item->>'id','point-'||n),n,item);
   end loop;
  elsif jsonb_typeof(stop->'viewpoint')='object' then
   insert into public.guided_tour_viewpoints(stop_id,point_key,sequence,payload) values(sid,'primary',1,stop->'viewpoint');
  end if;
  if jsonb_typeof(stop#>'{cameraSequence,actions}')='array' then
   n:=0;
   for item in select value from jsonb_array_elements(stop#>'{cameraSequence,actions}') loop
    n:=n+1;
    insert into public.guided_tour_actions(stop_id,action_key,sequence,payload) values(sid,coalesce(item->>'id','action-'||n),n,item);
   end loop;
  end if;
  for tr in select key,value from jsonb_each(case when jsonb_typeof(stop->'tracks')='object' then stop->'tracks' else '{}' end) loop
   title:=trim(tr.value->>'title'); script:=tr.value->>'narration';
   if tr.key=any(array['en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR']) and coalesce(title,'')<>'' and trim(coalesce(script,''))<>'' then
    insert into public.guided_tour_translations(stop_id,language_code,title,description,narration_script,audio_description,captions,script_sha256,content_revision)
    values(sid,tr.key,title,coalesce(tr.value->>'description',''),script,coalesce(tr.value->>'audioDescription',''),
     case when jsonb_typeof(tr.value->'captions')='array' then tr.value->'captions' else '[]' end,
     spatial_private.tour_sha256(script),(select draft_revision from public.guided_tour_versions where id=p_version_id));
   end if;
  end loop;
 end loop;
end $$;

create function spatial_private.tour_save(p_tour_id uuid,p_expected_revision bigint,p_document jsonb,
 p_request_id uuid,p_source_export text default null,p_expected_active integer default null,p_expected_deleted integer default null)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.guided_tours%rowtype; vid uuid; fingerprint text; response jsonb; snap jsonb; replay spatial_private.guided_tour_requests%rowtype;
 source_doc jsonb; poi record; op text:=case when p_source_export is null then 'save' else 'import' end;
begin
 select * into t from public.guided_tours where id=p_tour_id for update;
 if not found or not spatial_private.tour_owner(t.id) then raise exception 'Tour unavailable.' using errcode='42501'; end if;
 if p_request_id is null or p_expected_revision is null then raise exception 'A request ID and expected revision are required.' using errcode='22023'; end if;
 perform spatial_private.tour_check_document(p_document);
 fingerprint:=spatial_private.tour_sha256(jsonb_build_array(p_tour_id,p_expected_revision,p_document,p_source_export,p_expected_active,p_expected_deleted)::text);
 select * into replay from spatial_private.guided_tour_requests where actor_id=auth.uid() and request_id=p_request_id;
 if found then
  if replay.operation<>op or replay.tour_id<>t.id or replay.payload_sha256<>fingerprint then
   raise exception 'Request ID already used for different content.' using errcode='22023'; end if;
  return replay.response||jsonb_build_object('replayed',true);
 end if;
 snap:=spatial_private.tour_snapshot(t.id,t.scan_id,t.model_id);
 if t.draft_revision<>p_expected_revision then
  return jsonb_build_object('status','conflict','request_id',p_request_id,'replayed',false,'snapshot',snap);
 end if;
 if p_source_export is not null then
  if octet_length(p_source_export)>16000000 then raise exception 'Import export exceeds size limit.' using errcode='22023'; end if;
  begin source_doc:=p_source_export::jsonb; exception when others then raise exception 'Invalid source export JSON.' using errcode='22023'; end;
  if source_doc->>'format' is distinct from 'connectlabs-guided-tour-draft' or source_doc->>'version' is distinct from '1'
   or source_doc->>'scanId' is distinct from t.scan_id::text or source_doc->>'modelId' is distinct from t.model_id
   or source_doc->'draft' is distinct from p_document->'draft'
   or p_expected_active is null or p_expected_deleted is null
   or jsonb_array_length(p_document->'resolved_stops')<>p_expected_active
   or (select count(*) from jsonb_object_keys(coalesce(p_document#>'{draft,deletedStops}','{}')))<>p_expected_deleted
   then raise exception 'Import preview does not match the exact source export or confirmed counts.' using errcode='22023'; end if;
 end if;
 -- Preserve raw draft exactly; expose shared POIs separately. First use may
 -- register a POI, but changes to an existing library entry require its own CAS.
 for poi in select key,value from jsonb_each(case when jsonb_typeof(p_document#>'{draft,pointsOfInterest}')='object'
  then p_document#>'{draft,pointsOfInterest}' else '{}' end) loop
  if poi.value->>'id'=poi.key and spatial_private.tour_poi_shape(poi.value,t.scan_id,t.model_id,t.building_id) then
   insert into public.guided_tour_pois(building_id,scan_id,model_id,stable_poi_id,payload,updated_by)
    values(t.building_id,t.scan_id,t.model_id,poi.key,poi.value,auth.uid()) on conflict(scan_id,stable_poi_id) do nothing;
  end if;
 end loop;
 insert into public.guided_tour_versions(tour_id,version_number,status,created_by,draft_revision,document,document_sha256,source_export,source_export_sha256)
 values(t.id,(select coalesce(max(version_number),0)+1 from public.guided_tour_versions where tour_id=t.id),'draft',auth.uid(),
  t.draft_revision+1,p_document,spatial_private.tour_sha256(p_document::text),p_source_export,
  case when p_source_export is not null then spatial_private.tour_sha256(p_source_export) end) returning id into vid;
 perform spatial_private.tour_materialize(vid,t.id,p_document);
 update public.guided_tours set draft_version_id=vid,draft_revision=draft_revision+1,updated_at=now(),updated_by=auth.uid() where id=t.id;
 response:=jsonb_build_object('status','saved','request_id',p_request_id,'replayed',false,'snapshot',spatial_private.tour_snapshot(t.id,t.scan_id,t.model_id));
 insert into spatial_private.guided_tour_requests values(auth.uid(),p_request_id,t.id,op,fingerprint,response);
 return response;
end $$;
create function public.guided_tour_save_draft(p_tour_id uuid,p_expected_revision bigint,p_document jsonb,p_request_id uuid)
 returns jsonb language sql security invoker set search_path='' as $$
 select spatial_private.tour_save(p_tour_id,p_expected_revision,p_document,p_request_id)
$$;
create function public.guided_tour_import_draft(p_tour_id uuid,p_expected_revision bigint,p_document jsonb,p_source_export text,
 p_expected_active integer,p_expected_deleted integer,p_request_id uuid)
 returns jsonb language sql security invoker set search_path='' as $$
 select spatial_private.tour_save(p_tour_id,p_expected_revision,p_document,p_request_id,p_source_export,p_expected_active,p_expected_deleted)
$$;

create function spatial_private.tour_captions_valid(captions jsonb,duration integer) returns boolean
 language plpgsql immutable set search_path='' as $$
declare c jsonb; last_end numeric:=0;
begin
 if captions is null or jsonb_typeof(captions)<>'array' or jsonb_array_length(captions)=0 or duration<=0 then return false; end if;
 for c in select value from jsonb_array_elements(captions) loop
  if coalesce(trim(c->>'text'),'')='' or not spatial_private.tour_number(c->'startMs',0,duration)
   or not spatial_private.tour_number(c->'endMs',0,duration) then return false; end if;
  if (c->>'startMs')::numeric<last_end or (c->>'endMs')::numeric<=(c->>'startMs')::numeric then return false; end if;
  last_end:=(c->>'endMs')::numeric;
 end loop;
 return true;
end $$;
create function spatial_private.tour_register_media(p_tour_id uuid,p_payload jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare t public.guided_tours%rowtype; asset public.guided_tour_media%rowtype; path text; bucket text; duration integer; content_hash text;
begin
 select * into t from public.guided_tours where id=p_tour_id for update;
 if not found or not spatial_private.tour_owner(t.id) then raise exception 'Tour unavailable.' using errcode='42501'; end if;
 path:=p_payload->>'storage_path'; bucket:=p_payload->>'storage_bucket';
 if jsonb_typeof(p_payload) is distinct from 'object' or coalesce(p_payload->>'voice','') not in ('female','male')
  or coalesce(p_payload->>'language','') not in ('en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR')
  or coalesce(p_payload->>'stop_id','')='' or coalesce(p_payload->>'checksum','')!~'^[0-9a-f]{64}$'
  or coalesce(p_payload->>'script_sha256','')!~'^[0-9a-f]{64}$'
  or bucket is distinct from 'guided-tour-drafts' or split_part(path,'/',1) is distinct from t.building_id::text
  or split_part(path,'/',2) is distinct from t.id::text or length(coalesce(path,''))>1024
  or coalesce(p_payload->>'mime_type','') not in ('audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/webm')
  or not spatial_private.tour_number(p_payload->'duration_ms',1,3600000)
  or jsonb_typeof(p_payload->'license') is distinct from 'object'
  then raise exception 'Invalid narration asset metadata or path.' using errcode='22023'; end if;
 duration:=(p_payload->>'duration_ms')::integer;
 if not spatial_private.tour_captions_valid(p_payload->'captions',duration) then
  raise exception 'Provide reviewed, ordered captions within the recording duration.' using errcode='22023'; end if;
 if not exists(select 1 from storage.objects where bucket_id=bucket and name=path) then
  raise exception 'Upload the recording before registering it.' using errcode='22023'; end if;
 if not exists(select 1 from public.guided_tour_versions v,jsonb_array_elements(v.document->'resolved_stops') s
  where v.id=t.draft_version_id and s->>'id'=p_payload->>'stop_id'
   and spatial_private.tour_sha256(s#>>array['tracks',p_payload->>'language','narration'])=p_payload->>'script_sha256') then
  raise exception 'This recording does not match the current saved stop and script.' using errcode='22023'; end if;
 select spatial_private.tour_content_hash(s#>array['tracks',p_payload->>'language']) into content_hash
  from public.guided_tour_versions v,jsonb_array_elements(v.document->'resolved_stops') s
  where v.id=t.draft_version_id and s->>'id'=p_payload->>'stop_id';
 insert into public.guided_tour_media(tour_id,stable_stop_id,language_code,voice_profile,storage_bucket,storage_path,
  media_type,duration_ms,checksum,script_sha256,captions,captions_sha256,provider,license,content_sha256)
 values(t.id,p_payload->>'stop_id',p_payload->>'language',p_payload->>'voice',bucket,path,p_payload->>'mime_type',duration,
  p_payload->>'checksum',p_payload->>'script_sha256',p_payload->'captions',spatial_private.tour_sha256((p_payload->'captions')::text),
  coalesce(p_payload->>'provider',''),p_payload->'license',content_hash) returning * into asset;
 return to_jsonb(asset);
end $$;
create function public.guided_tour_register_media(p_tour_id uuid,p_payload jsonb) returns jsonb
 language sql security invoker set search_path='' as $$ select spatial_private.tour_register_media(p_tour_id,p_payload) $$;
create function public.guided_tour_list_media(p_tour_id uuid) returns jsonb
 language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at desc,m.id),'[]') from public.guided_tour_media m
 where m.tour_id=p_tour_id and spatial_private.tour_owner(p_tour_id)
$$;

-- Only the trusted verification Edge Function/service may record decoded file or
-- Matterport API evidence. Admin-authored booleans never establish valid sweeps.
create function spatial_private.tour_record_verification(p_kind text,p_payload jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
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
   or p_payload->>'verification_provider' is distinct from 'connectlabs-wav-decoder-v1'
   or p_payload->>'published_storage_bucket' is distinct from 'guided-tour-published'
   or split_part(p_payload->>'published_storage_path','/',1) is distinct from split_part(a.storage_path,'/',1)
   or split_part(p_payload->>'published_storage_path','/',2) is distinct from a.tour_id::text
   or split_part(p_payload->>'published_storage_path','/',3) is distinct from a.id::text
   or split_part(p_payload->>'published_storage_path','/',4) is distinct from a.checksum||'.wav'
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
end $$;
create function public.guided_tour_record_verification(p_kind text,p_payload jsonb) returns jsonb
 language sql security invoker set search_path='' as $$ select spatial_private.tour_record_verification(p_kind,p_payload) $$;

create function spatial_private.tour_review_media(p_asset_id uuid,p_approved boolean,p_expected_checksum text,p_expected_script_sha256 text)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.guided_tour_media%rowtype; t public.guided_tours%rowtype; content_hash text;
begin
 select * into a from public.guided_tour_media where id=p_asset_id for update;
 if not found or not spatial_private.tour_owner(a.tour_id) then raise exception 'Recording unavailable.' using errcode='42501'; end if;
 select * into t from public.guided_tours where id=a.tour_id for update;
 if a.checksum is distinct from p_expected_checksum or a.script_sha256 is distinct from p_expected_script_sha256 then
  raise exception 'Recording or script changed; reload and review it again.' using errcode='40001'; end if;
 if p_approved then
  if a.revoked_at is not null or a.file_verified_at is null or a.playback_validated_at is null
   or a.byte_length is null or a.license->>'status' is distinct from 'permitted' or coalesce(trim(a.license->>'evidence'),'')=''
   or not spatial_private.tour_captions_valid(a.captions,a.duration_ms)
   or not exists(select 1 from storage.objects where bucket_id=a.storage_bucket and name=a.storage_path)
   or not exists(select 1 from storage.objects where bucket_id=a.published_storage_bucket and name=a.published_storage_path)
   or not exists(select 1 from public.guided_tour_versions v,jsonb_array_elements(v.document->'resolved_stops') s
    where v.id=t.draft_version_id and s->>'id'=a.stable_stop_id
     and spatial_private.tour_sha256(s#>>array['tracks',a.language_code,'narration'])=a.script_sha256)
   then raise exception 'Verify the recording, current script, captions, playback and usage rights before approval.' using errcode='22023'; end if;
 end if;
 select spatial_private.tour_content_hash(s#>array['tracks',a.language_code]) into content_hash
  from public.guided_tour_versions v,jsonb_array_elements(v.document->'resolved_stops') s
  where v.id=t.draft_version_id and s->>'id'=a.stable_stop_id;
 insert into public.guided_tour_reviews(tour_id,asset_id,revision,checksum,script_sha256,content_sha256,captions_sha256,approved,reviewed_by)
 values(t.id,a.id,t.draft_revision,a.checksum,a.script_sha256,content_hash,a.captions_sha256,p_approved,auth.uid());
 update public.guided_tour_media set approval_status=case when p_approved then 'approved' else 'rejected' end,
  approved_by=case when p_approved then auth.uid() end,approved_at=case when p_approved then now() end,
  approved_revision=case when p_approved then t.draft_revision end,
  content_sha256=case when p_approved then content_hash else content_sha256 end where id=a.id returning * into a;
 return to_jsonb(a);
end $$;
create function public.guided_tour_review_media(p_asset_id uuid,p_approved boolean,p_expected_checksum text,p_expected_script_sha256 text)
 returns jsonb language sql security invoker set search_path='' as $$
 select spatial_private.tour_review_media(p_asset_id,p_approved,p_expected_checksum,p_expected_script_sha256)
$$;

create function spatial_private.tour_variants(requested jsonb,phased boolean) returns jsonb
 language plpgsql immutable set search_path='' as $$
declare all_variants jsonb; item jsonb; keys text[]:='{}'; k text;
begin
 select jsonb_agg(jsonb_build_object('language',l,'voice',v) order by l,v) into all_variants
 from unnest(array['en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR']) l cross join unnest(array['female','male']) v;
 if requested is null then return all_variants; end if;
 if jsonb_typeof(requested)<>'array' or jsonb_array_length(requested) not between 1 and 14 then
  raise exception 'Select at least one language and voice.' using errcode='22023'; end if;
 for item in select value from jsonb_array_elements(requested) loop
  if item->>'language' not in ('en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR') or item->>'voice' not in ('female','male')
   or item->>'language' is null or item->>'voice' is null then raise exception 'Unknown language or voice.' using errcode='22023'; end if;
  k:=(item->>'language')||':'||(item->>'voice');
  if k=any(keys) then raise exception 'Duplicate publication variant.' using errcode='22023'; end if;
  keys:=array_append(keys,k);
 end loop;
 if not phased and cardinality(keys)<>14 then raise exception 'Explicit phased publication approval is required for a subset.' using errcode='22023'; end if;
 return (select jsonb_agg(jsonb_build_object('language',value->>'language','voice',value->>'voice') order by ord)
  from jsonb_array_elements(requested) with ordinality requested_variants(value,ord));
end $$;
create function spatial_private.tour_sweep_valid(p_scan_id uuid,p_model_id text,p_sweep_id text,p_floor_id uuid)
 returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from spatial_private.guided_tour_model_catalog c,jsonb_array_elements(c.sweeps) s
  where c.scan_id=p_scan_id and c.model_id=p_model_id and s->>'id'=p_sweep_id and s->'enabled'='true'
   and (s->>'floor_id' is null or s->>'floor_id'=p_floor_id::text))
$$;
create function spatial_private.tour_pose_valid(tour_id uuid,pose jsonb) returns boolean
 language sql stable security definer set search_path='' as $$
 select coalesce(exists(select 1 from public.guided_tours t
  join public.spatial_floors f on f.id=spatial_private.tour_uuid(pose->>'floorId') and f.building_id=t.building_id
  join public.spatial_scan_floors sf on sf.scan_id=t.scan_id and sf.floor_id=f.id and sf.building_id=t.building_id
  where t.id=tour_id and f.public_published and pose->>'buildingId'=t.building_id::text and pose->>'scanId'=t.scan_id::text
   and pose->>'modelId'=t.model_id and spatial_private.tour_number(pose->'rotationX',-90,90)
   and spatial_private.tour_number(pose->'rotationY',-360,360)
   and spatial_private.tour_sweep_valid(t.scan_id,t.model_id,pose->>'sweepId',f.id)),false)
$$;
create function spatial_private.tour_sequence_valid(p_tour_id uuid,stop jsonb) returns boolean
 language plpgsql stable security definer set search_path='' as $$
declare seq jsonb:=stop->'cameraSequence'; point jsonb; action jsonb; ids text[]:='{}'; action_ids text[]:='{}'; typ text;
begin
 if stop->'sequenceReviewed'='false' or coalesce(stop->>'cameraSequenceError','')<>''
  or (stop ? 'sequenceReview' and seq is null) then return false; end if;
 if stop ? 'camera' then
  if jsonb_typeof(stop->'camera') is distinct from 'object'
   or coalesce(stop#>>'{camera,preset}','') not in ('static-focus','single-point-reveal','two-point-cinematic','full-space-overview','storytelling-focus','reduced-motion')
   or not spatial_private.tour_number(stop#>'{camera,pointADegrees}',0,360)
   or not spatial_private.tour_number(stop#>'{camera,pointBDegrees}',0,180)
   or stop#>>'{camera,direction}' not in ('1','-1') or stop#>>'{camera,direction}' is null
   or not spatial_private.tour_number(stop#>'{camera,rotationDurationMs}',0,120000)
   or not spatial_private.tour_number(stop#>'{camera,finalHoldMs}',0,10000) then return false; end if;
 end if;
 if stop ? 'oppositeViewpoint' and not spatial_private.tour_pose_valid(p_tour_id,stop||(stop->'oppositeViewpoint')) then return false; end if;
 if seq is null then return true; end if;
 if jsonb_typeof(seq)<>'object' or stop->'sequenceReviewed' is distinct from 'true'::jsonb
  or seq->>'movementType' not in ('static','panorama','walkthrough','showcase','cinematic','custom')
  or seq->>'movementType' is null or jsonb_typeof(seq->'points')<>'array' or jsonb_typeof(seq->'actions')<>'array'
  or jsonb_array_length(seq->'points') not between 1 and 32 or jsonb_array_length(seq->'actions')>192 then return false; end if;
 for point in select value from jsonb_array_elements(seq->'points') loop
  if coalesce(point->>'id','')='' or point->>'id'=any(ids) or point->'reviewed' is distinct from 'true'::jsonb
   or not spatial_private.tour_pose_valid(p_tour_id,point->'viewpoint')
   or not spatial_private.tour_number(point->'holdMs',0,300000)
   or point->>'transition' not in ('smooth','direct','fade') or point->>'transition' is null then return false; end if;
  ids:=array_append(ids,point->>'id');
  if point ? 'startOrientation' and (not spatial_private.tour_number(point#>'{startOrientation,x}',-90,90)
   or not spatial_private.tour_number(point#>'{startOrientation,y}',-360,360)) then return false; end if;
  if point ? 'endOrientation' and (not spatial_private.tour_number(point#>'{endOrientation,x}',-90,90)
   or not spatial_private.tour_number(point#>'{endOrientation,y}',-360,360)) then return false; end if;
  if point ? 'framing' and not spatial_private.tour_number(point#>'{framing,zoom}',1,2) then return false; end if;
  if point#>'{rotation,enabled}'='true' and (not spatial_private.tour_number(point#>'{rotation,angle}',0,360)
   or not spatial_private.tour_number(point#>'{rotation,speed}',0.1,45)
   or not spatial_private.tour_number(point#>'{rotation,durationMs}',0,240000)
   or point#>>'{rotation,direction}' not in ('1','-1') or point#>>'{rotation,direction}' is null) then return false; end if;
 end loop;
 if stop->>'presentationType' in ('sequential_walkthrough','multi_point_storytelling') and cardinality(ids)<2 then return false; end if;
 for action in select value from jsonb_array_elements(seq->'actions') loop
  typ:=action->>'type';
  if typ not in ('navigate','rotate','hold','orient','framing','wait-cue','wait-narration') or typ is null
   or coalesce(action->>'id','')='' or action->>'id'=any(action_ids)
   or (action ? 'pointId' and not (action->>'pointId'=any(ids))) then return false; end if;
  action_ids:=array_append(action_ids,action->>'id');
  if typ='navigate' and not coalesce(action->>'pointId'=any(ids),false) then return false; end if;
  if typ='rotate' and (not spatial_private.tour_number(action->'angle',0,360)
   or action->>'direction' not in ('1','-1') or action->>'direction' is null
   or not spatial_private.tour_number(action->'speed',0.1,45)
   or not spatial_private.tour_number(action->'durationMs',0,300000)) then return false; end if;
  if typ='hold' and not spatial_private.tour_number(action->'durationMs',0,300000) then return false; end if;
  if typ='orient' and (not spatial_private.tour_number(action->'rotationX',-90,90)
   or not spatial_private.tour_number(action->'rotationY',-360,360)) then return false; end if;
  if typ='framing' and not spatial_private.tour_number(action->'zoom',1,2) then return false; end if;
  if action ? 'transition' and action->>'transition' not in ('smooth','direct','fade') then return false; end if;
 end loop;
 return true;
end $$;

create function spatial_private.tour_track_cues_valid(cues jsonb,duration integer) returns boolean
 language plpgsql immutable set search_path='' as $$
declare cue jsonb;
begin
 if cues is null then return true; end if;
 if jsonb_typeof(cues)<>'array' or jsonb_array_length(cues)>192 then return false; end if;
 for cue in select value from jsonb_array_elements(cues) loop
  if not spatial_private.tour_number(cue->'atMs',0,duration)
   or not spatial_private.tour_number(cue->'horizontalDegrees',-45,45)
   or not spatial_private.tour_number(cue->'verticalDegrees',-20,20)
   or not spatial_private.tour_number(cue->'speedDegreesPerSecond',1,10) then return false; end if;
  if cue ? 'zoom' and (not spatial_private.tour_number(cue#>'{zoom,level}',1.1,1.8)
   or not spatial_private.tour_number(cue#>'{zoom,inMs}',400,5000)
   or not spatial_private.tour_number(cue#>'{zoom,holdMs}',0,10000)
   or not spatial_private.tour_number(cue#>'{zoom,outMs}',400,5000)) then return false; end if;
 end loop;
 return true;
end $$;

create function spatial_private.tour_asset_content_approved(p_asset_id uuid,p_content_sha256 text) returns boolean
 language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.guided_tour_media m join public.guided_tour_reviews r on r.asset_id=m.id
  where m.id=p_asset_id and r.approved and r.content_sha256=p_content_sha256
   and r.checksum=m.checksum and r.script_sha256=m.script_sha256 and r.captions_sha256=m.captions_sha256)
$$;

create function spatial_private.tour_validate_version(p_tour_id uuid,p_version_id uuid,p_variants jsonb,p_check_fresh boolean default true)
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
  'counts',jsonb_build_object('stops',total,'locations_ready',locations,'sequences_valid',sequences,'scripts_ready',scripts,
   'required_assets',total*jsonb_array_length(p_variants),'approved_assets',assets),'variants',p_variants);
end $$;

create function spatial_private.tour_validate(p_tour_id uuid,p_expected_revision bigint,p_variants jsonb,p_phased boolean)
 returns jsonb language plpgsql stable security definer set search_path='' as $$
declare t public.guided_tours%rowtype; variants jsonb;
begin
 if not spatial_private.tour_owner(p_tour_id) then raise exception 'Tour unavailable.' using errcode='42501'; end if;
 select * into t from public.guided_tours where id=p_tour_id;
 variants:=spatial_private.tour_variants(p_variants,p_phased);
 if t.draft_revision is distinct from p_expected_revision then return jsonb_build_object('ready',false,'revision',t.draft_revision,
  'blockers',jsonb_build_array(jsonb_build_object('code','revision_conflict','message','Reload the latest saved draft before publishing.'))); end if;
 return spatial_private.tour_validate_version(t.id,t.draft_version_id,variants,true);
end $$;
create function public.guided_tour_validate(p_tour_id uuid,p_expected_revision bigint,p_variants jsonb default null,p_phased boolean default false)
 returns jsonb language sql stable security invoker set search_path='' as $$
 select spatial_private.tour_validate(p_tour_id,p_expected_revision,p_variants,p_phased)
$$;

create function spatial_private.tour_project(value jsonb,keys text[]) returns jsonb
 language sql immutable set search_path='' as $$
 select coalesce(jsonb_object_agg(k,value->k),'{}') from unnest(keys) k where value ? k
$$;
create function spatial_private.tour_public_timings(timings jsonb,variants jsonb) returns jsonb
 language plpgsql immutable set search_path='' as $$
declare result jsonb:='{}'; variant jsonb; lang text; voice text;
begin
 for variant in select value from jsonb_array_elements(variants) loop
  lang:=variant->>'language'; voice:=variant->>'voice';
  if timings#>array[lang,voice] is not null then
   if not result ? lang then result:=jsonb_set(result,array[lang],'{}'); end if;
   result:=jsonb_set(result,array[lang,voice],spatial_private.tour_project(timings#>array[lang,voice],
    array['atMs','reviewed','assetId','assetChecksum','scriptHash']));
  end if;
 end loop;
 return result;
end $$;
create function spatial_private.tour_public_sequence(seq jsonb,variants jsonb) returns jsonb
 language plpgsql immutable set search_path='' as $$
declare points jsonb:='[]'; actions jsonb:='[]'; point jsonb; action jsonb; p jsonb; a jsonb;
begin
 for point in select value from jsonb_array_elements(seq->'points') loop
  p:=spatial_private.tour_project(point,array['id','name','reviewed','holdMs','transition','cueMs','waitForNarration']);
  p:=p||jsonb_build_object('viewpoint',spatial_private.tour_project(point->'viewpoint',array['buildingId','scanId','floorId','modelId','sweepId',
   'rotationX','rotationY','positionX','positionY','positionZ','positionSource','sourceEquipmentId']));
  if point ? 'rotation' then p:=p||jsonb_build_object('rotation',spatial_private.tour_project(point->'rotation',array['enabled','angle','direction','durationMs','speed'])); end if;
  if point ? 'startOrientation' then p:=p||jsonb_build_object('startOrientation',spatial_private.tour_project(point->'startOrientation',array['x','y'])); end if;
  if point ? 'endOrientation' then p:=p||jsonb_build_object('endOrientation',spatial_private.tour_project(point->'endOrientation',array['x','y'])); end if;
  if point ? 'framing' then p:=p||jsonb_build_object('framing',spatial_private.tour_project(point->'framing',array['zoom'])); end if;
  if point ? 'cueTimings' then p:=p||jsonb_build_object('cueTimings',spatial_private.tour_public_timings(point->'cueTimings',variants)); end if;
  points:=points||jsonb_build_array(p);
 end loop;
 for action in select value from jsonb_array_elements(seq->'actions') loop
  a:=spatial_private.tour_project(action,array['id','type','pointId','angle','direction','durationMs','speed','rotationX','rotationY','zoom','atMs','transition','sync']);
  if action ? 'cueTimings' then a:=a||jsonb_build_object('cueTimings',spatial_private.tour_public_timings(action->'cueTimings',variants)); end if;
  actions:=actions||jsonb_build_array(a);
 end loop;
 return jsonb_build_object('movementType',seq->>'movementType','points',points,'actions',actions);
end $$;

create function spatial_private.tour_build_manifest(p_tour_id uuid,p_version_id uuid,p_variants jsonb) returns jsonb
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
 return jsonb_build_object('tourId',t.id,'versionId',v.id,'versionNumber',v.version_number,'mode',t.mode,'title',t.title,
  'scanId',t.scan_id,'modelId',t.model_id,'publishedAt',v.published_at,'variants',p_variants,'stops',stops);
end $$;
create function spatial_private.tour_publish(p_tour_id uuid,p_expected_revision bigint,p_variants jsonb,p_phased boolean)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.guided_tours%rowtype; draft public.guided_tour_versions%rowtype; vid uuid; variants jsonb; validation jsonb; new_manifest jsonb;
begin
 select * into t from public.guided_tours where id=p_tour_id;
 if not found or not spatial_private.tour_owner(t.id) then raise exception 'Tour unavailable.' using errcode='42501'; end if;
 perform id from public.spatial_scans where id=t.scan_id for update;
 select * into t from public.guided_tours where id=p_tour_id for update;
 if t.draft_revision is distinct from p_expected_revision then return jsonb_build_object('status','conflict','revision',t.draft_revision,
  'blockers',jsonb_build_array(jsonb_build_object('code','revision_conflict','message','Reload the latest saved draft before publishing.'))); end if;
 variants:=spatial_private.tour_variants(p_variants,p_phased);
 -- Freeze all rows whose state authorizes this transaction until pointer commit.
 perform id from public.spatial_buildings where id=t.building_id for share;
 perform id from public.spatial_floors where building_id=t.building_id for share;
 perform id from public.spatial_spaces where building_id=t.building_id for share;
 perform id from public.spatial_equipment where building_id=t.building_id for share;
 perform id from public.guided_tour_media where tour_id=t.id for share;
 perform scan_id from spatial_private.guided_tour_model_catalog where scan_id=t.scan_id for share;
 validation:=spatial_private.tour_validate_version(t.id,t.draft_version_id,variants,true);
 if validation->'ready' is distinct from 'true'::jsonb then return validation||jsonb_build_object('status','blocked'); end if;
 select * into draft from public.guided_tour_versions where id=t.draft_version_id;
 insert into public.guided_tour_versions(tour_id,version_number,status,created_by,published_at,source_revision,document,
  document_sha256,publication_variants)
 values(t.id,(select coalesce(max(version_number),0)+1 from public.guided_tour_versions where tour_id=t.id),
  'published',auth.uid(),now(),t.draft_revision,draft.document,draft.document_sha256,variants) returning id into vid;
 perform spatial_private.tour_materialize(vid,t.id,draft.document);
 new_manifest:=spatial_private.tour_build_manifest(t.id,vid,variants);
 update public.guided_tour_versions set manifest=new_manifest where id=vid;
 update public.guided_tours set is_default=false where scan_id=t.scan_id and is_default and id<>t.id;
 update public.guided_tours set published_version_id=vid,is_default=true,unpublished_at=null,updated_at=now(),updated_by=auth.uid() where id=t.id;
 return jsonb_build_object('status','published','version_id',vid,'version_number',new_manifest->'versionNumber','manifest',new_manifest,'blockers','[]'::jsonb);
end $$;
create function public.guided_tour_publish(p_tour_id uuid,p_expected_revision bigint,p_variants jsonb default null,p_phased boolean default false)
 returns jsonb language sql security invoker set search_path='' as $$
 select spatial_private.tour_publish(p_tour_id,p_expected_revision,p_variants,p_phased)
$$;
create function spatial_private.tour_history(p_tour_id uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
begin
 if not spatial_private.tour_owner(p_tour_id) then raise exception 'Tour unavailable.' using errcode='42501'; end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',v.id,'version_id',v.id,'version_number',v.version_number,
  'source_revision',v.source_revision,'published_at',v.published_at,'variants',v.publication_variants,
  'revoked_at',v.revoked_at,'revoked_reason',v.revoked_reason,'status',case when v.revoked_at is null then 'published' else 'revoked' end,
  'is_current',v.id=t.published_version_id) order by v.version_number desc),'[]')
  from public.guided_tour_versions v join public.guided_tours t on t.id=v.tour_id
  where v.tour_id=p_tour_id and v.published_at is not null);
end $$;
create function public.guided_tour_history(p_tour_id uuid) returns jsonb
 language sql stable security invoker set search_path='' as $$ select spatial_private.tour_history(p_tour_id) $$;
create function spatial_private.tour_unpublish(p_tour_id uuid,p_expected_revision bigint) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare t public.guided_tours%rowtype;
begin
 select * into t from public.guided_tours where id=p_tour_id for update;
 if not found or not spatial_private.tour_owner(t.id) then raise exception 'Tour unavailable.' using errcode='42501'; end if;
 if t.draft_revision is distinct from p_expected_revision then return jsonb_build_object('status','conflict','revision',t.draft_revision); end if;
 update public.guided_tours set published_version_id=null,unpublished_at=now(),updated_at=now(),updated_by=auth.uid() where id=t.id;
 return jsonb_build_object('status','unpublished','previous_version_id',t.published_version_id);
end $$;
create function public.guided_tour_unpublish(p_tour_id uuid,p_expected_revision bigint) returns jsonb
 language sql security invoker set search_path='' as $$ select spatial_private.tour_unpublish(p_tour_id,p_expected_revision) $$;
create function spatial_private.tour_rollback(p_tour_id uuid,p_version_id uuid,p_expected_revision bigint) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare t public.guided_tours%rowtype; v public.guided_tour_versions%rowtype; validation jsonb;
begin
 select * into t from public.guided_tours where id=p_tour_id;
 if not found or not spatial_private.tour_owner(t.id) then raise exception 'Tour unavailable.' using errcode='42501'; end if;
 perform id from public.spatial_scans where id=t.scan_id for update;
 select * into t from public.guided_tours where id=p_tour_id for update;
 if t.draft_revision is distinct from p_expected_revision then return jsonb_build_object('status','conflict','revision',t.draft_revision); end if;
 select * into v from public.guided_tour_versions where id=p_version_id and tour_id=t.id and published_at is not null and revoked_at is null;
 if not found then raise exception 'Approved historical version unavailable.' using errcode='22023'; end if;
 validation:=spatial_private.tour_validate_version(t.id,v.id,v.publication_variants,false);
 if validation->'ready' is distinct from 'true'::jsonb then return validation||jsonb_build_object('status','blocked'); end if;
 update public.guided_tours set is_default=false where scan_id=t.scan_id and is_default and id<>t.id;
 update public.guided_tours set published_version_id=v.id,is_default=true,unpublished_at=null,updated_at=now(),updated_by=auth.uid() where id=t.id;
 return jsonb_build_object('status','rolled_back','version_id',v.id,'version_number',v.version_number,'manifest',v.manifest,'blockers','[]'::jsonb);
end $$;
create function public.guided_tour_rollback(p_tour_id uuid,p_version_id uuid,p_expected_revision bigint) returns jsonb
 language sql security invoker set search_path='' as $$ select spatial_private.tour_rollback(p_tour_id,p_version_id,p_expected_revision) $$;
create function spatial_private.tour_revoke(p_tour_id uuid,p_version_id uuid,p_reason text) returns jsonb
 language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.guided_tours where id=p_tour_id for update;
 if not spatial_private.tour_owner(p_tour_id) then raise exception 'Tour unavailable.' using errcode='42501'; end if;
 if length(trim(coalesce(p_reason,''))) not between 1 and 1000 then raise exception 'Provide the urgent revocation reason.' using errcode='22023'; end if;
 update public.guided_tour_versions set revoked_at=now(),revoked_reason=p_reason
  where id=p_version_id and tour_id=p_tour_id and published_at is not null;
 if not found then raise exception 'Published version unavailable.' using errcode='22023'; end if;
 update public.guided_tours set published_version_id=null,unpublished_at=now(),updated_at=now(),updated_by=auth.uid()
  where id=p_tour_id and published_version_id=p_version_id;
 return jsonb_build_object('status','revoked','version_id',p_version_id);
end $$;
create function public.guided_tour_revoke_version(p_tour_id uuid,p_version_id uuid,p_reason text) returns jsonb
 language sql security invoker set search_path='' as $$ select spatial_private.tour_revoke(p_tour_id,p_version_id,p_reason) $$;

-- Public reads return a previously published immutable projection only. A pinned
-- version remains usable after normal republish/unpublish, but urgent revocation,
-- source privacy changes or asset withdrawal stop the next manifest/media request.
create function spatial_private.tour_published(p_scan_id uuid,p_model_id text,p_version_id uuid,p_tour_id uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare t public.guided_tours%rowtype; v public.guided_tour_versions%rowtype; validation jsonb;
begin
 if p_tour_id is null and p_version_id is not null then
  select a.* into t from public.guided_tours a join public.guided_tour_versions pinned on pinned.tour_id=a.id
   where pinned.id=p_version_id and a.scan_id=p_scan_id and a.model_id=p_model_id;
 elsif p_tour_id is null then
  select * into t from public.guided_tours where scan_id=p_scan_id and model_id=p_model_id and is_default;
 else select * into t from public.guided_tours where id=p_tour_id and scan_id=p_scan_id and model_id=p_model_id; end if;
 if t.id is null then return null; end if;
 select * into v from public.guided_tour_versions where id=coalesce(p_version_id,t.published_version_id) and tour_id=t.id
  and published_at is not null and status='published' and revoked_at is null and manifest is not null;
 if v.id is null then return null; end if;
 validation:=spatial_private.tour_validate_version(t.id,v.id,v.publication_variants,false);
 if validation->'ready' is distinct from 'true'::jsonb then return null; end if;
 return v.manifest;
end $$;
create function public.guided_tour_published(p_scan_id uuid,p_model_id text,p_version_id uuid default null,p_tour_id uuid default null) returns jsonb
 language sql stable security invoker set search_path='' as $$ select spatial_private.tour_published(p_scan_id,p_model_id,p_version_id,p_tour_id) $$;
-- List only current, playable publications for the visitor's Matterport model.
-- The same publication validation used by the player filters withdrawn sources.
create function spatial_private.tour_public_list(p_scan_id uuid,p_model_id text) returns jsonb
 language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
  'tourId',t.id,'title',t.title,'description',t.description,
  'versionId',v.id,'stopCount',jsonb_array_length(coalesce(v.manifest->'stops','[]'::jsonb)))
  order by t.is_default desc,t.title,t.id),'[]'::jsonb)
 from public.guided_tours t
 join public.guided_tour_versions v on v.id=t.published_version_id and v.tour_id=t.id
 where t.scan_id=p_scan_id and t.model_id=p_model_id and t.published_version_id is not null
  and spatial_private.tour_published(p_scan_id,p_model_id,v.id,t.id) is not null
 $$;
create function public.guided_tour_public_list(p_scan_id uuid,p_model_id text) returns jsonb
 language sql stable security invoker set search_path='' as $$ select spatial_private.tour_public_list(p_scan_id,p_model_id) $$;
create function spatial_private.tour_playback_asset(p_version_id uuid,p_asset_id uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare t public.guided_tours%rowtype; v public.guided_tour_versions%rowtype; m public.guided_tour_media%rowtype; manifest jsonb;
begin
 select * into v from public.guided_tour_versions where id=p_version_id and published_at is not null and revoked_at is null;
 select * into t from public.guided_tours where id=v.tour_id;
 if v.id is null then return null; end if;
 manifest:=spatial_private.tour_published(t.scan_id,t.model_id,v.id,t.id);
 if manifest is null or not exists(select 1 from jsonb_array_elements(v.document->'resolved_stops') s,
  jsonb_array_elements(v.publication_variants) variant where s#>>array['media',variant->>'language',variant->>'voice']=p_asset_id::text) then return null; end if;
 select * into m from public.guided_tour_media where id=p_asset_id and tour_id=t.id and approval_status='approved' and revoked_at is null;
 if m.id is null then return null; end if;
 return jsonb_build_object('id',m.id,'bucket',m.published_storage_bucket,'path',m.published_storage_path,'checksum',m.checksum,'mime_type',m.media_type,'duration_ms',m.duration_ms);
end $$;
create function public.guided_tour_playback_asset(p_version_id uuid,p_asset_id uuid) returns jsonb
 language sql stable security invoker set search_path='' as $$ select spatial_private.tour_playback_asset(p_version_id,p_asset_id) $$;

create function spatial_private.tour_public_status(p_version_id uuid) returns jsonb
 language sql stable security definer set search_path='' as $$
 select jsonb_build_object('available',exists(
  select 1 from public.guided_tour_versions v join public.guided_tours t on t.id=v.tour_id
  join public.spatial_buildings b on b.id=t.building_id and b.public_published
  join public.spatial_scans scan on scan.id=t.scan_id and scan.building_id=t.building_id and scan.model_id=t.model_id
  where v.id=p_version_id and v.status='published' and v.published_at is not null and v.revoked_at is null and v.manifest is not null
   and not exists(select 1 from public.guided_tour_stops s
    left join public.spatial_floors f on f.id=s.floor_id and f.building_id=t.building_id
    where s.version_id=v.id and (not coalesce(f.public_published,false)
     or not spatial_private.tour_sweep_valid(t.scan_id,t.model_id,s.sweep_id,s.floor_id)
     or spatial_private.tour_source(t.id,s.payload) is distinct from s.source_snapshot
     or not spatial_private.tour_sequence_valid(t.id,s.payload)
     or (s.room_id is not null and not exists(select 1 from public.spatial_spaces r where r.id=s.room_id
      and r.building_id=t.building_id and r.floor_id=s.floor_id and r.public_published and r.archived_at is null))
     or (s.equipment_id is not null and not spatial_private.equipment_is_public(s.equipment_id))))
   and not exists(select 1 from public.guided_tour_stops s cross join jsonb_array_elements(v.publication_variants) variant
    left join public.guided_tour_media m on m.id=spatial_private.tour_uuid(s.payload#>>array['media',variant->>'language',variant->>'voice'])
    where s.version_id=v.id and (m.id is null or m.tour_id<>t.id or m.stable_stop_id<>s.stable_stop_id
     or m.language_code<>variant->>'language' or m.voice_profile<>variant->>'voice'
     or m.approval_status<>'approved' or m.revoked_at is not null or m.approved_at is null
     or m.script_sha256 is distinct from spatial_private.tour_sha256(s.payload#>>array['tracks',variant->>'language','narration'])
     or not spatial_private.tour_asset_content_approved(m.id,spatial_private.tour_content_hash(s.payload#>array['tracks',variant->>'language']))
     or not exists(select 1 from storage.objects o where o.bucket_id=m.published_storage_bucket and o.name=m.published_storage_path)))) )
$$;
create function public.guided_tour_public_status(p_version_id uuid) returns jsonb
 language sql stable security invoker set search_path='' as $$ select spatial_private.tour_public_status(p_version_id) $$;

create function spatial_private.tour_save_poi(p_scan_id uuid,p_model_id text,p_poi_id text,p_payload jsonb,p_expected_revision bigint) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare scan public.spatial_scans%rowtype; poi public.guided_tour_pois%rowtype;
begin
 select * into scan from public.spatial_scans where id=p_scan_id and model_id=p_model_id for update;
 if not found or auth.uid() is null or not spatial_private.can_access(scan.building_id,true,true) then
  raise exception 'POI workspace unavailable.' using errcode='42501'; end if;
 if p_payload->>'id' is distinct from p_poi_id or not spatial_private.tour_poi_shape(p_payload,p_scan_id,p_model_id,scan.building_id)
  then raise exception 'Invalid POI metadata, floor or viewpoint configuration.' using errcode='22023'; end if;
 select * into poi from public.guided_tour_pois where scan_id=p_scan_id and stable_poi_id=p_poi_id for update;
 if coalesce(poi.revision,0) is distinct from p_expected_revision then return jsonb_build_object('status','conflict','revision',coalesce(poi.revision,0),'payload',poi.payload); end if;
 insert into public.guided_tour_pois(building_id,scan_id,model_id,stable_poi_id,payload,updated_by)
 values(scan.building_id,p_scan_id,p_model_id,p_poi_id,p_payload,auth.uid()) on conflict(scan_id,stable_poi_id) do update
 set payload=excluded.payload,revision=guided_tour_pois.revision+1,updated_at=now(),updated_by=auth.uid() returning * into poi;
 return jsonb_build_object('status','saved','revision',poi.revision,'payload',poi.payload);
end $$;
create function public.guided_tour_save_poi(p_scan_id uuid,p_model_id text,p_poi_id text,p_payload jsonb,p_expected_revision bigint) returns jsonb
 language sql security invoker set search_path='' as $$ select spatial_private.tour_save_poi(p_scan_id,p_model_id,p_poi_id,p_payload,p_expected_revision) $$;

-- Prevent published snapshots and all saved revisions from being changed even
-- by an accidentally widened table grant. Only first manifest attachment and
-- explicit revocation metadata may update a version; their RPCs are restricted.
create function spatial_private.tour_version_immutable() returns trigger
 language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then
  if exists(select 1 from public.guided_tours where id=old.tour_id) then raise exception 'Saved tour versions are immutable.' using errcode='55000'; end if;
  return old;
 end if;
 if (to_jsonb(new)-array['manifest','revoked_at','revoked_reason']) is distinct from (to_jsonb(old)-array['manifest','revoked_at','revoked_reason'])
  or (old.manifest is not null and new.manifest is distinct from old.manifest) then
  raise exception 'Saved tour versions are immutable.' using errcode='55000'; end if;
 return new;
end $$;
create trigger guided_tour_version_immutable before update or delete on public.guided_tour_versions
 for each row execute function spatial_private.tour_version_immutable();
create function spatial_private.tour_content_immutable() returns trigger
 language plpgsql set search_path='' as $$
begin
 if exists(select 1 from public.guided_tour_versions where id=old.version_id) then
  raise exception 'Saved tour stops are immutable; save a new revision.' using errcode='55000'; end if;
 return old;
end $$;
create trigger guided_tour_stop_immutable before update or delete on public.guided_tour_stops
 for each row execute function spatial_private.tour_content_immutable();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('guided-tour-drafts','guided-tour-drafts',false,30000000,array['audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/webm']),
 ('guided-tour-published','guided-tour-published',false,30000000,array['audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/webm'])
 on conflict(id) do nothing;
create function spatial_private.tour_storage_owner(p_path text) returns boolean
 language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and spatial_private.can_access(spatial_private.tour_uuid(split_part(p_path,'/',1)),true,true)
$$;
create function spatial_private.tour_storage_mutable(p_bucket text,p_path text) returns boolean
 language sql stable security definer set search_path='' as $$
 select spatial_private.tour_storage_owner(p_path) and not exists(select 1 from public.guided_tour_media
  where storage_bucket=p_bucket and storage_path=p_path)
$$;
drop policy guided_tour_audio_owner_select on storage.objects;
drop policy guided_tour_audio_owner_insert on storage.objects;
drop policy guided_tour_audio_owner_update on storage.objects;
drop policy guided_tour_audio_owner_delete on storage.objects;
create policy guided_tour_storage_owner_select on storage.objects for select to authenticated
 using(bucket_id in ('guided-tour-audio','guided-tour-drafts','guided-tour-published') and spatial_private.tour_storage_owner(name));
create policy guided_tour_storage_owner_insert on storage.objects for insert to authenticated
 with check(bucket_id='guided-tour-drafts' and spatial_private.tour_storage_owner(name));
create policy guided_tour_storage_owner_update on storage.objects for update to authenticated
 using(bucket_id='guided-tour-drafts' and spatial_private.tour_storage_mutable(bucket_id,name))
 with check(bucket_id='guided-tour-drafts' and spatial_private.tour_storage_mutable(bucket_id,name));
create policy guided_tour_storage_owner_delete on storage.objects for delete to authenticated
 using(bucket_id='guided-tour-drafts' and spatial_private.tour_storage_mutable(bucket_id,name));

-- Definer functions are isolated in the private schema. Public functions are
-- invoker wrappers; all default EXECUTE privileges are explicitly revoked.
do $$ declare f record; begin
 for f in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where (n.nspname='spatial_private' and p.proname like 'tour_%') or (n.nspname='public' and p.proname like 'guided_tour_%') loop
  execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
 end loop;
end $$;
grant execute on function
 spatial_private.tour_get_draft(uuid,text,uuid),public.guided_tour_get_draft(uuid,text,uuid),
 spatial_private.tour_create(uuid,text,text,uuid,text),public.guided_tour_create(uuid,text,text,uuid,text),
 spatial_private.tour_save(uuid,bigint,jsonb,uuid,text,integer,integer),public.guided_tour_save_draft(uuid,bigint,jsonb,uuid),
 public.guided_tour_import_draft(uuid,bigint,jsonb,text,integer,integer,uuid),
 spatial_private.tour_register_media(uuid,jsonb),public.guided_tour_register_media(uuid,jsonb),
 spatial_private.tour_review_media(uuid,boolean,text,text),public.guided_tour_review_media(uuid,boolean,text,text),
 public.guided_tour_list_media(uuid),spatial_private.tour_owner(uuid),
 spatial_private.tour_validate(uuid,bigint,jsonb,boolean),public.guided_tour_validate(uuid,bigint,jsonb,boolean),
 spatial_private.tour_publish(uuid,bigint,jsonb,boolean),public.guided_tour_publish(uuid,bigint,jsonb,boolean),
 spatial_private.tour_history(uuid),public.guided_tour_history(uuid),
 spatial_private.tour_unpublish(uuid,bigint),public.guided_tour_unpublish(uuid,bigint),
 spatial_private.tour_rollback(uuid,uuid,bigint),public.guided_tour_rollback(uuid,uuid,bigint),
 spatial_private.tour_revoke(uuid,uuid,text),public.guided_tour_revoke_version(uuid,uuid,text),
 spatial_private.tour_save_poi(uuid,text,text,jsonb,bigint),public.guided_tour_save_poi(uuid,text,text,jsonb,bigint),
 spatial_private.tour_storage_owner(text),spatial_private.tour_storage_mutable(text,text)
 to authenticated;
grant execute on function spatial_private.tour_published(uuid,text,uuid,uuid),public.guided_tour_published(uuid,text,uuid,uuid),
 spatial_private.tour_public_list(uuid,text),public.guided_tour_public_list(uuid,text),
 spatial_private.tour_playback_asset(uuid,uuid),public.guided_tour_playback_asset(uuid,uuid) to anon,authenticated;
grant execute on function spatial_private.tour_public_status(uuid),public.guided_tour_public_status(uuid) to anon,authenticated;
grant usage on schema spatial_private to anon,service_role;
grant execute on function spatial_private.tour_record_verification(text,jsonb),public.guided_tour_record_verification(text,jsonb) to service_role;
grant select on public.guided_tours,public.guided_tour_versions,public.guided_tour_stops,public.guided_tour_translations,
 public.guided_tour_media,public.guided_tour_viewpoints,public.guided_tour_actions,public.guided_tour_reviews to service_role;
grant select on public.guided_tour_pois to service_role;
-- Only metadata is broadcast; draft documents and media remain outside Realtime.
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(
  select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='guided_tours') then
  alter publication supabase_realtime add table public.guided_tours;
 end if;
end $$;
notify pgrst,'reload schema';
commit;
