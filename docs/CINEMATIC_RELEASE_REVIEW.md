# Cinematic Arrival — final release review

> **20 November 2026 update:** This file preserves the original target-model
> investigation. Its HOLD decision and model-switch proposal are historical.
> The current published model is `msie3zFeryv`. See the
> [panorama transition repair and release record](CINEMATIC_TRANSITION_REPAIR.md)
> for the current implementation, verification and source-scan limitations.

> **Historical review, superseded by the owner's current-model request.**
> The superseding release retained `dAEG5d4UhFo` and used building-based cinematic
> eligibility. See [the current release review](CINEMATIC_PUBLISHED_REVIEW.md)
> for successful live SDK/Dollhouse and navigation checks. The original target
> findings below remain historical evidence; a model switch is no longer part
> of this release. No deployment or publication edits have been performed.
> The verification script now tests the real current publication; the old
> substituted-metadata method described below is no longer used.

Verification date: **12 November 2026 (Asia/Calcutta)**.

**Deployment readiness: HOLD. No deployment or publication change is approved or performed.**

The user confirmed that the intended release model remains **`3fQTGVuERsL`** and that any publication change requires review.

## Release blockers

1. **The live publication points to a different model.** The real anonymous API currently publishes `dAEG5d4UhFo`. A clean visit to `/experience` therefore opens the existing building landing page, not the introduction scoped to `3fQTGVuERsL`.
2. **The requested target model did not reach SDK PLAYING.** Stock headed Chrome displayed **“Oops, model not available.”** for `3fQTGVuERsL`. The first run reported SDK unavailable; the final capture still did not reach SDK connected (the observed state is recorded per viewport in `results.json`). A successful live Dollhouse handoff, live room/marker navigation and equipment navigation cannot be signed off. The earlier human-verification result is historical; no challenge was clicked, solved or bypassed during this review.
3. **Existing navigation data belongs to the current model.** The public response contains 45 spaces, 45 markers, 45 saved viewpoints referencing `dAEG5d4UhFo`, and five currently visible equipment records also referencing that model. These are public visibility counts, not total database counts. A scan-ID/model-ID substitution cannot establish compatibility of saved sweep IDs, coordinates or native equipment tags with the target model.

## Verification method

`scripts/verify-cinematic-release.mjs` launches the installed Google Chrome in a **visible, headed window with default graphics settings and a fresh profile**. The recorded browser version is in [results.json](cinematic-release-verification/results.json). These are browser-driven interactive checks, not an unattended claim of manual human testing. The 390 × 844 run uses a mobile-sized viewport, not a physical phone.

The first check reads the **real public application data**. Ask Craig, Accessibility and Search opened successfully while retaining the same viewer element. No enquiry was submitted. The verification context blocks backend mutation requests; the public read RPC remains permitted.

Because publication of the requested target is not authorized, the target runs substitute **only minimal publication metadata in the isolated browser**. They use the real `3fQTGVuERsL` iframe/SDK, real OpenFreeMap tiles, the actual bundled exterior GLB, and ordinary animation time. They do not substitute an SDK, speed up time, change production records, or transplant existing coordinates. This separation is necessary and means the target checks do not demonstrate compatibility with the current live room/equipment dataset.

## Publication change review — proposal only

Before preparing an executable publication change:

1. The Matterport owner must make `3fQTGVuERsL` available for the intended embedded experience and verify the existing application's SDK connection reaches PLAYING. Model availability, permissions and origin configuration must be checked; this review does not establish which provider setting is responsible.
2. Prepare a target-model preview while retaining the current published scan and all existing records. Confirm which floor and physical rooms correspond to the target scan.
3. Validate the 45 published room associations, saved sweep/viewpoint IDs, marker coordinates and currently public equipment associations against the target model. Equipment/native tag IDs and positions must be verified in that model, not assumed transferable. Do not duplicate equipment or silently replace coordinates.
4. Review the exact scan/floor/publication changes and any explicitly required per-record mapping with the owner. Preserve the current publication as the rollback reference. No occupancy, category, company, enquiry or unrelated data changes belong in this release.
5. After those checks pass, request approval for the concrete publication change and separately obtain final release/deployment approval.

**No publication SQL is being applied or proposed as ready to execute:** the required target-model mappings are not yet verified. The current production publication remains intact.

## Completed checks and limits

| Check                                                                   | Result                                                                                                                        |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Full uninterrupted globe → city → exterior → arrival sequence           | Completed in approximately 15 seconds in visible Chrome at 1440 × 900 and 390 × 844; exact observations are in `results.json` |
| First/repeat visits, Skip, Escape, Replay, pause/resume, reduced motion | Passed; returning visitors bypass the introduction                                                                            |
| Viewer retained at completion, entry, Replay/Skip and overlays          | Passed; original iframe element retained, single ConnectLabs viewer                                                           |
| Live target SDK PLAYING / intended Dollhouse overview                   | **Unverified / blocked: model unavailable**                                                                                   |
| Live existing markers/viewpoints/equipment on the target                | **Unverified / blocked**; published data is associated with the other model                                                   |
| Real current publication: Ask Craig, Accessibility, Search              | Open/close checks passed without replacing the viewer or submitting data                                                      |
| Four requested viewport sizes                                           | Headed browser checks passed at 375 × 812, 390 × 844, 768 × 1024 and 1440 × 900                                               |
| Map location and actual exterior asset rendering                        | Passed; architectural precision remains qualified as described below                                                          |
| Production deployment and publication edits                             | **Not performed**                                                                                                             |

**23 distinct headed-browser tests passed:** eight cinematic checks, fourteen
feature regression checks, and one marker-popup check. Six cinematic tests were
rerun after the mobile fix and passed again. SDK/data fixtures isolate the
feature tests; real map/GLB rendering is exercised separately. These passing
tests do not override the failed live target verification. The target's live
browser errors were recorded as `NotFound`, alongside the model-unavailable
screen; this review does not claim an error-free live SDK run.

Final verification found and corrected one frontend layout issue: Replay could
crowd Admin and Back to Building offscreen on mobile. The header now wraps its
navigation when Replay is present. Bounds are checked on first and repeat
visits, including when the lazy intro stylesheet is not loaded. This small
CSS fix preserves button actions and the floating header's existing appearance.
See [the corrected mobile controls](cinematic-release-verification/controls-390.png).

TypeScript and the production build passed after that fix, with the existing
large-chunk advisories. Formatting and whitespace checks passed. ESLint is not
configured. No database, SDK lifecycle, authentication or publication changes
were made during this verification.

Reproduce the actual headed target check with:

```sh
node scripts/verify-cinematic-release.mjs
```

The script writes observations even when the external SDK is unavailable; an
exit code of zero alone is **not** a release-ready verdict. Inspect the SDK,
Dollhouse and publication fields in `results.json` and this review.

## Location and exterior

The map camera uses **35.21447125, −80.84228721**, the verified building-footprint location for 905 Pearl Park. The source checks and rejected street-only geocode are documented in [CINEMATIC_ARRIVAL.md](CINEMATIC_ARRIVAL.md#geography-and-assets). Live map rendering was checked at desktop/mobile sizes.

The reveal uses the existing `building_exterior.glb`, unchanged, and displays it as an **owner-supplied exterior representation**. Asset identity, rendering and framing are verified. Survey accuracy, exact facade detail and accessible entrances are not independently certified by this check.

## Evidence

- [Real current publication](cinematic-release-verification/actual-publication-1440.png)
- [Real publication with Search open](cinematic-release-verification/actual-publication-search-1440.png)
- [Desktop globe](cinematic-release-verification/target-1440-globe.png)
- [Desktop exterior](cinematic-release-verification/target-1440-building.png)
- [Desktop live SDK result](cinematic-release-verification/target-1440-live-sdk-result.png)
- [Mobile globe](cinematic-release-verification/target-390-globe.png)
- [Mobile exterior](cinematic-release-verification/target-390-building.png)
- [Mobile live SDK result](cinematic-release-verification/target-390-live-sdk-result.png)
- [Machine-readable observations](cinematic-release-verification/results.json)

The folder also contains each observed scene, including the arrival's loading state while the SDK is unavailable. These screenshots are evidence of the actual result, not a simulated successful Matterport scene.
