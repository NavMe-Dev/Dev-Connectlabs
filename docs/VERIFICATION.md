# Verification record

Verified on 6 November 2026 against the user-selected NavMe-2.0 Supabase project.

- Production TypeScript/Vite build passes. React and Supabase vendor chunks are separated; the Matterport viewer is lazy-loaded.
- 24 unit checks pass for URL safety, model extraction, SDK iframe URL setup, finite coordinates, editing permissions, and occupancy dates/status.
- 16 browser tests pass. Coverage includes protected routes, sign-in, password recovery, building creation/editing/confirmed deletion, independent floors, spaces, companies/assignments, saving/reopening scan references, disabled SDK editing without a key, and viewer permissions.
- Layout/screenshots and drawers checked at 375, 390, 768, 1024 and 1440 px. No horizontal overflow was detected.
- Automated dashboard accessibility check reports no serious/critical violations. This is not a full manual accessibility certification, and the external Matterport iframe remains subject to its own accessibility behavior.
- Real PostgreSQL integration tests passed under separate Superadmin account identities using SET LOCAL ROLE authenticated and Supabase auth claims. Tests include RLS, scan transactions, marker integrity, private image policy access and occupancy exclusions. All fixtures rolled back; follow-up query confirmed zero test auth users, buildings and image objects.
- All ten ConnectLabs application tables have RLS enabled, with 40 application table policies and four scoped storage policies. The security advisor reported no ConnectLabs findings. Existing unrelated shared-project findings are recorded in SECURITY_REVIEW.md.
- Render Blueprint structure passes the official JSON schema. No Render deployment was performed.

## Pending real-service verification

The browser API tests use isolated request fixtures; database verification separately exercises the actual hosted database. Real email delivery/confirmation/recovery and a user-owned Auth account still require a manual round trip.

Matterport SDK access, native viewer modes, measurement availability, tag placement/interaction and mobile touch behavior remain pending the user's key and authorized model. No static image or simulated 3D viewer substitutes for that work. In particular, the SDK initializer expects an already-created iframe to have its own Showcase URL and applicationKey; the adapter sets these explicitly and has a URL regression test.

Images are decoded, resized to a maximum 1600 px dimension and re-encoded to WebP before private upload. File-type/size restrictions and policies are present; a real signed upload/download round trip remains to be checked with an authenticated user session.

Large-portfolio throughput, external monitoring and Matterport private-model token issuance are not load-tested or configured. Metadata currently uses bounded server requests and in-memory UI pagination; see README.md for the scaling limit.

## Building creation policy regression

A live transactional reproduction found that `INSERT ... RETURNING` on spatial_buildings failed for an authenticated owner. The SELECT policy called a stable lookup helper that could not see the row inserted by the same command. The follow-up migration checks owner_id directly before the membership helper. The live database regression now verifies owner creation/readback/deletion, rejection of a forged owner_id, and all existing authorization and cross-building checks. Fixtures were rolled back. This fixes the role error shown by the Add building form without granting public access or weakening membership restrictions.

## Single Superadmin account type

The active access model now uses one Superadmin account type with full CRUD for an account's own workspace. Role dropdowns, membership assignments and membership queries are removed. A live additive migration changes the helper to SECURITY INVOKER, keeps a direct own-account building SELECT policy and retires the legacy membership table from authenticated/anonymous API access. Tests explicitly prove that previously seeded Manager/Viewer memberships grant no access, while another account can create, update and delete its own independent building/floor. All transactional fixtures rolled back; no ConnectLabs security advisor findings were reported.
