# Tracker repair release — 25 November 2026

Live application: https://connectlabs.navme.space/experience
Kiosk entry: https://connectlabs.navme.space/kiosk
Commit: `e4d5b52de81ff0ffd5378489c297023a1806fbe3`.
Render deployment `dep-dc3b9ku0tbcc73d3p2bg` reached live at 10:13:58 UTC.

511 unit tests, TypeScript and production build passed. The merged final results
contain 46 distinct passing targeted browser checks. Older assumptions about the
reception entry, automatic room selection, sticky mobile labels, the new search
field and double-click behavior were updated to match the requested product.

Live Chrome checks passed at 1440px and 390px for typed kitchen/restroom aliases,
L-21's correct saved arrival, visible sharing feedback, Mayku's L-1 room/floor,
2D status/zoom behavior, the retained iframe and the dedicated kiosk entry.
Both live runs reported zero runtime errors and zero backend writes. Reception
was visible after 1.852s desktop / 0.999s phone; SDK readiness took 12.796s /
9.409s. Already-connected L-21 arrival took 7.436s / 7.431s. These are observations
on the tested connection, not universal provider/network guarantees.

All 108 served assets and checked entrypoints, including /kiosk, match the tested
build. See `live/results.json`, `validation.json` and `served-assets.json`.

The private workbook has seven sheets: six original sheets preserved and one
2026-11-25 Review sheet. All 60 issues retain the original columns plus exactly
Updated Timestamp, Remarks and Issue Status. ZIP/XML integrity and independent
openpyxl reads passed. The workbook is excluded from Git and the public site.

Review dispositions: 43 verified software/kiosk/published-data items; three
resolved by the current design; three software fixes requiring physical browser
zoom/touch retests; eight provider/venue retests; two kiosk/OS retests; one source
inventory confirmation. These are qualified software results, not a claim that
all historical physical kiosk acceptance steps are signed off.
