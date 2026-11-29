# Admin → Experience synchronization

Both portals use the same space ID. Admin saves write canonical Supabase records. Experience reads the approved live public projection, including the saved category, type, size, capacity and approved room description, name, amenities and photos. Publishing an already published room again is not required after an edit.

Successful admin record writes signal Experience tabs in the same browser to reload approved data. Experience also refreshes on focus, reconnect and return to a visible tab, and every 15 seconds while visible for changes from other browsers. Refresh preserves the selected room, filters and connected 360° viewer. Rejected saves do not trigger a change notification. Failed background requests retain the last successful view and retry on the next refresh.

Publication controls still apply. A draft or archived room, unpublished parent floor/building, unapproved equipment, hidden occupancy or unapproved company details do not become public through synchronization. The production audit found 54 active admin rooms and 51 public rooms: three were unpublished. Seven public rooms had occupancy sharing disabled. Equipment contained 21 admin records, including two pending/unpublished records, and 19 approved public records.

Hidden or unconfirmed public availability displays as Unknown with neutral coloring. It is excluded from Reserved counts. Dated assignments use the same UTC date rules in both portals: active → Occupied, future → Reserved, ended history with no active/future assignment → Available. With no assignment history, the confirmed saved status applies.

Saved positive room area (square metres) takes precedence over the inventory fallback and is converted to square feet consistently in both portals. The reviewed inventory is used only when no positive saved area exists. Room name and amenities follow the description-sharing switch; private company/legal/contact/financial data remain excluded.

Validation includes `supabase/tests/experience_space_sync.sql` (owner writes followed by anonymous reads, redaction and unpublishing), `tests/experience-sync.spec.ts` (real form edits across separate tabs, 2D/3D details, polling, rejected saves and removal), and unit checks for signals, area and hidden availability. Browser API fixtures never modify production records.

Production verification after the migration found 51 public rooms, zero approved-status mismatches, zero category/type/area/capacity mismatches, and zero hidden-status leaks. The canonical room checksum was unchanged. The database security advisor reported no new findings. The two earlier category browser failures were outdated expectations: Collaboration facilities retain their admin category but appear in the visitor Amenities group; both responsive checks now pass.
