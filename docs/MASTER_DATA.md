# Admin master data

Open **Admin → Master Data**, or `/master-data`, and choose an owned building.

The page provides create, read, update and delete forms for categories, category-specific space types, amenities, buildings, floors, 3D spaces, scan-floor links, rooms, companies, company assignments, equipment, markers, 360° viewpoints, floorplans, floorplan mappings and building settings. Records can be searched and exported as JSON or insert-only SQL snapshots.

Category and type changes feed the room editor dropdowns. Amenity selections use the building’s catalog. Retire an option by clearing Active to prevent new selections while retaining existing assignments. Renaming used options updates room values. Options in use cannot be deleted; remove their assignments first. Existing rooms without a category remain unclassified until an admin assigns one.

Each account can manage its own buildings. Database row-level policies enforce ownership independently of the interface. System IDs, ownership, timestamps and publication internals are read-only. Existing publishing workflows remain responsible for public visibility. Record deletion requires typing DELETE and can cascade to dependent records according to existing foreign keys.

## SQL migrations and seed data

- `supabase/migrations/20261112112135_admin_master_data.sql` creates the catalog tables, owner policies, validation and propagation triggers, metadata endpoint and seed endpoint. It supersedes the never-applied draft preserved in `supabase/drafts/20261111182000_space_option_management.sql`.
- `supabase/seeds/master_data.sql` restores missing defaults for buildings owned by the authenticated caller. Set the normal owner JWT context when running the seed through SQL. The script does not overwrite records.
- **SQL exports → Download DDL** downloads the migration; **Download seed SQL** downloads the seed script. These are reviewable SQL files, not a SQL execution console.
- **Download DML** exports the selected table’s records with explicit IDs and building references, safely quoted literals and `ON CONFLICT DO NOTHING`. Apply migrations first, review snapshots, and import parent tables before their children. JSON exports include complete records for inspection.
- **Restore missing defaults** runs the owner-scoped, idempotent seed endpoint. Deleted default options can be restored by this action.

Validation: `npm test`, `npm run test:db`, `npm run build`, and `npx playwright test tests/master-data.spec.ts`. Browser checks use isolated API fixtures; database suites exercise real constraints, propagation, seeds and cross-account access in temporary databases.

## Database advisor review

The schema and seed RPCs intentionally use SECURITY DEFINER, an empty search path and an explicit building-owner check. Only authenticated callers receive execute permission. The [signed-in SECURITY DEFINER advisor](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable) reports these two expected endpoints; cross-account denial is covered by database tests. Existing unrelated project advisories were present before this migration.
