# Native 2D entry and responsive 3D loading — 2026-11-25

The public experience keeps its reception homepage. Explore opens the published native 2D floor plan; the floor-plan footer icon opens that same drawing instead of the provider's textured top-down model.

## Behavior

- Reception does not import the 3D viewer component or create its provider iframe. The native plan and directory are usable without a model download or SDK connection.
- An explicit 3D, walkthrough, dollhouse, guided-tour or saved 3D destination request starts the provider. Subsequent 2D/3D switches retain the same iframe and connection.
- A requested model remains renderable beneath the opaque native plan while connecting; the inactive frame stays inert and hidden from assistive technology. This avoids pausing initialization when visitors switch back to 2D.
- The existing footer actions remain available in 2D. The floor-plan action stays enabled while the SDK is connecting or unavailable. Search, filters, native pan/zoom, theme and language do not wait for 3D readiness.
- Direction arrows and zoom are separate from the footer. The map-style cross pad and zoom rail have 44-pixel touch targets, keyboard labels and responsive phone portrait/landscape placement. Search, enquiry and focused-tour overlays take priority.
- Explicit tour previews and shared 3D destinations retain their existing entry behavior. Floors without a published drawing retain the existing provider floor-plan fallback; no plans or room geometry are fabricated.
- Room navigation, equipment, full view, editing, publication and analytics semantics remain unchanged. The loading cover is scoped to the 3D viewport rather than making the application inert.

## Validation

Verified: **511 unit tests and 27 targeted browser tests passed**, with no skipped or flaky browser cases. TypeScript, the production build, formatting and `git diff --check` passed.

Commands:

```sh
npx playwright test tests/lazy-map-navigation.spec.ts tests/floorplan-navigation.spec.ts tests/tracker-regression.spec.ts tests/desktop-icon-controls.spec.ts --timeout=60000
```

The new browser cases hold the SDK connection pending, exercise 2D pan/zoom and search, enter a saved room after lazy initialization, verify recovery after provider failure and confirm that mode switches retain a single provider frame. Existing suites cover complete-plan fitting, filters, icon accessibility and tracker workflows.

Real-provider verification uses read-only production data with tracking disabled. It checks that reception and 2D issue no provider document requests, that the footer and search work during model loading, and that portrait/landscape layouts retain reachable tools. Provider readiness still depends on network, device and model processing; this change removes it from the reception and 2D interaction path.

Production release: [deployment, validation and browser evidence](production-verification/20261125-lazy-map/RELEASE.md).
