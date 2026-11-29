# Photographic room arrival — 25 November 2026

Take Me There holds a complete image and dissolves into the verified destination.
Newly connected first entry retains the sharp reception photo. Later transitions
can capture the previous panorama at the actual display density. The provider
moves directly to one enabled saved capture with INSTANT; public room entry does
not traverse intermediate mesh or use a long fade through black.

The camera and capture must settle before release. A render-health readback keeps
blank output covered, with the existing reload/native 2D recovery on failure.
An unsupported screenshot remains inconclusive. Readback identifies nearly
uniform dark output, not full texture completeness or repaired source geometry.
No fixed five-second presentation delay is added. The 400 ms dissolve respects
reduced motion, and the existing look-around remains at one capture position.

Manual viewer input cancels queued frame requests as well as the current
animation. Filters, selection, persistent footer, lazy initialization and sharing
after verified arrival remain in place.

## Live deployment

Source `807c481c543ea2dad8c54d262eb326bef06dfcaa` reached live on Render at
**13:28:10 UTC / 18:58:10 IST on 25 November 2026**.
[Deployment record](deployment.json).

[Production C-4 checks](live-results.json) passed in fresh headed Chrome sessions
at 1440×900 and 390×844. Both observed the published destination capture in
`mode.inside`, retained a complete reception photograph during preparation and
travel, and released it with the 400 ms dissolve. There were zero page errors;
backend mutations were blocked and tracking disabled. Source metadata identifies
the deployed commit with no application working-tree changes.

Screenshots: [laptop during travel](live-1440-holding.png),
[laptop at C-4](live-1440-arrived.png),
[mobile during travel](live-390-holding.png),
[mobile at C-4](live-390-arrived.png).

## Candidate verification

- 513 unit tests, TypeScript and the production build passed.
- 25 browser cases cover arrival, controlled blank rendering, full-resolution
  source frames, reduced motion, cancellation, saved views, lazy initialization
  and independent search filters.
- Eight persistent-render recovery cases passed across mobile portrait,
  landscape, tablet, laptop and desktop, including isolated retry and native 2D.
- [Real C-4 candidate checks](candidate-results.json) passed at 1440×900 and
  390×844 using the built candidate at the approved production origin. Both
  reached the published capture `b4eg3xg2z8f5r776fb422uaya` in model
  `msie3zFeryv`, with zero page errors. Backend writes were blocked and tracking
  disabled. These candidate results precede deployment verification.

The older browser suite was updated for automatic 3D selection, global equipment
search and the removed public Admin shortcut. Persistent-blank recovery is now
introduced after a verified arrival; a blank destination intentionally cannot
report an arrival/share action before its image is usable.

## Reproduce

```sh
npm test
npm run build
npx playwright test tests/cinematic-camera.spec.ts tests/lazy-map-navigation.spec.ts tests/two-level-filters.spec.ts tests/viewer-render-recovery.spec.ts
node scripts/verify-photographic-arrival.mjs
```

The real-provider verifier uses read-only production data in headed Chrome and
writes its results/screenshots under `/tmp` by default. `ARRIVAL_PROXY` can point
at a local preview for candidate testing; omit it to check production. Set
`ARRIVAL_OUTPUT` (filename prefix) and `ARRIVAL_RESULT` to retain named evidence.
Provider/network access and texture streaming remain external constraints;
physical-device certification and scan-mesh repair are outside these checks.
