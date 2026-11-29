# Equipment viewpoint authoring and room chapters — 25 November 2026

Admin → Equipment → Adjust equipment viewpoint opens a model-side capture panel.
The owner walks to a real photographic capture, frames the instrument, captures,
previews and saves the camera. Reset returns to the automatic approach. Only four
camera fields change; equipment marker coordinates, original source metadata,
room assignments, inventory and publication flags are preserved. Equipment without
a marker can receive a real camera viewpoint independently.

Equipment tours now present one chapter per assigned room. Automatic ordering is
natural room-number order; explicit owner selections keep their order and scope.
Room overviews establish the lab, a slow look-around stays at its capture point,
and details list the instruments together. Chapter transitions retain the
photographic cover and use instant SDK capture changes, avoiding mesh flights.
No instrument marker is inferred from its room or from proximity.

The current approved inventory has 22 assets: six in L-1, six in L-15, four in
L-35 and six in L-36. The Artec scanner has a verified room association but no
marker coordinates. Its room overview supports the chapter inventory, and Admin
can capture its individual viewpoint. Its coordinates remain unset until an
owner records a real location.

## Guided-tour name highlights

Release `038aab06a4df18e4ba6b65b5b1f671215ca93620` reached live at
14:36:48 UTC on 25 November. Visible chapter instruments now have highlighted
projected name labels with leader lines and ordered collision avoidance. A
highlighted name strip also retains the complete chapter inventory, including
items that are off-camera or have no marker. The four-room tour and its timing
are preserved. Labels clear during travel, stop changes and closing the tour.

[Live name checks](names-live-results.json) passed on laptop and mobile with no
page errors. Three physical names were visible in the laptop scene and two in
the mobile scene; all six chapter names remained in the strip. Screenshots:
[laptop](names-live-1440-names.png), [mobile](names-live-390-names.png).
The build, 519 unit tests and both label/chapter browser regressions passed.

### Label spacing follow-up

Source `648c123c1d6f2c541bbcdb79fa4e910387714bb3` includes decorative,
accessibility-hidden name labels in visual collision measurements. The laptop
and mobile browser regressions pass, including a pairwise non-overlap check.
The production build also passed locally.

[Real-viewer candidate checks](names-spacing-candidate-results.json) passed
at 1440×900 and 390×844 with no page errors, using the local production build
at the approved viewer origin. The [laptop capture](names-spacing-candidate-1440-names.png)
shows three separated scene labels, and the
[mobile capture](names-spacing-candidate-390-names.png) shows two. These are
candidate evidence, not evidence that the spacing follow-up reached production.

Render deploy `dep-dc3f63cs728c7391ar9g` failed before compilation at
14:40:18 UTC: GitHub clone returned `could not read Username for
'https://github.com': terminal prompts disabled`. Read-only GitHub metadata
confirmed the repository is private/internal; anonymous access returned 404.
At that time, Render repository access had to be restored before this follow-up
could publish, and the verified `038aab0` name-highlighting release stayed live.
Repository visibility and integration permissions were not changed to bypass
this failure.

The user-requested publishing retry succeeded: commit
`6e58feb848356987f3672a35b59e8efdddf1e592` (including the `648c123` spacing
correction) reached **live at 15:21:21 UTC / 20:51:21 IST on 25 November 2026**.
Render could fetch GitHub again and completed the production build.
[Successful retry deployment](names-spacing-deployment.json).

[Production spacing checks](names-spacing-live-results.json) passed in fresh
Chrome sessions at 1440×900 and 390×844. All six chapter names remained in the
highlighted strip; three scene labels were visible on laptop and two on mobile.
Their recorded rectangles did not overlap, both cameras reached the actual
published Core Lab capture, and neither session recorded a page error.
Screenshots: [laptop](names-spacing-live-1440-names.png),
[mobile](names-spacing-live-390-names.png). Catalog writes were blocked during
verification and app tracking was disabled.

## Live deployment

Source `f888252d9a97ba2ebb9e6a58a0d77512de66926b` reached live at
**14:19:21 UTC / 19:49:21 IST on 25 November 2026**.
[Deployment record](deployment.json).

[Production verification](live-results.json) passed in fresh headed Chrome at
1440×900 and 390×844. Both sessions visited all four chapters in order:
L-1 (6 instruments), L-15 (6), L-35 (4), L-36 (6). Every camera arrived at its
published real overview capture in Inside mode, all inventory names appeared
together, the same viewer iframe was retained and no runtime page errors were
recorded. Catalog mutations were blocked and app tracking disabled.

Screenshots: [Core Lab laptop](live-1440-chapter-1.png),
[L-15 laptop](live-1440-chapter-2.png), [L-35 laptop](live-1440-chapter-3.png),
[L-36 laptop](live-1440-chapter-4.png),
[Core Lab mobile](live-390-chapter-1.png), [L-15 mobile](live-390-chapter-2.png),
[L-35 mobile](live-390-chapter-3.png), [L-36 mobile](live-390-chapter-4.png).

## Persistence and permissions

The reviewed migrations `20261125140158_equipment_viewpoints` and
`20261125141322_grouped_equipment_tours` are applied to ConnectLabs. Camera fields
are constrained to a complete, finite, model-matching set, and only those fields
are granted to anonymous readers under the existing approved-public row policy.
Owner update permissions and private media/notes remain protected. The existing
public scan projection retains owner-selected equipment with an approved native
anchor, authored camera or verified room overview. No asset records were edited
by the release process.

Supabase security-advisor findings were unchanged before/after: six informational
private-schema RLS notices, the existing function execution notices and disabled
leaked-password protection. Existing remediation references:
[function execution](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable),
[private-table policy notices](https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy),
[password protection](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
No auth settings or unrelated functions were changed.

## Validation

- TypeScript, production build and 519 unit tests passed.
- 21 browser cases passed across camera arrivals, existing Admin editing and
  permissions, laptop/mobile equipment authoring, marker-free capture and grouped
  equipment playback. Earlier placement and publication retry checks also passed.
- Full local database migrations, SQL authorization/integrity suites, inventory
  import and rollback rehearsals passed. The new rollback-only SQL case verifies
  camera/marker independence, model constraints, owner isolation, anonymous
  read-only access and curated unpinned inventory through a room overview.
- [Real-provider candidate checks](candidate-results.json) passed in headed Chrome
  at 1440×900 and 390×844 for L-1 and L-15. Both reached the actual published
  overview captures, listed six instruments together and retained one iframe.
  App tracking was disabled and catalog writes blocked.

Production verification uses `node scripts/verify-equipment-room-tour.mjs`.
Set `EQUIPMENT_OUTPUT` to a screenshot prefix and `EQUIPMENT_RESULT` to the JSON
path; `EQUIPMENT_PROXY` optionally serves a local candidate at the approved
production origin. Admin save/reset is covered by isolated browser fixtures and
real SQL policy tests; production equipment cameras are left for the owner to
compose. Source model holes and provider/network constraints remain unchanged.
