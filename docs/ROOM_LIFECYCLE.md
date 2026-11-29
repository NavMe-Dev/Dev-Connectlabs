# Room management completion — 6 November 2026

## Existing capabilities retained

The real Matterport adapter, saved scans, floorless rooms, account-scoped RLS, private company details, desktop drawer/mobile sheet, company search/creation, occupancy colors, quick popups, filters and metadata refresh were already implemented. They remain in the same workspace. L-30 is not seeded, renamed, reassigned or repositioned by this update.

## Changes needed

| Requirement                                           | Change                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Room number identifies a room; space name is optional | Require and validate `office_number`; permit an empty `name`. Labels, search results, popup headings and marker titles fall back to the room number.                                                                                                                                                                                                                                                        |
| Create Available without a company or name            | The existing editor now accepts a room number and explicit Available confirmation with both fields empty. Company creation remains optional. Unknown remains the default until the owner confirms occupancy.                                                                                                                                                                                                |
| Doorway placement and adjustment                      | Add Space starts the existing real SDK surface picker. A temporary blue **Doorway position — not saved** tag previews the hit. Adjust Doorway Position picks another actual model surface; Use Doorway Position accepts it and opens the room form. No space or marker row exists until Save. The owner identifies the actual entrance manually; no automatic doorway detection or invented XYZ is claimed. |
| Same marker turns green/red as occupancy changes      | Reconciliation now edits the existing custom SDK tag's label/color/position in place rather than removing and recreating it for metadata changes. The saved marker ID, space ID and XYZ remain stable. Native tags are never included in these mutations.                                                                                                                                                   |
| Company move-in                                       | Select/create a company from the same marker's panel and save Occupied. The existing space is updated and a dated occupancy record is saved; no extra space or marker is created.                                                                                                                                                                                                                           |
| Company move-out                                      | End assignment and confirm Available stages an explicit end date and vacancy confirmation. Save calls an invoker RPC that ends the assignment and marks the room Available atomically. It retains the company and occupancy history rather than deleting the assignment. The confirmation locks the status to Available until saved or cancelled.                                                           |
| Same-day lifecycle                                    | The migration records `ended_at` and permits an explicitly ended same-day assignment to have an empty date range. This preserves history and allows another same-day move-in without weakening the dated exclusion constraint.                                                                                                                                                                              |
| Immediate counts/filter updates                       | Ended assignments are excluded from current occupancy/reservation resolution. Successful saves reload authorized metadata and update counts, filters and custom tags without reconnecting or navigating the Matterport iframe.                                                                                                                                                                              |

## How to use it

1. Navigate to the actual room entrance in Matterport and click **Add Space**.
2. Select a nearby floor/wall surface. Review the temporary doorway marker; use **Adjust Doorway Position** to re-pick it as needed.
3. Click **Use Doorway Position**, enter the room number, choose **Available**, and save. Space name and company may remain empty. The saved marker is green and includes the room number.
4. When a tenant moves in, open that marker's owner panel. Select an existing company or create it inline, confirm **Occupied**, and save. The same marker turns purple and includes the actual company name.
5. When the tenant leaves, open the same panel, choose **End assignment and confirm Available**, review the end date and save. The same marker returns to green; history remains in Supabase.

## Database and safety

Migration `20261106154327_room_lifecycle.sql` is applied and recorded in NavMe-2.0 migration history. It only changes the existing ConnectLabs schema: optional-name validation/default, a required room-number check for new/updated rows (legacy rows are preserved), `spatial_occupancies.ended_at`, same-day-ending checks, and `spatial_end_assignment(uuid,date)`. That RPC is security invoker with an empty search path, relies on existing owner RLS, and is executable by authenticated users only. Its retries are idempotent and cannot end a later assignment by retrying an earlier one. No table was renamed or replaced.

The existing multi-record room/company save flow remains sequential with explicit partial-failure reporting and retained IDs for retry. The move-out RPC itself updates the ending and vacancy in one transaction. Marker coordinates are not part of that transaction because move-out never changes them.

## Verification

- Browser regression coverage includes room-number-only validation, blank-name/company Available creation, doorway preview/adjustment, green → red → green on the same SDK tag, company labels, one space/marker, unchanged coordinates, retained ended history, counts/filters, no iframe navigation, refresh and logout/login at 390px and 1440px. Existing L-30 and editor regressions remain included.
- All three hosted transactional suites passed and rolled back: authorization, optional floors and room lifecycle. They cover same-day endings, history, stable identity/coordinates, idempotent retries, account isolation and anonymous RPC denial.
- A fresh temporary confirmed account ran the complete lifecycle through real Supabase Auth/Data/Storage and the authorized `3fQTGVuERsL` SDK. Desktop created a number-only Available room using real doorway raycasts and adjustment, created an approved test tenant and ended the assignment the same day. Refresh and fresh-login restoration passed. Mobile repeated the full cycle using that existing company. One space and one marker remained throughout, with identical coordinates and SDK tag identity during each occupancy cycle. Two ended historical assignments were retained. Owner signed-image access passed; anonymous access was denied. The test building, children, image, sessions, identity, account and local temporary credential file were cleaned up afterward.
- After cleanup the real L-30 record was verified unchanged: number `L-30`, name `Tract Bio`, Occupied, zero assignments, marker `af6d168d-dde8-42eb-9cf9-bcbd3c600324`, XYZ `(1.26044889293589, -0.00871502194512608, -7.585445534341)`. The pre-existing room count remained two. No actual tenant assignment was invented.
- Supabase security-advisor review reported no new ConnectLabs-specific finding. Existing unrelated shared-project findings were not modified.
- Live screenshots with isolated test data: `/tmp/connectlabs-room-lifecycle/available-1440.png` and `/tmp/connectlabs-room-lifecycle/available-390.png`.

No unrelated NavMe records, domain, Render service or deployment was modified.

Final local results: **46 unit tests**, **36 browser regressions**, production build, formatting and `git diff --check` passed. The five focused marker/lifecycle regressions also passed after the final marker-title synchronization and pending move-out status-lock refinements.

## Level 7 blueprint and automatic occupancy enhancement

The same workspace now includes Matterport 3D and Level 7 Floorplan. Both views use the existing authorized spaces, companies, assignments and markers. Active company assignments resolve Occupied automatically; future assignments resolve Reserved automatically. The owner no longer needs to select Occupied separately. Confirmed move-out continues to use `spatial_end_assignment` and preserves history, room identity and marker coordinates.

A single resolver and color configuration in `src/lib/occupancy.ts` supplies the blueprint, SDK tags, popups, owner editor, search, summary, filters and legend. Dates use UTC and exclusive end dates, matching the existing database policy. A 15-second date check and focus/visibility listeners recalculate at day transitions. Active assignments take priority over future reservations; explicitly ended records are ignored; expired assignments do not leave a stale Occupied flag. Legacy Occupied rooms without company history remain Occupied with “Occupied — company not recorded”. Maintenance/Inactive remain Unknown unless a current assignment establishes occupancy.

### Actual source and boundary approval

The background is a lossless rendering of `B&W The Pearl L7 Connect Labs_02072025.pdf`, page 1, in its original 3024 × 2160 coordinate system. SHA-256: `978fc33f677a708964198d5615e5047a71acba031738c5079d6417e87d25fe39`. `scripts/extract-blueprint.py` regenerates the rendered asset and source inventory using PyMuPDF and Pillow. Text extraction supplies identifiers; the candidate geometry is manually traced against architectural wall lines, with selected partitions refined using vector wall coordinates. It is not OCR-derived geometry or automatic doorway detection.

The source has **74 printed room/area identifiers**, including **49 candidate room perimeters**. All candidate perimeters require owner review before approval. In particular, verify door-opening closures, wall center lines, L-30/L-27's dashed partition and L-21's closet area against the layout actually in use. These drafts are not certified measurements. The source contains no printed L-31 or L-32; those example identifiers were not added.

The following **25 regions have no inferred perimeter** and remain explicit manual-tracing items: R720, R719, R713, R715, C-3, C-1, R717, R718, R721, R727, R704, R703, R722, R702, R701, R705EL, R705C, R738, R737, R734, R730, R731, R736, R735 and R732. Several are open shared areas or corridor segments without an unambiguous enclosed boundary. They remain clickable source labels. Shared, support and core areas are excluded from rentable coloring by default.

Review polygons provides room/type search, source zoom/pan, vertex adjustment, new boundary drawing, undo/reset, draft saves, explicit approval and confirmed mapping to an existing room with the same number. Unregistered/unapproved regions have dashed outlines and are distinct from registered Unknown rooms. Only approved, linked, rentable polygons receive occupancy colors. Empty or invalid geometry cannot be saved; coordinates must be within the page and the UI rejects self-intersections. Revision guards reject stale edits. Source square-foot areas appear separately from editable room areas in square metres.

To map the owner's L-30, open Level 7 Floorplan, choose Review polygons, select L-30, inspect/correct its trace, select the existing L-30 and explicitly approve/save. No mapping, company assignment or room was automatically created in the owner's account. Creating a room from the source uses the existing owner panel, preserves an existing matching room and never generates XYZ from PDF points. View in 3D uses the existing linked marker; missing positions are reported explicitly.

### Viewer and synchronization

The Showcase iframe stays mounted and sized beneath the opaque blueprint. The inactive player is inert and excluded from accessibility navigation. An HTML `hidden` attribute is intentionally avoided: Tailwind's important display rule collapsed it to zero size, which caused real SDK tag observations to remain stale despite acknowledged edits. View switching and occupancy changes now preserve the live SDK connection. Original Matterport tags and authentication are unchanged.

Search and filters share the selected scan's existing registered-room scope, including registered rooms without a polygon or marker. Source labels without registered rooms do not inflate counts. Selecting a registered polygon opens the same desktop drawer/mobile sheet. Search in blueprint view opens that editor; View in 3D closes the editor and focuses the actual marker. Changes update polygon fills, existing SDK tag labels/colors, counts and filters without iframe navigation. The existing sequential multi-record save behavior and partial-failure reporting remain; this enhancement does not turn those writes into an atomic multi-table transaction.

### Files and additive migrations

- Added `src/lib/occupancy.ts`, `src/lib/occupancy.test.ts`, `src/lib/blueprint.ts`, `src/lib/blueprint.test.ts`, `src/lib/pearl-l7.json`, `src/components/BlueprintViewer.tsx`, `public/blueprints/pearl-l7.webp` and `scripts/extract-blueprint.py`.
- Updated `src/lib/data.ts`, `src/lib/data.test.ts`, `src/lib/useOccupancyTags.ts`, `src/components/UnifiedWorkspace.tsx`, `src/components/SpacePanel.tsx`, `src/components/MarkerPopup.tsx`, `src/main.tsx`, `src/styles.css`, `tests/workspace.spec.ts` and `scripts/test-production-workflow.mjs`.
- Applied `20261106163130_blueprint_rooms.sql`: two metadata tables, source/scan/property integrity, unique source and space mappings, geometry/revision validation, owner RLS and authenticated-only CRUD. No duplicate space/occupancy tables or company contact columns were added.
- Applied `20261106163839_blueprint_space_unlink.sql`: defers the polygon-to-space foreign-key check until transaction end, allowing property-wide cascades in either order. Deleting a room still requires unlinking any surviving polygon first. Existing records and RLS were preserved.
- Added `supabase/tests/blueprint_rooms.sql`, including property cleanup ordering. Both migrations are recorded in hosted NavMe-2.0 migration history.

The architectural background is a static application asset. Company details, assignments and confirmed mappings are loaded from authenticated Supabase queries under RLS, rather than embedded in that image.

### Verification and preserved data

- **55 unit tests** pass, including UTC/date transitions, active/future/expired/ended assignments, legacy occupancy, exact colors, source inventory and invalid geometry.
- **42 browser regressions** pass across the existing supported widths. Focused blueprint scenarios cover 390px and 1440px green → red → green, orange future reservation, effective-date activation, same room/marker/polygon identity, unchanged XYZ, retained history, filters/counts, real pointer selection, review/drawing, missing 3D positions, iframe sizing/no navigation, refresh and relogin. Pan/zoom/review and overflow checks also cover 375px, 768px and 1024px.
- Four hosted transactional suites pass and roll back: authorization, optional floors, room lifecycle and blueprint rooms. They include account isolation, anonymous denial, duplicate mapping rejection, malformed vertices, stale revisions, overlapping assignments, same-day history and property cascade cleanup. Security-advisor review found no new blueprint-specific finding; unrelated shared-project findings were left untouched.
- A temporary confirmed account exercised real hosted Auth/Data/Storage and the authorized `3fQTGVuERsL` SDK. An isolated L-30 room was created through real surface selection/adjustment, mapped to the blueprint and cycled through active assignment, confirmed vacancy and a future reservation/cancellation in both desktop and mobile views. The same SDK tag, database room/marker IDs and XYZ were retained. Four ended historical records remained after both cycles. Refresh and fresh-login restoration passed. Signed-image access passed for the owner and was denied anonymously.
- The test property, blueprint/mapping, rooms, assignments, companies, storage object, sessions, identity, Auth account and temporary credential file were removed. All four pre-existing rooms remained. The actual owner's L-30 row and marker were compared in full to their pre-change snapshot and were identical, including zero assignments and the original coordinates.
- Live screenshots with isolated data: `/tmp/connectlabs-blueprint/available-1440.png` and `/tmp/connectlabs-blueprint/available-390.png`. These show the test account, not an occupancy change to the actual owner's L-30.
- Production build, formatting and `git diff --check` pass. No unrelated NavMe data, domain, Render service or deployment was changed.

### Blueprint occupancy-color correction

The selected owner scan currently has four registered rooms but no saved blueprint or polygon-mapping rows. L-27 and L-30 resolve Occupied, L-26 resolves Available and L-29 resolves Reserved. Each identifier has a candidate boundary in the Level 7 source inventory, but none is yet an approved polygon linked to its matching room. Consequently the previous renderer correctly withheld occupancy fills, but the filter silently dimmed the unregistered outlines and made the result look like a coloring failure.

The floorplan now reports mapping coverage for the selected occupancy filter, lists the exact unmapped room numbers and provides a direct **Review polygons** action. A polygon counts as mapped only when it is approved, rentable, has valid geometry and links matching source, polygon and registered room numbers in the selected scan scope. Approved mapped polygons use the shared occupancy resolver and exact colors (`#8B5CF6`, `#16A34A`, `#F97316`, `#858D98`) with a semi-transparent fill. A selected status receives a stronger fill and glow while other statuses are de-emphasized.

No owner mapping was created automatically. The next action for L-27, L-30, L-26 or L-29 is to select **Review polygons**, inspect/correct that room's candidate trace, link the existing room with the same number, confirm the review and save the mapping. The owner's L-30 remains `Tract Bio`, Occupied with no company assignment, marker `af6d168d-dde8-42eb-9cf9-bcbd3c600324` at `(1.26044889293589, -0.00871502194512608, -7.585445534341)`.

Final correction verification: **56 unit tests** and **43 browser regressions** pass. The four hosted transactional suites passed and rolled back. A temporary confirmed account mapped a real room against the actual Level 7 source and authorized Matterport model; Occupied, Available and Reserved fills, desktop/mobile, refresh, fresh login, unchanged marker identity/coordinates and immediate 3D/polygon synchronization passed. The temporary account and all application records were removed afterward. Screenshots are `/tmp/connectlabs-blueprint/occupied-1440.png`, `/tmp/connectlabs-blueprint/occupied-390.png`, `/tmp/connectlabs-blueprint/reserved-1440.png` and `/tmp/connectlabs-blueprint/reserved-390.png`.

## Clickable room navigation — 7 November 2026

Room-number buttons now appear over the real Matterport viewer at visible registered marker anchors. They use `Camera.pose` and `Conversion.worldToScreen`, including in dollhouse view. Labels reuse the shared occupancy resolver/colors; the selected label receives an outline. Off-screen/behind-camera labels are omitted, overlapping labels are suppressed, and mobile/desktop label counts are capped. Search continues to include every registered room in scope even when its label is suppressed. No source-only room gets an invented 3D position.

Clicking a label, a custom tag or a 3D search result resolves that room's optional saved viewpoint. Navigation uses the official `Sweep.moveTo` with its saved rotation and enabled sweep ID. Blueprint room panels provide **Go to Room in 3D**, which closes the panel, switches the existing workspace view, navigates and opens the same occupancy preview. Search now also matches room type and reports whether a viewpoint is saved. Missing, disabled or mismatched targets produce setup guidance without falling back to marker XYZ or an arbitrary nearby sweep. Ordinary navigation never reloads the iframe. Native tags and controls retain their existing behavior.

To set a real room entrance:

1. Open the room from its blueprint polygon, search result or marker and select **Set Room Viewpoint**. A registered room awaiting polygon approval also has this action in the source inspector.
2. Walk manually to its actual entrance in Matterport Inside view and face the doorway.
3. Select **Capture Current Viewpoint**, then **Save Room Viewpoint**. Capture requires an enabled current sweep, a matching camera pose and a settled camera position.
4. Select **Test Room Navigation**. **Replace Room Viewpoint** allows another capture later.

Marker positions are never used as camera positions. A new optional metadata table, `spatial_room_viewpoints`, holds one target per room/scan: property, room, scan, model, enabled SDK sweep ID at capture, camera position and pitch/yaw. The SDK sweep collection is checked again before navigation. The database validates finite bounded positions, rotation ranges, model association and property foreign keys, and reuses the existing owner RLS helper. Anonymous access is denied. Occupancy saves do not write this table; viewpoint saves do not write rooms, markers, assignments or polygons.

Migration `20261107070126_room_navigation_viewpoints.sql` was applied to the existing NavMe-2.0 project and recorded under `room_navigation_viewpoints`. Existing schema records were not backfilled with inferred targets. The migration only adds this metadata table, its indexes, owner policy and a private invoker validation trigger.

### Current owner readiness

The selected scan `84051b73-3995-469c-bdb7-d35f1cf4917a`, model `3fQTGVuERsL`, now contains these seven registered rooms with approved polygon mappings. This is a fresh read of current records; it supersedes the earlier four-room/no-mapping snapshot above.

| Registered room | Approved polygon | Saved entrance viewpoint |
| --------------- | ---------------- | ------------------------ |
| L-1             | Yes              | Owner capture required   |
| L-21            | Yes              | Owner capture required   |
| L-26            | Yes              | Owner capture required   |
| L-27            | Yes              | Owner capture required   |
| L-29            | Yes              | Owner capture required   |
| L-30            | Yes              | Owner capture required   |
| O-10            | Yes              | Owner capture required   |

No actual owner room currently has a working saved navigation target. O-8, O-9 and L-20 remain source identifiers without a registered room on this scan and require registration/mapping plus an owner-confirmed entrance before direct navigation. No owner targets, mappings, assignments or marker coordinates were changed by this task.

### Verification

- **64 unit tests** and **45 browser regressions** pass. New tests cover valid/invalid capture, model/scan isolation, disabled sweeps, exact navigation arguments, missing-target behavior, selected labels, blueprint navigation, room-type search and refresh at 390px and 1440px. Existing occupancy, native-tag, placement, history and responsive regressions remain green.
- All **five hosted transactional suites** pass and roll back: authorization, optional floors, room lifecycle, blueprint rooms and room navigation. Navigation tests cover owner/outsider/anonymous access, model/numeric validation, duplicate protection, replacement, unchanged full marker rows, occupancy-independent targets and property cleanup.
- A direct live SDK probe observed **214 actual sweeps**, captured a valid current camera pose, moved away and returned with the saved orientation, then successfully returned from dollhouse. Projection produced valid on-screen coordinates in dollhouse. Headless attempts timed out; the repository's established normal-Chrome configuration passed.
- A temporary confirmed account exercised real hosted Supabase Auth/Data and the real authorized Matterport SDK. Two isolated test rooms labeled L-30/L-27 saved **distinct real sweeps through the owner UI**, navigated from the blueprint, displayed dollhouse labels and restored navigation after refresh and a fresh mobile login. There were exactly two rooms and unchanged complete marker records. No iframe navigation occurred during room navigation.
- These isolated test labels and polygon links tested application wiring. The captured SDK locations were **not verified as the owner's actual L-30/L-27 entrances**, and were never copied into the owner's account. Test markers used a real SDK surface hit. All temporary property records, viewpoints, mappings, rooms, markers, sessions, identity, Auth account and local credential file were removed afterward.
- Live test screenshots: `/tmp/connectlabs-room-navigation/dollhouse-1440.png` and `/tmp/connectlabs-room-navigation/room-390.png`. They show isolated fixtures only.
- Production build, formatting and `git diff --check` pass. Security advisors reported no room-viewpoint-specific finding. Existing unrelated findings were left untouched.

No Render deployment, hosted-site change to `spatialstudio.navme.space`, or unrelated NavMe modification was performed.

Official SDK references: [Sweep navigation](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/sweep.html), [camera poses](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/camera.html), and [coordinate projection](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/conversion.html). Authorization follows [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Matterport Room Navigator sidebar — 7 November 2026

The Matterport workspace now has a collapsible **Spaces** navigator. It opens beside the viewer on desktop and as a compact bottom sheet on mobile. Search covers registered room number, room type and confirmed assignment company; filters and counts use the existing shared occupancy resolver and exact Occupied, Available, Reserved and Unknown palette. Room numbers use natural ordering.

The shared occupancy palette now uses soft purple (`#8B5CF6`) for Occupied, green (`#16A34A`) for Available, orange (`#F97316`) for Reserved and gray (`#858D98`) for Unknown. Blueprint polygons use a 30% base fill, and the same centralized color drives SDK tags, projected room labels, the Spaces navigator, popups, editor indicators, filters, legends and summaries. This visual change does not write any Supabase record or Matterport position.

One selected room ID is shared by the navigator, projected 3D labels, custom marker clicks and blueprint rooms. Selecting a navigator room uses the existing saved-viewpoint path and official `Sweep.moveTo`; it opens the existing preview, highlights the projected marker label and never substitutes marker XYZ or blueprint coordinates for a missing camera target. Authorized owners receive the existing **Set Room Viewpoint** action when a target is absent. Mobile closes the sheet after selection so the viewer and preview remain usable; the selection is visible again when the sheet reopens.

On the approved floorplan, a single click opens the room's existing details panel. A double-click on the same polygon switches to Matterport 3D and invokes that room's saved viewpoint through the same navigation path. The first click is briefly deferred so it cannot open the editor before a double-click completes. Rooms without a saved viewpoint still switch to the selected 3D room and show the existing setup guidance; polygon coordinates and marker XYZ are never used as camera targets.

The Showcase iframe remains mounted while the navigator opens, closes or resizes the view. Native Matterport controls/tags, custom markers, owner editor, blueprint, occupancy refresh and account-scoped Supabase data loading are unchanged. Navigator open state and selected room are stored under user-scoped local keys, while the actual room/viewpoint data continues to come from RLS-authorized Supabase queries.

Verification: **65 unit tests**, **46 browser regressions**, production build, formatting and `git diff --check` pass. Focused desktop/mobile coverage verifies natural ordering, opening/closing, room/type/company search, filters, saved navigation, missing-target guidance, sidebar-to-marker and marker-to-sidebar selection, blueprint synchronization, occupancy refresh, refresh/relogin restoration, account isolation and non-overlapping summary/navigation controls. Existing L-30 data and marker coordinates were not written. No database migration, unrelated NavMe change or Render deployment was performed.

## Safe space archive and deletion — 7 November 2026

Every active room card in the **Spaces** navigator now has a three-dot menu with **View details**, owner-only **Edit space** and owner-only **Delete space** actions. Delete opens a confirmation dialog that reloads the room's authorized Supabase links and reports its occupancy, confirmed company, custom marker, blueprint mapping, saved viewpoint and occupancy-history state. A checked confirmation is required before any mutation.

Rooms with any occupancy history cannot be permanently deleted. The dialog offers **Archive Space** instead; archival retains the room and every company assignment, marker, approved polygon mapping and navigation viewpoint while removing the room from the default navigator, counts, filters, blueprint occupancy display and custom SDK marker layer. Owners can expand **Archived Spaces** and restore a room with its retained visual metadata and history. Rooms without occupancy history can be permanently deleted: their custom marker and viewpoint are removed, their polygon is safely unlinked and returned to unapproved source-review state, and the original scan, native Matterport tags, blueprint and source-room inventory remain intact.

Migration `20261107133050_space_archive_delete.sql` is applied and recorded in the NavMe-2.0 migration history. It adds nullable archive metadata, a history-protection trigger and the security-invoker `spatial_manage_space(uuid,text)` RPC. The RPC uses existing owner authorization, denies anonymous execution and performs archive, restore or eligible deletion in one database transaction. The browser waits for the RPC to succeed before removing visual elements or showing success, then reloads authorized metadata without recreating the Matterport iframe.

Verification: **67 unit tests** and **49 browser regressions** pass. Focused browser coverage at 390px and 1440px verifies owner-only deletion, required confirmation, linked-record disclosure, history blocking, archival persistence, restore, eligible deletion, marker/viewpoint cleanup, polygon unlinking, counts and selection cleanup. The hosted transactional suite passed and rolled back, including owner/outsider/anonymous access, direct-delete protection and whole-property cleanup. A post-migration read confirmed **41 active rooms and zero archived rooms**, so no existing room—including L-30—was changed. Supabase security advisors reported no finding for the new RPC, trigger or archive fields. No Render deployment or unrelated NavMe modification was performed.
