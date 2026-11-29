# ConnectLabs production release — 25 November 2026

[ConnectLabs is live](https://connectlabs.navme.space/experience) on application
commit `66c0e0a180a74cf108f50058b63963cdf5c2583c`. Render deploy
`dep-dc395ccs728c738odvt0` reached `live` at 07:48:25 UTC. The existing service,
repository branch, domains, environment variables and automatic-deploy policy
were retained. [Deployment metadata](deployment.json).

The release includes reception-first startup, lossless viewport crops,
background viewer-code loading, removal of the artificial 80% indicator,
multilingual repairs and corrected operational analytics definitions.

## Verification

- All 108 checked HTML entrypoints, JavaScript/style files and new reception
  assets served by the custom domain match the tested production build exactly.
  [Served-file hashes](served-assets.json).
- Fresh visible Chrome sessions passed desktop and phone checks against the real
  published Matterport model. Dollhouse, Walkthrough, the complete 2D map, return
  to 3D and published search worked without replacing the iframe. All seven public
  languages switched, including Arabic RTL, and the protected admin login loaded
  and switched to Arabic. Both sessions recorded zero runtime errors and zero
  backend writes. The live provider connected in 27.64 s and 8.44 s respectively;
  the reception image remained the startup view while it connected.
  [Live browser results](live-browser-verified.json).
- Nine fresh-browser production timing checks painted reception and the header
  without the old percentage. The maximum measurements are below. Three runs
  exceeded the strict 2,000 ms budget, so a universal two-second live claim is not
  supported. These tests combine the real CDN/network with simulated throughput,
  latency and 4× CPU slowdown. [Live timing samples](live-performance.json).
- Release validation repeated 504 unit tests, TypeScript, the production build,
  all 39 database migrations and 22 SQL suites, inventory checks and rollback
  rehearsal. The preceding performance pass also passed 47 distinct targeted
  browser checks and nine local cold-cache timing checks.

| Profile                | Network                 | Live maximum |
| ---------------------- | ----------------------- | -----------: |
| Desktop 1440 × 900     | 10 Mbps, 100 ms latency |       2.25 s |
| Phone 390 × 844, DPR 3 | 10 Mbps, 100 ms latency |       1.31 s |
| Phone 390 × 844, DPR 3 | 4 Mbps, 150 ms latency  |       2.02 s |

Initial headless sessions failed to connect the provider; these results are
retained in [the initial report](live-browser.json). Visible Chrome connected.
Its first navigation script switched modes before the native transition settled
and attempted to use the phone controls while their drawer was closed. The final
run waited for the native transition and used the existing mobile tools menu;
both full flows passed. No application code was changed to make these checks
pass. [First visible-browser report](live-browser-headed.json).

## Analytics database change

Migration `20261125074524_visitor_analytics_snapshot_bounds` is applied to the
existing ConnectLabs project. Hosted queries verified the 7/30/90-day UTC
snapshots, rejection of an invalid period and denial of an unrelated user.
Execute grants and the empty search path are unchanged; anonymous execute is
still denied. No inventory, publication, account or event rows were modified.
[Database verification](database.json).

The security-advisor result is unchanged from its pre-release baseline. Existing
findings concern [anonymous definer execution](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable),
[authenticated definer execution](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable),
[password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection)
and [private tables with no RLS policies](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy).
This release introduced no new advisory finding.

The unrelated manual tour-relink SQL script remains uncommitted and was not run.
Screenshots are browser-emulated phone/desktop evidence, not physical-device
certification. [Screenshot hashes](screenshots.json).
