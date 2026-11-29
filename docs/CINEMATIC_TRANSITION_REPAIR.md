# Panorama transition repair — 20 November 2026

## Photographic room arrival — 25 November 2026

“Take Me There” holds a complete photograph while the saved destination loads,
then uses a 400 ms dissolve into its confirmed panorama. First entry retains the
sharp reception photograph rather than capturing newly streaming source tiles.
Later moves can hold the previous panorama at the display's pixel density; no
low-resolution diagnostic image is stretched into the presentation.

Deliberate room entry uses one instant SDK move to the real enabled capture.
It never flies through intermediate mesh geometry or uses a long fade through
black. Arrival requires the saved camera/sweep and a render-health check. Blank
output keeps the photograph in place; persistent failure offers the existing
reload and native 2D recovery. The screenshot API being unavailable remains an
inconclusive result, so it does not disable an otherwise working viewer.

The existing slow, cancellable look-around stays at the verified capture point.
Reduced motion remains still until explicitly played. Search, filters, footer
controls, native 2D, publication and model quality settings are preserved. Manual
iframe input also cancels any queued animation-frame destination request, so an
old selection cannot restart after the visitor takes control.

The source scan is unchanged. These transitions avoid displaying damaged mesh
travel; native free movement and model views can still expose capture defects.
Progressively streamed textures can still sharpen after arrival.

Validation and deployment evidence is recorded in
[the photographic arrival release](production-verification/20261125-photo-arrival/RELEASE.md).

## Persistent footer, model floor plan and global search — 25 November 2026

Release `ff47464` is live. [Deployment and verification](production-verification/20261125-persistent-navigation/RELEASE.md).

The experience uses one shared footer outside the hidden 3D/2D surfaces. The
model Floor Plan button stays in the 3D viewer; the separate 2D tab retains the
complete published drawing. Both views retain mode, accessibility, guided-tour,
reload and fullscreen actions. Direction arrows use the active model or drawing,
and zoom uses the appropriate SDK operation or SVG viewport. The same iframe
remains connected across view changes. The recovery panel still opens the
published drawing if the SDK is unavailable.

The search console now has a global text field across all published floors.
It searches space numbers (including L3/L-3 aliases), names, companies, amenities,
equipment names, manufacturers and models. Results show their building and floor
and select the correct destination. Equipment must remain explicitly approved
and published. Search never reads owner-only fields or changes inventory.

New controls and messages are translated in all seven languages. The 2D mobile
navigation rail clears the occupancy legend; its details launcher uses the free
side of the screen. Search leaves its Close control unobstructed. Fullscreen
has one persistent exit action.

## Room selection and camera views — 25 November 2026

Release `694e1b9` is live. [Deployment and live L-3 verification](production-verification/20261125-room-views/RELEASE.md).

Selecting a mapped space in 3D now opens its saved room panorama with the
existing entrance transition and a cancellable, slow 360° look-around. Reduced
motion keeps the camera still until the visitor explicitly starts animation.
Room controls provide left/right views, the saved composition and replay of the
look-around. These angles stay at the verified capture point; no synthetic room
positions or unverified interior paths are introduced. The reception homepage,
scan quality, floor-plan navigation and inventory are unchanged.

Selected-space labels remain available when the mobile details sheet is closed.
Projected labels have a connector to the registered marker. Off-camera fallback
badges say “Selected:” and use a dashed border so they cannot be mistaken for a
physical doorway location. All new controls are translated into all seven
supported languages.

Published data audit: 75 spaces, 57 saved viewpoints, 58 markers. L-3 has both a
saved viewpoint and a visible marker in the current Pearl model. Spaces without
a saved viewpoint retain details and floor-plan access; their physical entrance
must be captured before reliable 3D entry can be provided.

## Reception homepage — 25 November 2026

Release `b950c3e` is live at [ConnectLabs](https://connectlabs.navme.space/experience).
The requested reception landing is the default homepage, with Explore the Space
and View Available Spaces. The provider connects behind the opaque reception;
its initial loading presentation stays covered. The homepage remains until the
visitor chooses an entry action. Replay Intro remains available after entry.
[Implementation notes](RECEPTION_HOME.md) and
[live verification](production-verification/20261125-reception-home/RELEASE.md).

## Render deployment: current Pearl Park setup URL

**Release `7997149` is live at [connectlabs.navme.space/experience](https://connectlabs.navme.space/experience).**
Render deploy `dep-dc03hokipgvc738ucrhg` reached `live` at 12:11:35 UTC.

Scan setup now offers the current hosted tour `msie3zFeryv`. This one-line
change was applied on top of the verified recovery release; camera and recovery
code are unchanged. The original checkout and manual relink SQL remain intact,
and no database script was executed.

The release passed 434 unit tests, TypeScript, the production build and three
scan setup/reuse/reopen browser checks. The setup field was observed with the
new default URL. All 83 served files match the tested build. Fresh desktop/mobile
PROD checks passed both L-2 raw-image gates with the correct published model,
an enabled Reload 3D control, and zero runtime errors or catalog writes.

Evidence: [validation](production-verification/20261120-render-default/validation.json),
[deployment](production-verification/20261120-render-default/deploy.json),
[served files](production-verification/20261120-render-default/custom-domain-assets.json),
[PROD checks](production-verification/20261120-render-default/production-results.json),
[local capture hashes](production-verification/20261120-render-default/screenshot-manifest.json).

## Blank scene recovery with the baseline preserved

**Release `240819c` was deployed to [connectlabs.navme.space/experience](https://connectlabs.navme.space/experience).**
Render deploy `dep-dc03368ae00c73ar3vtg` reached `live` at 11:40:39 UTC.

The repair was built in the separate `codex/fix-blank-scene` checkout. The
original checkout and its unrelated edits remain untouched; baseline `5303340`
is also retained as `codex/baseline-before-blank-repair`. Camera transitions,
capture readiness, embed parameters, viewport fitting, clipping and display
quality settings match that baseline. No hosted model or publication changed.

The public viewer now checks the actual rendered image through the supported
Renderer screenshot API. Two nearly uniform dark samples at a stable capture
show a persistent recovery panel above POI details. Sampling allows five seconds
at a stable view before reading, pauses during movement or while hidden, and
creates no additional WebGL context. Its small diagnostic readback does not resize the visible scene.
An unavailable readback remains inconclusive; **Reload 3D view** is also provided
with the viewing controls. No automatic reload loop is introduced.

**Retry experience** now rebuilds only the provider iframe/SDK, retaining the
page, floor, filters and selected POI. The complete published **View Floor Plan**
remains available from the error panel. Recovery is reachable on phone portrait,
short landscape, tablet, laptop and desktop, including Full View's container.
The normal phone toolbar still requires closing details; its real-provider check
therefore explicitly revisits L-2 after reload. Blank-alert Retry preserves the
open details in all five controlled layout checks.

Verification passed **434 unit tests in 52 files**, five rendered-image gate
tests, TypeScript and the production build. **83 distinct browser checks** passed
across the broad regression and final recovery runs; the final recovery/branding
run passed 18/18. Three unchanged layout-test failures reproduce at the same
assertions on baseline `5303340`; they were preserved and documented, alongside
four environment-gated skips. No assertion was weakened to hide those failures.

The exact PROD release passed **17/17 independent raw-image checks** in fresh
Chrome 158 desktop/mobile sessions: initial scenes, L-2, equipment, guided-tour
stops, the settled next stop, 2D return and manual reload. All six standard
ten-second stillness checks and both recovery paths passed, with zero runtime
errors, fatal provider failures, telemetry failures or catalog writes. Seven
saved images received independent visual review. **83/83 served files match
the tested build.** Mobile layouts are emulated, not physical-device certification.

The original intermittent black scene was not reproduced in fresh Chrome 124
or 158 sessions; its cause is still unproven. One initial candidate mobile run
passed imagery/recovery but reported a telemetry failure and an untraced generic
rejection. That incomplete report is preserved. A mobile rerun with detailed
error tracing and the final full PROD run passed cleanly; unknown runtime errors
still block the verifier. Pixel checks reject broad blank output, without
certifying complete textures or every browser compositor. Early transition
textures can remain soft while streaming.

Evidence: [baseline preservation](production-verification/20261120-blank-scene/baseline-preservation.json),
[baseline failures](production-verification/20261120-blank-scene/baseline-comparison.json),
[application checks](production-verification/20261120-blank-scene/application-checks.json),
[clean release](production-verification/20261120-blank-scene/clean-release.json),
[deployment](production-verification/20261120-blank-scene/deploy.json),
[served files](production-verification/20261120-blank-scene/custom-domain-assets.json),
[PROD results](production-verification/20261120-blank-scene/production-results.json),
[initial qualified run](production-verification/20261120-blank-scene/candidate-first-qualified.json),
[clean mobile trace](production-verification/20261120-blank-scene/candidate-mobile-trace.json),
[scene capture hashes](production-verification/20261120-blank-scene/scene-screenshot-manifest.json),
[recovery layout hashes](production-verification/20261120-blank-scene/recovery-screenshot-manifest.json).

## Share Location after confirmed arrival

**Release `515c848` was deployed to [connectlabs.navme.space/experience](https://connectlabs.navme.space/experience).**
Render deploy `dep-dc02fsg473hc7384v1og` reached `live` at 10:59:19 UTC.

POI directories and a room's associated-equipment list no longer repeat
**Share Location** on every item. The selected room or equipment offers sharing
after the viewer confirms arrival at its enabled capture and requested view.
Equipment sharing appears beside **View details**, without requiring the visitor
to expand its description. Looking around at the same capture retains sharing;
moving away, changing mode or starting another navigation clears it. Failed,
pending or unmapped arrivals do not expose a share action.

The isolated release passed **421 unit tests in 51 files**, TypeScript, the
production build and **44 distinct browser checks**. Layout coverage includes
phone portrait, short phone landscape, tablet, laptop and kiosk. Real production
checks in fresh Chrome 158 sessions at 1920 × 1080 and 390 × 844 confirmed zero
Share buttons across all 22 equipment-directory rows, then one Share after each
room/equipment arrival. Equipment details remained collapsed, the iframe was
retained, and no backend or clipboard writes occurred. Mobile layouts were
browser-emulated; physical devices were not certified. **83/83 served files
match the exact release build.** The camera transition policy remains unchanged.

Evidence: [clean release](production-verification/20261120-share-arrival/clean-release.json),
[application checks](production-verification/20261120-share-arrival/application-checks.json),
[deployment](production-verification/20261120-share-arrival/deploy.json),
[served-file identity](production-verification/20261120-share-arrival/custom-domain-assets.json),
[production results](production-verification/20261120-share-arrival/production-results.json),
[local screenshot hashes](production-verification/20261120-share-arrival/screenshot-manifest.json).

## Cinematic photographic POIs and guided tours

**Release `f451c8f` was deployed to [connectlabs.navme.space/experience](https://connectlabs.navme.space/experience).**
Render deploy `dep-dc01iul9el5s73emi90g` reached `live` at 09:57:36 UTC.

POI and tour location changes now use **one native Matterport panorama dissolve
directly to the saved photographic view**. The arrival preserves the exact saved
room heading or faces the equipment's published anchor. After arrival the camera
holds still, leaving the visitor free to look around and read.

Real flight footage exposed reconstruction tearing around a conference-room
table and chairs, including on a short connected route. The final application
policy therefore avoids point-to-point mesh flights. It does not claim to
repair Matterport's source geometry. Small heading changes at the **same**
capture position can use a native reframe; there are no full-circle spins,
automatic dwell pans, synthetic camera positions or digital push-ins.

- Native location dissolves take 650 ms. Arrival requires Inside mode, the
  correct enabled sweep, actual SDK capture XYZ within 0.05 units, and the
  requested heading stable for 120 ms. Tour reading time starts afterward.
  Reduced motion uses one instant arrival and manual stops.
- The same policy applies to **Take Me There**, directory/shared equipment
  selections, shared-room links and both tour players. Selecting room details
  or clicking a native equipment pin keeps the current camera view.
- Camera work uses the actual SDK capture position, rather than interpolating
  toward published room XYZ values that differ by approximately 0.30 model
  units. Authored pitch/yaw remain intact, including low equipment and headings
  near ±180°. Equipment anchor focus stays at the reached capture.
- New selections, visitor camera input, mode changes, leaving the viewer or
  publication changes invalidate queued work. An issued provider move must
  settle before the next operation takes the shared camera lock. There is no
  screenshot cover hiding a native tour transition.
- At this release, public equipment cards started with a compact title and
  **View details**; description and sharing expanded on request. Keyboard focus, reduced motion,
  short landscape and touch controls remain supported. Admin cards remain
  expanded. The old shared-introduction 360° controller has been removed.

### Catalog coverage and exact policy audit

The read-only production catalog contains **219 enabled captures**, **52 mapped
rooms of 74**, and **21 positioned equipment items of 22**, covering 56 distinct
destination captures. The 22 unmapped rooms and **Artec 3D Scanner** without a
finite published anchor retain their existing details/map fallback. No camera
location or composition has been fabricated.

For each of POI and tour pacing, the audit checks **5,256 ordered POI-heading
pairs**, spanning **3,080 distinct ordered capture pairs**, plus reduced-motion
paths. All **5,204 changes between capture positions** use one final 650 ms
dissolve. No intermediate destinations or translated FLY commands remain.
The 28 allowed FLY cases only reframe at an unchanged capture position.
All destinations preserve their exact intended final direction.

The actual presets contain five amenity stops and 21 equipment stops. All five
amenities use dissolves; two equipment transitions reframe at the same capture,
with the rest using dissolves. The per-stop shot record and missing mappings
are included in the audit evidence.

### Verification and limits

The clean release passed **421 unit tests in 51 files**, TypeScript and the
production build. **88 distinct browser checks** passed: 69 tour/shared-location
cases, 11 focused cinematic cases across five device layouts, and eight
equipment-card/native-pin cases. The final suite explicitly verifies one
destination dissolve, observed arrival before dwell, reduced motion, retained
iframes, manual interruption, mode takeover and unmounting during a pending move.
A legacy pause/resume test was corrected to wait for confirmed exploration
before starting its dwell clock; an issued move alone is not arrival.

The real anonymous production run passed **6/6 endpoint checks** in normal
Chrome for Testing 158.0.8127.18: room, equipment and guided-tour arrivals at
1920 × 1080 and 390 × 844 (outer DPR 3). Each held its exact enabled capture and
heading for ten seconds with zero observed yaw drift, retained the same iframe,
and used no application scene cover. No backend mutations or human-verification
interaction occurred. A fresh browser process was used for each profile.

The actual C-1 → C-2 native dissolve reached its destination in approximately
1.5 seconds on desktop and 1.4 seconds on mobile, including observation overhead.
Four desktop and three mobile frames were reviewed. They show the previous
photograph followed by the destination photograph, without the earlier
intermediate mesh tearing. Early destination textures remain visibly soft while
streaming; C-2 has no separate ten-second settled capture, so its final texture
detail is not certified. The ten-second endpoint captures cover L-30, the Bambu
printer and C-1. **82/82 files served by the custom domain match the exact clean
release build.**

Full-resolution PNG captures are retained locally at
`/tmp/connectlabs-panorama-screenshots` and the original capture output directory.
The [image manifest](production-verification/20261120-cinematic-direction/screenshot-manifest.json)
records all captured-image hashes and the selected local captures. Images can be
regenerated with the verification script below. GitHub's binary-upload timeouts
prevented publishing the PNG bundle; the metadata, hashes and checks are versioned.

The hosted capture still determines sharpness and any original blurred regions.
L-30 retains a localized blurred interior after ten seconds while its doorway
and signs are visible; this is documented, without an unverified privacy
attribution. The app does not stitch, unblur or reconstruct source imagery.
No model, database, publication or equipment record was changed.

The earlier Chrome 124 checks intermittently produced blank native images,
including before navigation. Mask/clip and transition-option experiments did
not establish a cause. Those failed captures remain evidence. Chrome for Testing
158.0.8127.18 rendered the published mobile scenes with unchanged application
CSS, camera geometry, DPR and quality options. These are browser-emulated
layouts, not physical-device certification or proof of full-resolution texture
completion. [Matterport's App phase](https://developers.matterport.com/reference/app/#phase)
signals input readiness, not a texture-ready guarantee.

Evidence: [clean release](production-verification/20261120-cinematic-direction/clean-release.json),
[application checks](production-verification/20261120-cinematic-direction/application-checks.json),
[catalog and per-stop shots](production-verification/20261120-cinematic-direction/catalog-audit.json),
[live deployment](production-verification/20261120-cinematic-direction/deploy.json),
[served-file identity](production-verification/20261120-cinematic-direction/custom-domain-assets.json),
[production behavior and imagery](production-verification/20261120-cinematic-direction/production-results.json),
[earlier rendering limitations](production-verification/20261120-cinematic-direction/rendering-diagnostics.json).

Reproduce the full offline audit and real-provider checks:

```sh
node scripts/audit-cinematic-catalog.mjs /path/to/catalog.json /tmp/camera-audit.json
BASE=https://connectlabs.navme.space OUTPUT=/tmp/cinematic-check \
EXPECTED_COMMIT=f451c8f RELEASE_ROOT=/path/to/clean-release \
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/test-browser \
node scripts/verify-cinematic-camera.mjs
```

## Floor Plan opens the complete published 2D map

**Release `8f5b7a5` was deployed to [connectlabs.navme.space/experience](https://connectlabs.navme.space/experience).**
Render deploy `dep-dc00l5e0tbcc73ag8oa0` reached `live` at 08:53:57 UTC.

The visitor's **View Floor Plan** control now opens the same published drawing
as the header's **2D** tab. It no longer requests Matterport's incomplete
native floor-plan reconstruction. This works while the 3D SDK is connecting or
unavailable, and reuses the existing iframe when returning through **3D**.
Public 3D entry starts in the Inside walkthrough. A provider-native Floorplan
mode event also opens the published map and resets the hidden native viewer to
Inside, so returning to 3D cannot reveal that partial view again.

The drawing is matched to the current scan **and floor**. A legacy drawing
without a floor is accepted only for an unambiguous single-floor scan. If no
drawing is available, Floor Plan is disabled with an unavailable explanation;
it does not substitute another floor's drawing or the native reconstruction.
Filters remain selected; opening the map closes room details as the existing
2D tab does. Full View is retained when switching to the drawing, with an
on-screen **Exit Full View** control for touch users.

The layout checks cover phone portrait (390 × 844), short phone landscape
(844 × 330), tablet (768 × 1024), laptop (1440 × 900) and kiosk (1920 × 1080).
They include repeated map/3D switching, complete fitted bounds, filters,
retained iframe, pending/failed SDK, missing drawings, native-mode fallback,
and real phone/laptop browser fullscreen. Admin authoring retains its native
Matterport floor-plan tool.

### Floor Plan routing verification

The isolated release passed **398 unit tests**, TypeScript and the production
build. **26 distinct browser regressions** passed: nine new navigation cases,
three anonymous experience flows, nine viewport/mobile-rail checks, and five
desktop/touch control checks. The native-mode guard was also rechecked after
fixing the retained viewer's return state.

The real production check passed **10/10 read-only checks**, including the
actual Floor Plan control at all five target viewport sizes, repeated 2D/3D
switching and real app fullscreen with an Exit control in the 2D drawing.
There were no page errors or backend mutation attempts. **83/83 served files**
match the exact clean release build on the custom domain.

| Layout          | Viewport    | Browser regression | Real production route |
| --------------- | ----------- | ------------------ | --------------------- |
| Phone portrait  | 390 × 844   | Passed             | Passed                |
| Phone landscape | 844 × 330   | Passed             | Passed                |
| Tablet          | 768 × 1024  | Passed             | Passed                |
| Laptop          | 1440 × 900  | Passed             | Passed                |
| Kiosk           | 1920 × 1080 | Passed             | Passed                |

These are browser-emulated layouts, not a physical-device certification. The
production script uses real anonymous publication data and the retained iframe;
it creates no SDK connection, substitutes no publication data and does not
claim to certify native imagery. No model or database records were changed.

Evidence: [application checks](production-verification/20261120-floorplan-routing/application-checks.json),
[clean release](production-verification/20261120-floorplan-routing/clean-release.json),
[live deploy](production-verification/20261120-floorplan-routing/deploy.json),
[served-file identity](production-verification/20261120-floorplan-routing/custom-domain-assets.json),
[production checks](production-verification/20261120-floorplan-routing/production-results.json).

Production screenshots: [phone portrait](production-verification/20261120-floorplan-routing/production-portrait-2d.png),
[phone landscape](production-verification/20261120-floorplan-routing/production-landscape-2d.png),
[tablet](production-verification/20261120-floorplan-routing/production-tablet-2d-map.png),
[laptop](production-verification/20261120-floorplan-routing/production-laptop-2d-map.png),
[kiosk](production-verification/20261120-floorplan-routing/production-kiosk-2d-map.png),
[fullscreen drawing](production-verification/20261120-floorplan-routing/production-actual-fullscreen-2d-map.png).

Reproduce with a fresh output directory:

```sh
LAYOUT_EXPECTED_COMMIT=8f5b7a5 \
LAYOUT_OUTPUT_DIR=/tmp/connectlabs-floorplan-routing-check \
node scripts/verify-mobile-layout.mjs
```

## Mobile orientation and Full View

**Mobile-layout release `bbc09d5` was deployed to [connectlabs.navme.space/experience](https://connectlabs.navme.space/experience).**
Render deploy `dep-dbvvg3g473hc73817f90` reached `live` at 07:34:57 UTC.

The mobile layout now refits the 2D plan after portrait/landscape rotation and
visual-viewport changes. Short landscape places the controls beside the plan
instead of stacking them around a tiny drawing. Occupancy filters stay in the
plan footer rather than floating over the legend or canvas. Rotation cancels
an unfinished pan/pinch and releases captured pointers before fitting again;
a filter change with unchanged geometry preserves a settled manual view.
Search Spaces uses the available short-landscape viewport instead of treating
the side-column tools and legend as stacked footers. Its tabs, search input,
room details, Back and Close controls remain reachable.

The public 3D header has an opaque background extending from the viewport's
top edge through its measured bottom. The native provider mark no longer shows
through the floating card's safe-area margin. The iframe keeps its original
size and camera coordinates; no cross-origin canvas change or guessed provider
branding parameter is used. Full View remains owned by the application root,
including its header and controls, and requests hidden browser navigation UI
where supported. Browsers without the Fullscreen API show an availability
message instead of throwing. An Escape fallback exits app-owned fullscreen
when the browser leaves that key to the page, while respecting modal handling.

### Mobile-layout verification

The isolated release checkout passed all **395 unit tests** and the production
build. All **14 distinct browser regression cases** passed across the focused
runs: four new mobile cases plus ten existing branding cases. They include
390 × 844 → 844 × 330 → portrait rotation, visual-viewport-only changes, captured
pointer release, fitted drawing size, separate/reachable controls, landscape
Search and details, actual native fullscreen, Escape exit and unavailable-API
handling. The branding pixel check runs after the temporary arrival cover has
left, with a simulated 32px header inset and a deliberately marked provider
fixture behind the owned header.

On production, **83/83 served files** match the exact clean build. All **seven
read-only layout checks passed** using real anonymous publication data and the
retained iframe. The fullscreen check entered and exited the actual application
root; the landscape drawing and Search were checked after resize settled.
No page errors or backend mutation attempts were recorded.

The first production diagnostic failed two landscape assertions because it
checked the fill ratio before the pending refit/animation completed. Its result
and screenshot remain recorded. The diagnostic now waits for both fitted
corners and the unchanged minimum fill ratio, and reveals scrollable controls
before checking their bounds. No runtime change or relaxed geometry threshold
was needed for that rerun.

This is browser-emulated phone and app-layout validation, not physical-device
or native Matterport image-quality certification. In particular, the production
fullscreen screenshot was captured while the 3D loading cover was present;
post-loading provider-mark coverage is established by the fixture regression
and the opaque header geometry. The verifier creates no SDK connection and
does not alter provider content or interact with verification challenges.

Evidence: [application checks](production-verification/20261120-mobile-layout/application-checks.json),
[clean release](production-verification/20261120-mobile-layout/clean-release.json),
[live deploy](production-verification/20261120-mobile-layout/deploy.json),
[served-file identity](production-verification/20261120-mobile-layout/custom-domain-assets.json),
[production results](production-verification/20261120-mobile-layout/production-results.json),
[first diagnostic](production-verification/20261120-mobile-layout/production-first-results.json),
[production landscape plan](production-verification/20261120-mobile-layout/production-landscape-plan.png),
[production Search](production-verification/20261120-mobile-layout/production-landscape-search.png),
[native fullscreen entry](production-verification/20261120-mobile-layout/production-fullscreen-entry.png),
[fixture header coverage](production-verification/20261120-mobile-layout/fixture-fullscreen-header.png).

Reproduce with a fresh output directory:

```sh
LAYOUT_EXPECTED_COMMIT=bbc09d5 \
LAYOUT_OUTPUT_DIR=/tmp/connectlabs-mobile-layout-review \
node scripts/verify-mobile-layout.mjs
```

## Native guided-tour playback

**Native-tour release `df27fa1` was deployed to [connectlabs.navme.space/experience](https://connectlabs.navme.space/experience).**
Render deployment `dep-dbvuv215efls738bor6g` reached `live` on 20 November 2026.

The current change follows the user's request to remove the per-stop 360° turn
and use Matterport transitions like a video. Guided tours now show native
`Sweep.moveTo` FLY movement along the provider's enabled neighboring scan points,
facing the next point on each leg and the saved room/equipment heading at arrival.
The application no longer covers guided travel with a frozen photograph or
commands a repeating camera rotation. Standard stops return to an 18-second
minimum, with additional viewing time for longer descriptions.

Unknown or disconnected routes use one native fade instead of inventing a path
through the building. Reduced motion uses a direct instant transition. Pause,
Stop, close and hidden tabs prevent subsequent route legs; a native movement
already issued must settle. Resume completes an interrupted destination before
starting its viewing timer. Both the default and legacy guided interfaces use
this behavior. Search Spaces and accessibility navigation keep their previous
covered arrival behavior.

Matterport still renders the original source model. Its native camera travel
can show defects already present in the reconstructed geometry; this change
does not stitch that hosted mesh or guarantee hole-free native movement.

The [preceding visual-quality review](VISUAL_QUALITY_REVIEW.md) records the
earlier 360° release and its provider limitations. Its slow-turn behavior is
superseded by this native-playback change.

### Native-playback verification

The isolated release checkout passed all **395 unit tests**, TypeScript and the
production build. All **58 distinct tour browser cases** passed: 40 default-tour
cases across the full run and a targeted retry, and 18 legacy-tour cases.
The initial failed default-tour case exposed a fixture that omitted the native
requested heading and discarded the sweep graph. The fixture and delayed-pose
release were corrected; actual arrival assertions remain enforced.

Coverage includes visible native travel on desktop/mobile viewports, no
automatic rotation, no application photograph cover during tour movement,
destination-based viewing time, equipment anchors, reduced motion, retained
iframe, publication boundaries, and Pause/Stop/hidden-tab cancellation followed
by a valid resume. These fixtures establish application behavior, not the
quality of every original Matterport scan or a physical-phone certification.

Render confirmed the new release `live`; **82/82 served files** on the custom
domain match the clean build, including code, styles, responsive images,
floorplan and retained media assets. The real desktop provider check observed
camera travel across three sweep IDs, actual arrival, no photograph cover, and
zero heading change during ten seconds at the reached stop. The iframe stayed
mounted; no runtime errors or backend mutation attempts were recorded.

The mobile provider requested human verification. The check stopped without
interacting with that challenge. The overall real-provider report remains
`failed` because the required mobile check could not complete; desktop success
does not convert that result into a full pass. No further provider retries
were made. Physical-phone validation and original scan quality remain
unqualified.

Evidence: [application checks](production-verification/20261120-native-tours/application-checks.json),
[clean release](production-verification/20261120-native-tours/clean-release.json),
[live deployment](production-verification/20261120-native-tours/deploy.json),
[served-file identity](production-verification/20261120-native-tours/custom-domain-assets.json),
[real-provider results](production-verification/20261120-native-tours/production-results.json),
[desktop tour](production-verification/20261120-native-tours/1920-1x-tour-after-ten-seconds.png),
[mobile provider challenge](production-verification/20261120-native-tours/390-failure.png).

## Historical direct-panorama release

**Preceding frontend release `9d86159` was deployed to [connectlabs.navme.space/experience](https://connectlabs.navme.space/experience).**
Render deploy `dep-dbvtjl15efls738acpb0` reached `live`. All 40 served JavaScript,
CSS and entry files matched the clean release build byte for byte. The original
Matterport mesh has not been stitched or repaired. Final provider verification
is qualified by the access/loading failures recorded below.

The current anonymous publication uses model `msie3zFeryv` and scan
`84051b73-3995-469c-bdb7-d35f1cf4917a`. During this review it returned 74 spaces,
54 markers, 52 saved viewpoints and 22 equipment records. These are visible
public records, not total database counts. This release does not change them.

## Resulting behavior

- Guided tours fade directly to the destination panorama with its saved heading.
  They no longer fly through reconstructed mesh or step through intermediate
  captures. Equipment uses a verified enabled capture and its saved anchor.
- Initial Inside entry remains covered until an enabled panorama and the observed
  camera agree. A completed cinematic timer or PLAYING phase alone cannot remove
  that cover. Model-error recovery repeats the readiness check.
- Room navigation and equipment/accessibility navigation confirm actual arrival.
  Closing a tour, changing the viewer state or revoking published data invalidates
  pending navigation. Reduced motion uses instant movement.
- The reception image, 15-second arrival, fixed branding, details-first selection
  and existing retained iframe remain in use.

## Validation

All **372 unit tests** and the production build passed in a clean checkout of
the release commit. Browser regressions passed for the cinematic, loading/error
surfaces, accessibility, room details/navigation, equipment, sharing, tours,
mobile controls and branding. Existing stale layout/default-mode expectations
were aligned with the current interface; failed cases were rerun successfully.

The release check now exits
nonzero for a failed required check and preserves its evidence. It verifies
reception loading, real SDK PLAYING/Inside readiness, details-first room selection,
Take Me There, equipment navigation, retained iframe, viewport bounds, repeat
visits, Replay/Skip/Escape, automatic reduced motion and explicit Replay.

The real provider checks use the actual public response, stock headed Chrome and
fresh desktop/mobile browser contexts. They do not substitute an SDK, change
publication metadata, create backend records or submit enquiries. Viewport checks
are not tests on a physical phone. Live navigation samples one saved room and one
positioned equipment item per viewport; this is not a physical inspection of
every published room or item.

| Check                                              | Result                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Clean release, actual provider, desktop and mobile | Passed all required checks, including L-19 and Bambu 3D Printer navigation                  |
| Render deploy and production file identity         | Live; 40/40 files matched                                                                   |
| First production mobile run                        | Passed all required checks                                                                  |
| First production desktop run                       | Arrival/SDK/details passed; Matterport room loading exceeded the 20-second navigation check |
| Production recheck                                 | Failed SDK connection checks at both sizes                                                  |
| Subsequent direct provider request                 | HTTP 403, `cf-mitigated: challenge`; no challenge solved or bypassed                        |

The failed production runs remain failed. A later direct request confirmed a
provider access restriction, but does not prove the cause of every preceding
timeout. Automated retries stopped. These observations prevent an unqualified
claim of universally successful live navigation, regardless of the passing
local/provider and first production mobile checks. No runtime page errors or
backend mutation attempts were recorded in these runs.

Evidence: [live deploy](production-verification/20261120-panorama/deploy.json),
[served file comparison](production-verification/20261120-panorama/assets.json),
[clean local/provider result](production-verification/20261120-panorama/local-results.json),
[first production result](production-verification/20261120-panorama/first-production-results.json),
[production recheck](production-verification/20261120-panorama/production-recheck-results.json),
[direct provider response](production-verification/20261120-panorama/provider-access.json).

Production screenshots: [desktop reception](production-verification/20261120-panorama/1920-complete.png),
[mobile reception](production-verification/20261120-panorama/390-complete.png),
[mobile L-19](production-verification/20261120-panorama/390-room-navigation.png),
[mobile equipment](production-verification/20261120-panorama/390-equipment-navigation.png),
[first desktop timeout](production-verification/20261120-panorama/first-desktop-timeout.png).
The successful [desktop room capture](production-verification/20261120-panorama/local-1920-room-navigation.png)
is from the clean local application using the real provider, not production.

Reproduce, with the app running locally, using a new output directory:

```sh
npm test
npm run build
EXPECTED_PUBLISHED_MODEL=msie3zFeryv \
  CINEMATIC_OUTPUT_DIR=/tmp/connectlabs-transition-check \
  node scripts/verify-cinematic-release.mjs
```

Set `CINEMATIC_BASE_URL=https://connectlabs.navme.space` to test production.
Each run records its source commit, base URL, timestamp, browser and explicit
verdict. Local source metadata alone does not prove the deployed commit; compare
the served bundles and Render deploy separately.

## Source scan limits

This release improves presentation and navigation; it does not stitch or fill
Matterport's stored mesh. The [Matterport API documentation](https://developers.matterport.com/api/)
states that mesh manipulation is unavailable. The supported
[Sweep transitions](https://developers.matterport.com/reference/sweep/) let the
app fade between captured panoramas instead of exposing intermediate geometry.

Native free exploration and explicitly selected Dollhouse/Floorplan views can
still expose defects in the original capture. Source repair requires the model
owner's capture/processing workflow, additional overlapping scans where needed,
and verification of saved navigation if a replacement model is published. This
release does not certify the original scan as hole-free or invent missing
geometry.
