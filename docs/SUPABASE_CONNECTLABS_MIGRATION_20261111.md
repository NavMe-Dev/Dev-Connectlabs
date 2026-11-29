# ConnectLabs Supabase migration — 2026-11-11

Status: migration and database, Storage, API, CORS, browser and production-build
checks complete.

| Role        | Project reference      | Dashboard name |
| ----------- | ---------------------- | -------------- |
| Source      | `kzpvhzyefdtrtidrbuxb` | NavMe-2.0      |
| Destination | `mrlljcfrybwwhdcbouqr` | connectlabs    |

## Scope and preservation

This was a ConnectLabs-only migration from a shared source project. Source
application records and unrelated NavMe data were left untouched. The migration
preserved room IDs and details, occupancy, company assignments, markers,
viewpoints, floorplan polygons, publication flags and equipment associations.
Pending UI, option-management and Space Type constraint migrations were not
applied.

- All 15 ConnectLabs tables and 254 rows were copied. Canonical row hashes
  matched the source snapshot and destination; a final source comparison also
  confirmed the source records were unchanged.
- Source and destination schema exports matched byte for byte: 20 routines,
  131 constraints, 23 standalone indexes, 59 policies and 20 triggers.
- Twenty ConnectLabs migration-history records were copied. The unrelated
  NavMe migration-history record was excluded. After comparing all twenty SQL
  bodies with the repository, eight destination history timestamps were aligned
  with the corresponding local filenames. Original SQL statements were preserved.
  The temporary schema-restore tracking record was replaced by this original
  history, leaving twenty applied migrations and only `space_option_management`
  pending in the active local migration directory. No migration SQL was replayed
  during this metadata alignment; original source and destination history backups
  were retained privately.
- No ConnectLabs Realtime publication memberships existed to transfer.

## Auth

The original ConnectLabs-linked owner and identity were restored with the same
UUID and password hash, preserving existing ownership and the owner's password.
Only this linked user was transferred; the other four source users were outside
the ConnectLabs scope. Existing Auth configuration already matched between
projects.

Source sessions and refresh tokens were excluded. A fresh sign-in is required
against the destination project. Before restoring the original owner, a
provisional destination account was privately backed up and deleted with the
user's explicit approval.

## Storage and Edge Function

Both buckets remain private:

| Bucket           | Verified contents             |
| ---------------- | ----------------------------- |
| `spatial-images` | Empty                         |
| `spatial-models` | One GLB file, 5,234,556 bytes |

The GLB content hash and object ownership matched the source. Bucket and object
access remain subject to the migrated policies.

The deployed `space-assistant` source code was copied unchanged from source
version 5 to destination version 1. Its existing `verify_jwt = false` setting
was preserved. The destination's custom `ALLOWED_ORIGINS` secret contains exactly
`http://127.0.0.1:5173,http://localhost:5173`, matching the local HTTP Vite setup.
No wildcard or unknown source origin was copied.

## Local cutover and verification

The local `.env` now uses the destination URL and publishable key. No privileged
key was added to frontend configuration. Auth test fixtures derive their storage
key from the configured Supabase URL instead of the old project reference.

The local CLI link cache was switched to the destination, and stale source
pooler metadata was removed. `supabase link` stalled; it did not complete
successfully. The ignored local cached project metadata was updated directly
after backing it up.

Verification completed:

- Database row hashes and schema exports matched.
- Storage bytes, content hash and owner metadata matched.
- Anonymous public-experience responses matched, including 45 published
  spaces. The destination public-equipment query and assistant endpoint
  succeeded.
- Local CORS checks and the production build passed.
- The local Admin Editor fetched all 52 spaces from the destination, with no
  requests to the source project. This check used real destination Auth and
  database responses with the Matterport SDK mocked. All temporary verification
  sessions were revoked; the destination has one user and zero active sessions.
- Six schema-export tests and two focused browser tests passed, covering
  public exploration with an expired admin session and workspace ownership.

The production frontend has not been deployed.

The destination security advisor reported no missing-RLS findings for the copied
ConnectLabs tables. It reported warnings for the platform-created
`public.rls_auto_enable()` function being executable by
[anonymous](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable)
and
[authenticated](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)
roles, plus disabled
[leaked-password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
These settings were left unchanged during the scoped migration.

## Recovery material

Private source snapshots, the provisional-account backup, source environment
rollback material and prior CLI cache are stored outside the repository at
`/private/tmp/connectlabs-migration-20261111`. The directory has mode `0700`;
files containing secrets have mode `0600`. This report contains no credentials,
email addresses, password hashes or raw application records.

Local rollback uses the saved environment and CLI-cache backups, followed by a
local server restart. No destructive remote rollback was performed or prepared
as an automatic action. The source project remains available and unchanged for
review and recovery.
