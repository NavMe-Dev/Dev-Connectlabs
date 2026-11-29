# Shared guided-tour architecture

This is an implemented local release candidate. It has not been applied or deployed to production. The configured administrator's genuine 14-active / two-deleted export is still unavailable; synthetic test documents are not its backup.

## Verified root causes and environment

The previous editor saved to `localStorage` under a key containing the administrator user ID, scan ID and model ID. It did not load a shared tour from Supabase. A missing browser key returned an empty override object, which `orderedDraftTourStops` expanded into the packaged 16-stop reference. Thus two devices could show different tours without any cache fault. Publication was explicitly disabled in the UI. Header and Quick Setup used different draft projections, allowing their location counts to disagree. Local speech generation did not create approved permanent audio assets.

Read-only production inspection found:

- Both the local Vite configuration and all 75 inspected production JavaScript modules used `https://mrlljcfrybwwhdcbouqr.supabase.co`.
- No guided-tour application tables or guided-tour RPCs existed in the hosted project. Its last recorded migration was `20261125141322_grouped_equipment_tours`; `20261126085817_narrated_guided_tour.sql` remained an unapplied proposal.
- The proposed `guided-tour-audio` bucket did not exist. An unrelated legacy `tours` bucket is public and must not hold private drafts or unapproved recordings.
- Existing building access is restricted to `spatial_buildings.owner_id = auth.uid()`. Retired building membership rows do not authorize another account. Two authorized sessions of the same owning workspace must share the same server draft; this change does not grant every authenticated account access.
- The existing Render static service is `srv-dbngu5qjnfac73cbkc10`, connected to `https://github.com/NavMe-MDL/ConnectLabs`, branch `main`, in the previously confirmed MetaDigi Labs workspace. Pushing that branch can trigger a production deployment; no push or deploy is part of this local candidate.

## Server documents and the working projection

The additive migration extends the existing proposed `guided_tours`, `guided_tour_versions`, `guided_tour_stops`, `guided_tour_translations` and `guided_tour_media` entities. It adds normalized viewpoints/actions, review records, scoped POIs, trusted verification receipts and immutable request/revision history. See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) and [SERVER_RPC_CONTRACT.md](SERVER_RPC_CONTRACT.md).

A saved document contains the complete raw `GuidedTourDraft` and a frozen `resolved_stops` list. The raw document preserves captured poses, sequence/action metadata, descriptions, seven-language scripts, audio references, custom sources, deletion snapshots and unknown additive fields. The resolved list freezes active membership and content independently of future packaged-template changes.

`hydrateGuidedTourDocument` creates a separate editable projection. It adds `frozenStopIds` and `serverStopDefaults`, fills missing localized fields from the saved tracks, and preserves existing camera metadata. It never mutates the immutable source document. An explicitly empty server tour stays empty. A removed or newly added packaged reference cannot silently change a saved tour. Individual and whole-tour bin restoration retain their saved content and membership. Newly created location stops enter only through an explicit editor action.

The original import text and its server-computed SHA-256 remain attached to the import revision. Saving a subsequent edited projection creates another revision; it does not rewrite that source export.

## Save, capture and refresh flow

`guided_tour_get_draft` returns the selected tour or the stored default. An absent tour returns `document:null` and revision zero; reading never creates or uploads a reference tour. Explicit creation starts an empty custom tour at revision one. POI library entries are returned separately, scoped to the selected scan/model and owning building, and are not merged into the original import.

The shared client store holds a confirmed snapshot and a working document. It debounces deliberate edits, sends the expected revision and a stable request UUID, and marks a save successful only after a complete authorized read-back. The database locks the tour, checks the revision, and commits content and its draft pointer together. Replaying the same successful request is idempotent; changing its payload with the same UUID fails.

```mermaid
flowchart LR
  A[Authorized editor] --> B[Working document]
  B --> C[CAS save with expected revision]
  C --> D[(Immutable database revision)]
  D --> E[Complete read-back]
  E --> F[Synced to server]
  C --> G[Conflict: preserve unsaved work]
  B --> H[Local recovery copy]
```

Camera capture uses `saveFromRevision(document, baseRevision, expectedTourId)`. The selected tour, base document and revision are frozen when capture begins. A Realtime refresh during camera placement cannot silently rebase that capture onto another administrator's changes, and changing selected tours cannot redirect it into another tour. The viewer advances only after server confirmation; failed or conflicting captures remain recoverable.

The hook subscribes to authorized `guided_tours` Realtime metadata updates for the selected tour. Revision and publication-pointer changes trigger an RPC refresh. Focus, visibility, online and manual refresh remain available; same-tab and cross-tab signals contain only identifiers/revision metadata. There is no continuous draft polling. Dirty documents survive refresh; a newer conflicting server revision requires explicit review and reload. Stale responses cannot rewind a confirmed revision.

Browser storage is recovery storage, not shared authority. Existing legacy keys are read without mutation for explicit migration comparison. New recovery documents use `connectlabs:guided-tour-recovery:<user>:<scan>:<model>:<tour-or-default>`. They are offered for review rather than automatically replacing server content. Offline, rejected, ambiguous and conflicting writes never display a confirmed saved state.

## Narration, publication and public reads

Draft and published recordings use distinct private buckets. Uploaded media needs measured file verification, checksum, duration, captions, language/profile identity, provider and permitted-rights evidence. Approval records bind the actual reviewer, revision, script hash, caption hash and audio checksum. Browser speech, a local cache entry or a legacy `approved` boolean cannot supply those approvals.

For a confirmed 14-stop tour, all seven languages and both profiles require up to **196 primary recordings**. This number is a requirement calculation, not a claim that those files exist or are approved. An explicitly selected phased release uses only its approved variants. The currently implemented trusted decoder verifies supported WAV recordings; compressed recordings require an appropriate trusted decoder before approval.

The publication transaction validates the saved revision, current public sources, trusted model/sweep evidence, camera sequences, localized content, caption timing, file evidence, rights and approvals. It freezes a deliberate public manifest and changes the published pointer atomically. Validation or commit failure leaves the existing publication intact. Unpublish, history, revalidated rollback and urgent version revocation are separate operations.

Visitors read the published manifest only, without draft JSON, deleted content, private source fingerprints or private storage paths. Playback pins a published version and selects an actually available language/profile. It does not silently substitute another language or browser TTS. New starts disappear when no current publication exists; ordinary Matterport exploration remains available. Explicit urgent revocation and current privacy/media checks also protect pinned versions.

## Evidence and remaining integration gates

The isolated staging server applies the actual repository SQL migrations to PGlite and exposes their functions over localhost HTTP. Browser synchronization tests use the production client store in independent Chrome contexts against that same database. They verify shared 14/2 persistence, exact source retention, CAS conflicts, unauthorized denial, offline recovery and idempotent retry after a deliberately lost committed response. Authentication and Supabase service schemas are test shims; these results do not certify hosted Supabase Auth, Storage or Realtime. Camera data and the Matterport provider are also fixtures.

The implemented Realtime subscription has not been verified against hosted Realtime. Actual private-storage upload/playback, trusted verifier deployment, live Matterport model/sweep checks, the genuine configured backup and real-device acceptance remain release gates. The earlier live SDK attempt encountered a provider verification challenge; fixture camera checks are not a substitute.

See [DRAFT_MIGRATION.md](DRAFT_MIGRATION.md) for the safe migration and consolidated production-release order, and [QA_REPORT.md](QA_REPORT.md) for the final aggregate results and limitations.
