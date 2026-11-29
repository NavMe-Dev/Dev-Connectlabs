create or replace function spatial_private.tour_public_status(p_version_id uuid) returns jsonb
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
    where s.version_id=v.id and coalesce(v.document#>>'{draft,playbackMode}','recorded')<>'browser-speech' and (m.id is null or m.tour_id<>t.id or m.stable_stop_id<>s.stable_stop_id
     or m.language_code<>variant->>'language' or m.voice_profile<>variant->>'voice'
     or m.approval_status<>'approved' or m.revoked_at is not null or m.approved_at is null
     or m.script_sha256 is distinct from spatial_private.tour_sha256(s.payload#>>array['tracks',variant->>'language','narration'])
     or not spatial_private.tour_asset_content_approved(m.id,spatial_private.tour_content_hash(s.payload#>array['tracks',variant->>'language']))
     or not exists(select 1 from storage.objects o where o.bucket_id=m.published_storage_bucket and o.name=m.published_storage_path)))) )
$$;
