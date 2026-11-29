# ConnectLabs implementation

Inspection: repository contains only Git metadata. No existing framework, components, authentication, migrations, integrations, or data to migrate.

1. React, TypeScript, Vite, Tailwind, React Router and Lucide; protected auth shell and recovery flow (`src/App.tsx`, `src/lib/client.ts`). Verify TypeScript and auth tests.
2. Ten spatial_* tables with composite foreign keys, account-scoped authorization, RLS, private image storage and exclusion constraints (`supabase/migrations/`). Building and independent floor forms. Verify migration and authorization tests in isolated PostgreSQL.
3. Saved URL validation and model extraction; transactional many-floor scan association, deduplication, editing and reopening (`src/lib/matterport.ts`, scan forms). Verify URL and association tests.
4. Lazy native Showcase iframe with official SDK connection and independent failure states (`src/components/MatterportViewer.tsx`). Live verification requires an authorized model and SDK application key.
5. Model-space pointer intersection capture and application-owned SDK Tag records. Persist coordinates in Supabase, recreate tags per session, remove only application-created tags during cleanup.
6. Quick popup and responsive detail drawer; permissions-aware space and marker editing.
7. Spaces, companies, occupancy assignments with database-enforced nonoverlap; image uploads to private bucket.
8. Responsive checks at 375, 390, 768, 1024, 1440; unit/integration tests, build, Render static Blueprint and deployment guide.

No remote database is selected. Do not infer one from unrelated projects. No model data is downloaded. All portfolio data comes from the authenticated database; an unconfigured install shows setup instructions and empty states.

Scope update: the user replaced the original Owner/Manager/Viewer model with one Superadmin account type. Remove membership management from the app and retire its database access while preserving account isolation and historical schema compatibility.
