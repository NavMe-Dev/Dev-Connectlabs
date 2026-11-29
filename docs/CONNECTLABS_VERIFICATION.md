# ConnectLabs workspace verification

## Public Experience follow-up — 8 November 2026

The public failure was reproduced against the configured NavMe-2.0 project as
HTTP 404 / `PGRST202`: PostgREST could not find
`public.spatial_public_experience(preview)`. The hosted migration list ends at
`20261107133050_space_archive_delete`. After explicit owner approval, the
additive migration was applied as hosted version `20261108082951`; the same
anonymous HTTP request now returns 200 and an empty, correctly shaped
publication payload. The configured Supabase URL and publishable-key format are
correct.

The existing data was inspected without mutation. There is exactly one
`905 Pearl Park` building, one working scan now set to model ID `dAEG5d4UhFo`, 41 existing
rooms, the `pearl-l7` blueprint, 8 visible markers and 11 saved viewpoints. L-30
retains room ID `93ca75ef-4a8b-4a99-874b-a4bc1c6cda8f`, marker ID
`af6d168d-dde8-42eb-9cf9-bcbd3c600324` and viewpoint ID
`c653a265-2bbe-4685-ac9c-b67d145ab909`. The guarded configuration created one
Level 7 floor and linked it to the existing working scan without updating any
room or marker. The owner subsequently published the building and floor through
Admin. All 41 rooms remain unassigned to a floor, so approved room flags remain
invisible until the owner assigns only the selected rooms to Level 7.

Local verification passed: 69 unit tests, 57 Playwright tests, all seven
rollback-only SQL suites, the production build, formatting and `git diff
--check`. The browser suite covers anonymous desktop/mobile access, published
markers and viewpoints, unpublished-field redaction, explicit building/floor/
room publication, copy-link behavior, failed-save rollback and the existing
Admin editor. The embedded PostgreSQL run verifies the guarded 905 transaction
creates one Level 7 link while leaving all existing rooms, markers, publication
flags and companies unchanged.

The direct `3fQTGVuERsL` Showcase URL, tested without an SDK key on desktop and
mobile, currently displays `Oops, model not available`; no Walkthrough,
Dollhouse, Floorplan or Measurements controls are present. This happens before
the SDK can connect. Port 5174 separately returns a key/referrer mismatch, while
the configured `http://127.0.0.1:5173` origin reaches the unavailable model and
then cannot establish the SDK session. Vite is now pinned to that exact origin,
SDK `ERROR` phase is terminal instead of waiting for `PLAYING`, retries keep the
existing iframe, and the fallback opens the keyless original viewer. The model
owner must restore the space to an active externally shared state (Unlisted or
Public) in Matterport before Walkthrough, SDK markers or saved viewpoint
navigation can connect. The final production origin must also be authorized
after a separate ConnectLabs hostname is selected. The older successful SDK
results below are historical evidence and do not override this current failure.

The reviewed hosted change adds only publication columns, the field-projected
public RPC, its explicit anonymous execute grant, and the approved-image storage
policy. Every publication flag remains false: no property, floor, room, image,
company or occupancy information was published automatically. The live
anonymous page now reports `Building not published` instead of a request error.
All ConnectLabs base tables retain RLS. No canonical property, room, marker,
polygon, assignment or unrelated NavMe record changed. The isolated rollback
rehearsal confirms `scripts/rollback-public-experience.sql` removes only this
API/metadata and preserves canonical record counts and relationships.

Date: 6 November 2026. Local implementation only; no deployment.

## Implementation

- The default `/` and `/editor` routes use one real Matterport workspace, auto-loading saved scans and restoring the selected scan per account.
- Compact controls open scan/property setup, account settings, search, summaries and space/company editing over the model. Legacy routes remain available.
- Add Space captures a real SDK surface before opening the space form. Existing spaces can be selected in Edit spaces. Database uniqueness prevents duplicate scan/space markers.
- Occupied, Available, Reserved and Unknown appear as text and purple, green, orange and gray custom tags. Unknown uses existing Inactive storage; missing/inactive/maintenance states are never inferred Available. Active dated assignments override the stored room state.
- Filters affect custom tags and search results. Search can focus a marker through Camera.lookAt. SDK operations own only their created tags; native tags are never modified. Changes reconcile custom tags without reloading the iframe.
- The owner panel supports space metadata, photos, inline company creation/selection/contact editing/logo uploads, dates, removal of the current assignment, repositioning and marker visibility/deletion. Company details are shared across assigned spaces.
- Actual Matterport Floor metadata supplies a selector only for models with multiple floors. Native mode and floor controls remain in the real iframe.

## Persistence and security

No migrations, hosted Auth changes, RLS changes, bucket changes or unrelated NavMe data edits were needed. Existing account isolation and database occupancy-exclusion/marker-uniqueness constraints are retained. The new panel uses the existing authenticated APIs and private image uploader. Multi-record saves are sequential, not atomic: partial failures are reported, saved IDs are retained for retry in the open panel, and metadata is reloaded. Closing after a partial failure can leave successfully saved records without a marker; use Edit spaces to link those records.

The prior production-readiness report records the original hosted checks. A fresh real hosted-account run for the revised workspace is recorded below.

## Capability limits

- Optional automated nameplate recognition is deferred: no permitted image-recognition service or snapshot workflow is configured. Manual room/company entry remains available.
- No room-boundary coloring is attempted. Occupancy uses SDK tags at persisted model coordinates.
- Tag visibility and camera focusing depend on model/view capabilities. Search and its details controls remain the in-viewer fallback if a native mode does not show a custom tag.
- Company website is not stored because the existing company schema has no website column; adding it requires a separately reviewed additive migration.
- Physical mobile-device touch behavior, public registration/password-reset email delivery and native tags on a model containing native tags need separate verification. Desktop Chrome with a touch-enabled mobile viewport was exercised.

## Production safety

ConnectLabs has no selected production hostname. `spatialstudio.navme.space` and its existing `NavMe_Dashboard` Render service are protected and were not modified. No Render deployment occurred. Hosted email confirmation, SMTP/rate limits/password recovery and legacy shared-project security findings remain production blockers for owner resolution. The previous domain-cutover plan is withdrawn.

## Current check results

Unit tests: 25 passed. Browser regressions: 22 passed, including the final rerun after popup projection and private image preview refinements. Production build and formatting checks passed.

The original 16 browser regressions passed after updating the default-screen expectations. Five additional isolated API/SDK-fixture workflows passed at 375, 390, 768, 1024 and 1440 pixels: saved-scan autoload, create Tissue Room/TractBio and its marker, filter markers, search company, edit contacts, confirm a separate Available space, refresh restoration, no iframe navigation during edits, and no horizontal overflow. These fixtures do not verify real Matterport geometry or hosted persistence.

The live model `3fQTGVuERsL` passed real SDK connection, surface raycast and temporary tag add/observe/remove at the local origin. SDK Mode transitions to dollhouse, floorplan and inside all succeeded while retaining the custom tag registration. Registration retention does not prove every camera angle displays the tag visually; the search/details fallback remains available. This model reported zero native tags, so interaction with an existing native tag could not be exercised.

The updated live UI script passed at 1440 × 1000, a fresh desktop reopen, and 390 × 844: real placement, restored marker, company popup, owner drawer, no horizontal overflow and no reported JavaScript errors. Metadata in that script uses isolated API fixtures; the iframe and SDK are real.

## Files changed for this enhancement

- `src/App.tsx`, `src/components/Auth.tsx`, `src/main.tsx`, `index.html`: branding and default workspace entry.
- `src/components/UnifiedWorkspace.tsx`: unified scan workspace, setup/account overlays, summaries, filters and search.
- `src/components/SpacePanel.tsx`: inline space/company/occupancy editing, private uploads and marker actions.
- `src/components/MatterportViewer.tsx`, `src/lib/useOccupancyTags.ts`: real placement integration, model floors, focusing and custom tag reconciliation.
- `src/components/EntityForm.tsx`, `src/lib/data.ts`, `src/lib/data.test.ts`: Unknown presentation/defaults and occupancy regression coverage.
- `src/styles.css`, `tests/workspace.spec.ts`: responsive viewer/drawer layouts and browser coverage.
- `scripts/test-live-matterport-ui.mjs`, `scripts/probe-matterport.mjs`, `scripts/test-production-workflow.mjs`: updated live verification workflows.
- `README.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/SECURITY_REVIEW.md`, `docs/VERIFICATION.md`, `docs/MATTERPORT_LIVE_TEST.md`, `docs/PRODUCTION_READINESS.md`, `docs/CONNECTLABS_IMPLEMENTATION.md`, `docs/CONNECTLABS_VERIFICATION.md`: branding, implementation, evidence and domain protection.

The checkout already contained uncommitted work before this task. Existing migrations, Render configuration, SDK adapter and security hardening were preserved; no new migration was created or applied for this enhancement.

## Fresh hosted-account run

A new isolated confirmed test identity signed into real NavMe-2.0 Auth and Data APIs. No Auth configuration was changed. Public signup rejected the temporary example email (`email_address_invalid`), so the test identity was provisioned explicitly as confirmed; this does not verify production registration or email delivery.

The run created an isolated building, floor, saved scan, office, company, active assignment and private image under RLS. The application placed a marker using a real Matterport raycast, persisted finite XYZ coordinates, and restored the scan/marker/company after refresh, explicit logout and a fresh browser login. The popup and owner panel passed at 1440 × 1000 and 390 × 844 with no horizontal overflow. Owner signed-image reads passed and anonymous signed-image requests were denied.

The temporary building and all its cascaded child records, storage object, Auth sessions, identity and user were removed. All application and bucket counts returned to the pre-test zero baseline. Only test-owned records were cleaned up; unrelated NavMe rows were untouched. The local temporary credential file was deleted.

The transactional authorization suite also passed against NavMe-2.0 and rolled back all fixtures, verifying account isolation, scan persistence, marker integrity and occupancy exclusion constraints. No schema migration or hosted-setting change was performed.

Final checks: `npm test` (25 passed), `npm run test:e2e` (22 passed), `npm run build`, `npm run format:check`, and `git diff --check` passed. The final live UI rerun after popup projection/private-image preview changes also passed desktop, desktop reopen and mobile without reported JavaScript errors or horizontal overflow. No deployment was performed.
