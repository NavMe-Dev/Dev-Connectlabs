-- Local fixtures only; verify anonymous recording and owner-only report access.
begin;
insert into auth.users(id, email) values
 ('a8200000-0000-4000-8000-000000000001', 'analytics-owner@test.invalid'),
 ('a8200000-0000-4000-8000-000000000002', 'analytics-other@test.invalid');
insert into public.spatial_buildings(id, owner_id, name, public_published) values
 ('b8200000-0000-4000-8000-000000000001', 'a8200000-0000-4000-8000-000000000001', 'Published Analytics Building', true),
 ('b8200000-0000-4000-8000-000000000002', 'a8200000-0000-4000-8000-000000000002', 'Private Analytics Building', false);
insert into public.spatial_floors(id, building_id, name, floor_number, public_published) values
 ('f8200000-0000-4000-8000-000000000001', 'b8200000-0000-4000-8000-000000000001', 'Analytics Floor', 7, true),
 ('f8200000-0000-4000-8000-000000000002', 'b8200000-0000-4000-8000-000000000001', 'Private Floor', 8, false),
 ('f8200000-0000-4000-8000-000000000003', 'b8200000-0000-4000-8000-000000000002', 'Unpublished Property Floor', 7, true);
insert into public.spatial_scans(id, building_id, name, model_id, original_url) values
 ('c8200000-0000-4000-8000-000000000001', 'b8200000-0000-4000-8000-000000000001', 'Analytics Scan', '3fQTGVuERsL', 'https://my.matterport.com/show/?m=3fQTGVuERsL');
insert into public.spatial_scan_floors(building_id, scan_id, floor_id) values
 ('b8200000-0000-4000-8000-000000000001', 'c8200000-0000-4000-8000-000000000001', 'f8200000-0000-4000-8000-000000000001');
insert into public.spatial_spaces(id, building_id, floor_id, name, office_number, category, type, public_published) values
 ('d8200000-0000-4000-8000-000000000001', 'b8200000-0000-4000-8000-000000000001', 'f8200000-0000-4000-8000-000000000001', 'Lab 3', 'L-3', 'Lab', 'Small Lab', true),
 ('d8200000-0000-4000-8000-000000000002', 'b8200000-0000-4000-8000-000000000001', 'f8200000-0000-4000-8000-000000000001', 'Unvisited Room', 'O-2', 'Office', 'Office', true),
 ('d8200000-0000-4000-8000-000000000003', 'b8200000-0000-4000-8000-000000000001', 'f8200000-0000-4000-8000-000000000001', 'Private Room', 'O-3', 'Office', 'Office', false),
 ('d8200000-0000-4000-8000-000000000004', 'b8200000-0000-4000-8000-000000000001', 'f8200000-0000-4000-8000-000000000002', 'Private Floor Room', 'O-4', 'Office', 'Office', true),
 ('d8200000-0000-4000-8000-000000000005', 'b8200000-0000-4000-8000-000000000002', 'f8200000-0000-4000-8000-000000000003', 'Private Property Room', 'O-5', 'Office', 'Office', true),
 ('d8200000-0000-4000-8000-000000000006', 'b8200000-0000-4000-8000-000000000001', 'f8200000-0000-4000-8000-000000000001', 'Archived Room', 'O-6', 'Office', 'Office', true);
update public.spatial_spaces set archived_at = now() where id = 'd8200000-0000-4000-8000-000000000006';
insert into public.spatial_room_viewpoints(building_id, scan_id, space_id, model_id, sweep_id, position_x, position_y, position_z, rotation_x, rotation_y) values
 ('b8200000-0000-4000-8000-000000000001', 'c8200000-0000-4000-8000-000000000001', 'd8200000-0000-4000-8000-000000000001', '3fQTGVuERsL', 'lab-3-sweep', 1, 2, 3, 0, 0);

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$
declare
 room uuid = 'd8200000-0000-4000-8000-000000000001';
 browser uuid = 'f8200000-0000-4000-8000-000000000011';
begin
 perform set_config('request.headers', '{"cf-ipcountry":"us","cf-connecting-ip":"192.0.2.10"}', true);
 assert public.spatial_record_space_visit(room, browser, 'inspection', 'NZ'), 'Published room inspection rejected';
 perform set_config('request.headers', '{"cf-ipcountry":"CA"}', true);
 assert not public.spatial_record_space_visit(room, browser, 'inspection'), 'Changed country duplicated a browser session';
 assert public.spatial_record_space_visit(room, browser, 'arrival'), 'Verified-room arrival rejected';
 assert not public.spatial_record_space_visit(room, browser, 'arrival'), 'Repeated arrival was counted';

 perform set_config('request.headers', '{}', true);
 assert public.spatial_record_space_visit(room, gen_random_uuid(), 'inspection'), 'Country-free event was lost';
 assert public.spatial_record_space_visit(room, gen_random_uuid(), 'inspection', 'de'), 'Same-origin country fallback rejected';
 perform set_config('request.headers', '{"cf-ipcountry":"XX"}', true);
 assert public.spatial_record_space_visit(room, gen_random_uuid(), 'inspection', 'XX'), 'Unknown country event was lost';
 perform set_config('request.headers', '{"cf-ipcountry":"T1"}', true);
 assert public.spatial_record_space_visit(room, gen_random_uuid(), 'inspection', 'DEU'), 'Invalid country fallback prevented counting';
 assert not public.spatial_record_space_visit(room, browser, 'invalid'), 'Unknown event accepted';
 assert not public.spatial_record_space_visit(room, null, 'inspection'), 'Missing browser token accepted';
 assert not public.spatial_record_space_visit('d8200000-0000-4000-8000-000000000002', browser, 'arrival'), 'No saved room viewpoint';
 assert not public.spatial_record_space_visit('d8200000-0000-4000-8000-000000000003', browser, 'inspection'), 'Hidden room accepted';
 assert not public.spatial_record_space_visit('d8200000-0000-4000-8000-000000000004', browser, 'inspection'), 'Hidden floor accepted';
 assert not public.spatial_record_space_visit('d8200000-0000-4000-8000-000000000005', browser, 'inspection'), 'Hidden building accepted';
 assert not public.spatial_record_space_visit('d8200000-0000-4000-8000-000000000006', browser, 'inspection'), 'Archived room accepted';
 begin
  perform public.spatial_space_visit_analytics('b8200000-0000-4000-8000-000000000001', 7);
  raise exception 'Anonymous caller read report';
 exception when insufficient_privilege then null; end;
 begin
  perform 1 from spatial_private.space_visit_events;
  raise exception 'Anonymous caller read raw visits';
 exception when insufficient_privilege then null; end;
end;
$$;
reset role;

-- Seed prior timestamps via the privileged test fixture to distinguish windows.
insert into spatial_private.space_visit_events(building_id, space_id, event, session_key, country, recorded_at) values
 ('b8200000-0000-4000-8000-000000000001', 'd8200000-0000-4000-8000-000000000001', 'inspection', sha256(convert_to('older fixture', 'UTF8')), 'GB', now() - interval '8 days'),
 ('b8200000-0000-4000-8000-000000000001', 'd8200000-0000-4000-8000-000000000001', 'arrival', sha256(convert_to('oldest fixture', 'UTF8')), 'GB', now() - interval '91 days'),
 ('b8200000-0000-4000-8000-000000000001', 'd8200000-0000-4000-8000-000000000001', 'inspection', sha256(convert_to('future inspection fixture', 'UTF8')), 'AU', now() + interval '1 hour'),
 ('b8200000-0000-4000-8000-000000000001', 'd8200000-0000-4000-8000-000000000001', 'arrival', sha256(convert_to('future arrival fixture', 'UTF8')), 'AU', now() + interval '1 hour');
do $$ begin
 assert exists(
  select 1 from spatial_private.space_visit_events
  where space_id = 'd8200000-0000-4000-8000-000000000001' and event = 'inspection' and country = 'US'
   and session_key = sha256(convert_to('d8200000-0000-4000-8000-000000000001:inspection:f8200000-0000-4000-8000-000000000011', 'UTF8'))
 ), 'Session was not stored as a space- and event-specific digest';
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a8200000-0000-4000-8000-000000000001', true);
do $$
declare
 building uuid = 'b8200000-0000-4000-8000-000000000001';
 report jsonb = public.spatial_space_visit_analytics(building, 7);
 lab jsonb = report->'spaces'->0;
begin
 assert report->>'days' = '7' and (report->>'since')::timestamptz = now() - interval '168 hours', 'Incorrect report window';
 assert (report->>'generated_at')::timestamptz = now() and report->>'time_zone' = 'UTC', 'Report snapshot metadata missing';
 assert jsonb_array_length(report->'spaces') = 4, 'Report omitted unvisited rooms or included archives';
 assert lab->>'office_number' = 'L-3' and lab->>'name' = 'Lab 3', 'Room missing from report';
 assert lab->>'inspections' = '5' and lab->>'visits' = '1', 'Incorrect deduplicated counts';
 assert not exists(select 1 from jsonb_array_elements(lab->'countries') c where c->>'country'='AU'), 'Future events leaked beyond report snapshot';
 assert lab->'countries' = '[{"country":null,"inspections":3,"visits":0},{"country":"DE","inspections":1,"visits":0},{"country":"US","inspections":1,"visits":0},{"country":"CA","inspections":0,"visits":1}]'::jsonb, 'Incorrect country breakdown';
 assert report->'spaces'->1->'countries' = '[]'::jsonb, 'Empty rooms should have no country breakdown';
 assert lab->'inspection_breakdown' = '[{"country":null,"language":null,"inspections":3},{"country":"DE","language":null,"inspections":1},{"country":"US","language":null,"inspections":1}]'::jsonb, 'Legacy inspections should have an unknown language and exclude arrivals';
 assert report->'spaces'->1->'inspection_breakdown' = '[]'::jsonb, 'Empty rooms should have no inspection breakdown';
 assert not (lab ? 'session_key' or lab ? 'recorded_at'), 'Report exposed nonaggregate fields';
 assert public.spatial_space_visit_analytics(building, 30)->'spaces'->0->>'inspections' = '6', 'Older visit missing from 30-day report';
 assert public.spatial_space_visit_analytics(building, 90)->'spaces'->0->>'visits' = '1', 'Expired visit included in 90-day report';
 begin
  perform public.spatial_space_visit_analytics(building, 365);
  raise exception 'Unsupported date range accepted';
 exception when invalid_parameter_value then null; end;
 begin
  perform public.spatial_record_space_visit('d8200000-0000-4000-8000-000000000001', gen_random_uuid(), 'inspection');
  raise exception 'Signed-in workspace could submit a public visit';
 exception when insufficient_privilege then null; end;
 begin
  perform public.spatial_record_space_visit('d8200000-0000-4000-8000-000000000001', gen_random_uuid(), 'inspection', 'US', 'en');
  raise exception 'Signed-in workspace could submit a public visit with a language';
 exception when insufficient_privilege then null; end;
 begin
  perform 1 from spatial_private.space_visit_events;
  raise exception 'Owner report role read raw visits';
 exception when insufficient_privilege then null; end;
end;
$$;
select set_config('request.jwt.claim.sub', 'a8200000-0000-4000-8000-000000000002', true);
do $$ begin
 begin
  perform public.spatial_space_visit_analytics('b8200000-0000-4000-8000-000000000001', 7);
  raise exception 'Another property owner read report';
 exception when insufficient_privilege then null; end;
end $$;
reset role;

-- New clients can send a supported language while older reports retain their shape.
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select set_config('request.headers', '{}', true);
do $$
declare
 room uuid = 'd8200000-0000-4000-8000-000000000001';
 browser uuid = 'f8200000-0000-4000-8000-000000000021';
 code text;
begin
 foreach code in array array['en', 'es', 'fr', 'ar', 'zh-CN', 'ja', 'pt'] loop
  assert public.spatial_record_space_visit(
   p_space_id => room,
   p_session_id => case when code = 'es' then browser else gen_random_uuid() end,
   p_event => 'inspection',
   p_country => 'US',
   p_language => code
  ), format('Supported language %s was rejected', code);
 end loop;
 assert not public.spatial_record_space_visit(room, browser, 'inspection', 'CA', 'ja'), 'Changing language or country duplicated a session';
 assert public.spatial_record_space_visit(room, gen_random_uuid(), 'inspection', 'CA', 'es'), 'Same language could not be recorded for another country';
 assert public.spatial_record_space_visit(room, gen_random_uuid(), 'inspection', 'US', 'en-US'), 'Unexpected language prevented the count';
 assert public.spatial_record_space_visit(room, browser, 'arrival', 'CA', 'fr'), 'Language-aware client could not record arrival';
 assert not public.spatial_record_space_visit('d8200000-0000-4000-8000-000000000003', browser, 'inspection', 'US', 'en'), 'New RPC accepted an unpublished room';
 perform set_config('request.jwt.claim.sub', 'a8200000-0000-4000-8000-000000000001', true);
 assert not public.spatial_record_space_visit(room, gen_random_uuid(), 'inspection', 'US', 'en'), 'New RPC accepted a signed-in identity';
end $$;
reset role;

do $$ begin
 assert not exists (
  select 1 from spatial_private.space_visit_events where event = 'arrival' and language_code is not null
 ), 'Arrival stored an inspection language';
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a8200000-0000-4000-8000-000000000001', true);
do $$
declare
 room jsonb = public.spatial_space_visit_analytics('b8200000-0000-4000-8000-000000000001', 7)->'spaces'->0;
 breakdown jsonb = room->'inspection_breakdown';
 code text;
begin
 assert room->>'inspections' = '14' and room->>'visits' = '2', 'Country and room totals changed when adding languages';
 assert room->'countries' @> '[{"country":"US","inspections":9,"visits":0},{"country":"CA","inspections":1,"visits":2}]'::jsonb, 'Legacy country projection changed with language';
 assert (select sum((entry->>'inspections')::int) from jsonb_array_elements(breakdown) entry) = 14, 'Breakdown lost inspections or counted arrivals';
 foreach code in array array['en', 'es', 'fr', 'ar', 'zh-CN', 'ja', 'pt'] loop
  assert breakdown @> jsonb_build_array(jsonb_build_object('country', 'US', 'language', code, 'inspections', 1)),
   format('Supported language %s missing or duplicated in US breakdown', code);
 end loop;
 assert breakdown @> '[{"country":"CA","language":"es","inspections":1}]'::jsonb, 'Breakdown did not distinguish two countries using the same language';
 assert breakdown @> '[{"country":"US","language":null,"inspections":2}]'::jsonb, 'An invalid language was not counted as unknown with legacy inspections';
 assert not breakdown @> '[{"language":"fr","country":"CA"}]'::jsonb, 'Breakdown exposed a language from a 3D arrival';
end $$;
reset role;

update public.spatial_spaces set public_published = false where id = 'd8200000-0000-4000-8000-000000000001';
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$ begin
 assert not public.spatial_record_space_visit('d8200000-0000-4000-8000-000000000001', gen_random_uuid(), 'inspection'), 'Unpublished room kept accepting visits';
end $$;
rollback;
