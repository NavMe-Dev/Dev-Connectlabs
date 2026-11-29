-- Correct the reviewed workbook import's unassigned desks. The parent rows
-- explicitly list Available. Company-assigned desks retain their occupancy.
update public.spatial_desks d
set status = 'Available', availability_verified = true,
    source_metadata = d.source_metadata || jsonb_build_object(
      'availability_basis', 'Workbook shared space is Available and desk has no company assignment'),
    updated_at = now()
from public.spatial_spaces s
where d.space_id = s.id
  and d.building_id = s.building_id
  and exists (select 1 from public.spatial_scans sc
              where sc.building_id = s.building_id and sc.model_id = 'dAEG5d4UhFo')
  and s.workbook_metadata->>'source_file' = 'Pearl_L7_Connect_Labs_Space_Inventory_Updated.xlsx'
  and s.status = 'Available'
  and ((s.office_number = 'R717' and d.desk_number between 19 and 44 and d.source_metadata->>'source_row' = '61')
    or (s.office_number = 'R721' and d.desk_number between 1 and 18 and d.source_metadata->>'source_row' = '68'))
  and d.source_metadata->>'space' = s.office_number
  and d.source_metadata->>'number' = d.desk_number::text
  and nullif(btrim(d.source_metadata->>'member'), '') is null
  and d.company_id is null and nullif(btrim(d.member_label), '') is null
  and d.status is null and not d.availability_verified;
