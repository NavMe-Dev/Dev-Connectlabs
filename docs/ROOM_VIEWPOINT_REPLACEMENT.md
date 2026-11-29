# Room viewpoint replacement fix

Implemented locally; not deployed. No schema migration, authentication/RLS changes, model changes or live viewpoint writes were performed.

## Verified cause

The marker popup's click handler was present and did enter capture mode. The full-screen Admin layout made the viewer absolute and extended it behind the header, but the capture panel still used its old normal-flow layout. Browser hit-testing proved its Capture button was obscured:

- At 1440px, the button began at y=10 and the header received the click.
- At 390px, the button began at y=84.5 and the Search Spaces control received the click.

This was reproduced for L-19 on desktop/mobile and L-12 on desktop with isolated SDK/data fixtures. It was an Admin layout regression; the cinematic entry sequence is not mounted by this Admin route.

Read-only inspection of `mrlljcfrybwwhdcbouqr` confirmed that L-19 and L-12 each already have a saved viewpoint belonging to scan `84051b73-3995-469c-bdb7-d35f1cf4917a`, model `dAEG5d4UhFo`, and the matching floor. The table still has its unique `(scan_id, space_id)` constraint and authenticated owner policy using `spatial_private.can_access(building_id, true)`. No migration is needed.

## Changes

- The capture panel is a compact, scrollable overlay below the measured Admin header and controls, above the iframe. The remaining scene stays interactive. It uses existing theme colors and 44px action targets.
- All Admin entry points share the same setup handler, selecting the intended room and closing the room drawer/sidebar. Marker setup and popup overlays are suppressed during viewpoint capture.
- Capture uses the existing SDK subscriptions: [Camera.pose](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/camera.html#pose), [Sweep.current and Sweep.data](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/sweep.html). Existing checks reject non-Inside mode, disabled/mismatched sweeps, invalid camera positions and movement that has not finished. No new SDK connection, iframe reload, model substitution or marker-coordinate reuse occurs.
- The preview shows the captured sweep, coordinates and camera rotation. **Preview Captured View** returns the existing camera to that draft using the same room-navigation function, respecting reduced motion.
- Replacing an existing viewpoint uses an authenticated update filtered by its existing record ID, scan, room and model. First-time capture retains the existing unique-key upsert. Identity, building/floor associations, saved-model compatibility and sweep availability are checked before persistence. No other viewpoint or entity is included in the payload.
- Save displays a busy state, prevents concurrent submissions and retains the captured draft on failure. Refresh failure can be retried safely. Cancel writes nothing. SDK-not-ready feedback includes a retry/readiness check without creating another connection.
- A successful save includes a visible **Test Room Navigation** button in its notice. This also avoids relying on a marker popup that can be occluded or offscreen after moving the camera.
- New labels/errors are available in all seven locale catalogs. Keyboard focus moves into the capture panel.

## Verification and limits

- Full unit suite: **180 tests passed** across 28 files, including room/model/floor identity checks and live-pose validation.
- **10 distinct browser checks passed:** three replacement cases, one SDK-readiness case, two existing capture/blueprint/navigation regressions, three Admin viewport regressions and one public-permissions check. The existing navigation tests were updated for the current compact room-row text and sidebar workflow.
- L-19 at 390 × 844 and 1440 × 844, and L-12 at 1440 × 844: replaced the existing record with a different sweep/location/rotation, previewed it, saved with the same UUID, and tested the new navigation. Cancel and a simulated save failure/retry were exercised. Room data, occupancy and marker coordinates remained unchanged in the fixtures; the same iframe and single SDK connection were retained.
- SDK delayed-readiness test passed: disabled capture and a visible error/retry while connecting, then capture with the original connection; Cancel made no writes.
- Public popup test passed: no Set/Replace/Capture/Save controls are offered to visitors.
- Admin full-viewport regressions passed at 1920 × 1080, 1440 × 900 and 390 × 844.
- TypeScript and production build passed with existing chunk-size advisories. Targeted formatting/whitespace checks passed. ESLint is not configured.

Browser save/navigation checks use isolated Supabase and Matterport SDK fixtures. They are not a claim that a new physical entrance was selected and saved in the live model. Live L-19 and L-12 viewpoint records were left untouched; the owner can now choose the intended camera location in the running Admin editor. The separate cinematic release hold is unchanged.

Screenshots: [L-19 mobile capture](viewpoint-replacement-screenshots/L-19-390-capture.png), [L-19 desktop capture](viewpoint-replacement-screenshots/L-19-1440-capture.png), [L-12 desktop capture](viewpoint-replacement-screenshots/L-12-1440-capture.png).

```sh
npm test
npm run build
npm run test:e2e -- tests/workspace.spec.ts -g 'replace saved room viewpoint|viewpoint setup reports|room viewpoint capture, blueprint navigation|admin immersive viewport' --headed
npm run test:e2e -- tests/experience.spec.ts -g 'public room popup never'
```
