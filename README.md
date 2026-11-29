# ConnectLabs

A React/TypeScript property workspace backed by Supabase, with persistent Matterport scan references and a real Matterport Showcase integration.

## Run locally

Use Node 22.12+ and npm. Dependencies are pinned in package.json and package-lock.json.

```sh
npm ci
cp .env.example .env  # only if .env is not already configured
npm run dev
```

Open http://127.0.0.1:5173 for the Explore ConnectLabs / Admin Login entry page, `/experience` for visitors, and `/editor` for the authenticated editor. The ignored local `.env` is already connected to the user-selected **NavMe-2.0** project. Register with your own email or use an existing Supabase Auth account; legacy NavMe custom-account passwords are not automatically Supabase Auth accounts.

Admin also includes the Experience's persistent viewing controls, photographic
room arrival, cross-floor global search, and the existing Pearl Home/Replay Intro
presentation. Editing and owner management remain available. See
[Experience features in Admin](docs/ADMIN_EXPERIENCE_PARITY.md).

| Variable                      | Purpose                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------- |
| VITE_SUPABASE_URL             | Supabase project HTTPS URL                                                        |
| VITE_SUPABASE_PUBLISHABLE_KEY | Public frontend key; RLS enforces authorization                                   |
| VITE_MATTERPORT_SDK_KEY       | Matterport browser SDK application key; optional until custom marker verification |
| VITE_GOOGLE_MAPS_API_KEY      | Browser-restricted Google Maps JavaScript API key; optional while using fallback  |

Only browser-appropriate public keys belong in VITE_* variables. Never add service-role keys, Matterport server API credentials, database passwords, or personal access tokens. These application keys are visible to the browser by design; restrict their allowed origins and APIs in their provider consoles.

## Database setup

The reviewed public-experience and building-experience migrations, through `20261109081502_google_photorealistic_maps.sql`, are applied to NavMe-2.0 (`kzpvhzyefdtrtidrbuxb`). They add publication metadata, a read-only anonymous projection and owner-only exterior configuration without changing rooms, assignments, markers, viewpoints, or unrelated NavMe tables. Building totals do not generate floors.

For a **new empty Supabase project**, use the pinned CLI:

```sh
npx supabase start
npx supabase db push                # CLI v3 defaults to local
# To apply to a new hosted project, explicitly choose its target:
npx supabase db push --remote=YOUR_PROJECT_REF --dry-run
npx supabase db push --remote=YOUR_PROJECT_REF
```

Hosted commands require authentication and explicit confirmation. Check `npx supabase <command> --help` before use. Do not run this repository's migration history blindly against the shared NavMe project: it has older unrelated migrations absent from this checkout. For that project, use reviewed additive migrations via Supabase MCP/SQL Editor and keep the local filename aligned with the recorded remote version. Do not reset the shared database.

The core tables are profiles, buildings, building_members, floors, scans, scan_floors, spaces, markers, companies and occupancies, all prefixed spatial_. **Superadmin** accounts retain full control of their own workspace. **Account → User Management** (`/user-management`) creates separate logins with selected property scopes and per-section access to Analytics, Spaces, Companies, Equipment and Enquiries. Owners can choose No access, View only or supported existing-record editing. Analytics-only accounts receive summaries and visitor reports without private company or enquiry contacts. Database rules enforce these restrictions independently of navigation. See [User Management](docs/USER_MANAGEMENT.md) and [Analytics-only accounts](docs/ANALYTICS_ONLY_ACCOUNTS.md).

RLS enforces account isolation. The legacy building_members table is retained for migration compatibility, but its API grants are revoked and its records no longer grant access. Private `spatial-images` storage uses `<building UUID>/<object UUID>.<extension>` paths. Read [the security review](docs/SECURITY_REVIEW.md) for policies and pre-existing shared-project findings.

Configure Supabase Auth's Site URL and allowed Redirect URLs for your local and production origins, including `/auth/recovery`. For local development use `http://127.0.0.1:5173` and `http://127.0.0.1:5173/auth/recovery`; add localhost equivalents if you use that hostname. ConnectLabs uses email/password registration without signup confirmation. In the hosted Supabase Dashboard, open Authentication → Sign In / Providers → Email and disable Confirm email. The local config already has `auth.email.enable_confirmations = false`; changing that file does not update hosted settings. Configure production SMTP for password reset emails. The checked-in local Supabase configuration does not change hosted Auth settings.

## Core workflow

1. Sign in to the single Matterport workspace at `/`. Your saved scan loads automatically; a compact selector restores your last selection for this account.
2. If no scan exists, choose Add Matterport Scan. Paste the URL and select/name the property, then Save & open scan. No floor name or number is required, and no model is downloaded or copied. Existing owner scans are reused.
3. Navigate through the real walkthrough and choose Add Space. Click/tap a real model surface; the space editor opens with that captured SDK position. Select an existing space with Edit spaces, or create a new room with its name, number, type, owner-confirmed occupancy and optional company.
4. Search/select an existing company or create it inline, enter private contacts and assignment dates, then save. A company can occupy multiple spaces. Overlapping assignments are rejected by the existing database exclusion constraint.
5. Select custom tags for a quick popup, then open the owner drawer (a bottom sheet on mobile). Edit space/company/occupancy details, hide/delete a marker or reposition it by picking another real surface.
6. Use All Spaces / Occupied / Available / Reserved / Unknown filters and search by room, space or company. Search focuses a saved position through Camera.lookAt when supported. Registered-space totals cover this scan's linked property floors only.
7. Manage Scan contains property, floor and scan editing. Account settings and logout open over the model. Legacy management URLs remain available for compatibility.

Available is an explicit owner confirmation; missing, inactive and maintenance states display as Unknown. Active dated company assignments take precedence as Occupied. Unknown saves as the existing Inactive value; no schema change is required. Native Matterport floor metadata supplies the compact model floor selector only when more than one actual model floor exists.

Space, company, assignment and marker writes use the existing APIs in sequence. The editor reports partial failure and retains created IDs for retry while it stays open. These writes are not an atomic transaction. Refresh/relogin reads the persisted records under unchanged RLS. Images remain in private storage.

## Matterport live verification

Add VITE_MATTERPORT_SDK_KEY and restart Vite (or rebuild production). Provide a test model shared with the intended user and allowed by your Matterport license. Ensure the key authorizes the local and production origins. The integration uses the official `@matterport/sdk` setupSdk, Pointer.intersection, Tag.add, Tag.openTags and Tag.remove APIs. It uses native iframe embedding when the SDK key is absent.

The adapter owns and removes only the SDK IDs it created; it never edits native tags. Custom tags are recreated from Supabase after reopening a scan. UI failures in custom features do not replace the native viewer. Unauthorized/private models may need a server-issued Matterport access token flow beyond this public/shared-model adapter; do not expose server credentials to solve that.

Current local and hosted verification is recorded in [ConnectLabs verification](docs/CONNECTLABS_VERIFICATION.md). The authorized 905 Pearl Park model (`3fQTGVuERsL`) passed SDK connection, real surface placement, temporary tag lifecycle and walkthrough/dollhouse/floorplan mode transitions. A real hosted test account passed refresh and logout/login restoration, desktop/mobile popups and owner panels, and private storage owner/anonymous checks. All temporary records and the identity were cleaned up.

Browser regressions use isolated API/SDK fixtures and are distinct from the real-model and hosted-account checks. Physical mobile hardware, public registration/password-reset email delivery, and interaction with native tags on a model containing native tags remain unverified. Optional automated nameplate discovery is deferred; manual entry remains fully supported.

## Guided amenities and equipment tours

Open **Guided tours** in the 3D viewer controls in either Public Experience or
Admin Editor. Choose **Amenities Tour** or **Equipment Tour** to review the
published stops, then select **Start Tour**. Tours pause for eight seconds after
each arrival and include Pause, Resume, Previous stop, Next stop and Stop. Each
stop displays its existing description. Closing the drawer stops further steps;
reduced motion uses manual navigation. Existing custom tours remain in the
Accessibility Center.

Amenities use the existing amenity categories and saved room viewpoints.
Equipment uses approved, published native tags with saved positions and matching
building/floor/scan associations; a room assignment is optional. Missing or
unsupported destinations are excluded or explained. A changed published stop or
saved destination resets the tour for review. Tour selection and playback do not
write inventory, publication, occupancy or Matterport tags.

### Guided experience design preview

Open `/experience?tourPreview=1` for the alternate visitor interface. The normal
`/experience` route and Admin Editor retain their current interfaces. This is a
presentation preview over the same approved public data; it does not activate the
owner-only `preview=1` publication mode.

The preview uses connected, enabled Matterport sweep points with native smooth
transitions and confirmed camera arrival. Each stop has an on-screen guide,
visible countdown, upcoming destination and overall progress. Pause preserves
the remaining viewing time. Standard and Relaxed pace use 18–45 second viewing
windows based on the available description. Native overview changes pause the
guide; reduced motion uses explicit manual stops. Missing graph connections use
the existing real target with native navigation rather than inventing a route.

Phone, tablet, laptop and kiosk layouts respond to the actual viewport and aspect
ratio, including landscape phones and portrait kiosks. Automatic photo detail
uses the screen, pixel density and available connection/Data Saver signals.
Reception and floorplan WebP variants are committed under `public/images/responsive`;
`node scripts/generate-responsive-images.mjs` regenerates them from the originals
with Python/Pillow. Matterport continues to manage its own streamed scan textures.
No spoken narration is enabled in this preview.

## Tests and production build

```sh
npm test
npm run test:e2e       # requires installed Google Chrome
npm run build
npm run preview
npm run format:check
```

Set PLAYWRIGHT_CHROMIUM_EXECUTABLE to a custom Chrome/Chromium binary if needed. Browser tests use isolated intercepted API fixtures only; production contains no mock portfolio or fake 3D viewer. They cover route protection/auth screens, building/floor/space/company forms, saving and reopening scans, viewer restrictions, accessibility, and layout at 375/390/768/1024/1440 widths.

Run `supabase/tests/authorization.sql` as postgres in SQL Editor or with an SQL runner for database integration verification. It wraps all fixtures in a transaction and rolls back. Never remove its rollback when testing against a shared project.

The implementation loads authorized metadata in bounded 500-row requests and paginates lists in the UI. All loaded portfolio metadata stays in memory and is discarded on logout. For portfolios with tens of thousands of entities, evolve this to server-filtered module-specific pagination and database aggregate RPCs before claiming load-tested enterprise scale.

## Render deployment

`render.yaml` defines a static site, `npm ci && npm run build`, dist output, a React Router SPA fallback, and security/cache headers. No Render resource has been created or deployed.

1. Push the reviewed source and lockfile to your repository.
2. Create a Render Blueprint from that repository and inspect the proposed static service.
3. Supply the four VITE_* values in Render (Matterport and Google keys can stay empty while their viewers are not required). They are injected at **build time**, so rebuild after every change.
4. Set Supabase Auth Site URL/allowed redirect URLs and Matterport allowed origins to the final domain.
5. Deploy and test sign-in, recovery redirects, deep-link refresh, saved scans and private image access. Auto deploy is initially off.

Before any future deployment, read `docs/PRODUCTION_READINESS.md`. ConnectLabs has no selected production domain. **Do not modify, claim, redirect or disconnect `spatialstudio.navme.space` or its existing `NavMe_Dashboard` Render service.** The older cutover proposal is withdrawn. No deployment is authorized by this implementation task. Hosted email confirmation, SMTP/password recovery and shared-project security findings remain owner review items.

Errors appear with retry actions or disabled unsupported SDK features. Rendering failures reach an error boundary; its console event records only the error class, not private records. External production error monitoring is not configured; connect an approved provider before operating the application at scale.

References used: [Supabase Auth](https://supabase.com/docs/guides/auth/passwords), [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Matterport SDK](https://matterport.github.io/showcase-sdk/sdk_tutorials_package.html), [Pointer](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/pointer.html), [Tag](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/tag.html), [Render Blueprint specification](https://render.com/docs/blueprint-spec).

See [saved-scan fix and optional floors](docs/SCAN_PERSISTENCE_FIX.md) for the missing-scan cause, additive migration and latest verification.

The completed [room lifecycle](docs/ROOM_LIFECYCLE.md) supports number-only Available rooms, adjustable doorway markers and history-preserving Available → Occupied → Available transitions.

## Public experience and publishing

`/` offers **Explore ConnectLabs** and **Admin Login**. `/experience` never waits for authentication or redirects visitors to login. `/editor` (also `/admin`) retains the authenticated editor. **Publish & preview** opens `/publishing`, where owners stage building, floor, room and public-field approvals before explicitly choosing **Publish Changes**. The page verifies the anonymous RPC after saving and reports the effective published-room count. **Preview Draft** uses an expiring, same-tab-session snapshot so pending field approvals can be reviewed without making them public. Company names need both room approval and company approval; private legal names and contacts are never returned.

The public page reads only `spatial_public_experience(preview: false)`, an explicit field projection over the canonical records. It returns no raw company or occupancy records, internal names/notes, rents, history, audit metadata, owner IDs, or unpublished descendants. The definer implementation is deliberately confined to the non-exposed `spatial_private` schema with an empty search path, restricted function grants, fixed SQL, and no writes; the exposed wrapper is invoker-only. Base-table anonymous privileges remain revoked and owner writes keep account-scoped RLS. This anonymous API intentionally checks publication rather than requiring a signed-in user. `preview: true` restricts all data to `auth.uid()`'s own buildings and includes unpublished rooms/floors, while still respecting individual public-field approvals. Anonymous and other-account draft access return no owner content.

Images stay in the private bucket. An additional SELECT policy permits only exact approved object paths belonging to published ancestors. Visitors use five-minute signed URLs; an already issued URL can remain usable until expiry after unpublishing. The page refreshes publication state when returning to its tab and every four minutes. Like any public content, already downloaded images and data cannot be recalled. Floor image approval also approves its existing blueprint image; only approved polygons linked to published rooms are interactive. Review the full plan and the native Matterport content/tags before publishing them, since their embedded labels are part of those assets.

The reviewed public-experience migrations are applied. The live canonical data remains one 905 Pearl Park building, one published Level 7 floor and its existing Matterport scan; no building, scan, room, assignment, marker, viewpoint, company or blueprint was duplicated. Configure and owner-verify the exact building pin separately; no approximate address coordinate is silently promoted to public configuration.

Use **Preview Draft** before publishing; it opens `/experience?preview=1` using the owner's existing session and the current pending approvals. **View Live Experience** and **Copy Public Experience Link** use `VITE_PUBLIC_EXPERIENCE_URL` in production, with the current origin used only when that variable is absent. The Matterport application key must authorize the exact local and deployed origins; production origin authorization and real-model playback require verification on the intended origin. Browser tests use an SDK fixture and do not establish production key authorization.

`npm run test:db` applies every migration to temporary embedded PostgreSQL and runs all rollback-only SQL suites, including anonymous access, private-field redaction, owner-scoped preview, parent unpublishing, approved imagery, blueprint mappings, and preservation of a 41-room fixture and L-30 marker/viewpoint data. Auth and Storage infrastructure schemas are minimal test stubs; hosted Supabase Auth/Storage behavior still needs integration verification before release. `npm run test:e2e` covers public desktop/mobile navigation, SDK wiring, lack of public editing controls, owner publication saves, and existing editor regressions.

The earlier live failure was reproduced as HTTP 404 / `PGRST202`: PostgREST could not find `public.spatial_public_experience(preview)`. The migration and canonical Level 7 association are now present. This source update has not been deployed.

## Google Photorealistic 3D Maps

The public exterior uses the official Maps JavaScript `maps3d` library only after an owner verifies the building pin and enables it in **Building Experience**. A marker click flies to the building and exposes the published-floor card; selecting Level 7 then enters the existing Matterport experience. If the key, approved configuration or imagery is unavailable, the existing illustrative Three.js exterior remains available automatically.

See [Google Photorealistic 3D Maps setup](docs/GOOGLE_PHOTOREALISTIC_3D_MAPS.md) for API, billing, referrer and admin-review requirements. Google exterior mesh and Matterport interior geometry are separate coordinate systems; this feature makes no claim that they are geometrically aligned.
