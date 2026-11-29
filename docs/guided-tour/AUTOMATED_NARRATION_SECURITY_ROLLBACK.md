# Automated narration — final security and rollback review

Reviewed 27 November 2026 for the existing ConnectLabs project `mrlljcfrybwwhdcbouqr`. The review approves the additive migration and code for a **generation-disabled deployment**, subject to the deployment checks below. It does not approve provider credentials, paid requests, tour approval or publication.

Migration reviewed: [`20261127141807_guided_tour_generation_jobs.sql`](../../supabase/migrations/20261127141807_guided_tour_generation_jobs.sql), SHA-256 `d005da20389a68d2c5ce2e552571b3d6cf5ba78e526af702db553bab480cc5d6`. The approved SQL was not changed during this review.

## Security findings

No blocking defect remains for the disabled release after the focused source validation fix below. This was a source/SQL review with isolated execution, not a hosted penetration test or approval to enable billing.

| Boundary                  | Verification                                                                                                                                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Existing architecture     | Adds one private job table. Existing tours, stops, translations, media, reviews, POIs, viewpoints, camera actions and versions are reused. No existing table is dropped/recreated and no tour is imported, approved or published.                                                                       |
| Queue confidentiality     | New private table has RLS enabled and no client table grants. Public RPC wrapper is `SECURITY INVOKER`; only `service_role` may execute it or its private dispatcher.                                                                                                                                   |
| Privileged code           | Private definer functions use an empty fixed search path and qualified relations. Dispatcher checks legacy/modern service claims and database role, then rechecks current building permission using the actor verified by Auth at the Edge boundary. No user-editable metadata authorizes access.       |
| End-user authorization    | Edge `status` and `enqueue` require a valid Auth user and access to the specific tour through its existing RLS. The RPC checks owner/manage permission again. Client-supplied actor identities are ignored by the HTTP handler.                                                                         |
| Worker authorization      | A separate server-only secret of at least 32 characters protects `process`; no worker secret is accepted through a browser CORS preflight. Only server workers should hold this secret.                                                                                                                 |
| Paid-service gates        | Speech, Translator and generation flags must all be exactly `true`, with keys, regions, rate values and a worker secret present. Disabled HTTP actions stop before enqueue/process, and a disabled worker does not claim jobs. The old standalone media generation lane is permanently disabled.        |
| Charges and concurrency   | Atomic reservation precedes provider calls. One database lease serializes provider units globally. Exact request/content/voice reuse prevents duplicate jobs; matching verified audio is reused. Ambiguous failures retain their reservation and require operator attention instead of automatic retry. |
| Content preservation      | Current content hashes are checked before reservation and persistence. Translation saves merge into the latest document using the existing revisioned saver, retaining other stops and saved versions. Concurrent changes stop stale jobs.                                                              |
| Storage                   | Draft and verified playback copies remain private. Registered caption sidecars become immutable with their associated media. Upload retries check exact bytes rather than overwrite. Public playback still checks published version membership/revocation.                                              |
| Verification and approval | MP3 receipts require the exact trusted MP3 verifier, bytes/duration metadata, matching private paths and existing Storage objects. WAV support remains. Generation records no approval; the existing owner listening/rights/localization review remains required.                                       |
| Secret handling           | Keys/service credentials are read only by Edge/server code. Responses expose a fixed job-field allowlist, not actor IDs, worker tokens or Storage internals. Final deployment must scan the emitted frontend bundle and avoid printing environment values.                                              |

Review found one avoidable-charge path: an English script exceeding the speech adapter's eight-sentence limit could previously be translated before failing at the audio phase. The worker now validates the English narration **before** reserving translation, and validates all seven returned narrations before saving a localized draft. If provider output exceeds the speech limits, the possible translation charge remains recorded and the job stops for attention without saving partial translations.

The focused worker/HTTP/provider test file passes **16 tests**, including the two new source/output validation regressions. Existing database-worker QA passes 15 acceptance checks, including modern PostgREST claims, client denial, deduplication, leases, caps and malformed verification receipts. The final production review should additionally confirm live role grants/RLS and compare the before/after existing-data fingerprints; those deployment observations belong in the production report.

## Non-destructive rollback

Use [`scripts/disable-guided-tour-generation.sql`](../../scripts/disable-guided-tour-generation.sql). This is an operational disable, not a schema downgrade. It revokes queue-dispatcher execution from the service and client roles and keeps every existing data row, job, ledger, Storage object, RLS policy and verification function. It intentionally retains the additive MP3 receipt validator and caption immutability predicate, so recordings already generated remain protected and playable through existing published manifests.

1. Set `GUIDED_TOUR_GENERATION_ENABLED=false`, `AZURE_SPEECH_ENABLED=false` and `AZURE_TRANSLATOR_ENABLED=false` in the Edge runtime. Confirm the deployed status/worker response shows disabled.
2. Stop the supervised worker and stop scheduling new invocations. Let any already running provider unit finish and checkpoint. Do not revoke access while a live provider request is still waiting to persist its result.
3. Snapshot queue rows, current grants and deployment identifiers. Inspect any `running` or `needs_attention` rows before taking action. The SQL refuses rollback while an unexpired running lease exists. If a worker disappeared, wait for its provider deadline/lease to expire and preserve the uncertainty record; do not delete/reset its reservations.
4. Execute the disable SQL against **only** `mrlljcfrybwwhdcbouqr`. Check both dispatcher functions deny `service_role`, `authenticated` and `anon`. Manual upload/verification and public published playback use their existing separate RPCs and remain available.
5. If necessary, roll back the frontend and Edge implementation to the deployment IDs/source archive captured before release. Keep the disabled flags. Keep the new database structures and MP3/caption protections. Do not run a table-deletion down migration or rewrite stored tour versions.

To restore queue access later, execute [`scripts/restore-guided-tour-generation-access.sql`](../../scripts/restore-guided-tour-generation-access.sql). It grants the two dispatcher functions only to `service_role`; client roles remain denied. It does **not** enable either provider, authorize a charge or replay an uncertain job. All three flags stay false until separate approval and live validation.

The live-lease guard assumes new scheduling has already been stopped and enable flags are false; the SQL guard alone is not a substitute for those first two steps. Revoking functions in the middle of a paid unit would prevent its later checkpoint and force manual recovery, so drain before revocation.

## Executed rollback rehearsal

`node scripts/test-guided-tour-generation-rollback.mjs` passes **6 checks** in isolated PGlite using the real migration chain, application RPCs and RLS:

1. Rollback refuses a live lease without altering access or running work.
2. All guided-tour data, saved versions, queued/terminal jobs, Storage data, RLS policies and WAV/MP3/caption support definitions are identical before and after rollback.
3. Service, authenticated and anonymous callers cannot invoke either queue dispatcher after rollback.
4. Existing trusted media verification stays executable.
5. Repeating rollback is safe and retains data.
6. Restoring access permits the trusted service only and preserves all snapshots.

Evidence: [`security-rollback-qa.json`](../../artifacts/guided-tour-production/security-rollback-qa.json). Rehearsal performs zero provider calls and zero production mutations. It verifies the rollback SQL, not a production rollback event; no production rollback was executed by this review.
