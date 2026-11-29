# Persistent navigation and global search

Live: https://connectlabs.navme.space/experience
Application commit: `ff47464e820caafe7c3db9d0aa9f9b8d4d4e1f1e`.
Render deployment: `dep-dc3ao65bedkc73dfuki0`, live at
2026-11-25 09:36:46 UTC.

The shared footer stays outside the hidden model/drawing surfaces. The model
Floor Plan button stays in the 3D viewer, and the 2D tab keeps the complete
published drawing. Both retain viewing actions, accessibility and fullscreen.
Arrows and zoom control the active model or SVG drawing. Native floor-plan
geometry reflects the captured scan; the complete published drawing remains
available separately. Recovery still opens that drawing without requiring SDK
connectivity. The iframe stays connected across view changes.

Global search covers the published snapshot across floors: space numbers,
names, companies, amenities, equipment, manufacturers and models. L3 matches
L-3. Equipment requires explicit approval and publication. New actions and
messages have matching translations in all seven languages.

Validation: 508 unit tests, TypeScript and production build passed. All 26
unique targeted browser checks passed across the final camera, navigation,
search, map-layout and viewport-restoration runs. Layouts cover 320px phone,
portrait and landscape phone, tablet, desktop and 4K. Viewport restoration
captures a settled initial composition after deferred footer measurement.

The real model passed candidate and live checks at 1440px and 390px: model Floor
Plan, persistent footer, model/drawing pan and zoom, accessibility from 2D,
return to the same walkthrough, L3 search, empty results and retained iframe.
Both live runs reported zero runtime errors and zero backend writes. All 107
served assets and entrypoints match the tested build.

Evidence: `live/browser.json`, `live/*-native-floorplan.png`,
`live/*-2d-footer.png`, `live/*-global-search.png` and `served-assets.json`.
