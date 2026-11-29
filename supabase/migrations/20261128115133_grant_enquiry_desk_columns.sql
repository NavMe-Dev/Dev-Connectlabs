-- Ask Craig added these columns after its original column-level SELECT grant.
-- Keep request_hash and all other unapproved fields inaccessible.
grant select (desk_id, desk_number, space_category)
  on public.spatial_enquiries to authenticated;
