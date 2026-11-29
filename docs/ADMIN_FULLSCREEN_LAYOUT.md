# Admin Editor full-viewport correction

Verified `/editor` locally on 11 November 2026.

## Root cause and implementation

`App.tsx` routes the authenticated `/editor` page to `UnifiedWorkspace.tsx`.
It does not render `PublicExperience.tsx`, so the earlier public-only selectors
could not fix the Admin shell.

The Admin `.connect-workspace` was a flex column. Its `.connect-header` occupied
76 pixels of document flow, and `.workspace-stage` received only the remaining
height. Browser measurements confirmed the iframe began at Y = 76 at every
requested viewport size.

Changes:

- `src/components/UnifiedWorkspace.tsx`: adds the `admin-experience` shell and
  attaches layout measurement to the complete root, including its header.
- `src/components/AdminExperience.css`: fixes the root to `100vw × 100dvh`, pins
  the stage/viewer/iframe to all four edges, and floats the existing rounded header
  and controls above them. Blueprint content retains space below the header for
  its toolbar. Loading and error views are preserved.
- `src/lib/use-viewer-layout.ts`: reuses the existing ResizeObserver-based header
  measurement for Admin through `--admin-header-bottom`. Controls and Edit Spaces
  sit 12 pixels beneath the actual header; desktop search panels also account for
  the header. Safe-area insets and existing mobile sheets remain supported.

The existing Matterport component, its `scan.id` key, model ID, SDK configuration
and connection lifecycle were not changed. No second viewer was added. There
were no Supabase schema or data changes and no deployment.

## Browser measurements and screenshots

The actual React `/editor` route was inspected in Chrome. Owner/API/SDK fixtures
were isolated from hosted data. The visible grid in the layout screenshots is
explicitly a test iframe, not a replacement for the application's Matterport
scene.

| Viewport    | Before iframe Y / height | After iframe Y / height | Before                                                    | After                                                   |
| ----------- | ------------------------ | ----------------------- | --------------------------------------------------------- | ------------------------------------------------------- |
| 1920 × 1080 | 76 / 1004                | 0 / 1080                | [Before](admin-viewport-screenshots/before-1920x1080.png) | [After](admin-viewport-screenshots/after-1920x1080.png) |
| 1440 × 900  | 76 / 824                 | 0 / 900                 | [Before](admin-viewport-screenshots/before-1440x900.png)  | [After](admin-viewport-screenshots/after-1440x900.png)  |
| 390 × 844   | 76 / 768                 | 0 / 844                 | [Before](admin-viewport-screenshots/before-390x844.png)   | [After](admin-viewport-screenshots/after-390x844.png)   |

Iframe X is zero and width equals viewport width in every case. All three after
screenshots were visually inspected. The header overlays the grid, controls and
Edit Spaces remain below it, and no outer dark strip or document overflow remains.
The supplied attachment contained screenshot descriptions but no reference image
files; comparison used those stated layout requirements.

## SDK connection status

The isolated browser tests report **SDK connected** and verify mode changes and
editing through the SDK fixture. This is not a claim of a live Matterport SDK
connection.

A separate `/editor` check used the real Matterport iframe and SDK, with only
Auth/application data mocked. Its iframe also measured `(0, 0, 1440, 900)`.
Matterport displayed its **Performing security verification** page, and SDK status
remained **Connecting SDK…**. No attempt was made to bypass that provider check.
[Live-check screenshot](admin-viewport-screenshots/real-1440x900.png).
Real tour rendering and live SDK interactivity therefore remain externally
unverified in this automated environment. The layout fix does not conceal or
change Matterport's own loading/security behavior.

## Verification

- Three dedicated Admin viewport tests pass at the requested sizes. They check
  computed geometry, header/control layering, mode interaction, space editing,
  marker-editing controls, account drawers, blueprint switching, no document
  overflow, one SDK connection and the retained iframe URL/DOM identity.
- Nine viewport/navigation unit tests pass.
- TypeScript, production build, targeted Prettier and whitespace checks pass.
- ESLint is not installed or configured in this repository; no ESLint result is
  claimed.
- Broader Admin viewport regressions cover camera fitting, saved room navigation,
  editing locks, fullscreen and blueprint interactions. An older test still
  expects automatic native Floorplan fitting; the existing implementation enables
  automatic fitting only for Dollhouse. That behavior predates this correction
  and was preserved, as requested.
- After updating the older test's Admin button label from `FloorPlan` to the
  existing `2D` label, custom blueprint gesture tests pass at 900 and 1440 pixels.
  The 390-pixel version stops when it tries to click Fit Plan through the open
  mobile search sheet, which intercepts that pointer action. This broader check
  remains failing; the three dedicated viewport/editing tests above pass.

The layout tests operate against fixtures and attempt zero application-data
writes. Authentication, permissions, equipment, occupancy, publication, markers
and Ask Craig persistence were not modified.
