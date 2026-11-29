# Cinematic Arrival — existing published experience

**20 November 2026 transition repair:** The publication now uses `msie3zFeryv`.
The app replaces mesh fly-throughs with framed panorama fades and gates initial
entry and room arrival on observed camera/sweep readiness. See the
[current repair and release record](CINEMATIC_TRANSITION_REPAIR.md). Model IDs,
counts and earlier Dollhouse/reception checks below describe their recorded
releases rather than the current publication.

**Details-first room navigation:** In the public 2D and 3D experience, selecting
a room opens its published details. “Take Me There” explicitly enters the saved
360° viewpoint; a double-click no longer navigates. The same action appears on
3D marker previews and full room details, with unavailable viewpoints disabled.
Opening details preserves the current floorplan position and overview camera;
manual zoom, pan, Fit Plan and intentional mode changes remain available.
Selected room/filter backgrounds now use the current theme surface and readable
foreground colors, and 3D previews use the dark theme palette.
Validation: 192 unit tests and build passed, along with public experience,
accessibility, theme and Walkthrough regressions. Real SDK checks confirmed
unchanged camera/floorplan positions on selection and a retained viewer in
[desktop light](navigation-flow-screenshots/2d-details-light-1440.png) and
[mobile dark](navigation-flow-screenshots/3d-details-dark-390.png).

**Accessibility menu — supplied video reference:** The panel now uses a left-side,
two-column grid with the recording’s twelve controls, visible setting levels,
an oversized-panel switch and reset. Narration and guided tours remain in expandable
sections. Settings persist on the device. Text and reading options apply to
ConnectLabs controls and descriptions; color filters also affect the embedded view.
The native walkthrough retains its own text and pointer controls. Enlarged-text
docks now use measured heights so viewing controls cannot cover Ask Craig.
Validation: 192 unit tests, production build and 12 browser checks passed, including
public/admin keyboard access, 200% text, narration, tours and viewer retention.
Real SDK checks confirmed preference persistence after reload at both sizes.
[Desktop](accessibility-screenshots/video-menu-1440.png) and
[mobile](accessibility-screenshots/video-menu-390.png) show the menu with the actual viewer.

**Reception ending `75c69fe` — live and verified:** The latest release replaces the Dollhouse landing
with the owner-requested reception frame, edited to remove the Acer monitor and
captured UI. The photograph crossfades in at the end of the existing timeline.
Explore enters Walkthrough without remounting Matterport. This changes the
presentation image only; the monitor remains in the original interactive scan.
Production verification passed at 1920 × 1080 and 390 × 844: the edited image
rendered, Ask Craig opened/closed, SDK connected, and Explore entered Walkthrough
with the same iframe. [Desktop](production-verification/reception-landing-1920.png)
and [mobile](production-verification/reception-landing-390.png) screenshots.
See [asset, exact edit prompt and checks](RECEPTION_LANDING.md). Earlier
Dollhouse landing reviews below are historical and superseded by this request.

**Dollhouse landing release `39fff52` — live and verified:** The supplied `NavMe_wb.png` is byte-identical
to the existing 500 × 500 logo asset. It is now rendered at 48px in the public
credit with “Powered by Metadigi Labs INC.” The landing caption is smaller,
desktop entry actions sit alongside it, and the lower gradient is lighter.
The existing SDK camera fit accounts for the finished caption and presents a
wide desktop or portrait mobile Dollhouse while the introduction is open.
Saved viewpoints, markers and model IDs are unchanged. TypeScript/build and
187 unit tests passed; six landing/navigation browser checks passed, including
two public regression checks rerun after fixing their stale building-entry setup.
The production SDK connected with the existing model on both 1920 × 1080 and 390 × 844. The live domain serves the new entry bundle. Screenshots: [desktop](production-verification/dollhouse-landing-1920.png), [mobile](production-verification/dollhouse-landing-390.png).

**Compact playback release `1a46e2e`:** Published to the production branch and
verified serving from `connectlabs.navme.space`. Playback now uses a 66px desktop
and 88px mobile dock, with 44px touch targets and the final landing preserved.
The map badge reads “Pearl - Floor 7 - Connect Labs Charlotte” in charcoal on
a neutral light background. Globe/map fades use eased interpolation, the map
has a gentle zoom settle, and the top-view floorplan slides into place on the
shared playback clock. The timeline remains 15 seconds. TypeScript/build, all
187 unit tests and four focused browser regression tests passed.

**Landing controls and branding:** “View map location” has been removed.
The top-left 3D/2D/Search switcher and inactive viewer docks/filters are hidden
behind the arrival, then restored on entry. Ask Craig is a working lower-right
action on the final landing and in the public 3D viewer. NavMe and Powered by
MetaDigi Labs share a compact upper-right badge below the header. The landing
uses the existing enquiry drawer without leaving the intro or remounting the
viewer. Admin branding placement is unchanged. Six focused browser checks
passed for desktop/mobile landing actions and enquiry behavior in light/dark
themes; the control-dock visibility checks were also rerun after refinement.
No enquiry was submitted to the live backend.

**Final landing refinement:** The completed arrival restores the previous
large ConnectLabs heading over the live Dollhouse, with a transparent panel and
soft lower gradient. Only the floor badge and entry actions remain; completed
playback controls are removed. The compact panel is retained during playback,
as is the new top-view 2D floorplan. The ending uses the same mounted iframe.
Latest focused verification: 187 unit tests, TypeScript/build and five browser
checks covering the final desktop/mobile landing, timing, reduced motion and
missing-floorplan fallback. These UI checks use the existing SDK fixture;
previous live navigation results below are unchanged by this styling update.

**Latest transition:** Pearl approach → Level 7 → top-view 2D floorplan →
Matterport Dollhouse. The existing published blueprint is preloaded and cropped
using the same bounds as the normal floorplan viewer. The map tilts overhead;
the plan settles flat, then fades into the existing mounted Matterport viewer.
The 15-second timeline and all navigation records remain unchanged.

Map POI symbols and road shields are hidden during the cinematic. One compact
bottom panel groups the floor/stage labels, heading, progress and playback
controls. The uploaded exterior model is still excluded from the introduction;
Back to Building is unchanged. This is a presentation transition, not a claim
that the map, drawing and scan share surveyed geometry.

Verified 12 November 2026 (Asia/Kolkata). **Frontend release `7e70389` is live at
[connectlabs.navme.space/experience](https://connectlabs.navme.space/experience).**
Deployment was authorized by the owner. The site was already serving the approved
release when its production domain was supplied, so no redundant deployment or
DNS change was performed. Its DNS CNAME points to `connectlabs.onrender.com`;
the application is served by Render, with Hostinger identified by the owner as
the domain provider.

Production checks used the real public dataset and live Matterport in headed
Chrome at 1920 × 1080 and 390 × 844. Both reached SDK PLAYING and Dollhouse,
completed the full introduction, navigated to L-19 and Bambu 3D Printer, opened
Ask Craig and Accessibility, and passed Replay/Skip/Escape, repeat-visit,
reduced-motion and viewport checks. The iframe remained mounted; no runtime
page errors or backend mutation requests occurred. No enquiry was submitted,
and email delivery was not tested.

All 61 production files were checked against the local build: 60 matched
byte-for-byte. The remaining PNG is Cloudflare-optimized (`cf-polished: ok`,
original size 274856 bytes), explaining its changed hash. TypeScript, production
build and all 187 unit tests passed before this production verification.

Evidence: [desktop landing](production-verification/1920-complete.png),
[mobile landing](production-verification/390-complete.png),
[desktop floorplan](production-verification/1920-floorplan.png),
[mobile floorplan](production-verification/390-floorplan.png),
[browser results](production-verification/results.json),
[file comparison](production-verification/file-check.json).

Production verification found Ask Craig rejected the live domain with HTTP 403.
Updated only the `ALLOWED_ORIGINS` Edge Function setting in
`mrlljcfrybwwhdcbouqr` from
`http://127.0.0.1:5173,http://localhost:5173` to
`http://127.0.0.1:5173,http://localhost:5173,https://connectlabs.navme.space`.
The previous value was confirmed against its published SHA-256 digest before
updating. No wildcard or additional deployed origin was added. No function code,
Auth/RLS configuration, table or record was changed.

Afterward, production and localhost OPTIONS requests returned HTTP 204 with the
matching origin for `submit-enquiry`, `ask-craig-email` and `space-assistant`.
An unapproved origin received HTTP 403 from both enquiry endpoints; the assistant
returned a non-matching `Access-Control-Allow-Origin: null`, which does not
permit that browser origin. See [CORS results](production-verification/cors.json).
Actual enquiry creation and email delivery were not exercised during this
read-only production smoke test; Resend setup remains separately configurable.

The owner's latest request supersedes the earlier `3fQTGVuERsL` proposal. This
release uses the existing published model **`dAEG5d4UhFo`**. No model switch,
publication update, migration or data transfer is needed.

## Fix

The introduction previously required an exact match with an unavailable
Matterport model, so the actual public experience never entered it.
`src/components/cinematic/entry.ts` now contains the approved presentation
configuration for building `4db5f210-a003-4408-abfd-dfbf3beb94ad` (905 Pearl Park),
Level 7. It resolves the actual scan through the existing public floor links,
using the viewer's normal scan selection order. It does not use editable names
or a Matterport model ID as an eligibility condition.

`PublicExperience.tsx` uses this selection for first entry, Replay and the
existing Dollhouse overview request. `sequence.ts` no longer exports a target
model constant. The 15-second duration, map location, viewer component and SDK connection lifecycle are unchanged. Preview mode and other
buildings retain their existing entry flow.

The orbit occupies 9–10.5 seconds. At 10.5 seconds the map levels toward top
view while the floorplan settles into place; at 13.2 seconds it begins its
handoff to Matterport, gated by actual SDK readiness. Missing blueprint images
show an explanation and preserve direct entry/retry. No room data, floor
geometry or Matterport coordinates are changed.

## Live integration results

`node scripts/verify-cinematic-release.mjs` uses stock installed Chrome in a
visible window, default graphics settings, and fresh browser contexts at
**1920 × 1080** and **390 × 844**. It uses the actual anonymous Supabase response
and real Matterport iframe. **No publication metadata or SDK is substituted.**
These are automated browser interactions, not a claim of manual human testing
or testing on a physical phone.

| Check                | Result                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------- |
| First visit          | Actual published building triggers Earth → Charlotte → Pearl orbit → Level 7 → 2D floorplan → Matterport    |
| Timeline             | Completes in approximately 15 seconds of active playback at both sizes                                      |
| Actual model/scan    | `dAEG5d4UhFo`, scan `84051b73-3995-469c-bdb7-d35f1cf4917a`, unchanged                                       |
| Live readiness       | Existing SDK reports `appphase.playing` at both sizes                                                       |
| Arrival overview     | Camera reports `mode.dollhouse`; live screenshots show the scan and markers                                 |
| Room navigation      | L-19 reaches its existing saved sweep at both sizes                                                         |
| Equipment navigation | Bambu 3D Printer details open; camera reaches the nearest enabled sweep to its saved position at both sizes |
| Equipment filter     | 19 currently public equipment records appear; records retain the existing model association                 |
| Viewer identity      | Original iframe retained after completion, Replay, Skip and overlays                                        |
| Repeat visit         | Remembered `connectlabs-arrival-v1` preference bypasses the intro                                           |
| Controls             | Replay, Pause/Resume, Skip and Escape work                                                                  |
| Accessibility        | Reduced motion bypasses animation; Accessibility Center opens/closes                                        |
| Ask Craig            | Opens/closes without replacing the viewer; no enquiry submitted                                             |
| Mobile               | No horizontal overflow; header controls remain inside the viewport                                          |

The public response contains 45 rooms, 45 markers and 45 saved viewpoints, all
viewpoints referencing the existing model. These are public visibility counts,
not total database counts. Live navigation samples L-19 and Bambu 3D Printer;
this is not an exhaustive visit to every room or equipment item.

Read-only subscriptions inspect the already-connected SDK held by React; the
verification script never creates another connection. Equipment verification
waits for the target sweep and camera position, rather than treating the first
frame of movement as successful arrival. The script guards against backend
mutations, permitting the existing public read RPC and read-only storage URL
signing. No writes were attempted. No human-verification challenge was solved
or bypassed. No runtime page errors occurred in the final live runs.

## Automated checks

- Full unit suite: **187 passed**, including building eligibility and deterministic orbit tests.
- Cinematic browser suite: **9 passed**, including four viewport sizes,
  first/repeat/replay, retained iframe, timing, reduced motion, failure fallback,
  and two real map/floorplan rendering checks and a missing-floorplan fallback check. One opt-in SDK test was skipped;
  the separate live integration above provides the actual published SDK check.
- Previously completed browser regressions: **11 passed** for public viewport, 2D floorplan,
  equipment associations/filtering, Ask Craig retry and Admin editing layout.
- TypeScript and production build passed. Existing large-chunk advisories remain.
- Targeted Prettier and whitespace checks passed. ESLint is not configured.

The cinematic/regression suites use isolated data and SDK fixtures where
appropriate. Their passing results are separate from the real published-data
integration above. No live Admin edits or enquiry submissions were performed.

```sh
npm test
npm run build
CINEMATIC_LIVE_MAP=1 npm run test:e2e -- tests/cinematic-arrival.spec.ts --headed
npm run test:e2e -- tests/experience.spec.ts tests/equipment-management.spec.ts tests/ask-craig.spec.ts tests/workspace.spec.ts -g 'Matterport fills the full viewport|anonymous Matterport and 2D FloorPlan flow|public space equipment dropdowns preserve|Ask Craig safe retry|admin immersive viewport'
node scripts/verify-cinematic-release.mjs
```

## Screenshots and limits

- Top-view handoff: [desktop](cinematic-published-verification/1920-floorplan.png), [mobile](cinematic-published-verification/390-floorplan.png).
- Desktop: [globe](cinematic-published-verification/1920-globe.png), [map](cinematic-published-verification/1920-city.png), [exterior](cinematic-published-verification/1920-building.png), [live Dollhouse](cinematic-published-verification/1920-live-matterport.png).
- Mobile: [globe](cinematic-published-verification/390-globe.png), [exterior](cinematic-published-verification/390-building.png), [live Dollhouse](cinematic-published-verification/390-live-matterport.png), [controls](cinematic-published-verification/390-controls.png).
- Live navigation: [L-19](cinematic-published-verification/1920-room-navigation.png), [equipment](cinematic-published-verification/390-equipment-navigation.png).
- [Machine-readable results](cinematic-published-verification/results.json).

The map still uses the previously verified building-footprint coordinates
35.21447125, −80.84228721. The introduction uses available map building geometry, not a custom architectural exterior. The existing GLB remains available only in the separate building explorer. See [asset/location documentation](CINEMATIC_ARRIVAL.md).

Successful local SDK access does not prove that a future production hostname
is allowed by Matterport. After deployment approval, verify readiness on that
hostname. The earlier unavailable model is no longer a release dependency.
All database, publication, Auth/RLS, occupancy, equipment and saved viewpoint
records remain untouched by this change.
