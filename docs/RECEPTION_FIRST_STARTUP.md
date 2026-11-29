# Reception-first startup — 25 November 2026

The subsequent [homepage optimization](HOMEPAGE_LOADING_OPTIMIZATION.md) adds
lossless viewport crops and records the two-second cold-cache paint budget.

Public visits now show the existing reception photograph while application code,
published data and the live Matterport tour load in the background. Normal entry
and kiosk resets go directly to reception. Replay Intro still plays the complete
cinematic, and shared-location entry keeps its existing arrival behavior.

The HTML document preloads and displays the reception before JavaScript starts.
The React route, published-data and viewer fallbacks reuse the same versioned,
lossless responsive images. Portrait sizing accounts for the width needed to
cover a tall screen. Admin documents do not request the public bootstrap image.
The header stays above the photograph during a slow data request. Navigation
into the workspace and the render-error boundary retire the document cover even
if its scheduled public cleanup frame never runs.

The viewer hands over after its initial camera and enabled scan position settle.
It no longer adds a fixed five-second startup wait. A bounded public SDK image
readback keeps reception visible when the provider returns a blank scene; an
unsupported readback remains inconclusive and does not disable working controls.
The diagnostic does not resize or change the quality of the displayed tour.

Connection failures keep the reception visible with the existing retry, search
and floor-plan recovery actions. A later provider PLAYING state can restore the
same viewer. Retry cleanup also tolerates a provider bridge that has already
closed. No automatic reload loop was added.

Camera navigation, viewport fitting, textures, model settings, 2D/3D switching,
search, equipment, guided tours, inquiries and publication data retain their
existing behavior. The reception remains a presentation photograph; interactive
3D becomes available when the provider finishes connecting.

## Diagnosis and verification

The deployed site reproduced the white preparation screen even after its SDK
connected. In the separate live verification session, the SDK connected in about
15 seconds and the standard controls worked through a 65-second observation.
The reported persistent unavailable state was not reproduced in that session;
no application-key, model-permission or origin setting was changed on that basis.

- All 504 unit tests in 61 files passed, and the production build passed.
- 23 browser checks passed for reception before JavaScript on phone and desktop,
  admin-image exclusion, public routing, shared introduction controls,
  accessibility sessions and kiosk behavior.
- Ten focused cinematic checks passed, including delayed data/SDK startup,
  retained-iframe handover, explicit replay, reduced motion and media failures.
- All 15 viewer branding/startup checks and eight blank-render recovery checks
  passed, including transient provider recovery and isolated retry.
- After restoring screen-reader status, 18 startup, routing, accessibility and
  kiosk checks passed again. The reception and viewer keep existing translated
  announcements without a visible loading message.
- Seven final startup checks passed, including slow-data phone/desktop reception,
  pre-JavaScript painting, admin exclusion, navigation before the next animation
  frame and render-error recovery. Phone and desktop images were visually reviewed.
- All 109 cases in `experience.spec.ts`, `tour-preview.spec.ts` and
  `deferred-viewer-panels.spec.ts` were accounted for: 105 passed and four existing
  feature-flag cases skipped. Coverage includes search, details, floor plans,
  equipment, tours and responsive layouts. Early HMR/resize failures passed on
  stable-source reruns; the final nine-case batch had no runtime errors.
- Changed startup/viewer files pass Prettier, and `git diff --check` passes.
  The repository-wide formatting check still reports two untouched files:
  `src/lib/accessibility-session.test.ts` and
  `docs/PROGRESSIVE_LOADING_REPORT.md`.

Release `66c0e0a` is live at [ConnectLabs](https://connectlabs.navme.space/experience).
The accompanying analytics query migration was applied and verified separately;
no hosted-tour, inventory or publication records were changed. See the
[deployment report](production-verification/20261125-homepage/RELEASE.md).
