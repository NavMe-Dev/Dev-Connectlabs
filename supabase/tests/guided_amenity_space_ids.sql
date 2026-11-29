-- Test-only records, rolled back after exercising owner and visitor access.
begin;
insert into auth.users(id, email, aud, role) values
  ('a6000000-0000-4000-8000-000000000011', 'tour-owner@test.invalid', 'authenticated', 'authenticated'),
  ('a6000000-0000-4000-8000-000000000012', 'tour-other@test.invalid', 'authenticated', 'authenticated');
insert into public.spatial_buildings(id, owner_id, name, public_published) values
  ('b6000000-0000-4000-8000-000000000011', 'a6000000-0000-4000-8000-000000000011', 'Tour test property', true);
insert into public.spatial_floors(id, building_id, name, floor_number, public_published) values
  ('f6000000-0000-4000-8000-000000000011', 'b6000000-0000-4000-8000-000000000011', 'Level 1', 1, true);

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a6000000-0000-4000-8000-000000000011', true);
do $$
declare
  bid uuid := 'b6000000-0000-4000-8000-000000000011';
  fid uuid := 'f6000000-0000-4000-8000-000000000011';
  sid uuid := 'c6000000-0000-4000-8000-000000000011';
  second_scan uuid := 'c6000000-0000-4000-8000-000000000012';
  cafe uuid := 'e6000000-0000-4000-8000-000000000011';
  lounge uuid := 'e6000000-0000-4000-8000-000000000012';
  draft uuid := 'e6000000-0000-4000-8000-000000000013';
  no_viewpoint uuid := 'e6000000-0000-4000-8000-000000000014';
  other_viewpoint uuid := 'e6000000-0000-4000-8000-000000000015';
  selected uuid[];
  public_stops jsonb;
  preview_stops jsonb;
begin
  insert into public.spatial_scans(id, building_id, name, model_id, original_url) values
    (sid, bid, 'Tour scan', '3fQTGVuERsL', 'https://my.matterport.com/show/?m=3fQTGVuERsL'),
    (second_scan, bid, 'Second scan', 'dAEG5d4UhFo', 'https://my.matterport.com/show/?m=dAEG5d4UhFo');
  insert into public.spatial_scan_floors(building_id, scan_id, floor_id) values
    (bid, sid, fid), (bid, second_scan, fid);
  insert into public.spatial_spaces(id, building_id, floor_id, name, office_number, type, category, public_published) values
    (cafe, bid, fid, 'Cafe', 'C-1', 'Cafe', 'Common', true),
    (lounge, bid, fid, 'Lounge', 'C-2', 'Wellness', 'Common', true),
    (draft, bid, fid, 'Private Cafe', 'C-3', 'Cafe', 'Common', false),
    (no_viewpoint, bid, fid, 'Unplaced Cafe', 'C-4', 'Cafe', 'Common', true),
    (other_viewpoint, bid, fid, 'Second Scan Cafe', 'C-5', 'Cafe', 'Common', true);
  insert into public.spatial_room_viewpoints(building_id, scan_id, space_id, model_id, sweep_id, position_x, position_y, position_z, rotation_x, rotation_y) values
    (bid, sid, cafe, '3fQTGVuERsL', 'cafe', 1, 2, 3, 0, 0),
    (bid, sid, lounge, '3fQTGVuERsL', 'lounge', 2, 3, 4, 0, 0),
    (bid, sid, draft, '3fQTGVuERsL', 'draft', 3, 4, 5, 0, 0),
    (bid, second_scan, other_viewpoint, 'dAEG5d4UhFo', 'other', 4, 5, 6, 0, 0);

  select scan->'guided_amenity_space_ids' into public_stops
  from jsonb_array_elements(public.spatial_public_experience()->'scans') scan
  where scan->>'id' = sid::text;
  assert public_stops is not distinct from 'null'::jsonb, 'Default scans should use automatic stops';

  update public.spatial_scans set guided_amenity_space_ids = '{}'::uuid[] where id = sid;
  select scan->'guided_amenity_space_ids' into public_stops
  from jsonb_array_elements(public.spatial_public_experience()->'scans') scan
  where scan->>'id' = sid::text;
  assert public_stops is not distinct from '[]'::jsonb, 'Explicitly empty tour became automatic';

  selected := array[lounge, draft, no_viewpoint, cafe, other_viewpoint, lounge];
  update public.spatial_scans set guided_amenity_space_ids = selected where id = sid;
  assert found, 'Owner could not update the selected tour';
  assert (select guided_amenity_space_ids from public.spatial_scans where id = sid)
    is not distinct from selected, 'Owner list was not saved';
  select scan->'guided_amenity_space_ids' into public_stops
  from jsonb_array_elements(public.spatial_public_experience()->'scans') scan
  where scan->>'id' = sid::text;
  assert public_stops is not distinct from to_jsonb(array[lounge, cafe]),
    'Public tour exposed an unavailable room or lost the saved order';
  select scan->'guided_amenity_space_ids' into preview_stops
  from jsonb_array_elements(public.spatial_public_experience(true)->'scans') scan
  where scan->>'id' = sid::text;
  assert preview_stops is not distinct from to_jsonb(array[lounge, draft, cafe]),
    'Owner preview did not use the authorized draft and saved order';
end $$;

select set_config('request.jwt.claim.sub', 'a6000000-0000-4000-8000-000000000012', true);
do $$ begin
  update public.spatial_scans set guided_amenity_space_ids = null
  where id = 'c6000000-0000-4000-8000-000000000011';
  assert not found, 'Another account modified the tour';
  assert public.spatial_public_experience(true)->'scans' = '[]'::jsonb,
    'Another account previewed private tour stops';
end $$;

reset role;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$ declare stops jsonb; begin
  begin
    update public.spatial_scans set guided_amenity_space_ids = null
    where id = 'c6000000-0000-4000-8000-000000000011';
    raise exception 'Anonymous account modified the tour';
  exception when insufficient_privilege then null;
  end;
  select scan->'guided_amenity_space_ids' into stops
  from jsonb_array_elements(public.spatial_public_experience()->'scans') scan
  where scan->>'id' = 'c6000000-0000-4000-8000-000000000011';
  assert stops is not distinct from '["e6000000-0000-4000-8000-000000000012","e6000000-0000-4000-8000-000000000011"]'::jsonb,
    'Visitors did not receive the authorized tour list';
  assert public.spatial_public_experience(true)->'scans' = '[]'::jsonb,
    'Anonymous account previewed private tour stops';
end $$;

rollback;
