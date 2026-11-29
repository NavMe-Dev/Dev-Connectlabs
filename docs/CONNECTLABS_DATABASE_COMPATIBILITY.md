# ConnectLabs database compatibility — reviewed execution plan

Target: `kzpvhzyefdtrtidrbuxb` (dashboard name `NavMe-2.0`).
Only ConnectLabs `spatial_*` objects and its existing storage policies are in scope.
`spatial_ref_sys` is a PostGIS system table and is excluded. No NavMe objects change.

## Audit before execution

19 local migrations; 16 already represented by name and inspected schema.
Four of those have different remote timestamps: public_experience,
building_experience, google_photorealistic_maps, allow_safe_single_floor_assignment.
They must not be applied twice. The three migrations below are genuinely missing,
not partially applied. Canonical tables, RPC argument names, RLS and storage
policies were inspected rather than relying on history alone.

| Order | Migration                                                  | Scope and risk                                                                                                                                                                           | Data changes                                                                                                    | Recovery                                                          |
| ----- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1     | 20261110120000_company_profiles_and_assignment_details.sql | Add website, archive/public-description flags and assignment dates/notes; company guards; compatible end-assignment and private public-projection functions. Moderate: function updates. | No existing-field rewrites; new description approval defaults false.                                            | Companion company rollback; saved prior function definitions.     |
| 2     | 20261111053527_space_categories.sql                        | Add nullable Category and validation; append Category to already-approved public room JSON. Low: additive wrapper. Depends on existing publishing functions.                             | Owner declined backfill; all new Category values start NULL.                                                    | Companion Category rollback.                                      |
| 3     | 20261111120000_occupancy_status_and_equipment.sql          | Add equipment table, metadata, uniqueness, association guards, private public-read gate and owner RLS. New NOT VALID three-status constraint. Moderate: new access policies.             | Owner declined status cleanup; four legacy Inactive rooms remain unchanged. No equipment import or publication. | Companion equipment rollback; original status constraint remains. |

The still-pending Category and equipment scripts were revised before application
to honor the owner's schema-only decision. Do not use older copies containing
the Category backfill or four-room status UPDATE.

## Recovery readiness

Approved private snapshot: `/private/tmp/connectlabs-db-audit-20261111/`.
Directory permissions 0700; snapshot files 0600; outside the Git repository.
Contains canonical ConnectLabs rows, storage metadata and prior schema/functions.
It is a scoped logical recovery snapshot, not a full platform/auth or storage-byte backup.
Existing storage files are not modified by these migrations.
Data snapshot SHA256:
`75c5f8e1947ce77805c9257c05fe1c4be089375f2c82f47084b06e6de95218fb`.

`node scripts/verify-connectlabs-recovery.mjs <data-before.json>` restored
14 tables locally and rehearsed all three migrations. Every pre-existing field
value was preserved, including original timestamps, room IDs, statuses, markers,
company assignments, polygons and viewpoints.

## Compatibility findings

- Company contact phone, status and logo columns already exist. Website/archive
  and additional assignment fields were missing.
- Category is missing; both required-category forms fail safely before writes.
- Existing RPCs: spatial_save_scan, spatial_manage_space,
  spatial_end_assignment, spatial_public_experience. No parameters change.
- Equipment table is absent. The pending schema now retains model/tag IDs, XYZ,
  stem XYZ, visibility, media, attachment JSON and original source metadata.
  Public grants omit private notes, attachments and raw source metadata.
- The original equipment public policy directly selected private tables and
  would fail for anonymous users. It now uses a private boolean-only publishing
  gate; room/floor/building publication, scan association and archive gates remain.
- Private spatial-images and spatial-models buckets and scoped upload/read
  policies already exist. No bucket or storage policy expansion is needed.
- Existing uploader supports JPEG/PNG/WebP, 5 MB, decoded/re-encoded images.
  Arbitrary equipment attachment uploads have no current UI/storage workflow;
  metadata is supported privately without making files public.
- space-assistant Edge Function exists (active version 5). No missing function
  deployment is required; chatbot is currently disabled in product configuration.
- No generated Supabase database type file exists; the app uses its Row model.
- No validated 21-tag export was found. No equipment import is authorized by
  this execution plan and none will be performed.

## Approval boundaries

The owner approved a private local recovery snapshot and schema support only.
No existing Category values or occupancy statuses may be backfilled/rewritten.
Four active Inactive rooms: L-6, L-11, L-13, L-16. Report them for owner review;
the UI continues to offer only Available, Occupied and Reserved.
All canonical records must retain their pre-execution field values.
No frontend or Edge Function deployment is authorized.

## Execution results

All 19 local migration purposes are now represented by verified remote schema.
Initially applied: 16. Applied during this task: 3. Missing: 0. Partially applied: 0.
The Category backfill and four-room status rewrite were explicitly declined and
removed from the reviewed scripts; they are not pending schema blockers.

| Local migration                                            | Recorded remote version |
| ---------------------------------------------------------- | ----------------------- |
| 20261110120000_company_profiles_and_assignment_details.sql | 20261111083836          |
| 20261111053527_space_categories.sql                        | 20261111083902          |
| 20261111120000_occupancy_status_and_equipment.sql          | 20261111083922          |

Read-only catalog comparison against the fully migrated local schema found zero
missing/different columns, constraints, functions or policies. PostgreSQL/PGlite
NOT NULL catalog representation differs by engine version; column nullability
is compared directly and matches. All canonical ConnectLabs tables use RLS.
No pre-existing RLS or storage policy was weakened. Equipment has new scoped
policies only; no storage bucket or storage policy changed.

The approved pre-execution snapshot was compared to remote rows after applying:
all 14 canonical tables retained every original row and field value. Preserved:
44 rooms, 44 markers, 44 viewpoints, 52 polygons, 7 companies, 10 occupancy records,
1 building, 1 floor and 1 scan. No publication flag was changed.

That preservation result is the immediate post-migration checkpoint. Later
read-only checks observed subsequent application activity: a new C-5 room
(`0714f82a-a379-404a-b0a5-82d25751efbe`) persisted with Category
`Support / circulation`, Occupied status, one marker and one viewpoint.
The live counts then became 45 rooms/markers/viewpoints. One existing room's
updated_at and one company's description/updated_at also changed after the
zero-difference checkpoint. No agent production test writes ran; these later
edits were left untouched. Original room/marker/viewpoint IDs and polygons
remained present. The report does not attribute a specific actor to these edits.

Actual anonymous-role read checks: 44 published rooms; zero owner-preview rooms;
Category is present in the approved JSON projection; no private contact/lease
fields; zero public equipment records. The ConnectLabs-specific advisor filter
returned no security findings. Unrelated platform/NavMe findings were left alone.

A fresh browser context also read the actual HTTP endpoints successfully:
public experience RPC HTTP 200 with 44 rooms and Category; equipment HTTP 200
with an empty array. Private contact, logo and lease fields were absent.

Local restored-snapshot save tests verify Category create/edit, company website,
phone and status, assignment end/history, equipment create/edit/unique IDs,
metadata and public/private gates. Local browser tests cover company image
processing/upload against a mocked private Storage endpoint. Real authenticated
production file upload was not performed.

Production write smoke tests were rejected by automatic approval review even
with final ROLLBACK, because they conflict with preserving production data.
They were replaced by local restored-snapshot tests and read-only remote checks.
No production fixture records were written.

Final targeted checks: 21 unit tests; 8 browser tests; Category, company and
equipment SQL tests; local restored-snapshot saves; TypeScript and production
build all passed. Existing bundle-size warnings remain. No unrelated end-to-end
suite was run.

## Remaining owner actions

- Review the four legacy Inactive rooms and explicitly choose a confirmed status
  when editing them. No migration silently changes these values.
- Provide/review the exact 21-tag equipment export if an import is desired.
- Equipment attachments have private metadata storage; arbitrary attachment
  upload/view UI is not currently implemented.
- space-assistant is active version 5, but its source differs from the newer local
  summary/status logic and lacks the local shared space-summary module. The
  chatbot is disabled; no Edge Function was deployed. Review/deploy that code
  separately before re-enabling it.
- The product retains its existing occupancy colors (Occupied purple, Available
  green, Reserved orange); no recoloring was part of database compatibility work.
- No generated database types were regenerated because this repository uses a
  flexible Row model, not generated Supabase types.

Do not run all local files blindly based on timestamp mismatches. Match the
recorded migration names and inspected object definitions using this audit.
