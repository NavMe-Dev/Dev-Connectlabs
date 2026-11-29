# Guided tour publishing workflow

The administrator workflow is **shared draft → preview → review → publish**. The public experience reads an immutable approved version from Supabase. Browser recovery data, device speech, local draft recordings, deleted stops, and the packaged reference itinerary do not authorize public publication.

This workflow becomes operational after the reviewed database, private Storage, Edge Function, and frontend release is deployed. This document does not represent approval to perform that release. See [STORAGE_SETUP.md](STORAGE_SETUP.md) for the manual deployment requirements.

## Recover and establish the shared draft

Export and checksum the administrator-confirmed configured source before import. For the requested production migration, confirm **14 active stops and 2 deleted stops** with the administrator. Preserve captures, orientation, camera actions, POIs, translations, narration references, reviews, and Deleted bin snapshots. Keep this backup until the migrated server content is verified.

Compare the local/exported content with the existing server revision before an explicit import. Do not upload the original 16-stop template over the configured tour, silently prefer a newer browser timestamp, or use test data as the production migration source. With no recovered authoritative draft, leave the production import pending.

Once imported, the server revision is authoritative. “Saved to server” requires a confirmed server response. On a concurrent-edit conflict, retain the local recovery copy, inspect the current server revision, and explicitly reload or reconcile; do not silently overwrite another editor's changes. Test the result in two independently authenticated browser sessions with separate storage.

## Prepare the content

Use the same complete draft for the header, Quick Setup, stop status, and full preview. “Captured,” “reviewed,” “camera sequence valid,” “location ready,” and “ready to publish” describe different checks. A legitimate reviewed single-point stop needs one captured view. Advanced presentation styles may require additional reviewed points and actions.

Resolve each exact stop-specific issue, including model/scan/floor identity, saved orientation, approved public sources, source changes, valid action references, and the current enabled panorama catalogue. “Verify saved model panoramas” invokes the trusted server verification adapter; a nonempty sweep string or browser-supplied list does not establish existence in the intended live model.

Preview the tour and its camera sequences in the existing Matterport viewer. The player uses the same SDK connection. Test the real integration for the intended model; report a human-verification challenge, unavailable SDK, or unresolved API/SDK identifier mismatch as a blocked live check. Do not label mocked navigation as live evidence.

## Review narration and timed cues

The full multilingual policy requires all seven languages—English, Spanish, French, Arabic, Chinese, Japanese, and Portuguese—and both female and male narration for every active stop. For 14 active stops, this is up to **196 primary recordings**. A translated script, a browser voice, or a cached draft recording is not an approved uploaded asset.

For every required variant, confirm:

- The current script and localized title, description, and audio description.
- A permanent private recording with verified bytes, checksum, measured duration, and valid sample data.
- Ordered timed captions within the recording duration.
- Actual uploaded-recording playback and explicit content/pronunciation review.
- Recording source, voice provenance, license/permission evidence, commercial/publication usage permission, and required attribution.
- An explicit approval by an authorized administrator for the current content revision and recording checksum.

The narration panel offers script/content preview, local draft generation where available, private listening, WAV upload/replacement, caption review, file verification, and approval. Initial durable verification supports PCM/IEEE-float WAV only. Convert compressed recordings before upload; no paid voice service or new subscription is configured.

Script edits invalidate the matching recording's script binding. Localized metadata edits require an explicit new content approval; an unchanged spoken script may reuse the same file after review. Replacements remain separate assets and do not rewrite an earlier published snapshot.

For narration-timed camera actions, review each selected language/voice timestamp against the approved recording. The cue review records the exact asset ID, audio checksum, and script hash. A changed recording or script requires a matching cue review. Legacy shared timestamps remain useful for local preview but cannot bypass publication checks.

## Validate and publish

1. Choose **Publish Draft**. The application saves the current draft, waits for server confirmation, and validates that persisted revision.
2. Review the returned counts and exact blockers. **Fix issue** opens the relevant stop and language/voice editor; resolve the issue and validate again.
3. Keep the default full multilingual policy unless an administrator explicitly approves a phased release. For a phased release, select the exact language/voice pairs to publish. Every selected pair must be complete and approved for every active stop; incomplete variants remain unavailable publicly.
4. Confirm that the reviewed revision and selected variants are approved for publication, then choose **Confirm publication**.
5. Accept publication only after the server returns `status: "published"`. The server repeats permission, revision, location, sequence, content, approval, caption, trusted-verification, and private-file checks inside the publication transaction.

Success creates an immutable version and atomically changes the public version pointer. The published tour becomes the default for its saved scan/model. A blocked, stale, unauthorized, or failed transaction retains the previous public version. Do not bypass a blocker by editing approval booleans, enabling a button, or directly changing the public pointer.

The frontend release is not repeated for each tour update. Subsequent saved edits, new approvals, and republishing use the same server workflow and create another immutable version.

## Public behavior and version pinning

When no approved version is available, the public experience offers independent Matterport exploration and hides the narrated-tour start action or displays a coming-soon state. It does not fall back to an administrator's local draft or the hardcoded reference sequence.

When available, visitors receive the approved stop sequence and explicitly published narration variants. The player pins that version for the session. Later administrator edits remain private; republishing affects new sessions while an existing session continues on its pinned version.

Audio comes through the checked `guided-tour-media` endpoint. Each byte request verifies publication membership, approval, revocation, and checksum. Responses use `no-store`, and no public Storage URL or service secret is exposed. The player checks lightweight availability metadata every 15 seconds and on focus/online events; it does not repeatedly reload the whole manifest.

## History, rollback, unpublish, and urgent revocation

**Publication & history** lists previous published versions. Restoring a version requests an owner-authorized rollback and rechecks current public locations, approved media, and version eligibility. A revoked or invalid version cannot be restored. Rollback changes the public pointer atomically while retaining the draft and history.

**Unpublish** removes the default public start action and retains the draft and version history. Normal unpublication preserves eligible sessions that already pinned the version. It does not delete recordings or erase the tour.

Urgent revocation is distinct from normal unpublication. The owner-only `guided_tour_revoke_version(p_tour_id, p_version_id, p_reason)` operation records a reason, revokes the selected immutable version, and prevents future reads of that version. Use the reviewed owner action where exposed, or an approved operational invocation of that RPC; do not substitute a direct database update. Checked byte requests then fail, and connected players exit after the next availability check. Already downloaded bytes cannot be recalled, and an offline visitor cannot receive a new revocation signal until connectivity returns.

## Required release evidence

Before production approval, retain evidence for the recovered source backup, isolated migration and RLS checks, two independent authenticated browser sessions using actual server persistence, reload/logout/login/offline recovery, concurrent edits, and the public allow/deny behavior. Exercise incomplete publication, missing/stale media, invalid locations/sequences/translations, unauthorized publish, transaction failure, successful staging publication, draft edits after publication, republish, rollback, unpublish, and urgent revocation.

Staging database fixtures and deterministic byte/manifest tests are useful implementation evidence. They do not establish production content approval, recovery of the configured browser draft, deployment of the Edge runtime, or a successful live Matterport test. Record unresolved credentials, model-identity mapping, actual media approval, and live-integration conditions as release blockers.
