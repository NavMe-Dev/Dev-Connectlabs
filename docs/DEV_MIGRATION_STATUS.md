# ConnectLabs PROD to DEV migration status

Status: **PARTIAL** (2026-11-30). PROD remained read-only. The 48 local migrations and 4,714 sanitized application rows were applied to the authorized DEV project. Storage files and Edge Functions remain pending.

## Scope

- Read-only source: `mrlljcfrybwwhdcbouqr` (MetaDigi Labs Inc).
- Authorized destination: `ussfjlncodrbnwcwjrnc` (Dev-NavMe).
- The separately mentioned `auuhokibdnvepcaotgtw` is outside this migration.

## Verified locally

- The repository has 48 SQL migration files and eight requested Edge Function directories.
- The local `.env` contains only public frontend configuration names. No database credentials were found there.
- Repository dependencies are installed and the pinned Supabase CLI is available in `node_modules/.bin`. PostgreSQL command-line client tools and Docker remain unavailable.
- The Supabase connector still fails with `Unknown tool`.
- Direct, read-only PostgreSQL queries through the configured PROD Session pooler succeeded. PROD has 32 public and 9 `spatial_private` application tables; 48 recorded migrations; 141 application functions, 112 public/storage policies, and 55 custom triggers.
- PROD database size is **397,489,843 bytes**. This is below the DEV Free plan's 500 MB database allowance, but restore overhead and growth must be checked.
- PROD Storage metadata reports **114,529 objects and 1,577,046,384 bytes** across six buckets. The public `tours` bucket alone holds 114,494 objects and 1,568,182,277 bytes. A full file copy exceeds the DEV Free plan's 1 GB file storage allowance. Approved files must be selected and measured first.
- User directed exclusion of the `tours` Storage bucket. The remaining bucket metadata totals **35 objects and 8,864,107 bytes**, within the published 1 GB file storage allowance. Guided-tour database tables remain in scope; their references to omitted `tours` files require verification in DEV.
- The DEV connection issue was corrected. Read-only verification confirmed access to `ussfjlncodrbnwcwjrnc` and an initially empty application schema.
- All **48 local migrations** were applied to DEV with explicit DEV URL, Vault updates skipped, and no seed data. Verification found all **41 application tables**, matching RLS flags, 48 migration records, five non-`tours` buckets, and 55 custom triggers. PROD has one additional `storage.objects.tours_temp_upload` policy and the source-only function `public.rls_auto_enable()`; their relevance requires review before final parity claims.
- PROD has 3 Auth users. The user created one new DEV-only Auth user. Imported owner/creator/reviewer references were remapped to that DEV user; no production Auth accounts, password hashes, or sessions were copied.
- Sanitized import committed **4,714 rows across 26 approved public tables** in one DEV-only transaction. Source company names and contacts were anonymized, private notes and workbook/source metadata were cleared, Google Maps was disabled, and enquiries, email settings/outbox, account tables, private job/log tables, and the `tours` bucket were excluded. The importer checked **74 foreign-key relationships** before commit. Two failed attempts rolled back completely before the successful import; they did not leave partial rows.
- Fresh DEV verification found **4,714 rows**, one valid building owner, 21 anonymized company contacts, zero enquiries, and **110,270,131 database bytes**, below the published Free plan database limit. The five DEV Storage buckets currently contain zero files.

## Required access and setup

1. Put existing PROD and DEV project secret/service-role keys in the ignored, private `.env.migration.storage.local` file. Transfer only approved files from the five non-`tours` buckets using those project-scoped Storage credentials, then verify database media references resolve. The `tours` bucket and its 114,494 objects remain excluded. No keys have been configured yet.
2. Deploy the eight Edge Functions to DEV with DEV-only secrets. Disable customer email, paid AI, production URLs, and automatic scheduling before functional tests.
3. Verify the development app with the DEV-only user, including published tours and all approved media, desktop/mobile layouts, and API isolation.

## Gate before migration writes

Audit source and destination schema, exact table counts, DB/storage sizes, objects and file sizes, RLS, functions, triggers, extensions, migrations, jobs, webhooks, and secrets dependencies. Check Free plan fit. Build a sanitized export excluding auth users, sessions, password hashes, enquiries, PII, and secrets; check foreign keys and storage references. Confirm that all connection targets resolve to the intended project refs before each write. Restore to DEV only, then compare schema, row counts, RLS, storage accessibility, and application behavior.

Schema and sanitized application data migration are complete on DEV. Approved Storage files, Edge Function deployment, and application verification remain pending. Database URLs alone do not authorize Storage object downloads/uploads or Edge Function deployment; the Supabase connector still returns `Unknown tool`.
