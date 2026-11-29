# Guided-tour draft migration

The application and database changes are prepared locally. No production migration, storage mutation, authoritative import or deployment has been performed. The genuine configured 14-stop export has not been obtained. The release must not import a synthetic test fixture or the unconfigured 16-stop reference as its replacement.

## Obtain and preserve the authoritative source

Use the configured production administrator browser at `https://connectlabs.navme.space/admin/guided-tours`. Export its existing draft before changing its browser storage. Preserve the downloaded file unchanged, record a SHA-256 checksum, and confirm the intended tour/scan/model and **14 active / two deleted** configuration with its administrator. If that browser is inaccessible, request its exported JSON file. Do not clear storage, replace its draft, or use another browser's empty defaults as the migration source.

The previous storage keys are:

| Purpose                    | Key                                                            |
| -------------------------- | -------------------------------------------------------------- |
| Browser draft              | `connectlabs:narrated-tour-draft:<userId>:<scanId>:<modelId>`  |
| Original studio backup     | Draft key plus `:pre-studio-v2-backup`                         |
| Camera-sequence backup     | Draft key plus `:pre-camera-sequence-v1-backup`                |
| Location-source backup     | Draft key plus `:pre-location-sources-v1-backup`               |
| Separate local POI library | `connectlabs:tour-poi-library:<userId>:<buildingId>:<modelId>` |

The export format is `connectlabs-guided-tour-draft`, version one, with scan/model scope and a complete `draft` object. Verify captured positions and orientations, presentation styles, all sequence points/actions and cue variants, narration/translations, audio references, deleted snapshots and review flags. An audio reference does not include the referenced file itself; preserve any required source recordings separately and upload them through the reviewed permanent-media workflow.

Local fixture exports, screenshots and the successful synthetic 14/2 tests prove software behavior. They do not back up or verify the administrator's actual work.

## Compare before importing

Opening Guided Tours first loads the authorized shared server draft. A missing server draft remains absent; an explicit Create action creates an empty tour. A prior local key is offered as a migration candidate without uploading it. A local recovery copy is also offered for review rather than automatically replacing the server.

Choose the unchanged export and review the migration preview: active stops, deleted snapshots, location readiness, seven-language content and source checksum versus the selected server revision. An existing server revision remains authoritative until the administrator explicitly confirms an import. The import validates scan/model scope and full raw-draft equality, then sends the confirmed counts and original source text with expected revision and request UUID.

The database retains the exact source text and recomputes its checksum. The client reads the complete saved document back before reporting success. Keep the original browser keys and downloaded backup until the actual migrated content, deletion bin and media references have been reviewed on both systems.

The working projection freezes active IDs and localized defaults from the saved server document. It prevents future packaged-reference additions, title changes or missing reference IDs from changing the imported route. Individual bin restoration explicitly restores its saved ID/content; whole-tour deletion retains the membership needed for restoration. Permanent deletion retains an empty tombstone.

## Handle conflicts and offline work

Each save compares the revision on which the edit began. A conflict does not overwrite either administrator's work. Download the unsaved recovery copy, review the reported stop differences, then explicitly reload the latest shared draft. Reapply only the intended reviewed changes against that revision. There is no automatic last-write-wins merge.

Quick Setup and sequence captures retain their starting tour ID, document and revision. A selection change cannot redirect the capture into another tour. If another administrator changes the tour during capture, the stale capture is rejected and retained for review; it must not advance as a successful server save. Offline or ambiguous failures retain the pending document. Retrying an ambiguous request uses the same request identity; a lost response after commit must not create another revision or duplicate content.

Refresh Draft, focus/online refresh and scoped Realtime updates expose other sessions' changes. Realtime is an additional delivery mechanism; authorized RPC reads and expected-revision writes remain the authority.

## Staging evidence

Run the isolated database-backed browser checks with:

```sh
npx playwright test tests/guided-tour-database-sync.spec.ts tests/guided-tour-database-ui.spec.ts
```

The server in `scripts/lib/guided-tour-staging-server.mjs` creates a fresh local PGlite database using the real repository migrations. It runs functions under fixture authenticated/anonymous roles with the actual RLS and transaction checks. The synchronization cases use independent browser contexts with isolated storage. Full UI cases forward REST/RPC calls into that database rather than mocking successful application responses.

This staging uses fixture authentication, storage service schemas and Matterport camera data. Hosted Supabase Auth/Storage/Realtime, actual trusted-provider responses, physical camera framing and real-device playback remain separate acceptance checks. Consult [QA_REPORT.md](QA_REPORT.md) for current test results; a test file alone is not evidence of a passing run.

## Consolidated production release order

Prepare the complete review package before requesting the single production approval. It must identify the existing project, genuine source export/checksum and counts, exact commits, SQL changes, private buckets and policies, trusted functions/configuration, validation results, known blockers and rollback steps. Earlier permission to deploy an older change does not replace this task's explicit consolidated release gate.

After that approval:

1. Back up the existing project schema, relevant records and original browser export. Confirm the deployed application and Supabase project are the reviewed ConnectLabs resources.
2. Apply the reviewed foundation `20261126085817_narrated_guided_tour.sql`, followed by the additive `20261127081901_guided_tour_shared_publication.sql`. Neither migration should seed a tour or import a browser draft. Check function privileges, RLS, private storage policies and the scoped Realtime publication; rerun hosted security advisors and assess only findings relevant to this change.
3. Deploy the reviewed trusted verification/playback functions and application using existing approved credentials. Keep secret/service-role credentials server-side. Do not reuse the legacy public `tours` bucket for private media. The application deployment must not auto-import or auto-publish.
4. Explicitly import the administrator-confirmed unchanged source into the intended shared tour. Read back the full draft, compare the source checksum and canonical active/deleted IDs, and inspect all viewpoints, translations, sequences and media references.
5. Verify two genuinely independent authorized production sessions against the same selected tour, plus unauthorized and anonymous denial. Confirm refresh, hosted Realtime, offline recovery, conflict behavior and server-confirmed Quick Setup captures.
6. Upload, verify, listen to and explicitly approve only the recordings, translations and captions actually reviewed. Establish trusted model/sweep evidence and check the live camera route. Fourteen stops with all seven languages/two profiles require 196 valid primary recordings; a phased subset must be an explicit reviewed choice.
7. Publish only when server validation passes for the current revision and selected variants. Inspect the public manifest and private-media playback, confirm version pinning and unavailable-variant behavior, and verify no draft/deleted/private content leaks. Preserve normal Matterport exploration when no public tour is available.

If a release or publication fails, preserve the previous valid publication. Unpublish or select a still-valid historical publication when necessary, then revert the application if required. Retain additive schema, immutable revisions and source backups. Do not run a destructive tour-table rollback against preserved work.

The current local candidate must not be described as production-ready until the genuine backup, hosted storage/functions, live Matterport verification and remaining acceptance gates have been completed.
