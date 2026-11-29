# Space category storage — review before applying

The Admin Create/Edit Space forms now require a Category between Floor and
Space Type. The four allowed values are `Lab`, `Office`, `Common`, and
`Support / circulation`. `All Categories` remains a search option only.

## Verified hosted state

A read-only schema inspection on 11 November 2026 confirmed that
`public.spatial_spaces` has no `category` column. Search has been using the
reviewed Room ID mapping in `src/lib/space-categories.ts`, independently of
Space Type. The published experience API also currently omits Category.

All 44 active registered rooms in the existing Connect Labs property have
reviewed inventory matches:

| Category              | Existing registered rooms |
| --------------------- | ------------------------: |
| Lab                   |                        31 |
| Office                |                        11 |
| Common                |                         1 |
| Support / circulation |                         1 |

These are registered-room totals, not the 74 entries in the source inventory.
The migration does not create any missing inventory rooms.

## Prepared migration

`supabase/migrations/20261111053527_space_categories.sql`:

- Adds `spatial_spaces.category` with an exact-value check constraint and no
  guessed default.
- Fills Category only for existing, active inventory matches under property
  `4db5f210-a003-4408-abfd-dfbf3beb94ad`.
- Adds Category to room objects already authorized by the existing published
  experience API. Building, floor, room and preview gates remain in force.
- Leaves existing RLS, public RPC permissions, room IDs, Space Type, status,
  company assignments, scan links, markers, polygons and viewpoints unchanged.
- Does not access any `navme_` tables or publish rooms or private fields.

The database column permits null for legacy records without a reviewed match;
those records need an owner decision. Both Create/Edit forms require a valid
Category before saving, so an owner cannot create or edit space details without
selecting one. This avoids blocking unrelated legacy updates or guessing a
category for other properties.

Until the migration is approved and applied, category saves return a clear
admin error and retain the form selection. They do not silently discard the
category or report success. Existing search keeps its inventory fallback.

## Verification and rollback

The local SQL test `supabase/tests/space_categories.sql` exercises category
storage, changes, publication and owner isolation against an isolated database.
Browser tests use mocked services for create/edit/reload/filter flows and do
not create production rooms. After approval and application, recheck the actual
anonymous `spatial_public_experience(false)` response for stored Category values.

The manual rollback is
`docs/rollbacks/20261111053527_space_categories.sql`. Export category values
before using it if owners have started editing categories. It restores the
previous public API wrapper and removes the additive Category column without
deleting room, assignment or geometry records.

No hosted migration, production write or deployment has been performed for
this change.
