# Guided Tour development implementation — 1 December 2026

## Status

**PARTIAL.** This change prepares silent, text-driven playback and removes active browser/studio narration entry points from the draft and visitor players. It is local only; no production project, site, or credentials were changed. It is not a production release.

## Existing architecture audited

- `NarratedTourManager` already manages multiple tours, draft edits, viewpoint capture, duplication, unpublication, and archive actions.
- `GuidedTourStopBuilder` already supports saved locations and camera-sequence configuration.
- `PublishedGuidedTourPlayer` and `DraftGuidedTourPlayer` use one guided-tour controller and existing Matterport callbacks.
- The database already has tour, version, stop, translation, viewpoint, action, and media tables, with RLS and publication functions. The DEV schema had 48 migrations applied in the prior migration task.
- Existing active browser speech and studio preview synthesis conflicted with the new requirement to wait for approved prerecorded files.

## Changes made

- Added `text-tour-narrator.ts`, a silent timed driver with pause, resume, stop, and cleanup. The existing controller and camera callbacks remain authoritative.
- Visitor and draft players use timed text playback. Visitor audio controls and the draft voice sampler are hidden until approved narration references exist.
- Removed the automatic narration generation panel from the admin tour editor. The legacy `browser-speech` database value is labelled **Text-only tour** for existing records; it no longer invokes browser speech in these player paths.
- Added neutral error copy in all seven language catalogs.

## Verification

- `npm run build`: passed.
- Unit suite: **98 files, 857 tests passed**.
- Text-only timer pause/resume test: passed.
- Local Playwright guided-tour browser tests: the first **18** navigation, cancellation, reduced-motion, and mobile checks passed. Two legacy preview tests expecting spoken narration or an unavailable preview fixture failed; the suite was stopped after those failures. These tests require a text-only rewrite and an authenticated DEV fixture review.
- Real Matterport SDK movement, DEV site deployment, authenticated admin workflow, screenshots, responsive viewport matrix, and performance measurements: **not verified** in this change.

## Audio-ready contract

Keep approved files mapped by tour stop UUID, language code (`en-US`, `es`, `fr`, `ar`, `zh-CN`, `ja`, `pt`), Storage bucket/path, content revision, format, and duration. Audio references remain optional. When the user supplies the approved references, verify the file and revision before enabling controls; never infer files from a name or generate narration.

## Remaining work

1. Verify and finish admin text-only create/edit/preview/publish lifecycle against DEV with an authenticated test account.
2. Update legacy browser tests to assert text-only timing and controls; run full responsive and accessibility checks.
3. Review publication server validation for any remaining recording requirement and test published multilingual text-only tours in DEV.
4. Verify actual Matterport arrival and camera sequences in a real DEV browser; preserve the single viewer.
5. Complete DEV deployment and Storage transfer from the separate migration task before live media verification. Production deployment requires explicit approval.
6. Integrate actual prerecorded audio only after the user provides approved file references.

## Feature status

| Area | Status | Evidence |
| --- | --- | --- |
| Existing tour management | Partial | Code audit; no authenticated end-to-end run |
| Text-only draft and visitor playback | Partial | Build and unit tests pass; live DEV player not verified |
| Camera movement | Partial | Existing local browser fixture tests pass; real SDK not verified |
| Multilingual copy | Pass | Seven catalogs and coverage test pass |
| RLS/publication | Pending | Existing code/schema reviewed; new workflow not exercised |
| Mobile/accessibility | Partial | Existing local mobile fixture passed; viewport matrix not run |
| Prerecorded audio | Pending | Deliberately deferred until approved references arrive |
| Development deployment | Not Run | No deployment performed |
| Production release | Blocked | Explicit user approval required |
