# Guided tour access and security

The tour schema remains unapplied to production. This review covers the local migrations `20261126085817_narrated_guided_tour.sql` followed by `20261127081901_guided_tour_shared_publication.sql`. Applying either migration, changing Storage policies, importing the authoritative browser draft, deploying functions, and publishing content require the consolidated production release approval.

## Authorization boundary

Tour administration reuses the existing `spatial_private.can_access(building_id,true,true)` ownership predicate. The currently migrated workspace model authorizes the building's actual owner; retired membership rows, arbitrary authenticated accounts, user-editable metadata and browser-provided owner IDs confer no tour privileges. The caller must have `auth.uid()`. Two devices authenticated as the authorized owner access the same server draft.

All tour tables in the exposed `public` schema have RLS. Explicit grants remove anonymous table access and direct authenticated writes, including published pointers and media approval fields. Authorized owners may read their private tour rows; mutations go through the guarded RPCs. Storage uses the first path segment as building UUID, safely parsed rather than cast from unchecked text.

| Actor                   | Read shared draft                               | Save/import                         | Approve/publish/history                      | Private media                                          | Public approved manifest                       |
| ----------------------- | ----------------------------------------------- | ----------------------------------- | -------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------- |
| Building owner          | Scoped tour only                                | CAS and idempotent request required | Scoped guarded RPC only                      | Owner upload/read; registered paths immutable          | Yes                                            |
| Other signed-in account | No                                              | No                                  | No                                           | No                                                     | Yes, through public projection                 |
| Anonymous visitor       | No table/RPC access                             | No                                  | No                                           | No direct bucket access                                | Explicitly published, authorized snapshot only |
| Trusted service         | Verification functions and required media reads | No browser import automation        | Cannot invent administrator content approval | Verify/copy/stream only through reviewed Edge handlers | Membership gate checked before streaming       |

## Privileged code

Public RPC functions are `SECURITY INVOKER` wrappers. Necessary privileged transactions and restricted projections live in the unexposed `spatial_private` schema with fixed empty search paths and explicit qualified names. Default function execution grants are revoked. Only the specific owner, public-read or trusted-service helper needed by each wrapper is granted. No broad schema/table grants are introduced.

Owner mutations authenticate and authorize the selected tour/building before writes or locks. Definer helpers with no direct client grant are reachable only through those guarded transactions. The two deliberately public helpers return a constrained published manifest or asset locator, not canonical private rows. Verification receipts are executable only by `service_role`; they also check the actual service role context. Server keys never enter frontend code.

Saved documents and published manifests are protected by immutable-version triggers and revoked client writes. Source and media authorization is checked server-side rather than trusted from the browser. Public camera fields are projected through an allowlist, including nested viewpoints/timings, and unavailable language/voice variants are omitted. Raw imports, deleted bin snapshots, fingerprints, private labels, local thumbnails and approval identities are excluded.

## Media and revocation

Both `guided-tour-drafts` and `guided-tour-published` remain private. Anonymous Storage policies are absent. Owner clients can upload only into their building's draft path. A registered recording path cannot be overwritten or deleted by the browser. Replacement creates a new path and asset ID. Owners cannot directly write the private published bucket.

The trusted verifier checks actual bytes/checksum, supported decoding, measured duration and playback validity, then creates and verifies the immutable private playback copy. Approval separately requires owner review, current script and localized content, valid ordered captions, usage-rights evidence and exact recording identity. Browser TTS and local generated files do not satisfy these conditions automatically. Recording-bound cue approval includes the exact asset ID, checksum and script hash.

The playback Edge function first calls `guided_tour_playback_asset(version,asset)` using the public access context. It then fetches verified private bytes with service credentials, checks checksum, and streams them with no-store caching. No permanent public URLs or long-lived signed URLs are issued. Urgent version revocation, source withdrawal or asset rejection stops subsequent access. A browser may already hold audio bytes fetched before revocation; the player also checks the small status endpoint and stops on withdrawal. Normal republish/unpublish retains an already pinned historical version until completion.

Trusted Matterport enabled-sweep verification is required before publication. If server API credentials/integration are unavailable, the system returns a specific verification blocker; owner assertions or nonempty sweep strings cannot bypass it. Existing independent Matterport exploration continues.

## Checked locally

`supabase/tests/guided_tour_sync.sql` runs in isolated PGlite against all actual migrations, with Auth/Storage schemas shimmed and service-role bypass behavior matching Supabase. Tests cover owner/other-owner/anonymous allow and deny paths, direct pointer and forged receipt denial, private Storage, model/source/sweep/action failures, CAS conflicts, idempotent imports, complete and phased publication, content approval invalidation, immutable history, failed-publication retention, rollback and urgent revocation.

Catalog assertions verify every exposed tour table has RLS; public RPCs do not run as definers; private definers fix the search path; anonymous draft reads/saves are not granted; and authenticated users cannot record trusted verification receipts or update publication pointers directly. The complete database regression also verifies existing application authorization and inventory behavior.

These tests do not claim hosted Supabase advisor results or live Matterport verification. Before release, run the hosted database advisors against the approved applied schema, review function/table grants and Storage policies, and exercise real owner/anonymous requests and the actual model API in staging. The release must retain these evidence boundaries.
