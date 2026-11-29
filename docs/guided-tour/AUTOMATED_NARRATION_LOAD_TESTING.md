# Controlled narration load testing — 27 November 2026

The 10, 50, 100, 500 and 1,000 visitor scenarios are prepared. Local protocol smoke runs at every tier and three real Chrome audio measurements have been executed. **These results do not establish production Supabase, CDN, full application or Matterport capacity.** No production load, new paid resource, provider request, upload or tour publication is part of these tests.

## Executed isolated transport tests

Run `node scripts/load-guided-tour-visitors.mjs` to create a disposable localhost server and PGlite database using the application's migrations. The server uses the real media GET handler and hashes previously stored MP3 bytes. Its fixture metadata callback reads the existing `guided_tour_media` schema; it intentionally excludes the full published-tour validation RPC, hosted Auth, Edge/Storage service latency, CDN behavior and Matterport. No additional database structure is created in production.

Each virtual visitor requests the manifest and then only two sequential recordings for one selected language and voice. It does not download all fourteen variants. The fixture contains 42 metadata variants across three stops and a locally generated 30.24-second MP3 tone of 181,440 bytes. Each tier ran one short workflow per visitor with a 100 ms inter-stop pause, not a sustained browser session.

| Simultaneous virtual visitor workflows | Peak active HTTP requests actually observed | Selected MP3 requests | Audio TTFB p95 (ms) | Complete MP3 p95 (ms) | Local metadata lookup p95 (ms) | MP3 response bytes (decimal MB) |
| -------------------------------------- | ------------------------------------------- | --------------------- | ------------------- | --------------------- | ------------------------------ | ------------------------------- |
| 10                                     | 2                                           | 20                    | 6.34                | 6.55                  | 0.64                           | 3.63                            |
| 50                                     | 7                                           | 100                   | 21.42               | 21.47                 | 0.66                           | 18.14                           |
| 100                                    | 12                                          | 200                   | 5.82                | 5.97                  | 0.25                           | 36.29                           |
| 500                                    | 24                                          | 1,000                 | 11.06               | 11.10                 | 0.19                           | 181.44                          |
| 1,000                                  | 45                                          | 2,000                 | 16.01               | 16.06                 | 0.22                           | 362.88                          |

All five runs completed without failed visitors, missing recordings, generation calls or provider calls. Results are [http-results.json](../../artifacts/guided-tour-production/load/http-results.json). Fast localhost responses mean 1,000 virtual visitors did **not** result in 1,000 in-flight server requests. The load generator and server share a process/host and use a small warm fixture. These one-pass timings, including non-monotonic warmup/GC effects, must not be extrapolated into a production concurrency limit. Process RSS/heap deltas are retained in the JSON but include the generator and PGlite; they are not visitor browser memory.

The response-body counter is local audio egress, not measured Supabase billing bandwidth. At this fixture size, one recording for 1,000 visitors is 181.44 MB of audio payload; two sequential recordings are 362.88 MB. Measure hosted Storage fetch bytes and Edge-to-visitor egress independently on an approved isolated deployment, because headers, metadata, retries, cache behavior and platform accounting are outside that payload arithmetic.

## Executed browser audio measurements

`tests/guided-tour-load-browser.spec.ts` uses the actual reusable `recorded-tour-narrator` and native Chrome decoding, served from localhost. Network conditions apply to an actual local audio request, not a fulfilled network mock. A single audio player plays the C-3 fixture. It measures click-to-first-`playing`, post-start `waiting` events and JavaScript heap before/after five seconds of playback.

| Profile                         | Download / latency / CPU emulation | Audio startup | Rebuffering events after start | Observed buffering time | JS heap delta |
| ------------------------------- | ---------------------------------- | ------------- | ------------------------------ | ----------------------- | ------------- |
| Desktop 1440 × 900              | 20 Mbps / 20 ms / 1×               | 244.6 ms      | 0                              | 0 ms                    | 939,540 bytes |
| Mobile slow 3G 390 × 844        | 0.4 Mbps / 400 ms / 4×             | 1,096.5 ms    | 0                              | 0 ms                    | 941,728 bytes |
| Mobile constrained 2G 390 × 844 | 0.05 Mbps / 600 ms / 4×            | 5,955.6 ms    | 0                              | 0 ms                    | 954,596 bytes |

All three tests passed, with actual playback progress above three seconds, no external traffic and zero generation/provider calls. Evidence: [desktop](../../artifacts/guided-tour-production/load/browser-desktop.json), [slow 3G](../../artifacts/guided-tour-production/load/browser-mobile-slow-3g.json), [constrained 2G](../../artifacts/guided-tour-production/load/browser-mobile-constrained-2g.json) and [Playwright report](../../artifacts/guided-tour-production/load/browser-results.json).

These are one-sample, five-second observations of an audio-driver page. They exclude React/application memory, native decoder memory, GPU memory, a real Matterport scene and long-session leak detection. No rebuffering in that window is not a guarantee for a full tour. Slow 2G startup exceeds the initial three-second slow-network target and needs a product decision or further optimization before being treated as supported performance. Mobile viewport/CPU/network emulation is not a physical iPhone/Android measurement.

## Prepared sustained scenarios

[scenarios.json](../../artifacts/guided-tour-production/load/scenarios.json) defines five-minute holds at 10/50/100/500/1,000 virtual visitors, clip-duration pacing, abort criteria and the complete measurement inventory. [load-guided-tour-visitors.k6.js](../../scripts/load-guided-tour-visitors.k6.js) implements those constant-VU workloads. k6 is not installed by this release and sustained k6 tests have **not** been executed. The script was syntax-checked and its target/disabled-generation guards are exercised without network access by `node scripts/test-guided-tour-load-safety.mjs`.

The optional local companion prints its ephemeral origin:

```sh
node scripts/serve-guided-tour-load-environment.mjs
```

With k6 already available, run one tier at a time against that printed origin:

```sh
BASE_URL=http://127.0.0.1:PORT \
AUTHORIZED_LOAD_ORIGIN=http://127.0.0.1:PORT \
VISITORS=10 DURATION=5m \
k6 run --summary-export=artifacts/guided-tour-production/load/k6-10.json \
  scripts/load-guided-tour-visitors.k6.js
```

Repeat with `VISITORS=50`, `100`, `500`, and `1000` after reviewing the preceding tier. The script requires an exact authorized origin and an explicit disposable-load health marker; it rejects ConnectLabs production, its production Supabase project and Matterport origins. It only makes manifest/audio GET requests and has no provider/upload/publish route. Initial thresholds are engineering targets, not an established production SLA. Stop if errors reach 1%, generation/write traffic is observed, the generator saturates, platform rate limits appear, or the owner-reviewed egress/compute budget is reached.

For meaningful deployment capacity results, use a separately authorized non-production deployment of the same schema, RLS, real publication/playback RPCs, Edge functions and private Storage architecture. Use reviewed fixture content and an authorized test model. Keep all generation flags false. The isolated-load adapter/health marker must be deliberately configured for that environment. Do not simply point the local fixture benchmark at production or create a charged Supabase branch/worker/load service without approval.

## Measurements still required on that environment

At every sustained tier, capture:

1. Browser click-to-`playing` p50/p95/p99 from a sidecar browser pool, post-start `waiting`/`stalled` count and duration, selected asset IDs and any retries. HTTP TTFB alone is not audio startup.
2. Supabase Storage/Edge request and byte counters before/after each tier, with the manifest, audio and Matterport domains separated in HAR/response-size data. Record the billing-window baseline and count proxy fetch and visitor egress separately.
3. Actual `guided_tour_published`, `guided_tour_public_status` and `guided_tour_playback_asset` RPC time p50/p95/p99, errors, database CPU/connections, lock waits and cache state. A local single-row metadata query is not equivalent to these validation RPCs.
4. Full-app browser JavaScript heap after GC, native/media and GPU memory, renderer-process RSS and repeated language/voice/stop/close cycles. Inspect at least a 20-minute tour for monotonically increasing retained objects and decoder/player counts.
5. Real Matterport frame-time p50/p95/p99, dropped frames/long tasks, SDK connection/reload count, camera transition latency, rotation serialization and GPU pressure while audio is starting and playing. Cross-origin viewer instrumentation requires access to an authorized test model and the model's telemetry/DevTools; outer-page `requestAnimationFrame` by itself is not Matterport FPS.
6. Physical iOS Safari, Android Chrome, tablet, kiosk and desktop cases on 0.4 Mbps/400 ms and a separately classified 0.05 Mbps/600 ms network, with device temperature, GPU, browser version and memory recorded. Emulation supplements these measurements.

Run browser sidecars concurrently with each sustained HTTP tier, on different machines from the load generator where possible. Verify sufficient generator CPU, file descriptors and network capacity; otherwise report the bottleneck as the generator. Have the environment owner approve data-transfer budgets and any third-party Matterport traffic before a high-concurrency run. No such external test or paid-resource provisioning occurred here.

References: [k6 constant-VU executor](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/constant-vus/), [k6 built-in bandwidth and request metrics](https://grafana.com/docs/k6/latest/using-k6/metrics/reference/), and [Playwright device emulation](https://playwright.dev/docs/emulation#devices).
