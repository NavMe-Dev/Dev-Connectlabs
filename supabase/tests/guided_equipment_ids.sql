-- Test-only records, rolled back after checking the tour update and projection.
begin;
insert into auth.users(id, email, aud, role) values
  ('a7000000-0000-4000-8000-000000000011', 'equipment-tour-owner@test.invalid', 'authenticated', 'authenticated'),
  ('a7000000-0000-4000-8000-000000000012', 'equipment-tour-other@test.invalid', 'authenticated', 'authenticated');
insert into public.spatial_buildings(id, owner_id, name, public_published) values
  ('b7000000-0000-4000-8000-000000000011', 'a7000000-0000-4000-8000-000000000011', 'Equipment tour test property', true);
insert into public.spatial_floors(id, building_id, name, floor_number, public_published) values
  ('f7000000-0000-4000-8000-000000000011', 'b7000000-0000-4000-8000-000000000011', 'Level 1', 1, true);

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a7000000-0000-4000-8000-000000000011', true);
do $$
declare
  bid uuid := 'b7000000-0000-4000-8000-000000000011';
  fid uuid := 'f7000000-0000-4000-8000-000000000011';
  sid uuid := 'c7000000-0000-4000-8000-000000000011';
  second_scan uuid := 'c7000000-0000-4000-8000-000000000012';
  cafe uuid := 'd7000000-0000-4000-8000-000000000011';
  private_room uuid := 'd7000000-0000-4000-8000-000000000012';
  scanner uuid := 'e7000000-0000-4000-8000-000000000011';
  microscope uuid := 'e7000000-0000-4000-8000-000000000012';
  draft uuid := 'e7000000-0000-4000-8000-000000000013';
  other_scan uuid := 'e7000000-0000-4000-8000-000000000014';
  custom_tag uuid := 'e7000000-0000-4000-8000-000000000015';
  missing_position uuid := 'e7000000-0000-4000-8000-000000000016';
  invalid_position uuid := 'e7000000-0000-4000-8000-000000000017';
  hidden_equipment uuid := 'e7000000-0000-4000-8000-000000000018';
  equipment_in_private_room uuid := 'e7000000-0000-4000-8000-000000000019';
  saved_ids uuid[];
  scan_json jsonb;
begin
  insert into public.spatial_scans(id, building_id, name, model_id, original_url) values
    (sid, bid, 'Equipment tour scan', '3fQTGVuERsL', 'https://my.matterport.com/show/?m=3fQTGVuERsL'),
    (second_scan, bid, 'Second equipment scan', 'dAEG5d4UhFo', 'https://my.matterport.com/show/?m=dAEG5d4UhFo');
  insert into public.spatial_scan_floors(building_id, scan_id, floor_id) values
    (bid, sid, fid), (bid, second_scan, fid);
  insert into public.spatial_spaces(id, building_id, floor_id, name, office_number, type, category, public_published) values
    (cafe, bid, fid, 'Cafe', 'C-1', 'Cafe', 'Common', true),
    (private_room, bid, fid, 'Private lab', 'P-1', 'Small Lab', 'Lab', false);
  insert into public.spatial_room_viewpoints(building_id, scan_id, space_id, model_id, sweep_id, position_x, position_y, position_z, rotation_x, rotation_y)
    values (bid, sid, cafe, '3fQTGVuERsL', 'cafe', 1, 2, 3, 0, 0);
  update public.spatial_scans set guided_amenity_space_ids = array[cafe] where id = sid;

  insert into public.spatial_equipment(id, building_id, floor_id, scan_id, model_id, space_id, matterport_tag_id, name, position_x, position_y, position_z, visible, review_status, public_published) values
    (scanner, bid, fid, sid, '3fQTGVuERsL', null, 'scanner', 'Scanner', 1, 2, 3, true, 'Approved', true),
    (microscope, bid, fid, sid, '3fQTGVuERsL', null, 'microscope', 'Microscope', 1, 2, 3, true, 'Approved', true),
    (draft, bid, fid, sid, '3fQTGVuERsL', null, 'draft', 'Draft reader', 1, 2, 3, true, 'Pending', false),
    (other_scan, bid, fid, second_scan, 'dAEG5d4UhFo', null, 'other', 'Other scan reader', 1, 2, 3, true, 'Approved', true),
    (custom_tag, bid, fid, sid, '3fQTGVuERsL', null, ' connectlabs:custom', 'Custom reader', 1, 2, 3, true, 'Approved', true),
    (missing_position, bid, fid, sid, '3fQTGVuERsL', null, 'missing', 'Unplaced reader', null, 2, 3, true, 'Approved', true),
    (invalid_position, bid, fid, sid, '3fQTGVuERsL', null, 'invalid', 'Invalid reader', 1, 'Infinity', 'NaN', true, 'Approved', true),
    (hidden_equipment, bid, fid, sid, '3fQTGVuERsL', null, 'hidden', 'Hidden reader', 1, 2, 3, false, 'Approved', true),
    (equipment_in_private_room, bid, fid, sid, '3fQTGVuERsL', private_room, 'private-room', 'Private room reader', 1, 2, 3, true, 'Approved', true);

  select scan into scan_json from jsonb_array_elements(public.spatial_public_experience()->'scans') scan
  where scan->>'id' = sid::text;
  assert scan_json->'guided_equipment_ids' is not distinct from 'null'::jsonb,
    'An existing scan should default to automatic equipment stops';

  update public.spatial_scans set guided_equipment_ids = '{}'::uuid[] where id = sid;
  select scan into scan_json from jsonb_array_elements(public.spatial_public_experience()->'scans') scan
  where scan->>'id' = sid::text;
  assert scan_json->'guided_equipment_ids' is not distinct from '[]'::jsonb,
    'Explicitly empty equipment tour became automatic';

  saved_ids := array[microscope, draft, other_scan, custom_tag, invalid_position, missing_position, hidden_equipment, scanner, equipment_in_private_room, microscope];
  update public.spatial_scans set guided_equipment_ids = saved_ids where id = sid;
  assert found, 'The owner could not save equipment tour stops';
  assert (select guided_equipment_ids from public.spatial_scans where id = sid)
    is not distinct from saved_ids, 'The owner selection was not saved';

  select scan into scan_json from jsonb_array_elements(public.spatial_public_experience()->'scans') scan
  where scan->>'id' = sid::text;
  assert scan_json->'guided_equipment_ids' is not distinct from to_jsonb(array[microscope, scanner]),
    'The visitor projection leaked unavailable equipment, duplicated a stop, or reordered stops';
  assert scan_json->'guided_amenity_space_ids' is not distinct from to_jsonb(array[cafe]),
    'The visitor projection changed the amenity tour';

  select scan into scan_json from jsonb_array_elements(public.spatial_public_experience(true)->'scans') scan
  where scan->>'id' = sid::text;
  assert scan_json->'guided_equipment_ids' is not distinct from to_jsonb(array[microscope, scanner]),
    'The owner preview did not use the same published equipment destinations';

  update public.spatial_equipment set public_published = false where id = microscope;
  select scan into scan_json from jsonb_array_elements(public.spatial_public_experience()->'scans') scan
  where scan->>'id' = sid::text;
  assert scan_json->'guided_equipment_ids' is not distinct from to_jsonb(array[scanner]),
    'Unpublishing equipment did not remove its stop from the visitor projection';
  assert (select guided_equipment_ids from public.spatial_scans where id = sid)
    is not distinct from saved_ids, 'Unpublishing equipment lost its saved list position';
  update public.spatial_equipment set public_published = true where id = microscope;
end $$;

select set_config('request.jwt.claim.sub', 'a7000000-0000-4000-8000-000000000012', true);
do $$ begin
  update public.spatial_scans set guided_equipment_ids = null
  where id = 'c7000000-0000-4000-8000-000000000011';
  assert not found, 'Another account modified the equipment tour';
  assert public.spatial_public_experience(true)->'scans' = '[]'::jsonb,
    'Another account previewed the owner tour settings';
end $$;

reset role;
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$ declare stops jsonb; begin
  begin
    update public.spatial_scans set guided_equipment_ids = null
    where id = 'c7000000-0000-4000-8000-000000000011';
    raise exception 'An anonymous account edited the equipment tour';
  exception when insufficient_privilege then null;
  end;
  select scan->'guided_equipment_ids' into stops
  from jsonb_array_elements(public.spatial_public_experience()->'scans') scan
  where scan->>'id' = 'c7000000-0000-4000-8000-000000000011';
  assert stops is not distinct from '["e7000000-0000-4000-8000-000000000012","e7000000-0000-4000-8000-000000000011"]'::jsonb,
    'Anonymous visitors did not receive the authorized equipment tour';
  assert public.spatial_public_experience(true)->'scans' = '[]'::jsonb,
    'Anonymous account previewed the owner tour settings';
end $$;

rollback;
