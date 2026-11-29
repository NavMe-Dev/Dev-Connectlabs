-- Proposed additive schema for narrated tours. Do not apply to production
-- until ConnectLabs approves the migration and publication workflow.
begin;
set local lock_timeout = '5s';

create table public.guided_tours (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references public.spatial_buildings(id) on delete cascade,
  scan_id uuid not null references public.spatial_scans(id) on delete cascade,
  model_id text not null,
  mode text not null check (mode in ('quick','complete')),
  title text not null default 'Guided Tour',
  published_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (scan_id, mode),
  check (length(trim(model_id)) = 11)
);
create table public.guided_tour_versions (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.guided_tours(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  status text not null default 'draft' check (status in ('draft','approved','published','retired')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  unique (tour_id, version_number),
  unique (id, tour_id)
);
alter table public.guided_tours add constraint guided_tours_published_version_fk
  foreign key (published_version_id, id)
  references public.guided_tour_versions(id, tour_id) deferrable initially immediate;

create table public.guided_tour_media (
  id uuid primary key default gen_random_uuid(),
  tour_id uuid not null references public.guided_tours(id) on delete cascade,
  language_code text not null check (language_code in ('en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR')),
  storage_path text not null unique,
  media_type text not null check (media_type in ('audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/webm')),
  duration_ms integer not null check (duration_ms > 0),
  checksum text,
  approval_status text not null default 'draft' check (approval_status in ('draft','approved','rejected')),
  created_at timestamptz not null default now(),
  check (length(trim(storage_path)) > 0)
);

create table public.guided_tour_stops (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.guided_tour_versions(id) on delete cascade,
  sequence integer not null check (sequence > 0),
  building_id uuid not null references public.spatial_buildings(id) on delete cascade,
  scan_id uuid not null references public.spatial_scans(id) on delete cascade,
  floor_id uuid not null references public.spatial_floors(id),
  room_id uuid references public.spatial_spaces(id),
  equipment_id uuid references public.spatial_equipment(id),
  model_id text not null,
  sweep_id text not null,
  rotation_x double precision not null check (rotation_x between -90 and 90),
  rotation_y double precision not null check (rotation_y between -360 and 360),
  location_approved boolean not null default false,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (version_id, sequence),
  check (length(trim(sweep_id)) > 0)
);

create table public.guided_tour_translations (
  id uuid primary key default gen_random_uuid(),
  stop_id uuid not null references public.guided_tour_stops(id) on delete cascade,
  language_code text not null check (language_code in ('en-US','es-US','fr-FR','ar','zh-CN','ja-JP','pt-BR')),
  title text not null,
  description text not null,
  narration_script text not null,
  audio_description text not null default '',
  captions jsonb not null default '[]'::jsonb check (jsonb_typeof(captions) = 'array'),
  audio_asset_id uuid references public.guided_tour_media(id),
  approval_status text not null default 'draft' check (approval_status in ('draft','approved','rejected')),
  unique (stop_id, language_code),
  check (length(trim(title)) > 0 and length(trim(narration_script)) > 0)
);

create table public.guided_tour_camera_cues (
  id uuid primary key default gen_random_uuid(),
  translation_id uuid not null references public.guided_tour_translations(id) on delete cascade,
  at_ms integer not null check (at_ms >= 0),
  horizontal_degrees double precision not null check (horizontal_degrees between -90 and 90),
  vertical_degrees double precision not null check (vertical_degrees between -30 and 30),
  speed_degrees_per_second double precision not null check (speed_degrees_per_second > 0),
  unique (translation_id, at_ms)
);

create index guided_tour_versions_tour_idx on public.guided_tour_versions(tour_id);
create index guided_tour_stops_version_idx on public.guided_tour_stops(version_id, sequence);
create index guided_tour_translations_stop_idx on public.guided_tour_translations(stop_id, language_code);
create index guided_tour_media_tour_idx on public.guided_tour_media(tour_id, approval_status);

create function spatial_private.can_manage_guided_tour(p_tour_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.guided_tours t where t.id = p_tour_id
    and spatial_private.can_access(t.building_id, true));
$$;
revoke all on function spatial_private.can_manage_guided_tour(uuid) from public, anon;
grant execute on function spatial_private.can_manage_guided_tour(uuid) to authenticated;

alter table public.guided_tours enable row level security;
alter table public.guided_tour_versions enable row level security;
alter table public.guided_tour_stops enable row level security;
alter table public.guided_tour_translations enable row level security;
alter table public.guided_tour_camera_cues enable row level security;
alter table public.guided_tour_media enable row level security;

create policy guided_tours_owner on public.guided_tours for all to authenticated
  using (spatial_private.can_access(building_id, true))
  with check (spatial_private.can_access(building_id, true));
create policy guided_tour_versions_owner on public.guided_tour_versions for all to authenticated
  using (spatial_private.can_manage_guided_tour(tour_id))
  with check (spatial_private.can_manage_guided_tour(tour_id));
create policy guided_tour_stops_owner on public.guided_tour_stops for all to authenticated
  using (exists (select 1 from public.guided_tour_versions v where v.id = version_id
    and spatial_private.can_manage_guided_tour(v.tour_id)))
  with check (exists (select 1 from public.guided_tour_versions v where v.id = version_id
    and spatial_private.can_manage_guided_tour(v.tour_id)));
create policy guided_tour_translations_owner on public.guided_tour_translations for all to authenticated
  using (exists (select 1 from public.guided_tour_stops s join public.guided_tour_versions v on v.id = s.version_id
    where s.id = stop_id and spatial_private.can_manage_guided_tour(v.tour_id)))
  with check (exists (select 1 from public.guided_tour_stops s join public.guided_tour_versions v on v.id = s.version_id
    where s.id = stop_id and spatial_private.can_manage_guided_tour(v.tour_id)));
create policy guided_tour_cues_owner on public.guided_tour_camera_cues for all to authenticated
  using (exists (select 1 from public.guided_tour_translations tr join public.guided_tour_stops s on s.id = tr.stop_id
    join public.guided_tour_versions v on v.id = s.version_id
    where tr.id = translation_id and spatial_private.can_manage_guided_tour(v.tour_id)))
  with check (exists (select 1 from public.guided_tour_translations tr join public.guided_tour_stops s on s.id = tr.stop_id
    join public.guided_tour_versions v on v.id = s.version_id
    where tr.id = translation_id and spatial_private.can_manage_guided_tour(v.tour_id)));
create policy guided_tour_media_owner on public.guided_tour_media for all to authenticated
  using (spatial_private.can_manage_guided_tour(tour_id))
  with check (spatial_private.can_manage_guided_tour(tour_id));

-- Recordings remain private. The path starts with the owning building UUID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('guided-tour-audio','guided-tour-audio',false,30000000,
  array['audio/mpeg','audio/mp4','audio/wav','audio/ogg','audio/webm'])
on conflict (id) do nothing;
create policy guided_tour_audio_owner_select on storage.objects for select to authenticated
  using (bucket_id = 'guided-tour-audio' and spatial_private.can_access((storage.foldername(name))[1]::uuid, true));
create policy guided_tour_audio_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'guided-tour-audio' and spatial_private.can_access((storage.foldername(name))[1]::uuid, true));
create policy guided_tour_audio_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'guided-tour-audio' and spatial_private.can_access((storage.foldername(name))[1]::uuid, true))
  with check (bucket_id = 'guided-tour-audio' and spatial_private.can_access((storage.foldername(name))[1]::uuid, true));
create policy guided_tour_audio_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'guided-tour-audio' and spatial_private.can_access((storage.foldername(name))[1]::uuid, true));

-- Public publication and read RPCs are intentionally absent from this draft
-- migration. Approval must first verify all seven translations, audio,
-- captions, location permissions, and version consistency server-side.
notify pgrst, 'reload schema';
commit;
