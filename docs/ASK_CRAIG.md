# Ask Craig — implementation and review

Implemented and activated on 11 November 2026 after explicit user approval.
Migration `20261111164448_ask_craig_enquiries` is applied to
`mrlljcfrybwwhdcbouqr`, and `submit-enquiry` version 1 is active. Live general and
space enquiries, safe receipt replay and owner access were verified. The two
clearly marked synthetic enquiries were removed after verification. No email was
sent, and the production frontend was not deployed.

The later admin-managed email extension was approved and activated on 11 November
2026 (`submit-enquiry` v2, `ask-craig-email` v1). See
[Ask Craig email settings](ASK_CRAIG_EMAIL.md) for the additive migration,
verification and deferred Resend setup. The original activation described below
saved enquiries without email delivery; delivery remains off until configured.

## Verified reference

[Wexford Connect Labs contact form](https://www.wexfordconnectlabs.com/contact)
was inspected in Chrome, including its rendered form, controls and iframe tree.
The contact form is rendered directly in the page; the iframe is an invisible
reCAPTCHA provider integration. No provider scripts, keys or submission endpoints
were copied.

Implemented order and required rules:

| Field                      | Input     | Required |
| -------------------------- | --------- | -------- |
| Name: First Name           | Text      | Yes      |
| Name: Last Name            | Text      | Yes      |
| Company                    | Text      | Yes      |
| Email                      | Email     | Yes      |
| Phone                      | Telephone | No       |
| I'm Interested in          | Select    | Yes      |
| How did you hear about us? | Select    | Yes      |
| Message                    | Textarea  | Yes      |

“I'm Interested in” choices: General Information, Leasing Information, Taking a
Tour, Media Inquiry.

“How did you hear about us?” choices: Broker, Event, Internet Search, Social
Media, Word of Mouth, Other.

Both dropdowns start with the disabled “Select Option” placeholder. Location
Preference is excluded completely; no substitute location input exists. The
reference has no consent checkbox or form privacy notice. No consent or marketing
opt-in is invented; stored consent is null. Its provider-specific reCAPTCHA badge
is not appropriate to this implementation and was not copied.

The reference uses a form with custom validation and ARIA required attributes.
An empty submit inspected with all non-GET requests blocked showed only its
generic submission-error notice. Its backend success and validation responses
were not exercised, because no enquiry was sent to Wexford. This implementation
adds the requested accessible inline validation and uses the task's exact success
copy. Defensive length limits are 100 characters per name, 200 for company, 254
for email, 40 for optional phone and 5,000 for the message.

## Experience and owner workflow

The existing NavMe logo is at the bottom-right of the viewer. As confirmed by the
user, Ask Craig sits immediately beside that logo, leaving the logo's position
and dimensions intact. The top header is preserved.

The global button opens the general form. A selected Available space also offers
“Ask Craig about this space,” using the same drawer and a readable room number.
Internal building/space/scan IDs are not rendered as form fields. The server
verifies the published context and derives the saved room number and Matterport
model ID itself.

The desktop drawer becomes a full-screen sheet on mobile. It supports scrolling,
safe areas, keyboard viewport changes, focus trapping/restoration, inline errors,
loading and success states. It uses the existing theme with `#F36B21` primary
buttons and `#252A30` text. Failed entries stay in component memory, with the same
request UUID reused for an unchanged retry. Contact values are not stored in
localStorage. Closing the sheet preserves the mounted iframe, selected room and
camera state. A new context cannot reuse another room's success confirmation.

Owners open **Profile and account → Enquiries** in the existing Admin Editor.
They can review contact details, company, interest, referral, message, associated
room/tour and submission time, then set New, Contacted or Closed. Reading and
status changes use authenticated owner RLS. Enquiry data is loaded only in this
drawer and is excluded from public/global workspace payloads.

No email service is invoked. A successful submission means the enquiry was
stored, not that an email was delivered. No booking or occupancy change occurs.

## Files

New UI:

- `src/components/AskCraigDrawer.tsx` and `.css`
- `src/components/EnquiryManagement.tsx` and `.css`
- `src/components/ViewerPlatformBrand.css`

New submission/persistence code:

- `src/lib/enquiries.ts`
- `supabase/functions/_shared/enquiry-contract.ts`
- `supabase/functions/_shared/enquiry-handler.ts`
- `supabase/functions/submit-enquiry/index.ts`
- `supabase/migrations/20261111164448_ask_craig_enquiries.sql`

Integrated into `PublicExperience.tsx`, `MatterportViewer.tsx`,
`ViewerPlatformBrand.tsx`, `UnifiedWorkspace.tsx` and `supabase/config.toml`.
New verification is in `tests/ask-craig.spec.ts`, `src/lib/enquiries.test.ts`,
`scripts/test-enquiry-handler.mjs` and `scripts/test-enquiries-database.mjs`.
Existing workspace/public browser tests were updated for the added account action
and current heading/floorplan entry behavior. Other pre-existing working-tree
changes are outside this task.

See [backend design and activation details](ask-craig-backend.md) for the service-only
RPC, owner column privileges, HMAC throttle buckets, duplicate protection and
deployment configuration. The migration adds private enquiries and throttle
storage; it does not rewrite existing rooms, occupancy, companies, markers,
polygons, equipment, Auth settings or publication rules. After approval, the
reviewed draft was promoted into the active migration directory using the hosted
history timestamp. Unrelated pending migrations were not applied.

## Screenshots

These screenshots use synthetic contact data and a mocked Matterport SDK/iframe.
They demonstrate the actual rendered UI without submitting hosted enquiries.

| View                       | Form                                              | Launcher beside NavMe                                     |
| -------------------------- | ------------------------------------------------- | --------------------------------------------------------- |
| Desktop 1440 × 1000, Light | [Form](ask-craig-screenshots/form-1440-light.png) | [Launcher](ask-craig-screenshots/launcher-1440-light.png) |
| Mobile 390 × 844, Light    | [Form](ask-craig-screenshots/form-390-light.png)  | [Launcher](ask-craig-screenshots/launcher-390-light.png)  |
| Mobile 390 × 844, Dark     | [Form](ask-craig-screenshots/form-390-dark.png)   | [Launcher](ask-craig-screenshots/launcher-390-dark.png)   |

[Live submission success](ask-craig-screenshots/success-live-1440.png) shows the
actual hosted function response in the local browser. The Matterport SDK/iframe
is mocked in this capture; database reads and submission use the real project.

## Verification and activation

- TypeScript and the production build pass.
- Seven client/contract tests and five request-handler tests pass.
- The isolated PostgreSQL rehearsal passes persistence, anonymous-read/write
  denial, cross-account isolation, status-only owner updates, published context,
  explicit null consent, rate limits and duplicate-receipt checks.
- Contact-form browser tests pass at desktop and 390 × 844 in Light/Dark themes.
  They cover exact reference choices, required fields, optional phone, absent
  location/consent inputs, keyboard behavior, safe retries, context transitions,
  unchanged logo placement and unchanged iframe/camera/room selection.
- Owner browser checks pass for contact details, failed status-update retry and
  New/Contacted/Closed persistence through reopening the panel. Expired-session
  public browsing and cross-account management checks pass.
- Eleven focused browser checks pass in total, including the existing anonymous
  3D and 2D FloorPlan flows at 390, 700 and 1440 pixels.
- Live browser submission and a contextual API submission both persisted. The
  contextual enquiry saved room `L-12` and model `dAEG5d4UhFo` from verified
  published context. Repeating the same request returned the existing receipt.
  Owner-role reads verified both contacts and null consent; a committed status
  change was readable after reopening a separate transaction. An unrelated
  authenticated identity saw and updated zero rows. Public HTTP reads were denied
  with 401, and an unapproved CORS origin received 403. Both synthetic enquiry
  records were then deleted by their exact generated IDs and verification values.
- All 254 existing records across the original 15 application tables retained
  matching hashes after activation. No Auth account or configuration was changed.
- The full unit suite has one pre-existing failure: locale catalog key parity in
  `src/i18n/i18n.test.ts`. The locale files are unchanged by this task.
- ESLint is not installed or configured in this repository. Targeted Prettier and
  whitespace checks are used. Native Deno is unavailable; the Edge modules were
  type-checked using the installed SDK types and a temporary runtime declaration
  shim, and their handler was executed in Node tests.

The hosted runtime compiled and served the deployed function successfully. No
activation blocker remains for the local HTTP experience. The production
frontend has not been deployed, and deployed-site origins remain a separate
configuration step.

Security advisors introduced only an intentional informational
[RLS-without-policies notice](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy)
for `spatial_private.enquiry_limits`: it denies all ordinary users and is accessed
only by the service role. Existing warnings about
[anonymous](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable)
and
[authenticated](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)
execution of the platform-created `rls_auto_enable()` function, and disabled
[leaked-password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection),
are unchanged from the migration baseline.
