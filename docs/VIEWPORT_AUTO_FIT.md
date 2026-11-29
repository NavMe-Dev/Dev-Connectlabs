# Search Spaces viewport fitting

Admin and Public Experience share measured client-coordinate occlusions for the
Search Spaces panel, headers, viewing tools, occupancy footer and platform credit.
Each canvas measures its own container and chooses the largest unobstructed
rectangle. The iframe retains its dimensions and stays mounted.

Desktop Search opens on the left. Mobile uses a compact bottom sheet above the
measured viewing docks. Fullscreen measurements use the fullscreen container;
the Admin fullscreen target includes Search Spaces.

## Custom 2D FloorPlan

The SVG viewBox fits the complete existing plan crop into that rectangle while
preserving aspect ratio. Image and polygon coordinates are unchanged, and hit
testing continues through the SVG screen matrix. Fit Plan uses the same measured
fit. Pan, wheel and pinch gestures cancel animations and defer pending layout
fits until the interaction ends. Search-card selection stays in 2D and reveals
the selected polygon; explicit or double-click navigation still opens its saved
3D viewpoint.

## 3D overview modes

The viewer observes the actual SDK mode and selected floor. Room bounds on that
floor provide the model extent; all floors are included only when the native
viewer is already showing all floors. The camera projection and existing
orientation determine the fit:

- Dollhouse uses `Camera.lookAt` with a translated target and camera offset,
  retaining pitch/yaw and using a short transition.
- Native Floorplan uses `Mode.moveTo` for the current Floorplan mode with
  position, rotation and zoom. `Camera.zoomTo` is not used because that API is
  restricted to Inside mode.
- Inside/Walkthrough never receives an auto-fit camera command.

After saved room navigation, a marker covered by the open Search panel closes
that panel so the doorway remains visible. The saved camera is not adjusted;
the room selection, category and occupancy filters remain intact. A panel
closed or reopened during navigation is left as the user chose it.

Layout changes debounce before fitting, and camera motion delays a pending fit.
Search text, occupancy/category changes and duplicate SDK mode notifications do
not trigger fits. An in-flight Floorplan fit cannot trigger itself again through
its own temporary mode transition.

## SDK limits

The embedded SDK exposes camera operations rather than a custom rendering
viewport or clipping rectangle. 3D placement is therefore the closest supported
camera fit, subject to each tour's native camera limits. If room bounds are not
available, enabled scan positions with a small margin provide an approximation;
they cannot establish an exact mesh boundary. If same-mode Floorplan zoom is
rejected, the supported `lookAt` reframe recenters while retaining native zoom.
Failures stay in developer logs and leave native navigation available.

Native controls are inside a cross-origin iframe, so their DOM bounds cannot be
measured. Reserved bottom-corner safety areas supplement the exact measurements
of the application's controls. No native controls, model IDs, URLs or Supabase
records are changed by this feature.

API references:
[Camera](https://matterport.github.io/developer-docs/reference/camera/),
[Mode](https://matterport.github.io/developer-docs/reference/mode/),
[Room](https://matterport.github.io/developer-docs/reference/room/).

## Verification

- 101 unit tests pass, including viewport and camera-fit geometry checks.
- 19 new browser cases pass for Admin/Public overview fitting, Walkthrough
  preservation, stable iframe/SDK identity, filters, fullscreen, gestures,
  selected-marker visibility and deferred fitting during editing. Affected
  existing browser regressions also pass; four existing feature-gated cases
  remain skipped.
- TypeScript, formatting and production build pass. This repository does not
  have ESLint installed or configured.
- The real anonymous public 2D plan was checked at 1440 × 900 and 390 × 844:
  its complete crop fits with Search open and closed, and the iframe stays
  mounted. The real Matterport automated check encountered Cloudflare human
  verification before SDK connection. Live 3D fitting still needs verification
  in a browser that can load the tour; the 3D regression cases use an isolated
  SDK fixture.
