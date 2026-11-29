# Camera sequence QA report

Date: 27 November 2026. Scope: local ConnectLabs guided-tour implementation at `http://127.0.0.1:5173/admin/guided-tours`.

## Implementation

The optional **Camera Sequence** tab extends the existing stop editor with Static Focus, Panoramic Rotation, Sequential Walkthrough, Point-to-Point Showcase, Cinematic Combination, and Custom Camera Sequence. Quick setup remains the simple single-view capture flow.

The same Matterport iframe and SDK instance execute real captured-point navigation, relative rotations, holds, orientation/framing changes, and narration waits. A single narration track belongs to the entire storytelling stop. Scan points and camera actions do not increase the tour stop count.

The visual storyboard uses the compiled action list executed by the controller. Static and panoramic modes use the first point while retaining extra points for other modes. Independent point settings, custom action editing/reordering/duplication/removal, review invalidation, and scoped point/action previews are implemented. Limits are configurable up to 32 captured points per stop, with a maximum of 192 actions.

## Data preservation

Browser tests seed the stated configuration of three active reference stops and thirteen deleted stops. They verify unchanged active order, bin contents, captured primary views, scripts, translations, and audio references through advanced edits, captures, export/import, and recovery.

Before advanced editing, `backupGuidedTourDraft` preserves the exact earlier saved JSON under a separate `:pre-camera-sequence-v1-backup` key. **Download original draft backup** exports that copy in the existing import format. Existing single-point drafts need no write-time migration or reset. Invalid optional sequence data leaves the surrounding draft and Deleted bin intact and reports a recoverable error.

Automated browser tests use isolated storage and intercepted application APIs. They do not use the administrator's live Chrome profile. No automatic stop restoration, reordering, or deletion was introduced.

## Automated checks

| Check                     | Result                                                                                                                                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Complete unit suite       | 639 tests passed across 78 files.                                                                                                                                                                                         |
| TypeScript                | `npx tsc -b` passed.                                                                                                                                                                                                      |
| Production build          | `npm run build` passed. Existing large Three.js/map chunks still produce the previous bundle-size advisory.                                                                                                               |
| Formatting                | Changed source, tests, scripts, and documentation passed Prettier.                                                                                                                                                        |
| Browser regressions       | 52 distinct browser cases passed: 28 admin regressions, 18 camera-sequence cases, five public entry cases, and one same-pose framing regression. Go to Point also passed three cold-start trials after the readiness fix. |
| SDK documentation         | Official relative rotation, absolute orientation, framing, sweep transitions, and enabled-neighbor graph APIs reviewed.                                                                                                   |
| Live SDK capability probe | Blocked by Matterport human verification; stopped without interaction or bypass.                                                                                                                                          |

The combined browser run identified one automatic point-preview readiness race. Navigation invalidation was moved into the parent layout effect so its context settles before the child starts inspection. The affected case then passed all three cold-start trials, and the additional scoped-point preview passed separately. No arbitrary startup delay or test retry was added.

Release review also found two playback issues. The native speech driver now reports cumulative active speaking time, with regression coverage for pauses, sentence/camera waits, stale callbacks, replay, and an actual camera runner waiting for a narration timestamp. Captured-point navigation resets framing before reusing an identical saved pose; a browser regression verifies a zoomed point followed by a separate point at the same pose restores the original framing.

## Browser scenarios

The camera-sequence suite and existing admin regressions cover:

- All six movement types and conditional settings; Static Focus has no automatic rotation.
- Single forward 90°, 110°, 270°, and 360° turns, including anticlockwise movement and no repeated turn after completion.
- Three real SDK-fixture sweep captures inside one storytelling stop, including replace, rename, reorder, duplicate configuration, and review invalidation.
- Smooth travel on connected sweeps, native direct/fade transitions, and explicit failure with a Direct/Fade alternative when a smooth route is disconnected.
- One narration across multiple points, camera completion before audio, audio completion before required holds, and actual selected recorded-audio progress for narration cues.
- A first navigation scheduled at a narration timestamp: advancing wall time alone does not move the camera; the selected audio timeline reaching the cue does.
- Custom mixed actions, pause/resume, language changes, manual interaction, cancellation, exit, retry, and skipping a failed navigation without rotating at the wrong point.
- Ephemeral point inspection before confirmation, scoped action preview, malformed/stale scope rejection, and no persistence of preview-only approval flags.
- Quick setup, full-tour preview, draft export/import, exact backup preservation, Deleted bin restore/purge, and storage-failure recovery.
- Mobile 390×844, tablet 768×1024, desktop 1440×900, and kiosk 2160×3840 layouts, including a real mobile setting edit and save without horizontal overflow.

Screenshots from isolated UI checks:

- [Desktop](../../artifacts/camera-sequence/editor-desktop.png)
- [Mobile](../../artifacts/camera-sequence/editor-mobile.png)
- [Tablet](../../artifacts/camera-sequence/editor-tablet.png)
- [Kiosk](../../artifacts/camera-sequence/editor-kiosk.png)

These screenshots verify editor layout, not live Matterport imagery or physical devices.

## Live provider evidence and limits

`node scripts/verify-camera-sequence-sdk.mjs` launches a fresh anonymous normal Chrome context against the local public experience, without an admin session or mocked Matterport APIs. The attempt encountered provider human verification before SDK connection. Its [report](../../artifacts/camera-sequence/live-sdk/report.json) records `mocked: false`, `connected: false`, and no successful live capability checks. No repeated challenge attempts were made.

Actual multi-point movement, full-revolution pacing, native fade behavior, model access, panorama quality, and physical-device behavior therefore remain unverified on the live model. Review those in a connected local browser before relying on the feature for a presentation or release. Mocked tests are not evidence of live origin/key authorization.

The implementation follows [Matterport Camera](https://developers.matterport.com/reference/camera/) and [Matterport Sweep](https://developers.matterport.com/reference/sweep/) documentation. It uses cumulative relative increments rather than absolute shortest-path interpolation for long rotations. Smooth travel requires a real enabled connected sweep route; it never invents XYZ coordinates or a path through walls.

An SDK command already issued cannot be cancelled through these APIs. The controller stops scheduling new work, waits for safe settlement, and keeps completed progress. Rotation increments are bounded; explicit absolute orientation changes may also settle briefly. Recorded-audio cues use actual playback progress, while native device-speech progress is estimated and is unsuitable for precise frame-level synchronization.

## Reproduce the checks

```sh
npm test
npx tsc -b
npm run build
npx playwright test tests/admin-experience-parity.spec.ts tests/camera-sequence.spec.ts tests/camera-sequence-release.spec.ts tests/lazy-map-navigation.spec.ts
node scripts/verify-camera-sequence-sdk.mjs
```

The last command is the separate live-provider check and can remain blocked by provider verification even when isolated tests pass.

## Release state

The user authorized deployment of the editor and public 3D entry changes to the existing ConnectLabs service. The [production release record](../production-verification/20261127-guided-camera-3d-entry/RELEASE.md) confirms deployment and served-asset checks, with the live provider limitation recorded separately. Optional sequence data remains browser-local; no database migration, domain change, or public draft publication was performed. The existing publication gate remains in place. A draft saved on localhost must be exported and imported by the signed-in editor on the live origin to preview that same draft there.
