# Ask Craig email settings — review package

Prepared for `mrlljcfrybwwhdcbouqr` on 11 November 2026.
**Approved migration and both function deployments are active.**
Migration `20261111175922_ask_craig_email_notifications` is applied;
`submit-enquiry` v2 and `ask-craig-email` v1 are active. Resend setup is explicitly
deferred by the user. No credentials were requested in chat and no email was sent.
Existing enquiry, space, equipment and occupancy data were preserved.

## Admin workflow

Open `/editor` → Profile and account → **Enquiries**. Its **All Enquiries** tab is
the default; switch to **Ask Craig Settings** for the existing email form. The
dashboard has one Enquiries card and no separate settings card. Tab switching
preserves filters and unsaved email edits without changing saved configuration.

Owners can save a recipient email, sender email and sender domain, enable or
disable notifications, opt into transactional visitor receipts, check provider
configuration, send a test, inspect attempts and check delivery status. Incomplete
configuration can be saved while setup is in progress. It displays **Email Not
Configured** and cannot send a test until verification succeeds. No addresses are
hardcoded in application or server configuration.

The existing **Enquiries** drawer retains full contact/context details, search,
status filtering and status editing. It now shows Total, New, Contacted and Closed
counts over all loaded enquiries, plus each enquiry's notification/confirmation
status, attempts, latest failure, safe retry and provider delivery lookup. Refresh
reloads enquiries and totals. Failure to load email metadata does not prevent
loading enquiry details or analytics.

Both settings and enquiries remain behind the existing workspace-owner UI checks.
Database RLS separately enforces that same ownership; an authenticated outsider
cannot read or modify another workspace's configuration or delivery records.

## Exact implementation

- `src/components/AskCraigSettings.tsx`: existing settings form reused inside the
  Enquiries tab panel; no nested or separate settings dialog.
- `src/components/UnifiedWorkspace.tsx`: dashboard action and drawer integration.
- `src/components/EnquiryManagement.tsx`: shared Enquiries dialog with responsive
  All Enquiries / Ask Craig Settings tabs, arrow/Home/End keyboard support and
  preserved panel state. Settings loads only after its tab is first opened.
- `src/components/EnquiryManagement.tsx` and `.css`: totals, settings link and email
  delivery status/actions, reusing existing branding and mobile drawer behavior.
- `src/lib/enquiry-email.ts`: authorized settings persistence and admin actions.
- `supabase/functions/_shared/enquiry-email-contract.ts`: safe shared types,
  validation and labels; no secrets or provider operations in the frontend.
- `supabase/functions/_shared/enquiry-email.ts`: Resend integration, plain-text
  messages, verification gates, leases and retry processing.
- `supabase/functions/_shared/enquiry-email-runtime.ts`: service-only database
  adapter and server secret lookup.
- Existing `submit-enquiry`: retains validation, rate limits and the existing
  `spatial_submit_enquiry` RPC; attempts delivery only after persistence succeeds.
  Email failures never invalidate a saved receipt.
- New `ask-craig-email`: validates the bearer token with Auth, then queries the
  building as the caller and checks its exact owner before any privileged action.
  It does not authorize from editable user metadata. Status, verification, test,
  retry and delivery lookup all require that authorization.
- `supabase/config.toml`: registration for the new function, with explicit
  handler-level authentication.
- `supabase/functions/.env.example`: server-only `RESEND_API_KEY` placeholder.

## Approved and applied migration

[20261111175922_ask_craig_email_notifications.sql](../supabase/migrations/20261111175922_ask_craig_email_notifications.sql)

Originally reviewed as `pending-migrations/20261111173855_ask_craig_email_notifications.sql`.
Promoted after explicit approval, with the filename matching hosted history.

This migration adds:

1. `public.spatial_enquiry_email_settings`, one optional row per building. It stores
   addresses, toggles and server-controlled verification metadata, never API keys.
   Toggles default off. Owner-only SELECT/INSERT/column-limited UPDATE policies.
2. `public.spatial_enquiry_emails`, a durable outbox and status record. Owners can
   read safe status columns only. Payloads and lease tokens are service-only.
3. A private AFTER INSERT trigger on existing `spatial_enquiries`. Only future
   enquiries submitted with notifications enabled are queued. Optional visitor
   receipts have their own job and key. No historic records are backfilled.
4. Service-only invoker RPCs for exclusive message claims and bounded, idempotent
   test jobs. The queue trigger is a private, non-callable definer function with an
   empty search path and revoked public execution.
5. A settings trigger that clears domain verification when the sender changes.

It does **not** recreate `spatial_enquiries`, replace `spatial_submit_enquiry`, alter
Auth, change public projections, or update existing enquiry/space/equipment/
occupancy/marker rows. A test email creates an outbox record, not an enquiry.

Only this migration was applied, followed by the approved updated
`submit-enquiry` and new `ask-craig-email`. Unrelated pending migrations were not
applied. No frontend production deployment was performed.

## Delivery and duplicate protection

The existing UUID/request-hash receipt prevents duplicate enquiry inserts. Queue
insertion happens in that same transaction, with a unique enquiry/kind pair.
Independent Edge isolates claim a row under a PostgreSQL row lock and a 60-second
lease. Finishing a delivery requires its current lease token.

The first attempt snapshots the full provider payload, including recipient and
sender. Retries reuse it and the same `ask-craig/{kind}/{enquiry UUID}` provider key,
even if the recipient or enquiry content later changes. A changed sender blocks
retry until reviewed. Provider errors retain the enquiry and the queue row.
Attempts are counted with timestamps, exponential backoff and the latest safe
failure reason; raw provider bodies are never logged or stored.

[Resend retains idempotency keys for 24 hours](https://resend.com/docs/dashboard/emails/idempotency-keys).
The claim RPC refuses retries after 23 hours from the first attempt or after five
attempts and marks the job **Needs review**, preventing an unsafe fresh send after
that guarantee expires. Accepted/delivered messages are never resent by Retry.
Admin-requested tests have their own stable request UUID and a five-per-hour
building limit.

Delivery is attempted during submission. A process interruption or provider
outage leaves durable work for **Retry notification** in Admin; this change does
not install an automatic scheduler. There is no historical bulk-send action.
Backoff or active-lease retries leave the existing status unchanged until eligible.

Notification text includes name, company, email, phone, interest, referral source,
message and the persisted related room when available. Reply-To is the visitor's
email; From is always the verified configured sender. Visitor confirmations are
fixed transactional acknowledgements without echoing untrusted message content
or creating a marketing subscription.

**Accepted by Resend** means API acceptance. **Check delivery status** retrieves
Resend's current email event and records delivery, bounce, complaint or failure.
No webhook or public delivery-update endpoint is introduced. Delivery refresh is
explicit, not real-time. [Resend retrieval API](https://resend.com/docs/api-reference/emails/retrieve-email).

## Deferred provider setup

1. In Resend, add a sender domain owned by ConnectLabs and configure the exact SPF
   and DKIM DNS records provided for that domain. Configure an appropriate DMARC
   policy with the domain owner. No DNS was invented or changed in this task.
   [Verified domains](https://resend.com/docs/dashboard/domains/introduction).
2. Set `RESEND_API_KEY` in the target project's
   [Edge Function Secrets](https://supabase.com/dashboard/project/mrlljcfrybwwhdcbouqr/functions/secrets).
   The key needs sending, domain-read and sent-email-read permissions; a
   sending-only key cannot support verification and delivery lookup. Keep it out
   of frontend environment variables, tables, chat and Git.
   [Supabase secrets](https://supabase.com/docs/guides/functions/secrets),
   [Resend API keys](https://resend.com/docs/dashboard/api-keys/introduction).
3. Enter the recipient, sender address and exact sender domain in Ask Craig
   Settings. Save, then Check configuration. The server verifies Resend's actual
   domain status, and rechecks it before sending each message. A checkbox or a
   browser-supplied verification flag cannot bypass this gate.
4. Send Test Email, then Check delivery status and confirm receipt in the inbox.
   Enable notifications and optional visitor confirmations when ready.
5. Submit a clearly identified real test enquiry and replay its same request UUID.
   Confirm one `spatial_enquiries` row, one job per enabled email kind, one provider
   message per job, updated Admin totals and actual inbox delivery. Do not claim
   real delivery solely from an accepted API response.

## Verification performed

- `node scripts/test-enquiries-database.mjs --email`: isolated PGlite migration
  rehearsal passed. Existing submission checks also pass. Covers no backfill,
  unchanged enquiry count during migration, default-disabled queue behavior,
  cross-owner isolation, public denial, hidden payloads, protected verification
  fields, receipt dedupe, transactional queueing, immutable payloads, lease expiry,
  stale-writer rejection, retry-window expiry and bounded test requests.
- `node --test scripts/test-enquiry-handler.mjs scripts/test-enquiry-email.mjs`:
  all 17 checks pass. Submission/email tests cover concurrency, lost acknowledgements, provider
  failures, unverified/disabled gates, message content, visitor receipts, admin
  authorization and incomplete configuration.
- Four Playwright Admin checks pass: settings at 1440px light and 390px dark,
  existing enquiry follow-up and pending-migration analytics. They verify save/
  reopen, no test before verification, retry IDs, approved field writes, mobile
  overflow and one retained Matterport iframe/SDK connection. APIs and SDK are
  isolated fixtures; no email provider was called.
- TypeScript and production build pass (existing chunk-size warning). Strict Edge
  module TypeScript check against installed supabase-js types passes; Deno itself
  is not installed in this environment.
- Eight existing enquiry/navigation unit tests pass. Targeted formatting and
  whitespace checks pass. ESLint is not installed/configured in this repository.

Screenshots use synthetic fixture addresses and a mocked provider:

| State                            | Desktop light                                                       | Mobile dark                                                      |
| -------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Email Not Configured             | [1440px](ask-craig-email-screenshots/not-configured-1440-light.png) | [390px](ask-craig-email-screenshots/not-configured-390-dark.png) |
| Configured/test accepted fixture | [1440px](ask-craig-email-screenshots/configured-1440-light.png)     | [390px](ask-craig-email-screenshots/configured-390-dark.png)     |

## Hosted activation verification

The connected project URL was confirmed as `https://mrlljcfrybwwhdcbouqr.supabase.co`
before applying the migration. Migration history and both ACTIVE function versions
were checked after deployment.

- Existing data fingerprints match before/after: 0 enquiries, 52 spaces, 21
  equipment records and 10 occupancy records. No historical rows were rewritten.
- New settings and outbox tables each contain zero rows. With no configured
  settings, notifications remain off; no tests or emails were queued.
- RLS is enabled on enquiries, settings and outbox. Catalog checks confirm no
  anonymous column access; authenticated users cannot read payloads, write sender
  verification, or call the service-only test/claim RPCs.
- Live HTTP checks: admin function returns 401 without authentication, 403 for an
  invalid token and 403 for an unapproved origin. The updated public function
  returns field validation errors (400) for an empty form. These checks create no
  enquiries. Anonymous REST reads of all three tables return 401/42501.
- Security advisors show no new email-related findings. Existing unrelated
  findings remain: [RLS without policy on the private throttle table](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy),
  [anonymous](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable)
  and [authenticated](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)
  access to the pre-existing `rls_auto_enable` function, and
  [leaked-password protection disabled](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
  These baseline settings were preserved outside this task's scope.

**Still deferred:** Resend secret setup, sender-domain/DNS verification, an
authenticated live settings session and real email delivery. The owner workflow
was verified with isolated browser fixtures; live delivery will be tested only
after provider setup. Existing resources remain intact.
