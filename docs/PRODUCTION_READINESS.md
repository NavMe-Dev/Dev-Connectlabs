# ConnectLabs production-readiness report

Audit date: 6 November 2026  
ConnectLabs production domain: **not selected** (the Spatial Studio domain belongs to a separate application)  
Supabase: NavMe-2.0 (`kzpvhzyefdtrtidrbuxb`)  
Deployment status: **not deployed**

## Executive status

ConnectLabs's application, real Matterport integration, account-scoped data model, private image storage and Render static-site configuration have passed local and hosted-service verification. Deployment must remain paused until the Auth and production-configuration blockers below are resolved.

## Verified

### Real owner workflow and persistence

An isolated confirmed test account used the real hosted Supabase Auth and Data APIs. It created a building, floor, private image, Matterport scan, office, company, occupancy and a custom marker placed from a real Matterport surface raycast. The following passed:

- owner sign-in through the application;
- real Supabase inserts under RLS;
- real Matterport SDK connection and marker placement;
- marker XYZ values persisted as finite database coordinates;
- scan, office, company and active occupancy restored after refresh;
- all records and the marker restored in a fresh browser login;
- quick office/company popup and owner details drawer;
- desktop at 1440 x 1000 and mobile at 390 x 844;
- no horizontal overflow at either size;
- signed private-image read for the owner;
- anonymous signed-image request denied.

The test building, cascaded child rows, storage object, sessions and Auth identity were removed afterward. All ConnectLabs table and bucket counts matched the pre-test baseline (zero); no pre-existing NavMe row was modified or deleted.

### Matterport

The configured application key was tested with model `3fQTGVuERsL` from both:

- `http://127.0.0.1:5173`
- `https://spatialstudio.navme.space`

Both origins reached SDK phase `PLAYING`. Pointer, Renderer raycast and Tag APIs were available, and a temporary tag was added, observed and removed. This confirms that the production origin is accepted by the currently configured Matterport application key. The production-origin test used the genuine HTTPS document origin with the app shell proxied to local Vite; no Render deploy was required.

### Supabase authorization and storage

- RLS is enabled on all 10 ConnectLabs tables.
- Anonymous roles have no ConnectLabs table privileges.
- The retired membership table has no authenticated API privileges.
- The single-Superadmin model is limited to records owned by `auth.uid()`.
- Child table policies delegate to the fixed-search-path, security-invoker ownership helper.
- `spatial_save_scan` is security invoker, has a fixed empty search path, is executable by authenticated users and is not executable by `anon` or `public`.
- Authenticated table privileges are limited to `SELECT`, `INSERT`, `UPDATE` and `DELETE`; unnecessary `TRUNCATE`, `TRIGGER` and `REFERENCES` grants were removed.
- `spatial-images` is private, limited to 5 MB and accepts only JPEG, PNG and WebP.
- Four storage policies restrict select/insert/update/delete to the owning building path.
- The transactional authorization suite passed after hardening.

The additive hardening migration is `20261106134412_harden_spatial_api_permissions.sql`.

### Application and Render package

- `/favicon.ico` now returns HTTP 200 and is included in `dist` as a valid 256 x 256 icon.
- Production build passes.
- 24 unit tests pass.
- 16 browser regression tests pass.
- Formatting and `git diff --check` pass.
- `render.yaml` passes Render's current public JSON schema.
- Static publish path is `dist` and the SPA fallback rewrites `/*` to `/index.html`.
- Auto-deploy is off.
- Hashed assets are immutable; `index.html` is not cached.
- Baseline security headers are configured.

## Required production variables

These are browser/build-time variables, not server secrets:

| Variable                        | Required                     | Source                                                                    |
| ------------------------------- | ---------------------------- | ------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`             | Yes                          | NavMe-2.0 HTTPS project URL                                               |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Yes                          | Active Supabase publishable key; never use `service_role`                 |
| `VITE_MATTERPORT_SDK_KEY`       | Yes for custom markers       | Matterport browser SDK application key authorized for the deployed origin |
| `VITE_PUBLIC_EXPERIENCE_URL`    | Yes for production           | Canonical ConnectLabs visitor origin or full `/experience` URL            |
| `VITE_GOOGLE_MAPS_API_KEY`      | Yes for Google 3D exterior   | Website-restricted Maps JavaScript API key                                |
| `NODE_VERSION`                  | Blueprint supplies `22.22.0` | Render build runtime                                                      |

Vite embeds every `VITE_*` value into the browser bundle. The Supabase publishable key, Matterport application key and Google Maps key are public client identifiers protected by RLS or provider restrictions. Never add a Supabase secret/service-role key, database password, Matterport server secret or personal access token.

Render must receive the five browser variables during initial setup. Changing a build-time variable requires a new build/deploy.

## Remaining blockers

### 1. Hosted email confirmation conflicts with the application

The public Auth settings currently report:

```text
mailer_autoconfirm: false
```

The product intentionally has no email-confirmation screen. A normal registration therefore cannot enter the workspace until this setting is changed.

Required action in Supabase Dashboard:

1. Open NavMe-2.0 -> Authentication -> Sign In / Providers -> Email.
2. Turn **Confirm email** off.
3. Save.
4. Confirm `/auth/v1/settings` reports `mailer_autoconfirm: true`.
5. Register a new account and verify an immediate authenticated session.

### 2. Auth email delivery is rate-limited and production SMTP is unverified

A real signup attempt returned:

```text
429 over_email_send_rate_limit
```

Disabling signup confirmation avoids confirmation emails, but password recovery still requires reliable email delivery.

Required action:

1. Configure a production SMTP provider in Supabase Auth.
2. Review the Auth email rate limits for the expected traffic.
3. After a ConnectLabs production domain is selected and separately authorized, set its Site URL. Do not use the protected Spatial Studio domain.
4. Add that selected ConnectLabs origin’s `/auth/recovery` path to allowed Redirect URLs only when authorized.
5. Keep required local redirect URLs for development.
6. Test registration, logout/login and one real password-reset email before launch.

See Supabase's [redirect URL guide](https://supabase.com/docs/guides/auth/redirect-urls) and [production checklist](https://supabase.com/docs/guides/deployment/going-into-prod).

### 3. The production domain is already serving another Render service

Current DNS and Render inspection show:

```text
spatialstudio.navme.space -> navme-dashboard-24e5.onrender.com
Render service: NavMe_Dashboard
Service ID: srv-d9fmmh3tqb8s73de98ug
Repository: NERDS-GEEKS/Navme_Dashboard
```

That service currently returns HTTP 200 and must not be overwritten implicitly. The new Blueprint intentionally does not claim the custom domain.

**Protected infrastructure:** This domain and service belong to a different application. Do not reuse, redirect, modify, disconnect, overwrite or delete either. The earlier domain-cutover proposal is withdrawn. ConnectLabs needs a separately selected production domain and explicit deployment authorization. No production hostname is assumed or configured.

### 4. Shared NavMe-2.0 security findings require owner review

The ConnectLabs objects produce no ConnectLabs-specific security-advisor finding. The shared project still reports unrelated legacy NavMe findings, including public tables without RLS and anonymous access to existing security-definer functions. They were not changed because they are outside this application's scope and may support existing NavMe products.

Before exposing another frontend backed by the same project, the NavMe database owner must review and either remediate or explicitly accept those legacy findings. At minimum, inventory their intended public API surface, enable appropriate RLS, and revoke anonymous function execution where it is not required. Do this in a separate, tested NavMe migration.

## Future deployment prerequisites

Deployment is outside this task and remains paused. The existing Spatial Studio domain and NavMe_Dashboard service must remain intact. The Blueprint does not claim any custom domain. A future release needs explicit authorization, a selected ConnectLabs hostname, Auth and SMTP verification, owner review of shared-project findings, a new independent static site, and acceptance checks on that site's origin. No domain transfer or retirement of an existing service is part of this plan.

## ConnectLabs workspace update

The historical live checks above describe the earlier interface. A fresh hosted-account/real-Matterport run also passed for the unified workspace, including refresh, logout/login, desktop/mobile and private storage. See `CONNECTLABS_VERIFICATION.md` for the detailed evidence and remaining limitations. Existing schema, migrations and hosted settings are unchanged by the workspace enhancement.

## Saved-scan and optional-floor follow-up

The earlier empty-data baseline contained no permanent owner scan: verification records had been cleaned up. URL-only setup now supports saving 905 Pearl Park without creating a floor, with migration `20261106143927_optional_space_floors.sql` applied. See `SCAN_PERSISTENCE_FIX.md` for current evidence and the permanent owner-save status. No domain or Render changes were made.
