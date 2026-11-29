# Automated narration QA — 27 November 2026

This records the predeployment local verification, when the production project had only been inspected read-only and the migration was unapplied. The subsequent approved deployment is recorded in [AUTOMATED_NARRATION_PRODUCTION_DEPLOYMENT.md](AUTOMATED_NARRATION_PRODUCTION_DEPLOYMENT.md), including 796 release-unit tests and the live disabled-service checks. No paid provider call or tour publication occurred in either stage.

| Executed check                       | Actual result                                                                                             | Evidence                                                                             |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Full Vitest suite                    | 793/793 tests, 91 files, zero failures                                                                    | [JSON](../../artifacts/guided-tour-automation/unit-results.json)                     |
| Full application SQL suite           | 25/25 suites; real migration chain, RLS, publication/history and rollback checks passed                   | [Log](../../artifacts/guided-tour-automation/database-results.txt)                   |
| Database plus background worker      | 15/15 acceptance checks passed                                                                            | [JSON](../../artifacts/guided-tour-automation/database-worker-qa.json)               |
| Browser regressions and narration    | 36/36 passed, no skipped/flaky tests; final combined run 92.49 seconds                                    | [Playwright JSON](../../artifacts/guided-tour-automation/browser-results.json)       |
| App TypeScript/Vite production build | Passed                                                                                                    | `npm run build`                                                                      |
| Both Edge entrypoints                | Strict type check passed against the installed pinned SDK/runtime declarations                            | `node scripts/check-guided-tour-edge.mjs`                                            |
| Actual Chrome MP3 decoding           | Audible mono audio; 288 ms single segment, 576 ms joined stream; measured captions match decoded duration | [JSON](../../artifacts/guided-tour-automation/mp3-decode.json)                       |
| Final production read-only check     | Two tours, zero media/reviews/published manifests; existing guided-tour RLS enabled; new job table absent | [JSON](../../artifacts/guided-tour-automation/production-readonly-verification.json) |

The database/worker checks use isolated PGlite with the application's actual migrations, transactions, RPCs and RLS. Authentication and Storage service interfaces are shims. They demonstrate one English source becoming seven translation rows, fourteen verified MP3 media records, fourteen private caption files and fourteen private playback copies. The test explicitly approves one recording through the existing review RPC/table; generation itself performs no approval or publication.

The same checks verify request deduplication, translation/audio reuse with zero additional provider requests, immutable saved versions, unchanged viewpoints/actions/unknown fields, concurrent-edit preservation, same-English regeneration after an explicit localized edit, one global lease across queued tours, safe recovery of an unstarted expired lease, attention status after a possibly charged timeout, UTC daily quota enforcement and disabled-worker behavior. Modern PostgREST JSON claims work; anonymous/authenticated direct queue access and missing/null/incorrect MP3 verifier receipts are rejected.

The 36 browser checks comprise eighteen existing guided-tour regressions, six database-backed administrator UI cases, three independent-browser persistence/permission/offline cases, five automation/approval UI cases and four responsive published-playback cases. The existing test harness was corrected to treat a read-only POST RPC as a read and to use current accessibility/transition behavior. Script locators now use exact labels because the new English editor adds another narration field.

The automation UI checks cover disabled provider gates, the saved-English requirement, one both-voice enqueue request, mobile progress restoration after reload, hidden/inactive polling, reuse of the request ID after a lost response, generated recordings appearing in the mounted approval panel and fresh listening/rights/review requirements for replacement audio. No approval RPC fires automatically.

## Responsive playback results

| Chrome viewport    | Selected variants checked | Audio at startup | Audio players | Matterport connections | Generation calls | Maximum concurrent rotation commands |
| ------------------ | ------------------------- | ---------------- | ------------- | ---------------------- | ---------------- | ------------------------------------ |
| Mobile 390 × 844   | 14                        | 0                | 1             | 1                      | 0                | 1                                    |
| Tablet 834 × 1194  | 14                        | 0                | 1             | 1                      | 0                | 1                                    |
| Desktop 1440 × 900 | 14                        | 0                | 1             | 1                      | 0                | 1                                    |
| Kiosk 1920 × 1080  | 14                        | 0                | 1             | 1                      | 0                | 1                                    |

Chrome decodes the MP3 bytes and advances playback time. Every language/voice selection requests its own asset and displays the corresponding caption. Switching retains the same iframe, SDK session and audio player. Controls remain in viewport and their hit targets are unobscured. Closing the panel restores the existing viewer toolbar.

Screenshots were visually inspected: [mobile](../../artifacts/guided-tour-automation/playback/mobile-playback.png), [tablet](../../artifacts/guided-tour-automation/playback/tablet-playback.png), [desktop](../../artifacts/guided-tour-automation/playback/desktop-playback.png), [kiosk](../../artifacts/guided-tour-automation/playback/kiosk-playback.png). Per-viewport network and rotation evidence is in [playback/qa-results.json](../../artifacts/guided-tour-automation/playback/qa-results.json).

QA found and fixed an old audio `play()` rejection settling the replacement recording, eager audio allocation during suspended React renders, a Chinese language-label mismatch and mobile toolbar overlap. No camera movement implementation or Matterport remount was added.

## Scope and remaining live checks

Provider translations and speech responses use fixtures, including a locally generated MP3 tone. Matterport SDK responses and public Supabase/Storage responses in playback tests also use fixtures. These are executed integration/browser tests, not live Azure voice or live Matterport performance results. The tests do not establish physical iPhone/iPad/kiosk hardware performance, linguistic quality, production network latency, billing accuracy or hosted generated-object persistence.

After the reviewed migration, frontend/Edge deployment, supervised worker setup and explicit credential/charge approval, run the live fourteen-voice smoke test described in [AUTOMATED_MULTILINGUAL_NARRATION.md](AUTOMATED_MULTILINGUAL_NARRATION.md). Listen and review each localized result, inspect hosted MP3/caption objects and the provider ledger, reopen from a second authenticated browser/device and test the real Matterport viewer on target hardware. Keep publication manual.

Reproduce locally with:

```sh
npm test
npm run test:db
npm run test:generation:db
node scripts/check-guided-tour-edge.mjs
npm run build
PLAYWRIGHT_PORT=5198 npx playwright test \
  tests/guided-tour-automated-narration.spec.ts \
  tests/published-narration.spec.ts \
  tests/guided-tours.spec.ts \
  tests/guided-tour-database-sync.spec.ts \
  tests/guided-tour-database-ui.spec.ts
```
