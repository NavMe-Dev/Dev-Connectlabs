# Exact equipment source and import

The owner-supplied source is the project-root file `tags-dAEG5d4UhFo-Wed, 11 Nov 2026 06_11_44 GMT.csv`.

- Model header: `#modelSid:dAEG5d4UhFo`.
- SHA-256: `3a5655dc7d4e62bc95b02cdbb237eea331c7b64b3f2ad4c9882977eaae316c7e`.
- 25 native tags contain the 21 owner-identified equipment IDs exactly once.
- Four area tags are excluded: `zFH3vXAeTOA`, `ZSvsgmHnoMg`, `5p7EDSgQrx0`, `fRFNpUWdTtK`.

The scripts-only fixture `scripts/fixtures/matterport-equipment-dAEG5d4UhFo.json` preserves the 21 equipment objects and every original CSV field string in `rawExportRow`. It is not imported by production application code. Labels and descriptions are not trimmed; coordinates retain their JSON numeric precision and the original serialized coordinate strings remain available.

`parseEquipmentExport` validates the model, complete set of 21 original IDs, unique identity, exact source field types, finite coordinates, flags and metadata. It accepts the original CSV, a JSON envelope, or an array with an explicitly supplied model. Room/area tags are not treated as equipment.

`planEquipmentImport` matches original tag IDs within the existing building/model, skips existing equipment and does not overwrite reviewed edits. New values target the existing `spatial_equipment` table, retain all source metadata and start **Pending**, private and unassigned to a room/floor. An equipment anchor is not inferred to be a room or camera position. The owner must explicitly review, assign a verified floor and approve publication. Database unique constraints remain the final concurrent-import protection.

# Applied room-optional publication gate

The owner-approved gate was applied on **2026-11-11**, recorded remotely as `20261111091258_equipment_floor_publication`. It changes only the existing private boolean `equipment_is_public(uuid)` helper. It requires a published building, verified scan/model association, published floor linked to that scan, and explicit Approved/public/visible equipment. An assigned room must additionally be published, nonarchived and on that exact floor. A room is optional; a verified floor remains mandatory.

RLS, owner CRUD policies, anonymous column restrictions, RPC permissions and source metadata privacy stay in force. The gate migration published or backfilled no records. The rollback is `docs/rollbacks/equipment_floor_publication.sql`, which restores the existing room-required helper without modifying data.

The original CLI-generated reviewed artifact remains at `supabase/pending-migrations/20261111090807_equipment_floor_publication.sql`. The canonical local migration is `supabase/migrations/20261111120001_equipment_floor_publication.sql`, explicitly resequenced after its future-dated dependency `20261111120000_occupancy_status_and_equipment.sql` for fresh local databases. Its SQL body matches the reviewed/applied gate. The local version intentionally differs from the recorded remote version; do not reapply this migration to the hosted project. Record that mapping when reconciling migration history.

The source import persisted **21 equipment entries** using the existing `spatial_equipment` table, all **Pending** and private. A follow-up anonymous query returned zero equipment; the owner could read all 21 and retained SELECT/UPDATE access. RLS remained enabled, and anonymous writes, source metadata and private notes remained denied. Importing did not alter native Matterport tags or room occupancy.

Focused regression coverage is `supabase/tests/equipment_floor_publication.sql`. Run locally with `node scripts/test-database.mjs equipment_floor_publication.sql`; it uses an isolated PGlite database and no hosted project. The original equipment isolation test and the rollback rehearsal also passed locally.

# Implementation and verification

The exact absolute source path is `/Users/mediauser/Documents/GitHub/ConnectLabs/tags-dAEG5d4UhFo-Wed, 11 Nov 2026 06_11_44 GMT.csv`. All required import fields were present. No room association or camera viewpoint was invented.

The Equipment tab follows Reserved in both owner and public Spaces panels. The shared data merge lists saved equipment before SDK connection, applies saved owner edits over native data, keeps model/tag identities unique, and excludes private equipment from public results. Equipment counts and search are independent of room occupancy and category filters.

Owners can use Add Equipment in the editor toolbar or Equipment panel, select a real model surface, review a temporary location marker, and save through the existing equipment RLS policies. The responsive editor supports optional verified room/floor associations, keywords, manufacturer/model fields, color, visibility, private photos and HTTPS attachment links. Stable UUIDs prevent duplicate creation after a lost response; a failed list refresh retries without repeating a completed save. The interface is translated into the existing seven languages, including Arabic RTL, while source names and descriptions stay exact.

Original native tags are never mutated or recreated. Native equipment focus uses the original tag API when possible; application locations or location overrides use an actual enabled sweep and the anchor as a look-at target. New application equipment has a separate tool marker. A selected relocated native entry uses a temporary location indicator; its original native tag remains at its source location. ConnectLabs edits do not synchronize back to Matterport. Original Showcase tag visibility remains governed by Matterport; keeping these ConnectLabs records private does not alter existing native Showcase tags.

Files added for this feature:

- `src/lib/equipment-import.ts`, `src/lib/equipment-import.test.ts`, `scripts/fixtures/matterport-equipment-dAEG5d4UhFo.json`.
- `src/components/EquipmentEditor.tsx` and `.css`, `EquipmentImport.tsx`, `EquipmentMarkers.tsx` and `.css`, `NativeEquipmentList.tsx` and `.css`.
- `tests/equipment-management.spec.ts`, `supabase/tests/equipment_floor_publication.sql`, the applied policy migration/reviewed artifact and rollback listed above.

Existing files updated: `equipment.ts`/tests, `UnifiedWorkspace.tsx`, `MatterportViewer.tsx`, `RoomNavigator.tsx`, `PublicExperience.tsx`, the public equipment projection in `experience.ts`, `tests/i18n.spec.ts` and all seven locale catalogs. Unrelated work already present in the workspace was preserved.

Verification on 2026-11-11:

- All 21 imported records and every supplied field matched the source (including exact original metadata and full double-precision coordinates/stem vectors); 21 distinct source IDs, zero published records. PostgreSQL display precision was raised only within the verification transaction, not as a server configuration change.
- Authenticated owner RLS returned all 21 Pending/private records. Anonymous SQL returned zero. The actual anonymous REST request returned HTTP 200 with `[]`; selecting private source metadata/notes returned HTTP 401 / PostgreSQL `42501`. Anonymous write privileges remain absent.
- Existing data fingerprints matched before and after: 45 rooms, 45 room markers, 45 viewpoints, 52 polygons, seven companies and ten occupancies. No records in these sets changed.
- 23 focused unit tests passed; three focused desktop/mobile browser tests passed (equipment search, selection, native focus contract, owner create/edit, touch placement, retry idempotence, seven languages/RTL, private media and stable iframe/SDK lifecycle). Browser SDK behavior is mocked; real hardware and native SDK movement in the actual model were not verified in this run.
- Both isolated SQL security/publication regression tests and rollback rehearsal passed. TypeScript and the production build passed. The build retains the existing bundle-size warning.
- Unrelated end-to-end suites were intentionally skipped. No frontend, Edge Function or Render deployment was performed.

All 21 records remain private, as explicitly instructed. Future publication requires a verified floor association and an explicit owner review/publication decision. Public photos/attachments are not exposed by the existing anonymous column grants; private media remains owner-only.
