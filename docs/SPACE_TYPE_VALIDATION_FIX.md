# Space Type validation — applied migration

Target: `mrlljcfrybwwhdcbouqr`, `public.spatial_spaces`.
Status: **approved and applied** as `20261111190620_inventory_space_type_check`.

Only the reviewed Space Type CHECK migration was applied. No frontend deployment
or unrelated migration was performed. Live authenticated-owner save tests were
rolled back, so existing production room records remain unchanged.

## Confirmed cause

Before this fix, the hosted `spatial_spaces_type_check` accepted only eight legacy values:
`Private office`, `Shared office`, `Dedicated desk`, `Hot desk zone`,
`Meeting room`, `Conference room`, `Coworking area`, `Other`.

The actual Admin Create/Edit owner panel (`SpacePanel.tsx`) and the library form
(`EntityForm.tsx`) render `SpaceOptionFields.tsx`. That shared component uses
`SPACE_TYPES_BY_CATEGORY` in `src/lib/space-categories.ts`. Its inventory choices
are already correct; no application option changes are required for this fix.
Existing saved legacy values are retained as choices only for their saved pair.
UI labels such as “Private Office” do not change the legacy stored spelling
`Private office`.

The available local workbook
`/Users/mediauser/Downloads/Pearl_L7_Connect_Labs_Space_Inventory.xlsx`, sheet
`All Spaces`, was read directly. Its Category/Space Type pairs exactly match the
shared dropdown and the previously supplied approved inventory list:

| Category              | Choices                                                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Lab                   | Core Lab; Small Lab; Medium Lab; Flex Lab; Shared Support Lab; Large Lab; Glass Wash / AutoClave; Equipment                      |
| Office                | Office                                                                                                                           |
| Common                | Lobby / Management; Conference; Cafe; Wellness; Phone                                                                            |
| Support / circulation | Women; Men; AV / IT; Electrical; Elevator Lobby; Corridor; Mail; Gas; Shared Work Space; Copy; IT; Collaboration; Closet; Office |

There are 28 category/type pairs and 27 distinct type strings because Office is
valid in two categories. Adding the eight legacy strings yields 35 permitted
stored values. None of the currently stored values falls outside this union.

The hosted L-12 record currently has type `Private office` and Category NULL.
The workbook lists L-12 as **Small Lab / Lab** and L-19 as **Medium Lab / Lab**. The migration leaves both saved
fields unchanged; there is no automatic conversion or Category backfill.

## Applied migration

[20261111190620_inventory_space_type_check.sql](../supabase/migrations/20261111190620_inventory_space_type_check.sql)

It atomically replaces only `spatial_spaces_type_check` with a validated CHECK
covering the 35 values. `type` remains NOT NULL. A five-second lock timeout makes
it fail safely if the table cannot be locked promptly. It contains no data writes,
option tables, triggers, RLS/grant changes or Category constraint changes.

The existing Category CHECK is preserved verbatim:

```sql
CHECK ((category = ANY (ARRAY['Lab'::text, 'Office'::text, 'Common'::text, 'Support / circulation'::text])))
```

Do **not** apply the separate `20261111182000_space_option_management.sql` draft
for this task: it changes Category validation and adds management tables. The old
drop-only draft under `docs/migrations/20261111135531_inventory_space_types.sql`
is explicitly superseded and contains no executable change.

## Verification before approval

- Ten unit/SQL checks passed across `space-types-migration.test.ts` and
  `space-categories.test.ts`. The PGlite rehearsal starts with all eight legacy
  values and an L-12 replica. It proves the migration changes no existing row,
  keeps the Category constraint definition, accepts every approved category/type
  pair, preserves legacy editing and rejects unknown/misspelled/empty types and
  invalid categories. Explicitly updating only L-12's type to Small Lab preserves
  its remaining columns, including NULL Category and related data placeholders.
- Six real-component browser checks passed with isolated API/SDK fixtures:
  L-12 → Small Lab, O-1 → Office, C-1 → Conference and R701 → Women each save and
  reopen correctly. Occupancy, floor, publication flags and related fixtures stay
  unchanged. Create and Edit also verify all category-dependent choices and
  clearing incompatible selections.
- The workbook and shared dropdown were compared programmatically and match
  exactly, including capitalization, spaces and punctuation.
- TypeScript/production build passed with the existing bundle-size warning.
  Formatting and whitespace checks passed. ESLint is not configured in this repo.

## Hosted verification after approval

- The project URL was verified as `https://mrlljcfrybwwhdcbouqr.supabase.co`.
- Hosted migration history confirms version `20261111190620` with name
  `inventory_space_type_check`.
- The validated CHECK was parsed and compared against the reviewed SQL: exactly
  **35 distinct values**, comprising all eight legacy and 27 inventory values.
  The local parity test also compares this set against the actual dropdown configuration.
- All other constraints on `spatial_spaces`, including the Category CHECK, remained
  identical before and after the migration.
- Under PostgreSQL role `authenticated`, with the existing building owner's JWT
  identity and existing RLS policies, L-12 saved and read back **Small Lab** and
  L-19 saved and read back **Medium Lab**. Only `type` was assigned; the existing
  update trigger touched `updated_at`. All other fields, including Category, were
  compared and remained identical during those checks.
- All **35 allowed values** were saved and read back through the same authenticated
  role. Five invalid values (`Unknown type`, `small lab`, `Private Office`, empty
  string, `Glass Wash/AutoClave`) were rejected specifically by
  `spatial_spaces_type_check`.
- These tests ran inside an intentionally rolled-back PL/pgSQL subtransaction.
  The complete original L-12 and L-19 rows, including timestamps, were verified
  after rollback. **The tests did not permanently change either room's type.**
- Full-row fingerprints and counts were identical before migration, after migration,
  and after all hosted save tests:

  | Records                                            | Count | Result    |
  | -------------------------------------------------- | ----: | --------- |
  | Spaces (including Category and publication fields) |    52 | Unchanged |
  | Occupancies (including company assignments)        |    10 | Unchanged |
  | Equipment                                          |    21 | Unchanged |
  | Matterport markers (including coordinates)         |    52 | Unchanged |

The migration contains no DML; no unrelated tables or records were modified.
The numerical evidence and checks are saved in
[space-type-migration-verification.json](space-type-migration-verification.json).

Local regression results after applying are recorded below. Browser checks use
isolated API/SDK fixtures, while the SQL checks above ran against the hosted
project under the authenticated owner role.

- **10 unit/database tests passed**: applied SQL/dropdown parity, additive
  migration rehearsal, valid category/type pairs, invalid value rejection,
  preservation of legacy types and existing fields.
- **18 frontend browser tests passed** in `tests/space-category-forms.spec.ts`,
  including explicit L-12 Small Lab and L-19 Medium Lab save/reopen, Office,
  Common and Support examples, Create/Edit choices, legacy editing, and
  Admin/Public filters at desktop and mobile sizes.
- TypeScript and production build passed (existing large-chunk advisories only).
  Formatting and whitespace checks passed. ESLint is not configured in the repository.
