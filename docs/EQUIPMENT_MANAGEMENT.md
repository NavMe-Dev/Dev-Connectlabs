# Admin Equipment Management

Implemented locally; not deployed. No migration, database writes, RLS/Auth changes or Matterport model/publication changes were performed for this task.

The Admin account panel now has one **Equipment** card with the description “Manage equipment, publishing and details.” It opens a drawer over the existing viewer. The drawer includes building-wide totals, Published/Unpublished filters, equipment/room/space search, equipment cards and a detailed view with the saved metadata, marker reference and coordinates. Mobile uses a full-height drawer with scrolling and 44px minimum action targets. Light/dark styles use existing theme tokens; new labels are translated in all seven locale catalogs.

**Add Equipment** and **Edit Equipment** reuse `EquipmentEditor`. The management drawer preserves its search, filter and selected record while the editor is open and returns after save/cancel. Existing touch placement, verification, validation and retry behavior are retained. Native-only discovery candidates are not counted as saved equipment and are not inserted automatically.

The publication helper mirrors the deployed `spatial_private.equipment_is_public` function: Approved review, visible and explicitly published equipment, published building and matching floor, matching scan/building/model and scan-floor association, plus a matching non-archived published room when assigned. Unassigned equipment is not attributed to an inferred room. Counts use the current building's loaded records, not a constant. An ineligible item shows the blocking reason. An existing publication flag can be withdrawn even when an ancestor is unpublished.

Publish/Unpublish performs an authenticated update of **only `public_published`**, filtered by equipment UUID and building UUID, through the existing Supabase client and RLS. The returned row updates the existing workspace state. It does not change review status, visibility, coordinates, associations, source tags or occupancy. Retries set the same explicit target value; they do not toggle on the server or create records. There is no automatic publication on opening the drawer.

**View in 3D** invokes the existing workspace equipment-focus handler, retaining the iframe and SDK connection and using the saved location/tag. Invalid coordinates or missing markers show an explanation and disable navigation. Equipment from a different scan remains listed and editable with its associated scan, but navigation asks the owner to open that 3D Space; coordinates are never applied to the current, different model. No changes to the Matterport SDK lifecycle or native tags were needed.

## Verification

- Read-only inspection of project `mrlljcfrybwwhdcbouqr` found **21 equipment records: 19 public-policy eligible and 2 unpublished** at the time of this check. The frontend helper matched the database function's result for every record, using a temporary local snapshot of publication fields and relationship IDs. The snapshot test was removed after verification; live records were not edited.
- **178 unit tests passed** across 28 files, including 21 new publication-rule cases covering mismatched models/relationships, hidden/rejected/pending equipment, unpublished/archived ancestors and unassigned equipment.
- **20 browser checks passed:** 19 equipment tests in visible Chrome and the account-menu regression. They use isolated Supabase and Matterport SDK fixtures and exercise search/filter counts, edit/save, touch Add Equipment, lost-response retries without duplicates, Publish/Unpublish and public-list visibility, owner access controls, missing positions, light/dark layouts, and a retained viewer/SDK connection. Dashboard layouts were checked at 1440 × 900 and 390 × 844. These tests do not claim a new successful live Matterport provider verification.
- TypeScript and production build passed. Existing large-chunk advisories remain. Targeted Prettier and whitespace checks passed. ESLint is not configured in this repository.
- The separate cinematic release hold documented in [CINEMATIC_RELEASE_REVIEW.md](CINEMATIC_RELEASE_REVIEW.md) is unchanged.

Commands:

```sh
npm test
npm run build
npm run test:e2e -- tests/equipment-management.spec.ts --headed
npm run test:e2e -- tests/workspace.spec.ts -g 'account drawer includes'
```

Screenshots use isolated test data: [desktop light](equipment-management-screenshots/dashboard-1440-light.png), [desktop dark](equipment-management-screenshots/dashboard-1440-dark.png), [mobile light](equipment-management-screenshots/dashboard-390-light.png), [mobile dark](equipment-management-screenshots/dashboard-390-dark.png), [desktop details](equipment-management-screenshots/details-1440.png), [mobile details](equipment-management-screenshots/details-390.png).
