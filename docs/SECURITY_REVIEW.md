# Security review — 6 November 2026

Production audit update: migration `20261106134412_harden_spatial_api_permissions.sql` removes inherited broad table privileges from the ConnectLabs API surface, re-grants only CRUD to authenticated users, keeps the retired membership table inaccessible, and revokes anonymous execution of `spatial_save_scan`. Hosted verification confirms all 10 application tables have RLS, the scan RPC is security invoker with a fixed search path, and the private bucket's owner/anonymous behavior passes. See `PRODUCTION_READINESS.md` for shared-project findings and launch blockers.

ConnectLabs adds only its ten requested spatial_* application tables, the spatial_private helper schema, one invoker scan RPC, and private storage policies. Every application table has RLS and explicit authenticated SELECT, INSERT, UPDATE (USING and WITH CHECK), and DELETE policies. Anonymous clients have no application-table grants. The existing PostGIS spatial_ref_sys table is unrelated.

ConnectLabs has one application account type, **Superadmin**. Every authenticated account can fully manage its own buildings, floors, scans, spaces, markers, companies, assignments and private images. Account identity and building ownership are database authorization boundaries, not configurable roles. Creating a building automatically associates it with the signed-in account through owner_id. Another account cannot gain access by changing a profile, editing user metadata, or using an old membership record.

The single_superadmin_workspace migration removes membership-based authorization and revokes all authenticated/anonymous access to the retired spatial_building_members table. Its historical rows and schema are preserved for migration compatibility; no production records were deleted. The private can_access helper is now SECURITY INVOKER with a fixed empty search_path and a direct account-ownership lookup. The buildings SELECT policy checks owner_id directly, avoids recursion, and permits INSERT ... RETURNING. There are no role assignment endpoints or membership controls in the frontend. The scan save RPC remains SECURITY INVOKER and atomically updates all floor associations.

Composite foreign keys prevent cross-building floors, scans, markers, spaces, companies, and assignments. A marker's floor must be both a linked scan floor and its space's floor. Occupancy uses half-open dates [start,end); a GiST exclusion constraint prevents concurrent or overlapping assignments, including an unbounded end. A space can exist with no marker or tenant. Manual statuses support occupied spaces without a company record; an active company assignment is presented as Occupied.

The browser uses a publishable key, never a service-role key. Session storage is managed by Supabase Auth. No private portfolio cache survives logout beyond Supabase's auth session storage. Uploaded images are private, limited to JPEG/PNG/WebP and 5 MB, and use UUID paths under a building ID. Signed URLs expire after five minutes. SVG/HTML uploads are rejected. Uploaded object garbage collection after deleting a parent is an operational follow-up; orphaned objects remain private and inaccessible after building deletion.

## Pre-existing shared-project findings

The Supabase security advisor reports 30 existing public tables with RLS disabled, including navme_accounts, navme_users, navme_floors, navme_media and navme_pois, plus existing publicly executable SECURITY DEFINER functions. These belong to the pre-existing NavMe application and were not modified. Review their API grants, intended public access and authorization before exposing this shared project more broadly. Enabling RLS without matching policies can break the existing application, so no blanket remediation was applied.

Example **for review only**, not part of the application migrations:

```sql
-- First design and test policies for the existing NavMe application.
-- Then consider enabling RLS individually as appropriate:
-- alter table public.navme_accounts enable row level security;
-- alter table public.navme_users enable row level security;
```

## Verification

`supabase/tests/authorization.sql` was run against NavMe-2.0 in one transaction and rolled back. It covers Superadmin full access within an account, isolation from other accounts (including users with legacy membership rows), forged ownership rejection, retired membership API denial, persisted scan identity and multi-floor associations, duplicate rejection, transaction rollback on an invalid association, marker coordinates and floor integrity, and occupancy exclusion including adjacent non-overlapping dates. Tests create no lasting application or auth records. Supabase advisors found no ConnectLabs security findings.

The complete real Supabase Auth/browser workflow and real Matterport marker round trip now pass with an isolated test account, including refresh, fresh login, private image access, desktop and mobile. The hosted project still has email confirmation enabled and returned an email-send rate limit during public signup; production SMTP, redirects and recovery delivery remain launch blockers documented in `PRODUCTION_READINESS.md`.
