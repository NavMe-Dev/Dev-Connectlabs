# Guided Tour production change for approval

Prepared 27 November 2026 for the existing ConnectLabs project. No hosted
database, Storage, Edge Function, or Render changes are part of preparing this
document.

## Verified target and cause

- Supabase project: `connectlabs`, ID `mrlljcfrybwwhdcbouqr`, US East 1,
  active and healthy. The local Vite URL and inspected production JavaScript
  modules target this same project.
- The last hosted migration is `20261125141322_grouped_equipment_tours`.
  Hosted `public` and `spatial_private` contain zero `guided_tour%` tables and
  RPC functions. The two Guided Tour SQL files below are absent from hosted
  migration history. Thus PostgREST correctly reports that
  `guided_tour_get_draft` is missing.
- The only existing `tours` Storage bucket is public. The migration uses new
  private buckets for drafts and approved media.
- Existing authorization resolves the building owner using
  `spatial_buildings.owner_id = auth.uid()`. The new RPCs and RLS retain that
  building boundary. No room, equipment, occupancy, company, or Matterport
  records are updated by either schema migration.
- Render ConnectLabs is static service `srv-dbngu5qjnfac73cbkc10` in the
  previously confirmed MetaDigi Labs workspace. It builds the `main` branch
  automatically, so a push to `main` is a production deployment.

## Reviewed additive changes, in order

1. [`20261126085817_narrated_guided_tour.sql`](../../supabase/migrations/20261126085817_narrated_guided_tour.sql)
   creates the base tour/version/stop/translation/media/camera-cue tables,
   foreign keys, checks, indexes, owner RLS, and private legacy-compatible
   `guided-tour-audio` bucket. It does not seed or import a tour.
2. [`20261127081901_guided_tour_shared_publication.sql`](../../supabase/migrations/20261127081901_guided_tour_shared_publication.sql)
   extends the base schema with revisioned shared drafts, multiple tours per
   scan, viewpoints/actions, scoped POIs, reviews, idempotent requests,
   verified model catalogue, immutable publication/history, private
   `guided-tour-drafts` and `guided-tour-published` buckets, Storage policies,
   RLS/grants, and Realtime metadata publication. It installs
   `guided_tour_get_draft`, `guided_tour_create`, `guided_tour_save_draft`,
   `guided_tour_import_draft`, `guided_tour_validate`,
   `guided_tour_publish`, `guided_tour_published`,
   `guided_tour_public_list`, media review,
   unpublish, rollback and revocation RPCs. It ends with
   `NOTIFY pgrst, 'reload schema'`.

3. Deploy the reviewed [`guided-tour-media`](../../supabase/functions/guided-tour-media/index.ts)
   Edge Function and its `_shared` modules to the same Supabase project.
   Configure server-only service and Matterport Model API credentials. The
   function's anonymous playback route checks published version and asset
   membership; upload/verification routes require owner authentication.
4. Deploy the already prepared frontend build to the existing Render service.
   No new project, scan, service, or default 16-stop import is created.

Reviewed SHA-256 digests: base migration
`8f4a74d30bc728634461c15fdc6325069fbd3ff68a6645b264946975892c3bf7`;
shared publication migration
`a765d1dd730d0c36efce94baa0df7d1bf998858eb1ccbbca9d38340432428462`.
Recheck these digests before production application.

All public guided-tour tables enable RLS. Direct client writes are revoked;
guarded RPCs perform changes after owner checks. Anonymous roles receive only
the narrow approved manifest, playback, and publication-status RPCs. Draft
and published Storage buckets remain private. The unrestricted existing
`tours` bucket is not used for guided-tour media.

## New-tour workflow after approval

The administrator opens the Guided Tours home and selects **Create Guided
Tour**, enters a name and optional description, and receives an empty shared
draft at revision 1. The home lists server tours with Edit, Preview,
Duplicate, Publish, Unpublish, and Archive actions. Backup and recovery tools
remain in an advanced section of the editor. Adding a stop,
capturing a view, saving scripts and reviewing locations then save to the
shared database with revision checks. Publication remains blocked until the
selected language/voice recordings, captions, location and camera reviews,
trusted model verification, and current public visibility pass validation.
The user has explicitly chosen a new tour, so this release does **not** import
the previous 14-active/2-deleted browser draft. Existing browser export data
must be kept intact and is outside the new tour.

## Evidence and release gates

- The exact migration chain and 24 SQL suites pass in isolated PostgreSQL
  (PGlite), including RLS, owner/outsider/anonymous access, CAS conflicts,
  media approvals, atomic publish, history, unpublish and rollback.
- The frontend RPC argument names match the migration signatures:
  `p_scan_id`, `p_model_id`, optional `p_tour_id` for load;
  `p_title`, `p_request_id`, optional `p_description` for create;
  `p_tour_id`, `p_expected_revision`, `p_document`, `p_request_id` for save;
  explicit source/count arguments for import; and revision/variant arguments
  for validation and publication. Public selection uses `p_scan_id` and
  `p_model_id` and returns only current playable published tours.
- The full Vitest suite passed 749 tests; TypeScript and production build
  passed with this approval review. Isolated two-browser SQL persistence
  passes. A focused editor browser test confirms new-tour creation with a
  description, first custom-point save, home card reload, and the same tour
  in a second independent browser through the actual isolated SQL migrations.
  The same browser test confirms duplicate and archive persistence.
  The complete editor UI acceptance, hosted Auth/Storage/Realtime,
  and live Matterport playback must be repeated on the deployed service.
- Supabase security/performance advisors were read before the change. Their
  current findings concern existing unrelated objects and Auth settings.
  Run them again after migration and investigate any new Guided Tour findings.
- Matterport Model API credentials and real scan/sweep verification are not
  yet established. Media and publication must fail closed until they are.

## Approved execution and verification order

1. Recheck project ID, hosted migration history, target columns and a current
   database/Storage recovery point. Stop on a mismatch.
2. Apply the two SQL files to `mrlljcfrybwwhdcbouqr` in order using migration
   tracking. Check table/RLS/grant/Storage signatures and PostgREST schema
   cache; explicitly refresh the cache again if needed.
3. Deploy the Edge Function and confirm private bucket behavior and runtime
   secrets. Test anonymous denial for draft media and approved playback only.
4. Deploy the frontend through the existing Render service. Confirm the new
   admin route loads revision zero without a tour, creates an empty shared
   tour, adds a stop, saves and reloads it in two independent sessions, and
   rejects stale edits. Confirm existing 3D/2D exploration still works.
5. Verify real model catalogue and an approved recording/caption workflow.
   Validate, publish, play as an anonymous visitor, unpublish, republish and
   rollback a test tour only after explicit content approval. Failed
   validation must leave any previous published version intact.
6. Retain migration, advisor, browser, Storage, playback, and deployment
   evidence. Recovery instructions are in [ROLLBACK_PLAN.md](ROLLBACK_PLAN.md).

The requested consolidated approval covers the two production migrations,
the guided-tour-media Edge Function and necessary server-only settings, and
deployment of the prepared ConnectLabs frontend to its existing Render
service. It does not authorize publishing unreviewed tour content.
