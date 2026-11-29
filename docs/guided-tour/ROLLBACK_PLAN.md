# Guided tour release and rollback plan

This plan is prepared for review. Neither tour migration has been applied to production, no authoritative browser export has been imported, and this work does not authorize production deployment or publication. Use the existing Supabase project `mrlljcfrybwwhdcbouqr` and existing ConnectLabs Render site in MetaDigi Labs Workspace. Do not create replacement services or reset inventory.

## Before the one production approval

1. Obtain the administrator-confirmed export containing 14 active stops and two deleted snapshots. Preserve the exact JSON bytes and SHA256 independently of browser storage and the repository. Verify counts, IDs/order, viewpoint/orientation data, all camera sequences, scripts/translations, review state and legacy audio references. Synthetic fixtures cannot substitute for this backup.
2. Preserve any actual local preview recordings separately. Their presence is not evidence of production licensing or approval. Export narration metadata, captions and rights evidence. Back up private Storage object bytes in addition to database metadata; a database backup does not include stored file contents.
3. Retain the previously verified Render deploy/commit and environment-variable names/configuration without copying secret values into artifacts. Record the current Supabase migration list and affected grants/policies. Obtain a database backup/restore point using the existing project's approved backup mechanism.
4. Review both SQL files, schema/type output, RLS/security report and isolated tests. Verify actual trusted model/media functions and credentials in staging. Record any blocked actual Matterport or hosted checks explicitly. Do not label shims as production evidence.
5. Present the ordered schema, function, application, import/read-back and operational checks as one release request. No push to the auto-deploy production branch, hosted SQL change or content publication happens before that approval.

## Ordered approved release

1. Apply `supabase/migrations/20261126085817_narrated_guided_tour.sql`, then `supabase/migrations/20261127081901_guided_tour_shared_publication.sql`. Both are additive and contain no reference content, import, backfill or publication. Stop on an unexpected existing object or schema mismatch and review; do not drop/recreate tables to make a migration pass.
2. Verify migration status, RLS/grants, private buckets and restricted function execution. Run the hosted advisors and resolve release-relevant findings. Preserve evidence without secrets.
3. Deploy the reviewed `guided-tour-media` Edge function and required server-only verification credentials, using the existing Supabase project. Keep explicit owner JWT checks in the handler. Verify anonymous requests cannot reach upload/approve/verification actions and can only stream an authorized published asset.
4. Deploy the reviewed application to the existing Render site. Confirm it uses the expected Supabase project and Matterport model. A build must not seed, import or publish a tour.
5. In authenticated administration, explicitly create/select the intended shared tour and import the confirmed 14/2 JSON through the preview/CAS workflow. Compare the server read-back with the complete document and exact export checksum. Keep the original browser/local backup until the administrator verifies preservation.
6. Open two independently isolated authenticated sessions. Verify active/deleted counts, IDs/order, viewpoint/camera metadata, translations, save/read-back, refresh/focus sync, stale revision conflict and network recovery. Confirm an unrelated account and anonymous visitor cannot access the draft or draft audio.
7. Verify the actual Matterport catalog. Upload only licensed recordings, verify actual bytes/playback and captions, and explicitly review each requested language/voice. Full release requires seven languages and two voices; a subset needs explicit phased confirmation.
8. Publish only after current server readiness succeeds and the administrator confirms the selected tour will become the public default. Confirm public manifest/media, immutable version pinning, draft separation and history. With no published tour, show Coming Soon while Matterport exploration remains available.

## Recover an operational publication problem

- For incomplete or failed publication, keep the current published pointer. The transaction already guarantees this; investigate the exact returned blockers rather than disabling checks.
- For an urgent content/privacy issue, revoke the affected version with the administration RPC and a reason. This stops new starts and subsequent pinned status/media requests. A client may have buffered earlier bytes; the player checks revocation and stops. Do not issue new public media URLs.
- For a routine withdrawal, use Unpublish. New visitors see Coming Soon. Existing pinned historical sessions continue unless explicitly revoked.
- To restore a previous approved version, use History → Rollback. The backend revalidates current visibility, sweep/recording access and approvals, then atomically selects that version and tour as the public default. A revoked or newly private version is blocked.

## Recover an application or schema release problem

1. Unpublish/revoke if the issue exposes incorrect content. Preserve the affected draft and immutable versions for diagnosis.
2. Restore the previously verified Render application deploy using the existing service's rollback mechanism. Do not force-reset the repository or overwrite independent work. The new additive tables and exact backups remain intact.
3. Leave the additive tour schema in place while investigating; old application builds should ignore it. If a schema correction is necessary, prepare another reviewed forward migration and test it locally. Do not run `scripts/rollback-narrated-guided-tour.sql` against preserved production work: that earlier proposal drops tour tables and is not this release's recovery procedure.
4. Restore database metadata and Storage bytes only through a separately reviewed disaster recovery procedure if data was actually lost. Confirm the backup and storage object manifests agree before returning to service. Preserve original IDs, revisions and checksums.
5. Re-run owner/anonymous access checks, two-session persistence and actual Matterport/media integration before another approved release.

## Evidence to retain

Keep the exact authoritative export/checksum; media/caption/rights manifests and object backups; reviewed migration files/order and advisor output; generated structural types; isolated SQL and browser reports; actual integration results; deployed application/function identifiers; explicit narration/publication approvals; and the last known good published version. Store credentials only in existing secret management. Tour content must survive application deployments independently.
