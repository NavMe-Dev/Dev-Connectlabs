-- Same-map replacement authorized 13 November 2026.
-- Live SDK verified every saved sweep and native equipment tag exists in target.
-- Keep scan/room/equipment IDs, coordinates, publication and assignments intact.
begin;
do $$
declare
  scan_key constant uuid := '84051b73-3995-469c-bdb7-d35f1cf4917a';
  building_key constant uuid := '4db5f210-a003-4408-abfd-dfbf3beb94ad';
  target_model constant text := 'msie3zFeryv';
  previous_model constant text := 'dAEG5d4UhFo';
  before_viewpoints jsonb;
  before_equipment jsonb;
begin
  perform 1 from public.spatial_scans
    where id=scan_key and building_id=building_key
      and model_id in (previous_model,target_model) for update;
  if not found then raise exception 'Expected existing Pearl Park scan missing or changed'; end if;
  perform 1 from public.spatial_room_viewpoints where scan_id=scan_key for update;
  perform 1 from public.spatial_equipment where scan_id=scan_key for update;
  if exists(select 1 from public.spatial_room_viewpoints where scan_id=scan_key
      and (building_id<>building_key or model_id not in (previous_model,target_model)))
    or exists(select 1 from public.spatial_equipment where scan_id=scan_key
      and (building_id<>building_key or model_id not in (previous_model,target_model)))
    then raise exception 'Unexpected dependent model identity'; end if;

  select jsonb_agg(to_jsonb(v)-'model_id'-'updated_at' order by id)
    into before_viewpoints from public.spatial_room_viewpoints v where scan_id=scan_key;
  select jsonb_agg(to_jsonb(e)-'model_id'-'updated_at' order by id)
    into before_equipment from public.spatial_equipment e where scan_id=scan_key;

  update public.spatial_scans set model_id=target_model,
    original_url='https://my.matterport.com/show/?m=msie3zFeryv'
    where id=scan_key and (model_id<>target_model
      or original_url<>'https://my.matterport.com/show/?m=msie3zFeryv');
  update public.spatial_room_viewpoints set model_id=target_model
    where scan_id=scan_key and model_id=previous_model;
  update public.spatial_equipment set model_id=target_model
    where scan_id=scan_key and model_id=previous_model;

  if before_viewpoints is distinct from
      (select jsonb_agg(to_jsonb(v)-'model_id'-'updated_at' order by id)
        from public.spatial_room_viewpoints v where scan_id=scan_key)
    or before_equipment is distinct from
      (select jsonb_agg(to_jsonb(e)-'model_id'-'updated_at' order by id)
        from public.spatial_equipment e where scan_id=scan_key)
    then raise exception 'Saved feature data changed unexpectedly'; end if;
end $$;
commit;
