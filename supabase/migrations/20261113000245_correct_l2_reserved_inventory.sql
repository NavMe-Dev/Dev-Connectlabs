-- Explicit owner correction for the Pearl L7 space L-2.
update public.spatial_spaces s
set status = 'Reserved', occupancy_source = 'inventory',
    inventory_member_label = null, inventory_company_id = null,
    area_sf = null, area = 0,
    workbook_metadata = s.workbook_metadata || jsonb_build_object(
      'status', 'Reserved', 'member', null, 'area_sf', null,
      'verification', 'Owner corrected',
      'owner_correction', 'L-2 is Reserved, has no company label, and its size is unavailable')
where upper(btrim(s.office_number)) = 'L-2'
  and exists (select 1 from public.spatial_scans sc
              where sc.building_id = s.building_id and sc.model_id = 'dAEG5d4UhFo');
