# Space-based tour builder QA

Date: 27 November 2026. Scope: the local ConnectLabs editor at `http://127.0.0.1:5173/admin/guided-tours`. No deployment, production migration, inventory mutation, public draft publication or live visitor analytics integration was performed.

## Validation

| Check                            | Result                                                                                                                |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Unit tests                       | 689 tests passed in 80 files.                                                                                         |
| TypeScript and production build  | Passed. The existing large-chunk advisory remains.                                                                    |
| Browser regressions              | 66 distinct browser cases passed: 28 admin, 18 sequence, 2 focus/framing, 5 entry, 2 voice-cue, and 11 builder cases. |
| Formatting and diff checks       | Passed for changed implementation, tests, scripts and documentation.                                                  |
| Real Matterport capability check | Attempted in a fresh anonymous browser; stopped at provider human verification before SDK connection.                 |

The integrated regression run exercised the existing editor, Quick Setup, Deleted bin, capture, narration, pause/resume, language changes, navigation failures and 3D-first public entry. A smooth-route fixture was updated to wait for actual narration start before advancing its virtual clock; it also now expects an orientation change in place rather than a redundant same-sweep move. The disconnected-route fixture waits for its real SDK fixture initialization before editing the graph. The same-panorama improvement also exposed a route-planning issue: the current-panorama observable can omit neighbors, so per-leg planning now resolves that observation against the enabled canonical SDK sweep collection. A unit regression and the connected/disconnected browser cases verify smooth travel without inventing edges. No arbitrary startup delay or retry was added to the application.

## Covered behavior

- Existing laboratories and offices reuse their registered IDs and saved views after explicit subject/interior confirmation. A tour-specific override at another sweep preserves the original room viewpoint and Take Me There mapping.
- Published equipment reuses approved sweep/orientation mappings without substituting marker XYZ. A group is one storytelling stop with separate equipment references and subject views. Its English draft combines approved item descriptions, preserves authored titles/translations, and discloses missing descriptions. Subject timing is reviewed separately rather than guessed.
- Custom reception and artwork POIs remain outside room and equipment inventory. Real fixture captures populate the separate reusable browser library; another isolated draft can reuse its views and authored English/Spanish narration.
- Bulk selection excludes private/unpublished/unrelated sources, adds only selected records, uses recommended styles, preserves deleted items and reports missing views. Saved source changes or unpublication require review.
- Eight presentation styles map into the existing camera engine. Full turns retain cumulative directional progress; multiple artwork views can share a sweep and change orientation without `Sweep.moveTo`. Narration belongs to the stop, not each scan point.
- Language and Female/Male cue variants remain distinct. A runtime case uses the selected Male 6,000 ms cue instead of the Female 1,000 ms cue, with one continuous utterance, one iframe and no backend mutations. Missing/unreviewed subject variants block voiced playback.
- Script changes invalidate affected language cue/audio review; replacing a view invalidates its subject cue reviews. Existing single-view drafts and legacy generic cue timestamps remain compatible.
- Fixtures seed three active reference stops and thirteen deleted stops. Explicit additions, edits, captures, export/import, backups and bin recovery preserve those existing IDs and payloads without automatically restoring stops.
- Unit tests cover source fingerprints, forged equipment provenance, missing sources, malformed optional metadata, cross-model POI imports, exact original JSON backups, storage failures and shared-library rollback. Preview insights record actual local aggregate events, exclude anonymous/scoped inspections, and do not submit production analytics.

## Layout evidence

The builder was exercised at phone 390×844, tablet 768×1024, desktop 1440×900 and kiosk 2160×3840 sizes. Each case selects a source, reviews the view and saves a stop. Phone scrolling uses the existing outer editor scroll; checkbox sizing prevents overlap with narration controls. These are simulated viewports, not physical-device certification.

- [Phone](../../artifacts/space-tour-builder/editor-390.png)
- [Tablet](../../artifacts/space-tour-builder/editor-768.png)
- [Desktop](../../artifacts/space-tour-builder/editor-1440.png)
- [Kiosk](../../artifacts/space-tour-builder/editor-2160.png)

The screenshots use isolated spatial and SDK fixtures. They verify layout and application behavior, not live Matterport imagery.

## Live integration limit

The [separate live-provider report](../../artifacts/space-tour-builder/live-sdk/report.json) records `mocked: false`, `connected: false`, no completed camera checks, and the Matterport human-verification limit. The probe stopped without interaction, bypass or further challenge attempts. Actual multi-point travel, full-revolution pacing, live camera transitions and physical-device playback therefore remain unverified. Mocked SDK tests are not presented as live-model verification.

Native device speech cues use estimated active speaking time. Recorded narration uses its selected audio playback clock; future hosted approvals should bind timing review to the exact media asset, as described in the [persistence proposal](SPACE_TOUR_PERSISTENCE.md).

## Reproduce

```sh
npm test
npm run build
npx playwright test tests/admin-experience-parity.spec.ts tests/camera-sequence.spec.ts tests/camera-sequence-release.spec.ts tests/lazy-map-navigation.spec.ts tests/camera-cue-variants.spec.ts tests/tour-location-builder.spec.ts
CAMERA_SEQUENCE_SDK_OUTPUT=artifacts/space-tour-builder/live-sdk node scripts/verify-camera-sequence-sdk.mjs
```

The last command is the separate real-provider check and must stop if the provider requests human verification. Do not use these automated checks with the administrator's personal browser profile.
