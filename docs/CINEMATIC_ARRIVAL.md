# ConnectLabs cinematic arrival

Frontend implementation on `/experience`. No database, RLS, Auth, Edge Function, enquiry, equipment, occupancy, marker, or saved viewpoint changes. Not deployed.

**Current release scope: the existing published experience, `dAEG5d4UhFo`.**
The owner has superseded the original model-switch proposal. Eligibility now
uses the approved building and its published floor association. See the
[current verification and screenshots](CINEMATIC_PUBLISHED_REVIEW.md).
No deployment or publication change has been performed.

## Duration and entry

The animation has **15 seconds of active playback**, below the requested 30-second limit:

| Active time       | Scene                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------- |
| 0–3 seconds       | Three.js Earth with NASA texture, atmosphere, stars                                   |
| 3–6 seconds       | Geographic approach toward Charlotte                                                  |
| 6–9 seconds       | Map approach to the Pearl building                                                    |
| 9–10.5 seconds    | Closer orbit and Level 7 identification                                               |
| 10.5–13.2 seconds | Map tilts overhead; existing published Level 7 floorplan settles into a flat top view |
| 13.2–15 seconds   | Floorplan and map crossfade into the mounted Matterport viewer when its SDK is ready  |
| 15 seconds        | Arrival actions; no more timed animation                                              |

Pause and hidden-tab suspension intentionally stop the playback clock. Network/SDK loading is separate and cannot be guaranteed to complete within 30 seconds. The timeline never extends itself to wait for assets. It shows “Preparing your 3D experience…” or a connection explanation, with direct entry to the existing viewer and its retry controls. The timer is never used as evidence of SDK readiness.

Skip is available immediately; Escape also skips. Completion or skipping saves a local preference (`connectlabs-arrival-v1`). Subsequent visits open the published floor directly. Replay is available in the existing header without resetting room selection or replacing the iframe. Reduced motion and save-data/2G connections bypass animated renderers and show the property arrival actions directly. No audio is played.

Shared room links use the same cancellable destination-arrival controller as
Take Me There. Once the saved room viewpoint is reached, it performs the slow
360° turn when motion is enabled; reduced-motion users are offered explicit
playback instead.

The intro is scoped by `cinematic/entry.ts` to the approved 905 Pearl Park building (`4db5f210-a003-4408-abfd-dfbf3beb94ad`) and published Level 7. Its scan is resolved from the existing anonymous public response using the same scan selection order as the normal viewer. There is no model-ID eligibility check and no copied navigation data. Owner preview and unrelated buildings retain their existing entry flow. Back to Building retains the existing building explorer.

## Geography and assets

Final map center: **latitude 35.21447125, longitude −80.84228721**.

Address search was performed through Nominatim for `905 Pearl Park Way, Charlotte, NC`. It returned only the road at 35.2109592, −80.8379048, so that result was rejected. The final point is the mean of the distinct vertices of [OpenStreetMap building way 1558943000](https://www.openstreetmap.org/way/1558943000), tagged `addr:housenumber=905`, `addr:street=Pearl Parkway`, `name=The Pearl`, `building=commercial`. [The source geometry](https://www.openstreetmap.org/api/0.6/way/1558943000/full.json) was checked on 12 November 2026.

This was cross-checked against the [City of Charlotte property report for 905 Pearl Park Way](https://properties.zoomprospector.com/northcarolina/property/905-Pearl-Park-Way-Charlotte-North-Carolina/874296A2-81E3-4BFA-B4AB-9BF316C2C879), which lists the property at 35.2146, −80.8424. The marker represents the building, not a surveyed doorway or accessible entrance. No existing stored address/coordinates were rewritten.

The Earth is a real textured Three.js sphere, not a flat image. Geographic coordinates are converted to its spherical UV convention. The camera orbits from the Atlantic toward North America, then approaches Charlotte. A short opacity crossfade bridges the globe and planar map; there is no claim that the two rendering engines share geometry.

The locally bundled NASA Earth texture is public domain; see [asset attribution](../public/cinematic/ATTRIBUTION.md). The introduction no longer uses `building_exterior.glb`; it keeps the real Pearl map view through the approach and floor identification. The separate Back to Building explorer still retains the existing model. Map geometry is not a verified architectural model of the façade or seventh floor.

Map style: https://tiles.openfreemap.org/styles/liberty. Available OSM building heights are used; unknown heights are not fabricated. OpenFreeMap and OpenStreetMap attribution stays visible. Map animation uses `jumpTo` with a closer 100-degree building orbit and smooth interpolation of zoom, pitch and bearing from the shared playback clock, so pausing cannot leave a separate `flyTo` animation running.

## SDK and implementation

The published floor mounts once behind the introduction. Its existing `MatterportViewer` and `connectMatterport` lifecycle are reused. That connection already waits for `App.Phase.PLAYING`; the new callback only reports the existing SDK phase. A narrow `initialOverview` prop requests the installed SDK's supported `Mode.moveTo(Mode.Mode.DOLLHOUSE)` for this intro. Other viewers retain the original Floorplan default. Replay, skip, tabs, and opening overlays do not reconnect or remount the viewer.

The underlying explorer is inert while covered; the header remains accessible.
The floorplan uses the existing published blueprint's asset URL and dimensions,
with the same Pearl crop bounds as the regular 2D viewer. It is a presentation
layer, not a georeferenced overlay or a change to stored polygons. The original
image is preloaded, with a visible fallback if unavailable; it never delays the
15-second clock. The floorplan appearance and map camera use the shared playback
clock, so Pause freezes their movement. Unrelated map symbols and road labels
are hidden only on this cinematic map. The floor indicator, stage labels,
progress, and playback controls share a compact bottom panel on desktop/mobile.
The intro offers native keyboard buttons, visible focus, polite scene/status announcements, a labelled progress element, reduced-motion support, and high-contrast styling. New copy is included in all seven locale catalogs. Existing room/equipment actions and Ask Craig remain in their original components.

Three.js and MapLibre are lazy chunks. Pixel ratio is capped at 1.5; MapLibre uses one worker. The worker is imported as a Vite URL asset so both development and fingerprinted production builds resolve it correctly. Renderers, textures, geometries, materials, animation frames, workers/maps, and observers are cleaned up. Visual chunk/render failures are caught by an error boundary; texture/map/WebGL errors expose a retry and direct entry. There is no extra SDK instance or animation framework.

## Files

Created:

- `src/components/cinematic/CinematicArrival.tsx`
- `src/components/cinematic/EarthGlobe.tsx`
- `src/components/cinematic/CharlotteFlyover.tsx`
- `src/components/cinematic/sequence.ts`
- `src/components/cinematic/sequence.test.ts`
- `src/components/cinematic/cinematic-arrival.css`
- `public/cinematic/earth.jpg`
- `public/cinematic/ATTRIBUTION.md`
- `tests/cinematic-arrival.spec.ts`
- `docs/cinematic-screenshots/` and this document

Updated:

- `src/components/PublicExperience.tsx`: entry selection, persistent viewer preload, intro/replay and available-space handoff.
- `src/components/MatterportViewer.tsx`: optional readiness reporting and initial overview selection, leaving connection lifecycle intact.
- `src/components/Building3DViewer.tsx`: optional ready-state callback for the reveal.
- `src/i18n/locales/{en,es,fr,ar,zh-CN,ja,pt}.json`: new intro copy.
- `package.json`, `package-lock.json`: **MapLibre GL JS 6.17.0**. Existing Three.js is reused. Install audit reported zero vulnerabilities after selecting the patched version.
- `tests/experience.spec.ts`: updated two stale Accessibility dialog-name expectations to the already-implemented Accessibility Center.

## Verification

The checks below describe the original implementation. The latest building-based
eligibility tests and successful live verification of the existing published
model are recorded in [CINEMATIC_PUBLISHED_REVIEW.md](CINEMATIC_PUBLISHED_REVIEW.md).

- Full unit suite: **157 tests passed** across 27 files.
- TypeScript and production build passed. Large lazy Three.js/MapLibre and existing locale chunks produce size advisories; they do not block the build.
- Cinematic browser suite: **8 checks passed**, including the four requested sizes (390 × 844, 375 × 812, 768 × 1024, 1440 × 900), pause/resume, skip/Escape, replay, remembered entry, no overflow, one retained iframe/SDK connection, real Dollhouse API request through the SDK fixture, timer completion, delayed readiness, reduced motion, texture failure, and Available-space handoff.
- Two opt-in checks use real OpenFreeMap tiles, the real WebGL renderers, and the actual repository GLB at desktop/mobile sizes. Supabase data and Matterport remain isolated fixtures in those checks. No runtime page errors occurred.
- Existing regression checks: **11 passed** for public viewport/accessibility overlays, public equipment associations/filter, Ask Craig desktop/mobile light/dark and retry, and Admin viewport/editing.
- Real Matterport check: **blocked by the provider's human-verification page**. The live iframe displayed “Performing security verification / Verify you are human”; the SDK subsequently reported unavailable. No challenge bypass was attempted. The existing error/retry UI remained usable. See [live provider screenshot](cinematic-screenshots/live-matterport-check.png). Successful live SDK/Dollhouse entry is not claimed.
- ESLint is not configured in this repository. Targeted Prettier and whitespace checks are used alongside TypeScript.

Commands:

```sh
npm test
npm run build
npm run test:e2e -- tests/cinematic-arrival.spec.ts
CINEMATIC_LIVE_MAP=1 npm run test:e2e -- tests/cinematic-arrival.spec.ts
CINEMATIC_LIVE_SDK=1 npm run test:e2e -- tests/cinematic-arrival.spec.ts -g 'live Matterport readiness'
```

The local Chrome software Vulkan backend could not create WebGL contexts. The cinematic tests use the working Metal backend on this macOS host; WebGL failure fallback was also exercised. A fixture-connected SDK does not establish successful live Matterport access, model sharing or allowed-origin configuration. Production deployment and live provider readiness remain separate checks.

Screenshots: [mobile globe](cinematic-screenshots/globe-390.png), [desktop globe](cinematic-screenshots/globe-1440.png), [mobile live map](cinematic-screenshots/live-map-390.png), [desktop live map](cinematic-screenshots/live-map-1440.png), [mobile exterior](cinematic-screenshots/building-390.png), [desktop exterior](cinematic-screenshots/building-1440.png).
