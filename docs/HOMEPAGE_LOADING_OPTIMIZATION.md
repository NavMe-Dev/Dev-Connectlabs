# Two-second homepage view — 25 November 2026

The optimized production build paints the reception image and header within two
seconds in all nine local cold-cache measurements. The public page keeps this
view while the interactive 3D provider connects. The old 80% indicator did not
measure downloaded bytes or scene completeness and has been removed from the
viewer identity, including its authoring presentation.

## Measured results

Each optimized profile ran three times in fresh Chrome 124 contexts with 4× CPU
slowdown. Baseline values are single samples of the preceding local build under
the same profile. The optimized column reports the slowest of three runs.

| Viewport                | Download / latency | Before | Optimized maximum |
| ----------------------- | ------------------ | -----: | ----------------: |
| Desktop, 1440 × 900     | 10 Mbps / 100 ms   | 1.84 s |            1.77 s |
| Phone, 390 × 844, DPR 3 | 10 Mbps / 100 ms   | 1.85 s |            1.12 s |
| Phone, 390 × 844, DPR 3 | 4 Mbps / 150 ms    | 4.49 s |            1.92 s |

[Full measurements](homepage-startup-verification/20261125-local.json) include
paint timestamps, image transfers, runtime errors and the separate 3D status.
Every measured visit downloaded one reception image, showed no loading percentage
and reported no runtime error.

These are production-build lab results served locally, not measurements of the
deployed CDN or a guarantee for every connection. The budget requires both the
reception photograph and the header to have painted. It does not claim that
Matterport has finished streaming or its interactive controls are already ready.
Image render timestamps come from the browser's
[Element Timing API](https://developer.mozilla.org/en-US/docs/Web/API/PerformanceElementTiming),
so completing an image request alone cannot pass the budget. This follows the
[paint-focused performance guidance](https://web.dev/articles/optimize-lcp).

## What changed

Full-screen reception covers now select lossless center crops that omit source
pixels outside the existing centered view. They keep the original 941-pixel
height and perform no resizing or lossy compression. The narrow-phone asset is
397,022 bytes instead of 1,639,132 bytes, a 75.8% reduction. Wider phones use a
487,900-byte crop; matching desktop proportions use a 1,491,244-byte crop.

The document preload and all public reception placeholders select the same
resource. Wider viewports and landscape rotation retain the existing full-scene
variants. Embedded authoring previews retain the full image because their
viewport can differ from the browser window. No scan, camera, texture settings,
saved destination or published record was changed.

The viewer component code also starts loading alongside publication data instead
of waiting for that request to finish. This prefetch creates no iframe or SDK
connection. The normal viewer lifecycle still creates one retained iframe.

## Reproduce and validate

Run `npm run build`, then serve the build with
`npm run preview -- --port 5187 --strictPort`. In another terminal:

```sh
node scripts/measure-homepage-startup.mjs --samples=3 --enforce --output=/tmp/homepage-startup.json
```

The command exits unsuccessfully if any visit exceeds 2,000 ms, displays the old
percentage or reports a runtime error. `--origin=https://your-host` measures
another origin. `--budget-ms` and `--samples` make the lab budget explicit.
Visitor analytics is disabled for these sessions through Do Not Track.

Regenerate the images with `node scripts/generate-responsive-images.mjs`, or only
the crops with `node scripts/generate-reception-crops.mjs`. The crop generator
requires Pillow and verifies every decoded output pixel against its source.
The assets are checked in; production and browser runtime do not require Python.

Validation passed all 504 unit tests and the production build. Twenty-seven
startup, image, orientation, branding and recovery browser checks passed. Chrome
independently decoded all three crop files with zero differing source channels.
Phone and desktop reception captures were visually reviewed. Screen-reader
status, Replay Intro, retained-iframe recovery and Full View remain covered.
Twenty additional browser checks passed for deferred panels, native view modes,
image fidelity, visitor search/details/plan/inquiry/accessibility and blank-scene
recovery: 47 distinct browser checks passed in this optimization pass.

Release `66c0e0a` is live at [ConnectLabs](https://connectlabs.navme.space/experience).
The [deployment report](production-verification/20261125-homepage/RELEASE.md) records
served-file verification, hosted analytics validation and live browser results.

Actual throttled production maxima were 2.25 s on desktop, 1.31 s on phone and
2.02 s on the 4 Mbps phone profile. All nine visits displayed reception without
a percentage. The strict two-second budget was exceeded in three production
runs; the local lab result above does not establish a universal live bound.
