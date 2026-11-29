# Guided tour database schema

Status: reviewed local release candidate. Production project `mrlljcfrybwwhdcbouqr` has not received these tour migrations. No tours, assets, browser imports, or publication are seeded by schema deployment.

Apply in order after the consolidated release approval:

1. Existing proposal: `supabase/migrations/20261126085817_narrated_guided_tour.sql`.
2. Additive extension: `supabase/migrations/20261127081901_guided_tour_shared_publication.sql`.

The extension preserves and reuses the six proposed tour tables and existing spatial building, scan, floor, room and equipment records. It removes the proposed one-tour-per-scan/mode restriction and adds an explicit default tour selector. It does not change canonical inventory or Matterport models.

```mermaid
erDiagram
  spatial_buildings ||--o{ guided_tours : owns
  spatial_scans ||--o{ guided_tours : scopes
  guided_tours ||--o{ guided_tour_versions : retains
  guided_tours o|--o| guided_tour_versions : draft_pointer
  guided_tours o|--o| guided_tour_versions : published_pointer
  guided_tour_versions ||--o{ guided_tour_stops : snapshots
  guided_tour_stops ||--o{ guided_tour_viewpoints : orders
  guided_tour_stops ||--o{ guided_tour_actions : orders
  guided_tour_stops ||--o{ guided_tour_translations : translates
  guided_tour_translations ||--o{ guided_tour_camera_cues : legacy_cues
  guided_tours ||--o{ guided_tour_media : records
  guided_tour_media ||--o{ guided_tour_reviews : approves
  guided_tours ||--o{ guided_tour_reviews : audits
  spatial_scans ||--o{ guided_tour_pois : shares
  spatial_scans ||--o| guided_tour_model_catalog : verifies
  guided_tours ||--o{ guided_tour_requests : deduplicates
```

The last two entities live in `spatial_private`; the others live in `public` with RLS and explicit grants. Cross-table source checks supplement FKs: ownership, scan/model identity, floor links and current public visibility are checked inside the publication transaction and public access functions.

| Entity                                           | Purpose and integrity                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `guided_tours`                                   | Building/scan/model identity, title, description, mode, default flag, draft revision, draft pointer, published pointer and last writer/time. At most one default per scan. Multiple named tours are supported.                                                                                                      |
| `guided_tour_versions`                           | Immutable saved document, SHA256, revision, exact import text/checksum, creator/time, immutable public manifest, selected variants, source revision, publication time and explicit urgent revocation metadata. Draft and published pointers reference versions of the same tour through composite FKs. |
| `guided_tour_stops`                              | Active stop rows for a particular immutable version, stable authoring ID, contiguous order, optional incomplete location fields, original resolved payload, server-derived source snapshot/hash, presentation and location review state.                                                               |
| `guided_tour_viewpoints` / `guided_tour_actions` | Ordered point/action payloads tied to the stop/version; unique stable keys within a stop. Publication enforces viewpoint and action limits, enabled sweeps, references, review, duration, angle, framing and cue bounds.                                                                               |
| `guided_tour_translations`                       | Seven language codes, localized text, captions, script SHA and content revision. Full original authoring JSON remains available even when an incomplete translation cannot yet enter a normalized ready row.                                                                                           |
| `guided_tour_camera_cues`                        | Retained compatibility table from the original proposal. New flexible sequences and recording-bound cue timings remain in versioned point/action payloads.                                                                                                                                             |
| `guided_tour_media`                              | Stable stop/language/voice identity; immutable recording paths, checksums and measured duration; script/content/caption hashes; provider/rights evidence; verification and playback receipts; approval actor/time/revision; private published-copy path; withdrawal state.                             |
| `guided_tour_reviews`                            | Append-only API audit of exact recording checksum, script/content/caption hashes, approved/rejected decision, administrator and time. Earlier approved content remains valid for its pinned published snapshot when later metadata is reviewed.                                                        |
| `guided_tour_pois`                               | Separate reusable POI payloads per scan/model, stable ID, revision and last writer/time. POI updates use CAS. The returned library is separate from the preserved original draft.                                                                                                                      |
| `spatial_private.guided_tour_requests`           | Successful request IDs scoped to actor, operation and payload SHA; repeated identical operations return their saved response. Conflicting ID reuse is rejected.                                                                                                                                        |
| `spatial_private.guided_tour_model_catalog`      | Enabled sweeps obtained by the trusted Matterport API verifier. Owner JSON cannot establish verification. Publication requires recent verification; public access checks current catalog membership.                                                                                                   |

The server document is a lossless `GuidedTourDraft` plus an explicitly materialized active `resolved_stops` list. Deleted snapshots, tombstones, camera metadata, translations, old audio references and unknown additive fields remain in its private JSON. A new browser reads that document and never regenerates the packaged sixteen stops. New tours start empty and need no export. A legacy export is only needed if the administrator later elects to import that older draft.

Media bytes use private Storage buckets. `guided-tour-drafts` holds owner uploads. Trusted verification creates immutable checked copies in `guided-tour-published`. The proposed `guided-tour-audio` bucket remains private for compatibility. Caption content is durable in the media row and projected into the immutable manifest; it does not depend on a local subtitle cache. Supabase database backups alone do not back up Storage object bytes, so release and recovery evidence must include both.

Indexes cover scan/default selection, tour/version stop order, stable stop IDs, media variants, per-asset content approval history and source FKs. Publication obtains locks in scan-before-tour order, then checks current source and media authorization before atomically switching pointers. Failed validation/transactions leave the previous published pointer intact.

Generate structural database types from the actual local schema with:

```sh
node scripts/generate-guided-tour-types.mjs
```

This runs all real migrations in isolated PGlite and introspects `information_schema` / `pg_catalog` to generate `src/lib/guided-tour-database.types.ts`. It does not query production. The dedicated type file is intentionally separate from the application's broader database client; semantic JSON RPC response types are handwritten in `guided-tour-rpc.ts` and are not described as autogenerated.

See [SERVER_RPC_CONTRACT.md](./SERVER_RPC_CONTRACT.md), [RLS_SECURITY.md](./RLS_SECURITY.md), and [ROLLBACK_PLAN.md](./ROLLBACK_PLAN.md) for API behavior, permission tests and release recovery.
