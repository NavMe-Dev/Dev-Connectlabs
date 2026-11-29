# Analytics-only client accounts

Owners can create a separate client login in **Account → Client access** (`/client-access`). Choose the properties, enter the client's email and a 12–128 character password, then select **Create Analytics-only account**. Share the credentials securely; this flow sends no email and never changes an existing identity.

The client signs in at `/analytics`. The management dashboard combines current capacity, visitor demand, enquiry follow-up and publication readiness. `spatial_management_insights(p_days)` returns an explicit property-scoped projection for the rolling 7, 30 or 90 day period. It never loads company contacts, enquiry messages, rents, assignment history or canonical inventory rows. Missing optional backend modules display as unavailable. The existing detailed visitor report remains available through its safe analytics projection.

Assignable occupancy is **Occupied / (Occupied + Available + Reserved)**. Common and Unknown spaces remain visible but are excluded from that denominator; an empty denominator displays no rate. Inventory, desk availability, equipment readiness and New enquiry backlog are current snapshots. The period filter applies to recorded inspections, 3D arrivals and enquiry submissions. A New enquiry older than seven days is a follow-up flag, not proof that no response was sent.

Inspections count recorded selections of a space, deduplicated by space, event and anonymous browser session. Arrivals count separately recorded 3D destinations. These totals are neither unique people nor a conversion funnel. Historical events for now-archived spaces remain in property totals; room rankings show current inventory. Daily buckets use UTC and the first and last day may be partial. Country is approximate IP-derived location; language is the selected interface language recorded for an inspection.

Growth comparisons are suppressed when any selected property's first recorded event is too recent to support both periods, or the earlier count is zero. The first observed event does not establish an installation date or continuous tracking coverage. Zero recorded inspections can reflect unpublished or untracked content and must not be presented as proof of no demand. Financial performance, response times, historical occupancy changes and leasing conversion are not available from these records.

CSV exports include the selected property scope, reporting start, period length and snapshot time. Unavailable event/enquiry measurements are blank, and text cells are escaped against spreadsheet formulas. Section navigation and follow-up links respect the account's granted sections; an Analytics-only account receives no management actions.

## Visual analytics demo

Accounts with verified Analytics-view access can select **Explore demo analytics**, including Analytics-only and managed client accounts. It opens a separate modal containing visual reports for three fictional properties, with its own property and 7/30/90-day controls. Every view is labelled as synthetic sample data and uses a fixed reporting date. Charts explain the metric and expose exact values for keyboard and screen-reader users.

The demo is loaded only when opened and uses a deterministic local dataset. It makes no database calls, changes no records or permissions, and does not use the live property scope, live filters, exports or saved settings. Closing it restores focus to the launch button and retains the underlying live dashboard state. An account without Analytics-view access cannot open it; editable profile metadata cannot enable access or grant admin controls.

## Setup

Apply the reviewed `analytics_only_client_accounts` migration, then deploy the `create-analytics-user` Edge Function with its two shared dependencies. This is an additive ConnectLabs migration; do not push unrelated migration history to the shared project. The function uses Supabase's runtime server credentials internally. No secret key belongs in `VITE_*` variables.

Configure `ALLOWED_ORIGINS` for the exact intended frontend origin. Local localhost/127.0.0.1 development origins are supported. The function's gateway JWT check is disabled because its handler verifies the caller through Auth, reads the authoritative workspace-access RPC, and verifies ownership of every selected property before provisioning.

Auth creation initially bans the new identity. Trusted server-controlled app metadata also classifies it as Analytics-only before grants are written. Only after the owner-scoped grant RPC succeeds does the function activate the account. Failure removes only the identity created by that request; incomplete accounts remain restricted. User-editable metadata cannot grant privileges.

## Access boundaries

`spatial_workspace_access()` verifies the account class before any protected page mounts. Analytics accounts are redirected from management routes to `/analytics`. Verification errors fail closed with retry/sign-out actions.

Private account and grant tables hold the Analytics-only classification and explicit building scope. Restrictive RLS policies deny these accounts canonical table access and writes, including creation of their own buildings. Owner access is unchanged. Fixed-search-path private functions provide only validated aggregates through invoker public wrappers. The retired membership table remains unused.

An owner can replace grants using `spatial_grant_analytics(p_user_id, p_building_ids)` or revoke all shared properties using `spatial_revoke_analytics(p_user_id)`. Revocation retains the Analytics-only marker, including for existing sessions. The dashboard refreshes on focus/reconnect and every visible minute; errors or revoked grants clear the previous figures. Public visitor content remains publicly accessible.

New application tables added after this migration must preserve these account restrictions; include the restrictive Analytics policy in future table migrations.

## Verification

- `npm test`
- `npm run test:db`
- `node --test scripts/test-analytics-account-handler.mjs`
- `npx playwright test tests/client-analytics.spec.ts`
- `npm run build`

The SQL suite verifies owner preservation, scoped aggregates, private-field exclusion, denied raw reads/writes, denied mutation RPCs, cross-owner protection, trusted versus forged metadata, pending accounts, revocation, anonymous denial and older optional-module compatibility. Browser tests use isolated API fixtures and do not establish that a hosted Auth identity has been created.

Hosted identity creation must be reported separately from feature deployment, local verification and database verification.

Local verification on 23 November 2026 passed all 421 unit tests, the full database suite (17 rollback SQL suites plus import rehearsals), seven account-handler security tests, 14 focused browser checks, the production build and formatting/whitespace checks. Desktop/mobile light/dark Analytics screenshots were visually inspected using isolated fixture data.

The owner subsequently authorized production User Management at `https://connectlabs.navme.space/admin`. The Analytics and section-permission migrations and account-creation functions are activated in the dedicated ConnectLabs project `mrlljcfrybwwhdcbouqr`. New users should be created through **Account → User Management**, which also supports later permission changes and revocation. See [User Management](USER_MANAGEMENT.md). A hosted client identity is not implied by feature deployment; report account creation separately.
