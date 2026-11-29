# Occupancy and equipment migration review — applied schema only

The reviewed `20261111120000_occupancy_status_and_equipment.sql` was revised
before application to preserve every existing value, then recorded remotely as
`20261111083922_occupancy_status_and_equipment` on 2026-11-11.

The owner declined the previous proposed four-room status rewrite. L-6, L-11,
L-13 and L-16 retain their stored Inactive values. The existing legacy constraint
remains, alongside a new NOT VALID three-status constraint for future writes.
Editing a legacy room requires an explicit confirmed choice; the forms do not
silently normalize its stored status. UI statuses remain Available, Occupied
and Reserved, with existing colors preserved.

The equipment table supports native model/tag IDs, position, stem vector,
visibility, media, attachments and private original metadata. Model identity
and property/floor/room association are checked against the canonical scan.
The scan/tag unique key prevents duplicate equipment records.

The corrected anonymous read policy uses a private boolean publication gate,
so visitors need no direct access to private room, floor, or building tables.
It requires approved/public equipment, visible markers, published/nonarchived
rooms, published floor/building and the correct scan association. Public column
grants exclude private notes, attachments and raw source metadata.

No equipment export was imported: no validated 21-tag file was available.
The table remains empty until an owner reviews/adds equipment.
See [CONNECTLABS_DATABASE_COMPATIBILITY.md](CONNECTLABS_DATABASE_COMPATIBILITY.md)
for the audit, snapshot, verification and remaining limitations.
