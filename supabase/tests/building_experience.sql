-- Transactional security test for the optional building exterior experience.
begin;
insert into auth.users(id,email,aud,role) values
 ('ae000000-0000-4000-8000-000000000001','model-owner@test.invalid','authenticated','authenticated'),
 ('ae000000-0000-4000-8000-000000000002','model-outsider@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name) values
 ('be000000-0000-4000-8000-000000000001','ae000000-0000-4000-8000-000000000001','Exterior fixture');

set local role authenticated;
select set_config('request.jwt.claim.sub','ae000000-0000-4000-8000-000000000001',true);
insert into public.spatial_building_experiences(
 building_id,representation_type,model_path,model_filename,model_mime,model_verified,
 building_width,building_depth,floor_count
) values(
 'be000000-0000-4000-8000-000000000001','illustrative',
 'be000000-0000-4000-8000-000000000001/exterior.glb','PRIVATE-FILENAME.glb',
 'model/gltf-binary',false,9,5,12
);
insert into storage.objects(bucket_id,name) values(
 'spatial-models','be000000-0000-4000-8000-000000000001/exterior.glb'
);
do $$ declare payload jsonb; begin
 payload=public.spatial_public_experience(true);
 assert payload->'building_experiences'->0->>'building_width'='9','Owner preview omitted exterior config';
 assert payload::text not like '%PRIVATE-FILENAME%','Private model filename leaked';
 assert payload->'building_experiences'->0->>'model_path' is null,'Unverified model path leaked';
 assert payload->'building_experiences'->0->>'map_latitude' is null,'Unverified map coordinate leaked';
 assert not spatial_private.published_model('be000000-0000-4000-8000-000000000001/exterior.glb'),'Draft model readable';
 begin
  update public.spatial_building_experiences set
   map_latitude=35.21401,map_longitude=-80.84152,google_maps_enabled=true;
  raise exception 'Unverified map was enabled';
 exception when check_violation then null; end;
 update public.spatial_building_experiences set representation_type='model',model_verified=true;
 assert not spatial_private.published_model('be000000-0000-4000-8000-000000000001/exterior.glb'),'Private building model readable';
 update public.spatial_buildings set public_published=true where id='be000000-0000-4000-8000-000000000001';
 update public.spatial_building_experiences set
  map_latitude=35.21401,map_longitude=-80.84152,
  map_coordinates_verified=true,google_maps_enabled=true;
 payload=public.spatial_public_experience();
 assert payload->'building_experiences'->0->>'model_path'='be000000-0000-4000-8000-000000000001/exterior.glb','Verified model omitted';
 assert spatial_private.published_model('be000000-0000-4000-8000-000000000001/exterior.glb'),'Published model denied';
 assert payload->'building_experiences'->0->>'google_maps_enabled'='true','Verified map not enabled';
 assert payload->'building_experiences'->0->>'map_latitude'='35.21401','Verified latitude omitted';
end $$;

select set_config('request.jwt.claim.sub','ae000000-0000-4000-8000-000000000002',true);
do $$ begin
 assert not exists(select 1 from public.spatial_building_experiences),'Other owner reads config';
 update public.spatial_building_experiences set building_width=20; assert not found,'Other owner changed config';
 assert (select count(*)=1 from storage.objects where bucket_id='spatial-models'),'Published model not readable';
 begin insert into storage.objects(bucket_id,name) values('spatial-models','be000000-0000-4000-8000-000000000001/forged.glb');
  raise exception 'Other owner uploaded model'; exception when insufficient_privilege then null; end;
end $$;

reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 begin perform count(*) from public.spatial_building_experiences;
  raise exception 'Anonymous raw config read allowed'; exception when insufficient_privilege then null; end;
 assert public.spatial_public_experience()->'building_experiences'->0->>'building_width'='9','Anonymous safe projection denied';
 assert public.spatial_public_experience()::text not like '%PRIVATE-FILENAME%','Anonymous filename leak';
 assert public.spatial_public_experience()->'building_experiences'->0->>'map_longitude'='-80.84152','Anonymous verified map config denied';
 assert (select count(*)=1 from storage.objects where bucket_id='spatial-models'),'Anonymous published model denied';
 begin insert into storage.objects(bucket_id,name) values('spatial-models','forged.glb');
  raise exception 'Anonymous model upload allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'Building experience ownership, public projection, model verification and storage policies passed' as result;
rollback;
