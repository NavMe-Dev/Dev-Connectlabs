# Room selection and view controls

Application commit: `694e1b91ff101fb1ad0b968709f16597a6c1b457`.
Render deployment: `dep-dc3a3249v7es73fqm0c0`, live at
2026-11-25 08:51:41 UTC (8 minutes 39 seconds after work began).

Validation: 504 unit tests, TypeScript and production build passed. Nine targeted
Chrome checks passed for entrance transitions, marker direction, camera views,
cancellation, reduced motion and retained room details/labels at 390px and
1440px. All 107 served assets and HTML entrypoints match the tested build.

New controls are translated in all seven languages. No inventory, publication,
model, image-quality settings or database rows were changed. Angular views stay
at each saved capture. Physical multi-position interior tours require verified
interior captures. Published coverage: 57 viewpoints and 58 markers across 75
spaces; L-3 has both. Unmapped spaces retain details and floor-plan access.

See `served-assets.json` for deployment hashes and `live-browser.json` for the
live-model check.

Live Chrome verification passed: selecting L-3 automatically moved to its saved
position, faced its actual door and showed the L-3 registered-anchor label.
Look-around, Stop animation, left/right controls and the retained iframe passed,
with no runtime errors or production backend writes. See `live-l3.png`.
