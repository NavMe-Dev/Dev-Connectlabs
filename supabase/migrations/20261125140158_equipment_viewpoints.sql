begin;
alter table public.spatial_equipment
  add column viewpoint_sweep_id text,
  add column viewpoint_model_id text,
  add column viewpoint_rotation_x double precision,
  add column viewpoint_rotation_y double precision,
  add constraint equipment_viewpoint_complete check (
    (viewpoint_sweep_id is null and viewpoint_model_id is null and viewpoint_rotation_x is null and viewpoint_rotation_y is null)
    or
    (viewpoint_sweep_id is not null and length(trim(viewpoint_sweep_id)) between 1 and 200
      and viewpoint_model_id is not null and viewpoint_model_id = model_id
      and viewpoint_rotation_x is not null and viewpoint_rotation_x between -90 and 90
      and viewpoint_rotation_y is not null and viewpoint_rotation_y between -360 and 360)
  );
grant select (viewpoint_sweep_id, viewpoint_model_id, viewpoint_rotation_x, viewpoint_rotation_y)
  on public.spatial_equipment to anon;
comment on column public.spatial_equipment.viewpoint_sweep_id is
  'Owner-authored enabled photographic capture for equipment framing; marker coordinates remain independent. Existing equipment RLS applies.';
commit;
