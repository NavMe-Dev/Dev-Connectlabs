# ConnectLabs Accessibility Center

Available in both Public Experience and Admin Editor through the shared
**Accessibility** drawer. Accessibility and language choices apply only to the
current tab session; they do not change authentication or server records.

## Features

| Area            | Implemented behavior                                                                                                                                                                                                                                                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visual          | High contrast, 100/125/150/200% text, optional underlined links and occupancy text labels, permanent visible keyboard focus and text/error borders. Occupancy color values and logic stay intact.                                                                                                                                                                      |
| Motion          | Automatic playback respects system and session reduced motion, including after Reset. Explicit Replay Intro opts into one introduction and room panorama without changing saved preferences; completion, Skip or Reduce motion ends that override. Other navigation and automatic tours keep their reduced-motion behavior.                                            |
| Language        | Existing selector and seven languages reused: English, Spanish, French, Arabic, Chinese, Japanese and Portuguese. All 60 new Center messages are translated. Eleven older missing catalog entries were also completed, restoring catalog parity.                                                                                                                       |
| Descriptions    | Uses explicit `description_translations` metadata when supplied. Otherwise displays the original permitted description with an explicit translation-unavailable note. No content, identifiers, room numbers or company names are rewritten. Current published APIs do not supply translated description metadata, so original descriptions remain the normal fallback. |
| Narration       | Explicit Play, Pause, Resume and Stop; rate selection; device voice/language selection; dynamic voice loading; visible text alternatives; browser failure/unsupported fallback. No narration starts automatically.                                                                                                                                                     |
| Destinations    | Existing saved viewpoints with matching building, scan/model and valid coordinates; existing room-navigation function and camera rotation reused. Selection is retained and announced with a polite live region.                                                                                                                                                       |
| Custom tour     | Visitors explicitly add stops, reorder with keyboard-accessible Move Up/Down, and use Start Tour, Pause, Resume, Previous stop, Next stop and Stop. Shows room number/name and progress. Eight-second dwell after arrival; no looping or arbitrary route generation.                                                                                                   |
| Equipment stops | Approved, published equipment linked to eligible rooms, with saved finite XYZ and a native Matterport tag, is offered when the SDK supports native tag navigation. Native navigation and the existing equipment details card are reused. Unsupported/custom-tag equipment remains in existing cards and narration choices.                                             |
| Persistence     | All accessibility preferences and language use tab-scoped session storage. Reloading the same tab retains choices; a new independent tab starts with defaults. Older device-local preferences are discarded. Blocked storage falls back to memory. Reset restores defaults and English.                                                                                |

The drawer is a Radix modal with a named dialog, focus trap, Escape/Close and
explicit focus restoration. Desktop uses a right drawer; mobile uses a full-height
scrollable sheet with safe-area padding and 44px controls. At enlarged text sizes,
mobile Search also becomes a full-height scrolling sheet so filters and equipment
cannot be covered by the viewer dock. The 200% check found this overlap and the
implementation corrects it.

Closing the Center stops narration and future tour steps. Hiding the browser tab
pauses advancement. A camera transition already started may finish after Pause,
Stop or Close; no further stops are scheduled. Failed navigation pauses the tour
and announces the failure. Room selection and camera context remain available
after stopping.

## Publication and route boundaries

Public destinations use the existing published projection. Admin destinations
also require published building/floor/room flags; private Admin rooms do not
become visitor tour stops. Owner preview does not expose unpublished rows as
published tour stops. Missing/stale sweeps are rejected by existing navigation,
and native equipment navigation errors are handled without fabricated camera
coordinates.

There is no verified physical-accessibility dataset in the inspected application
schema or navigation configuration. Both modes display exactly:

> Accessible route information is not yet available.

No wheelchair route, physical walking path, accessible entrance, elevator transfer,
doorway clearance or obstacle information was inferred. Those features require
verified building data before implementation.

No default tour was created. A future Admin-managed default needs an approved
stop order and persistence design; no dummy Admin control or unapproved database
capability was added. Visitor-selected virtual stops do not imply a physical route.

## Matterport and browser boundaries

All preference CSS applies only to this React document. It does not recolor,
resize native labels, translate, restyle or certify the cross-origin Matterport
iframe. The iframe keeps the same DOM node, URL and SDK connection. Model IDs,
SDK keys, connection lifecycle, markers, coordinates and publication are unchanged.

The integration uses the SDK's documented
[Sweep.moveTo transitions](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/sweep.html)
and existing native tag navigation. It does not synthesize room camera positions
from polygons or equipment coordinates.

Narration uses the browser's
[SpeechSynthesis API](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis).
Voice availability, pronunciation, speech service permissions and pause/resume
behavior vary by device. Missing/mismatched voices are explained. A text
alternative is always present; there is no claim that the native Matterport
audio/UI is controlled. A device may use its own speech service after Play.

The attachment supplied written requirements, but no separate MPskin feature-table
file. This implementation follows those written requirements and the visitor-defined
tour clarification.

## Implementation files

- `src/components/AccessibilityCenter.tsx` and `.css`: shared drawer and visual
  preferences, responsive reflow, destinations and tour/narration controls.
- `src/lib/accessibility.tsx`: validated local preferences, media-query tracking,
  reset and cross-tab preference updates. Mounted once in `src/main.tsx`.
- `src/lib/use-description-speech.ts`: speech lifecycle, controls and fallbacks.
- `src/lib/use-guided-tour.ts`: ordered tour state, dwell timers, cancellation and
  tab visibility behavior.
- `src/lib/accessibility-content.ts`: explicit translated-description fallback.
- `src/components/MatterportViewer.tsx`: shared popup replacement, existing room
  navigation, supported equipment stops and editing guards.
- `src/lib/room-navigation.ts`: optional reduced-motion transition, leaving normal
  navigation and viewpoint capture unchanged.
- `src/components/CompactSpaceRow.tsx`, `RoomNavigator.tsx` and
  `PublicExperience.tsx`: optional occupancy text and published-source integration.
- `src/components/Dialog.tsx`: restores focus to the connected opener on close.
- `scripts/lib/accessibility-css.ts` and `vite.config.ts`: transform application
  pixel font sizes/line heights into scale-aware calculations, including lazy
  component CSS. Layout dimensions and iframe rendering are not zoomed.
- All seven `src/i18n/locales/*.json`: translated Center labels/messages and catalog
  completion; no remote translation service.
- `tests/accessibility-center.spec.ts`, existing Experience checks, SDK fixture,
  `src/lib/accessibility.test.ts` and room-navigation tests: verification.

## Verification and audit

- **16 browser checks passed** across the seven new accessibility checks, existing
  Public 3D/2D flow, Ask Craig reference form behavior and Admin immersive editing.
  Sizes include 1920×1080, 1440×900 and 390×844. Final visual checks also cover
  desktop Light and mobile Dark themes.
- Checks include 200% text and no horizontal overflow, high contrast, Tab focus
  containment, Escape and opener focus restoration, persisted settings, language
  changes, no autoplay speech, room/equipment narration controls, explicit tour
  ordering/reordering, timed advancement, pause/resume, manual steps, equipment
  navigation, system reduced motion, unsupported speech, Ask Craig and expanded
  equipment. Tests verify one retained iframe/SDK connection and zero data writes.
- **15 unit/locale checks passed**: preference validation, description fallbacks,
  typography transformation, existing room-navigation behavior including INSTANT,
  room filters, seven-language key parity and unchanged occupancy palette.
- TypeScript and production build pass; existing bundle-size warnings remain.
  Targeted Prettier and whitespace checks pass. ESLint is not configured.
- Axe audits of the application-controlled drawer in all four visual variants
  report **zero violations**. Machine-readable reports are saved with screenshots.
  This is a bounded automated audit, not a full-site or native-viewer audit.
- Real VoiceOver testing was attempted through the installed macOS screen reader.
  Its AppleEvent control request timed out (`-1712`), and no VoiceOver process was
  available for a successful reading session. **Real screen-reader testing remains
  unverified**. Browser semantic snapshots and keyboard tests are separate evidence.
- Narration/SDK tests use controlled fixtures. They do not prove audible output
  on every device or live Matterport tour connectivity. Earlier live-provider
  checks encountered Matterport security verification; no bypass was attempted.

Target: WCAG 2.2 AA for application-controlled interfaces. This work is **not a
WCAG certification**. Manual VoiceOver/NVDA/TalkBack, actual device voice output,
live tour transitions and an end-to-end accessibility review remain necessary
before making a conformance claim.

## Screenshots

All screenshots show isolated fixture content; the dark viewer background is not
evidence of a live scan connection. The screenshots were visually reviewed.

| View                  | Normal settings                                                | 200% and high contrast                                              |
| --------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------- |
| Public desktop, Light | [1920×1080](accessibility-screenshots/public-1920-default.png) | [1920×1080](accessibility-screenshots/public-1920-200-contrast.png) |
| Admin desktop, Light  | [1920×1080](accessibility-screenshots/admin-1920-default.png)  | [1920×1080](accessibility-screenshots/admin-1920-200-contrast.png)  |
| Public mobile, Dark   | [390×844](accessibility-screenshots/public-390-default.png)    | [390×844](accessibility-screenshots/public-390-200-contrast.png)    |
| Admin mobile, Dark    | [390×844](accessibility-screenshots/admin-390-default.png)     | [390×844](accessibility-screenshots/admin-390-200-contrast.png)     |

[Visitor tour ordering](accessibility-screenshots/public-1920-tour-order.png) ·
[Expanded mobile equipment at 200%](accessibility-screenshots/public-390-200-search.png).

Audit JSON: [Public desktop](accessibility-screenshots/audit-public-1920.json),
[Public mobile](accessibility-screenshots/audit-public-390.json),
[Admin desktop](accessibility-screenshots/audit-admin-1920.json),
[Admin mobile](accessibility-screenshots/audit-admin-390.json).
