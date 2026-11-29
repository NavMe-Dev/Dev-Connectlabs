# Draft guided tour QA report

## Revision 12 publication readback — 27 November 2026

The administrator reconfirmed `C-3` and saved revision 12. Direct production SQL readback now shows `location_approved=true`, the correct existing Cafe space and Level 7 floor, and no camera sequence error. Calling the same read-only validation core with only `en-US` female returned `stops=1`, `locations_ready=1`, `sequences_valid=1`, `scripts_ready=1`, `required_assets=1`, and exactly one blocker: upload, verify and approve the English female recording. The repeated four-item message therefore represented an older validation result and/or a two-voice selection. The publication panel now clears prior blockers as soon as a new check starts, displays the selected variants, and offers “Use English female only.” An isolated SQL-backed browser test switches between one and two variants and confirms the required asset count tracks the visible selection. No tour was published.

## Narration edit and location review regression — 27 November 2026

The owner edited the production `C-3` English narration at QA draft revision 11. A read-only comparison with revisions 9–10 showed the public Cafe space and saved Matterport viewpoint were unchanged, but the client had set `cameraSequence.reviewed=false` despite the 360-degree sequence containing no narration timing cues. The materialized draft therefore lost its validated floor/room projection and produced misleading space and camera blockers. `invalidateCameraCueTimings` now preserves sequence review when the edited language has no timing-dependent camera cues; it still invalidates actual language cue reviews. A new unit regression and an isolated SQL-backed browser case confirm an Existing Space keeps its room ID, reviewed location and camera actions after editing narration. The current production revision still requires the owner to reconfirm the already-saved camera sequence once; no production data was changed by this code fix. The 754-test unit suite, browser case and production build passed.

## English-first publication builder check — 27 November 2026

The production QA tour reached revision 10 with one saved Existing Space stop titled `C-3`. A read-only SQL check confirmed `existing_space`, `room_360`, a reviewed location, one saved viewpoint and three camera actions. No approved media or published version exists. Its previous publication screen requested 14 recordings because the UI initially selected all seven languages and both voices. The publishing form now starts with an explicit phased `en-US` female selection; all other combinations remain selectable. The server still validates the selected script, exact approved recording, captions, license, verified Matterport sweep and publication permissions. An isolated SQL-backed browser test confirmed one required asset and no Arabic blocker by default. Seven guided-tour browser tests, 753 unit tests and the build passed.

## Follow-up builder and verification audit — 27 November 2026

The isolated browser suite passed seven SQL-backed cases. Existing Space selection defaulted to the 360 room showcase and persisted the existing space ID, saved viewpoint and compiled camera action. A separate Custom Reception POI captured the current Matterport pose and saved English and Spanish scripts and a pending 110-degree rotation in the Supabase draft; a full reload showed the tour at `0/1 locations ready` and prompted viewpoint review. That same UI then selected Sequential Walkthrough, captured a second scan point, and confirmed both points in the current server draft. Pending authoring data was saved without being treated as publishable. The full 753-test unit suite, all 24 SQL suites and production build passed.

A production read-only audit found the QA tour at revision 6 and archived. The Reception POI is present in historical revisions 2–3; it was moved to the deleted bin in revision 4 and the tour was archived in revision 5. A later owner action advanced the tour to revision 7 and restored it from archive, still with zero active or deleted stops. This release made no draft-row changes. The earlier reported `2 of 2` could not be credited as server-side verification. After media function version 5 and Render commit `4bdc156` went live, the administrator clicked Verify saved model panoramas. The private catalog then contained **219** enabled panoramas for model `msie3zFeryv`, scan `84051b73-3995-469c-bdb7-d35f1cf4917a`, provider `matterport-model-api`, saved at `2026-11-27 10:58:02 UTC` (16:28:02 IST). Supabase `function_edge_logs` showed an HTTP 200 POST to this project's `guided-tour-media` endpoint at 10:58:03 UTC. This confirms the configured Edge Function credentials could query the actual model and save its catalog. It does not approve any tour stop or publish the tour.

## Production and isolated regression update — 27 November 2026

Production Supabase project `mrlljcfrybwwhdcbouqr` contains the administrator-created `ConnectLabs QA Tour 2711-1549`. Its create-request receipt returned the same saved tour ID at revision 1, and the administrator saw it after hard refresh. The original `connectlabs experience` tour was unchanged. Both were initially empty and unpublished. The model catalog, permanent media, and published versions contained zero rows; the earlier generic panorama-verification message was therefore not accepted as evidence of saved model verification. A newer UI shows a panorama count only when the server confirms a saved receipt.

Follow-up production readback found that the QA tour reached revision 3 and saved one custom Point of Interest titled `reception`, with `panoramic_reveal` presentation. The draft has no saved viewpoint, camera action, translation, or media row; the original tour remains at revision 1. This differs from the reported existing-space save, so its UI selection needs direct confirmation. The panorama catalog still has zero rows. Supabase `function_edge_logs` show only this project's initial unsigned media-function probes at 09:56 UTC and no later model-verification invocation, while `edge_logs` do show the signed-in draft save at 10:40 UTC. The reported counted verification message therefore cannot yet be tied to a persisted verification request in this project.

All **751 unit tests**, all database migrations and SQL suites, the TypeScript/Vite build, and **six isolated browser/database checks** pass. The browser checks cover two-session synchronization and conflicts, denied unauthorized access, offline retry, optional 14/2 import and second-browser readback, from-scratch creation with custom POI and duplicate/archive, plus a published existing room reused with its saved viewpoint and a stored 360-degree camera action. The 14/2 import used synthetic staging data. Production tour stops, narration upload, actual Matterport sweep catalog persistence, secure publication, public playback, and physical-device playback remain unverified because no approved production tour content has been saved.

## Production release update — 27 November 2026

The two approved Guided Tour migrations, media function, and frontend release are now live on the existing project and Render service. See [PRODUCTION_RELEASE_20261127.md](PRODUCTION_RELEASE_20261127.md) for the exact deployment IDs, post-migration checks, and remaining real-browser, Matterport credential, and approved-content verification. The earlier section below records the pre-release state and is retained as historical evidence.

## Supabase synchronization implementation — 27 November 2026

The additive Supabase implementation is complete in the working tree and has
not been applied to the hosted project. TypeScript compilation passed and the
full Vitest suite passed **749 tests in 86 files**. The focused database suites
cover real SQL persistence in isolated PGlite, CAS conflicts, idempotent retry,
owner/anonymous access, private media, approvals, immutable publication,
unpublish, rollback and revocation. The guided-tour store, document hydration,
Realtime lifecycle and media verification focused tests also pass.

The focused new-tour browser test passes against the isolated SQL database:
it creates an explicit empty custom tour with a name and description at
revision one, confirms zero template stops were inserted, adds a custom point
on a published floor, reads the saved stop from SQL, reloads the same tour in
an independent browser, duplicates it, and archives the copy. All 24 SQL
suites, 749 unit tests, TypeScript and the production build pass with the
visitor tour picker changes. The separate two-context legacy import/bin UI
test remains incomplete. It demonstrates initial 14/2 import and peer display,
but a later stop deletion/restore sequence left the first editor in a failed
save or conflict state; the full test timed out. The underlying SQL/browser
persistence tests are separate and passing. This older UI workflow needs a
specific regression fix before it can be counted as an acceptance pass.

Production evidence remains intentionally bounded. No hosted schema or Storage
change, Edge Function deployment, 14-stop import, publication, or Render
deployment was performed. The administrator has chosen to create a new empty
tour, so no legacy import is in the current release scope. The 14/2 export
used in isolated tests is synthetic fixture data. A prior
live Matterport probe encountered the provider's human-verification challenge,
so public playback on the real model remains unverified.

## Studio 2.0 local preview update — 26 November 2026

The redesigned admin editor and visitor draft preview are implemented locally. `npm run build` passed, and all **576 unit tests** passed. A focused Playwright run passed **12 checks** covering draft export/import, one-stop preview, four-chapter progress, two-point 110° camera movement, mobile completion, mobile layout and seven-language male/female speech fixtures. A separate desktop/mobile studio layout check passed and confirmed that the existing Matterport iframe count remains one. These browser tests use SDK, audio and database fixtures; they do not certify the real Matterport scan, native Safari/iOS or Android devices, or client-approved audio. The layout screenshots are [desktop mock](studio-desktop-mock.png) and [mobile mock](studio-mobile-mock.png); their background viewer is a fixture, not a physical capture.

The first mobile screenshot exposed a clipped admin bottom sheet. The studio now uses a full-height scrollable mobile editor. Its desktop layout was subsequently changed to a right-side management drawer to match Space Analytics. Four focused admin browser checks passed after that change: local save/publication gate, export/import, desktop/mobile layout with one existing viewer, and single-stop preview. The focused run did not execute the entire existing browser regression suite. See [STUDIO_V2_RELEASE.md](STUDIO_V2_RELEASE.md) for the exact release blockers, migration and analytics proposals. Production publishing remains disabled.

## Current 16-stop revision — 26 November 2026

- English Female voice follow-up: 21 focused unit checks, three focused Playwright checks, and the TypeScript/Vite build passed. When Samantha is installed, both the sample and tour use her device voice with no studio synthesis or prefetch requests. Two-profile studio narration remains available for Arabic and the other languages, and English falls back to studio when Samantha is absent. Browser checks covered native-only speech and all seven studio languages as regressions.

- `npm test`: **557 unit tests passed**, including the exact 16 titles/order, no room-code inference, explicit placement review, stale model/floor rejection, separate custom itineraries, missing translations without English narration fallback, pending locations, bounded camera pacing, reduced motion, and preservation of camera cues with cached audio.
- `npm run build`: TypeScript and Vite passed. The existing large-chunk advisory remains.
- **14 focused Playwright checks passed** for guided-tour admin and visitor behavior. They cover the canonical 16-stop route, legacy custom data preservation, save/delete in custom mode, explicit placement confirmation, saved camera settings, capture review, no camera commands at pending stops, language switching at the same index, automatic completion, pause/resume/replay/skip/exit, and audio exclusivity. Seven languages and two voice profiles were exercised at simulated mobile, tablet, desktop, and kiosk sizes with SDK/audio fixtures. These checks do not verify physical hardware or the real facility route.
- Three additional focused mobile checks passed after pinning the transport controls inside the scrolling panel. A final pending-stop check confirms the title, confirmation notice, and Next button are fully visible and unobstructed without scrolling. Updated [mobile-welcome.png](mobile-welcome.png) and [mobile-pending.png](mobile-pending.png) document the fixture UI.
- Nine isolated local speech middleware tests passed for validation, caching, corrupted metadata, model lock contention, and cancellation.
- Revised 16-stop draft audio: all **224 clips** (16 stops × seven languages × two profiles) are generated and cached locally. All WAV frames are valid and non-silent, durations match metadata within 1 ms, captions preserve the exact requested scripts (ignoring whitespace) and remain ordered within measured audio bounds, cache keys bind text/language/profile/engine version, and voice-reference metadata matches each profile. The gross pacing screen flagged 0 clips. The combined assets total 219.36 MiB and 79.86 minutes across all languages and voices, not one tour's duration. All 14 revised welcome clips also decoded successfully in Chrome. This is technical file/playback verification, not pronunciation, translation, content, or physical-placement approval. Details: [SIXTEEN_STOP_AUDIO_QA.json](SIXTEEN_STOP_AUDIO_QA.json).
- All 16 location assignments are **confirmation pending** until an editor inspects the actual subject and framing, selects or captures the matching view, and confirms it. Valid room codes, saved poses, and floor-plan labels alone are insufficient. Pending stops retain their itinerary position and issue no navigation or narration. See [STOP_PLACEMENT_REVIEW.md](STOP_PLACEMENT_REVIEW.md).
- The supplied 16-stop brief is the available draft source. A source walkthrough video and approved transcript were not found in the inspected inputs. All scripts, translations, and generated audio remain draft. The IRCAD wing and in-residence initiative remain planned, with current status unconfirmed.
- No hosted records, production migrations, or deployment were changed.

## Current acceptance still required

Review the 16 physical placements and route in the active Matterport model; supply/reconcile the source transcript; approve English facts, all six translations, recordings, captions, and camera cues; and test real iOS/Android/kiosk devices. Production publication remains unavailable until the approved content, media, database-backed workflow, and deployment approvals are in place.

## Historical 15-stop verification

The sections below describe the superseded 15-stop implementation. Their 210-track statistics and prior pronunciation findings must not be used to certify the revised scripts or locations.

## Verified locally

- Nine isolated local speech middleware tests cover caching, invalid metadata, request validation, and cancellation.
- Four Playwright cases at mobile 390×844, tablet 834×1112, desktop 1440×900, and kiosk 1920×1080 verify all seven languages and both profiles with no device voices. They cover cached asset reuse, Arabic captions, pause/resume, skipping, completion, exit, and overlapping audio prevention. These are simulated browser layouts with local audio fixtures, not physical iOS/Android hardware certification.
- All 14 real first-stop studio WAVs were fetched through the local dev server and decoded by Chrome Web Audio. Durations matched their measured caption metadata; all contained non-silent audio. Details: [AUDIO_QA.json](AUDIO_QA.json).
- All 210 reference tracks are generated and cached (15 stops × seven languages × two profiles). Every WAV header, measured duration, and caption timeline passed validation, with no coarse pacing flags. A repeat preparation run reported 210 cached and 0 to prepare. Details: [FULL_AUDIO_CACHE_QA.json](FULL_AUDIO_CACHE_QA.json) and [MULTILINGUAL_VOICE_QA.md](MULTILINGUAL_VOICE_QA.md).
- A live local Chrome audition, without mocked media, played both Arabic studio voices from the cache. Both reached native media readyState 4 and advanced beyond 0.2 seconds, with HTTP 200 WAV responses and no playback errors. Matterport's `/show/` returned a Cloudflare challenge to the automated browser (`403`, `cf-mitigated: challenge`), leaving its SDK connecting. The response did not identify an invalid key, rejected origin, or private model. Real camera navigation therefore still needs manual verification in the normal visitor browser. Voice audition stays available using the packaged draft welcome script even when room data or the 3D provider is unavailable.
- Offline Whisper-base screening of those clips detects the expected language in all 14. Automated transcription is a gross content check, not native-speaker pronunciation approval. Brand-name recognition and some Chinese/Japanese wording differ; the French female welcome segment needs human review.
- `npm run build`: passed TypeScript and Vite build.
- `npm run test:db`: passed all migrations, including the new schema proposal, and existing SQL tests in isolated PGlite; no hosted migration was applied.
- `npm test`: 546 unit tests passed, including the guided tour controller, voice selection, draft content, and seven-language control copy.
- Five focused Playwright checks passed with isolated Matterport SDK and Web Speech fixtures: desktop and mobile automatic completion, language switching with Arabic right-to-left layout, admin draft editing, and admin capture followed by playback in the same iframe.
- Desktop and mobile welcome/completion screenshots are in this directory. The Matterport viewport is black because the browser fixture replaces the third-party iframe; these images verify UI placement, not live photographic content.

## Pending acceptance

- Walk the live model through every candidate location and approve the framing and privacy of all 15 stops. Four stops remain unmapped.
- Review all seven translated scripts and audio descriptions; obtain approved transcript and recordings.
- Author and verify timed captions and camera cues against recordings. Web Speech timing is device dependent.
- Validate audio playback, pause/resume, volume, and language switching on Safari/iOS, Chrome/Android, and target kiosk devices.
- Test the final database-backed admin save, publication transaction, RLS, storage access, rollback, and analytics after the migration is approved in a non-production environment.
- Run live Matterport visual QA with real content; the isolated fixture does not prove live sweep availability or actual camera motion.

Production release is on hold. No production deployment or migration was performed.

## Existing browser-suite failures

The broader `tour-preview.spec.ts` plus `admin-experience-parity.spec.ts` run finished with 40 passed and 16 failed. The failures concern older fade transition expectations, reception entry setup, and a countdown assertion. Two representative failures—one expecting a fade where the SDK received an instant transition, and one waiting for a frame while the reception page remained open—were reproduced against an isolated archive of unchanged `HEAD` on a separate local port. These are not counted as guided-tour preview passes; the remaining legacy failures have not each been independently reproduced on the baseline. The focused new tests and admin parity tests above passed. The legacy suite still needs separate reconciliation before any release.
