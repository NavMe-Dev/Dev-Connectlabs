# User Management

ConnectLabs owners open **Admin → Account → User Management**, or `/user-management`, to create and manage separate logins for selected properties.

1. Enter the new user's email and a 12–128 character password.
2. Select the properties to share.
3. Choose **No access**, **View only**, or **Manage** for each section.
4. Select **Create user**. Share credentials securely; no invitation email is sent.

Users sign in at `/admin` and are directed to an assigned section. Analytics-only users can sign in directly at `/analytics`.

If account creation says your sign-in has expired, select **Sign in again**, then log in with the property owner's account and retry. A cached browser token can still open the workspace after its server session has been revoked; creating users requires a valid live Auth session. Missing sessions return HTTP 401 with a recovery action. Actual property-access denials remain HTTP 403, while verification outages return HTTP 503.

| Section   | View only                                                                                                                   | Manage                                                                          |
| --------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Analytics | Property summaries, availability, equipment/desks, enquiry totals, and existing visitor inspection/country/language reports | Read only                                                                       |
| Spaces    | Space details and availability                                                                                              | Edit supported fields on existing spaces; occupancy lifecycle stays with owners |
| Companies | Company profiles and private contact details                                                                                | Edit supported profile/contact fields                                           |
| Equipment | Equipment records                                                                                                           | Edit supported details, keywords and inventory visibility                       |
| Enquiries | Submitted enquiry contacts and messages                                                                                     | Update follow-up status; submitted content is retained                          |

Manage permission supports existing-record edits. Publishing, property configuration, Master Data, account administration, record creation/deletion, inventory placement and occupancy assignment remain owner workflows.

Owners can **Edit access** to change properties or sections and restore a revoked user's access. **Revoke access** requires confirmation, removes all section grants and keeps the login restricted. It does not delete the identity or property records. Existing sessions are checked against current backend grants, and the application refreshes access on focus and every visible minute.

## Backend enforcement

The production application uses Supabase project `mrlljcfrybwwhdcbouqr`. Account and property grants live in the private schema, with RLS and direct API access revoked. Delegated users receive explicit section projections and narrow existing-record update RPCs; they never load the owner's unrestricted workspace tables. Analytics permission also gates the existing visitor reports without changing their metric calculations.

New Auth users are created by `create-managed-user` with trusted server-controlled metadata and remain banned until the owner-scoped grants persist. Failure cleans up only the identity created by that request. Existing identities cannot be repurposed or made into delegated accounts through the form. User-editable metadata never determines authorization.

The Edge Function verifies the caller with Auth and checks ownership of every selected property. It accepts the exact production origin, rejects unauthenticated requests and bounds input/burst requests. Privileged keys remain in the server runtime.

## Release verification

The release is based on production commit `01f9f038458d65b83ca549fb424b2dd6115f5673` and preserves its visitor analytics, guided-tour controls and viewer recovery behavior. No production owner, scan, room, company, assignment, marker or viewpoint is migrated into another identity.

Validation includes the full unit/database suites, account-handler security tests, desktop/mobile owner and delegated-user browser flows, visitor analytics, existing Master Data and public routing. The hosted rollback-only section suite verifies real database permissions without retaining its fixtures. Production checks also cover exact-origin CORS, unauthenticated account creation denial, public routes and release assets.

Actual account creation through an existing owner session is distinct from SQL and fixture verification; no client login is claimed to exist until Auth creation succeeds.

## Production activation — 23 November 2026

Release `8e49884e566516887ae0ecbe37b866b6b517bb96` is live on [ConnectLabs](https://connectlabs.navme.space/user-management), Render deploy `dep-dc24c7bbc2fs73f27hi0`. The three permission migrations and both account-creation functions are active in the dedicated ConnectLabs database. No other application's service, domain or database was changed.

All 470 unit tests, 15 account-handler tests, 21 SQL suites and 28 distinct browser checks passed. The hosted rollback-only permission suite also passed. Production routes return HTTP 200, the signed-out page shows the sign-in form without runtime errors, and the served User Management module matches the tested build by SHA-256. Existing canonical-record checksums are unchanged.

The security advisor reports no added warning/error findings. Four new private access tables intentionally have deny-all RLS without ordinary-user policies; access is limited to reviewed functions. Existing unrelated Auth/advisor findings remain unchanged. The [advisor reference](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy) explains the informational notice.

No client Auth identity was created during feature deployment. The owner can now create a client account through User Management with the Analytics-only preset. The production sign-in smoke check is separate from authenticated end-to-end Auth provisioning.

Evidence: [production verification report](user-management-release-verification/report.json).
