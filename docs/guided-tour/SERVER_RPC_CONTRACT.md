# Guided tour server contract

This is an additive release candidate, tested against isolated PostgreSQL through PGlite. It has not been applied to the hosted project. Apply the existing `20261126085817_narrated_guided_tour.sql` proposal before `20261127081901_guided_tour_shared_publication.sql`, only after the consolidated production approval. Neither migration seeds reference tours, imports a browser draft, changes inventory, or publishes content.

The configured browser's exact export remains required before importing its authoritative 14 active stops and two deleted stops. Synthetic test fixtures are never a replacement for that export.

## Documents and revisions

All RPCs use named parameters through `supabase.rpc`. Owner identity comes from the authenticated session and the existing building ownership helper. Public invoker functions call narrowly granted, fixed-search-path functions in the unexposed private schema. Anonymous users have no draft table grants. Direct client writes to tour, revision, media, and snapshot tables are revoked.

The lossless server document is:

```ts
{
  format: 'connectlabs-guided-tour-server-draft',
  version: 1,
  draft: GuidedTourDraft,       // Preserved JSON, including unknown additive fields and bin.
  resolved_stops: GuidedTourResolvedStop[] // Frozen active content; never template fallback.
}
```

Resolved stops extend the existing `NarratedTourStop` shape with stable `id`, `source`, `locationReviewed`, `sequenceReviewed`, optional original `sequenceReview`, and `media[language][female|male] = assetUUID`. `tracks[language]` freezes title, description, narration and audio description. The server derives source snapshots and content hashes itself. It checks an original authoring camera sequence/source against its resolved counterpart. A browser fingerprint is not server proof of freshness or permission.

Snapshots return `{tour_id,revision,updated_at,updated_by,document,checksum,published_version_id,tours,poi_library}`. A missing tour has `tour_id:null`, `revision:0`, and `document:null`; reading never creates a tour. POI library content is returned separately and is never silently merged into the original draft export.

| RPC                        | Named parameters                                                                  | Result                                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `guided_tour_get_draft`    | `p_scan_id`, `p_model_id`, optional `p_tour_id`                                   | Snapshot; omitted tour selects the explicitly stored default.                                                              |
| `guided_tour_create`       | `p_scan_id`, `p_model_id`, `p_title`, `p_request_id`, optional `p_description`                              | New empty custom draft at revision 1. First tour becomes default. Multiple independently named tours are allowed per scan. |
| `guided_tour_save_draft`   | `p_tour_id`, `p_expected_revision`, `p_document`, `p_request_id`                  | `{status:'saved'                                                                                                           | 'conflict',request_id,replayed,snapshot}`. |
| `guided_tour_import_draft` | Save parameters plus `p_source_export`, `p_expected_active`, `p_expected_deleted` | Same save result; exact source text and SHA256 retained with its immutable revision.                                       |
| `guided_tour_save_poi`     | `p_scan_id`, `p_model_id`, `p_poi_id`, `p_payload`, `p_expected_revision`         | POI-specific `{status,revision,payload}` CAS.                                                                              |

Every successful save creates a new immutable draft revision and normalized stop, viewpoint, action and translation rows. The exact JSON remains the preservation record, including incomplete authoring work and deleted snapshots. Normalized tables contain active materialized stops; deleted entries remain in the private version document and cannot enter publication.

The transaction locks the tour, compares the expected revision, and commits all content and the draft pointer together. Stale saves return the current snapshot and never overwrite it. A successful request ID can be replayed with identical content; reusing it for different content fails. Network retries must retain the original request ID and payload. An ambiguous response must not be retried with a new ID before checking the authoritative state.

Imports compare scan/model scope, exact parsed raw draft equality, confirmed active count, and actual deleted snapshot count. The browser backup is retained; there is no automatic import or restoration of sixteen stops.

## Narration and trusted verification

The existing `guided_tour_media` table is extended rather than replaced. Recordings use language codes `en-US`, `es-US`, `fr-FR`, `ar`, `zh-CN`, `ja-JP`, and `pt-BR`, with `female` or `male` voice profiles. Browser speech is not a verified asset.

`guided_tour_register_media(p_tour_id,p_payload)` accepts:

```ts
{
  stop_id, language, voice,
  storage_bucket: 'guided-tour-drafts',
  storage_path: `${buildingUUID}/${tourUUID}/...`,
  mime_type, duration_ms, checksum, script_sha256,
  captions: [{startMs,endMs,text}], provider,
  license: {status:'permitted',evidence:string, ...}
}
```

The file must already exist and match the current saved stop/script. Registration records unapproved metadata. Registered paths become immutable to browser users; replacement uses a new path and asset ID. Private buckets `guided-tour-drafts` and `guided-tour-published` have no anonymous policies. The earlier `guided-tour-audio` bucket remains private for compatibility.

Only the service role can call `guided_tour_record_verification(p_kind,p_payload)`:

- `media`: exact `asset_id`, `checksum`, measured `byte_length`, `duration_ms`, `mime_type`, `playback_validated:true`, and `verification_provider:'connectlabs-wav-decoder-v1'`. The verifier also creates and checks an immutable private copy at `guided-tour-published/${building}/${tour}/${asset}/${checksum}.wav` and supplies `published_storage_bucket` / `published_storage_path`. The current decoder supports verified PCM/float WAV; compressed formats require a trusted decoder before approval.
- `sweeps`: `scan_id`, `model_id`, `provider:'matterport-model-api'`, and an enabled-sweep catalog `sweeps:[{id,enabled,floor_id?}]` obtained by the trusted server integration. Owner-authored sweep booleans and local SDK assertions cannot establish this receipt. Publication requires a catalog verified within 24 hours; public playback rechecks the recorded catalog and current source visibility.

`guided_tour_review_media(p_asset_id,p_approved,p_expected_checksum,p_expected_script_sha256)` records the actual owner and timestamp after trusted file/playback verification, valid captions, permitted rights evidence, and current script checks. It records script, caption and content hashes plus draft revision. Explicit re-review can approve changed localized metadata against the same unchanged script and recording.

`script_sha256` hashes exact UTF8 narration, without trimming. `content_sha256` hashes PostgreSQL JSONB text for `[title,description,narration,audioDescription]`, with null strings coalesced to empty. For the client, stringify each string and join with `', '` inside brackets. A changed script or localized content invalidates readiness even if an older asset retains its historical approved label. Versioned approval records preserve earlier approved content when the same recording is explicitly re-reviewed for a later draft. Approvals are never inferred from a client boolean.

`guided_tour_list_media(p_tour_id)` returns owner-only rows. Row names include `stable_stop_id`, `language_code`, `voice_profile`, `script_sha256`, `content_sha256`, `checksum`, `captions_sha256`, `file_verified_at`, `playback_validated_at`, `approved_by`, `approved_at`, `approved_revision`, `license`, and the private storage paths.

Narration-timed cues require `{atMs,reviewed:true,assetId,assetChecksum,scriptHash}` for the exact language/voice recording. Publication rejects inherited timing from another recording. Ordinary static or single-point stops do not need extra viewpoints or narration cues.

## Publication and public playback

`guided_tour_validate` and `guided_tour_publish` share parameters `p_tour_id`, `p_expected_revision`, optional `p_variants`, and optional `p_phased:false`. Variants are `[{language,voice}]`; null requires all seven languages and both voices. A subset requires explicit phased approval. Duplicate or unknown variants are rejected.

Validation returns `{ready,revision,blockers,counts,variants}`. Blockers include stop, language, voice, code and actionable message where relevant. Counts reflect stored active content and actual required variants; 14 stops with all variants means 196 required primary assets. The server validates current model, public building/floors/rooms/equipment, source freshness, enabled verified sweeps, camera/action limits and review, localized content, exact recording approvals, byte/playback evidence, rights, captions and cue bindings.

Publication locks the scan before tour rows and referenced authorization rows, validates the saved revision, creates a separate immutable snapshot, then atomically switches the published pointer and makes the selected tour the scan's public default. Rollback selects its tour as default likewise. Errors or blockers retain the previous pointers. Draft editing remains separate. Responses are `{status:'published'|'blocked'|'conflict',version_id?,version_number?,manifest?,blockers?}`.

Additional owner RPCs:

- `guided_tour_history(p_tour_id)` returns an array of published version summaries with `version_id`, `version_number`, `source_revision`, `published_at`, `status`, `variants`, and `is_current`.
- `guided_tour_unpublish(p_tour_id,p_expected_revision)` returns `unpublished` or `conflict`.
- `guided_tour_rollback(p_tour_id,p_version_id,p_expected_revision)` revalidates an earlier unrevoked snapshot and returns `rolled_back`, `blocked`, or `conflict`.
- `guided_tour_revoke_version(p_tour_id,p_version_id,p_reason)` urgently withdraws a version and prevents pinned playback. A revoked version cannot be rolled back.

Anonymous `guided_tour_published(p_scan_id,p_model_id,p_version_id?,p_tour_id?)` returns a deliberate public manifest or null. It never returns raw drafts, deleted bin snapshots, source fingerprints, private inventory fields, storage paths, or approval identities. Content includes `tourId`, `versionId`, `versionNumber`, selected `variants`, and active `stops[].variants[language][voice]` with approved tracks and asset IDs. Camera metadata is projected through an allowlist.

`guided_tour_public_list(p_scan_id,p_model_id)` returns the title, description, stop count and version ID for each current playable publication on that model. The visitor selects a tour from this list when more than one is published. The list excludes drafts, unpublished tours and publications withdrawn by current source or media checks.

Visitors pin `versionId`. Normal republish/unpublish does not change a visitor's existing snapshot. Urgent revocation, source withdrawal, removed sweeps, or recording withdrawal prevents subsequent access. `guided_tour_public_status(p_version_id)` provides a small `{available:boolean}` result. `guided_tour_playback_asset(p_version_id,p_asset_id)` authorizes an asset only when it belongs to that still-authorized snapshot. The Edge proxy checks this gate on requests and streams verified private bytes with no-store caching; no long-lived signed public URL is returned.

Owner-only metadata updates to `guided_tours` may notify other sessions through the existing `supabase_realtime` publication when present. Full documents and private media are not added. Focus/explicit refresh remains the fallback; application data is never continuously polled through the large draft endpoint.

## Verification and release limits

`node scripts/test-database.mjs guided_tour_sync.sql` applies all real application migrations into an isolated database with Supabase Auth/Storage schema shims. It verifies exact 14/2 preservation, retries, CAS conflicts, rollback on failures, multiple tours, owner isolation, anonymous denial, unverified sweep/media rejection, source privacy, invalid model/sweep/actions, 196-variant approval, publication, immutable history, draft separation, failed-publish retention, pinned reads, private storage, unpublish, rollback and urgent revocation. Synthetic receipt fixtures do not claim actual Matterport or commercial narration verification.

Before the approved production release: review both migrations and storage/function policies; run staging tests and actual integration checks; configure the trusted verification functions with existing service credentials; apply migrations in order; deploy the reviewed application/functions; verify new-tour creation and readback in two isolated authorized sessions; approve only genuinely reviewed narration; and publish only when server checks pass. A legacy export is optional for a later explicit import. A deployment must never auto-import or auto-publish.

Rollback should first unpublish or switch to a still-valid historical snapshot, then revert the application if necessary. Retain the additive schema, original export and immutable revisions. Do not run the old destructive table-drop rollback script on preserved production tours.
