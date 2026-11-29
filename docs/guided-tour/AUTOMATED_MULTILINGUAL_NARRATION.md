# Automated multilingual narration

Implemented and deployed 27 November 2026 to the existing Supabase project `mrlljcfrybwwhdcbouqr` and ConnectLabs frontend. The approved additive migration, API, secured worker processor and media function are deployed. All provider enable flags remain false; no Azure keys, new paid service or tour publication was enabled. See the [production deployment report](AUTOMATED_NARRATION_PRODUCTION_DEPLOYMENT.md) for exact versions, preservation checks and remaining owner/live-provider tests.

## Administrator workflow

Open a saved stop such as C-3, choose Narration, enter its English narration and save. **Translate & Generate All Languages** queues one durable job. Female or male produces seven recordings; both produces fourteen. English is retained verbatim; Azure Translator supplies Spanish, French, Arabic, Simplified Chinese, Japanese and Portuguese. Titles, descriptions and audio descriptions are localized with the script when present.

Progress comes from the server and survives closing the editor or using another device. The browser submits one request and polls status while the Narration tab is visible. It never loops through provider requests. The worker saves MP3 audio and caption JSON automatically, registers and verifies each recording, and leaves it in draft for listening, localized-content review and rights confirmation. Approval continues through `guided_tour_review_media` and `guided_tour_reviews`. Publication remains a separate explicit action using the existing validation rules.

The current provider adapter accepts up to 2,400 characters and eight sentences per recording. Translated text must also fit that limit. Captions are sentence-level: timing follows measured encoded audio sample boundaries, including pauses and encoder padding. These are not word-boundary captions. A failed or incomplete recording is never marked ready.

## Reused architecture and minimal additive change

The read-only live inspection covered all columns, foreign keys, constraints, indexes, RPC definitions, Edge Function source, bucket configuration and RLS policies. The [schema audit](../../artifacts/guided-tour-sync/multilingual-schema-audit.json) records the inspection. The existing ten guided-tour tables all have RLS enabled; the private draft and published buckets already accept MP3. At inspection there were two tours, zero media rows and zero published manifests. The deployed media function has verification/playback/model-catalog actions, and no speech-generation actions.

| Existing resource                               | Use                                                                                                                         |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `guided_tours`, `guided_tour_versions`          | Current draft pointer and immutable versions, saved through the existing CAS draft RPC                                      |
| `guided_tour_stops`, `guided_tour_translations` | Seven localized tracks materialized by the existing draft saver                                                             |
| `guided_tour_media`                             | One row per language/voice recording, exact script/content/caption hashes, byte verification and private Storage references |
| `guided_tour_reviews`                           | Existing explicit owner approval and revision evidence                                                                      |
| Camera cues, actions, viewpoints and POIs       | Existing configuration preserved; narration-timed cues still require review against the exact recording                     |
| `guided-tour-drafts`, `guided-tour-published`   | Private audio/caption storage and private verified playback copies; copying bytes does not publish a tour                   |

Review [20261127141807_guided_tour_generation_jobs.sql](../../supabase/migrations/20261127141807_guided_tour_generation_jobs.sql) before applying it. It adds **one private orchestration table**, `spatial_private.guided_tour_generation_jobs`, with queue indexes and one service-only dispatcher RPC. Existing content, media and review tables cannot represent durable worker leases, a possibly charged provider request, resumable progress or cross-device deduplication. Keeping that operational state in a private job table avoids duplicating their content architecture.

The same migration adds caption JSON to the existing draft bucket MIME allowlist, extends the existing owner mutability predicate to protect registered caption objects, and extends the existing trusted verification receipt function to accept MP3 with its exact verifier/path. WAV receipt behavior remains supported. It preserves all existing RLS policies, owner boundaries, published versions, table data and public RPC contracts. It creates no tour and performs no import, approval or publication. No existing table is dropped or recreated.

The separate, previously prepared `20261127190000_guided_tour_speech_usage.sql` is **not required** by this automated workflow. The queue has its own reservation ledger; if legacy usage accounting is installed, those Speech charges also count toward its cap. The updated media endpoint disables the prepared standalone paid generate/voice-preview route so it cannot bypass queue concurrency or accounting. Manual WAV upload, verification and public playback remain supported. The existing device voice sample remains available independently.

## Jobs, reuse and recovery

The database serializes claims globally. One provider unit runs at a time, including across multiple Edge instances or worker processes. Translation is one unit; each language/voice recording is another. Both voices therefore have fifteen progress steps: one translation plus fourteen recordings. Each invocation checkpoints a unit independently.

Equivalent source content and voice requests reuse a job. An ambiguous browser response retries the same request ID. Later voice requests reuse matching saved translations and verified, non-revoked MP3s. Changed localized content can create a fresh explicit job; only one pending job is allowed per stop. Exact content hashes are checked before a provider reservation and before persistence. Concurrent edits stop the job as stale and remain intact; the existing draft saver creates a new version instead of modifying an older one.

Character reservations are atomic and conservative. The UTC-day ledger includes possibly charged failures and persists the provider unit before contacting Azure. Expired leases with no provider reservation can be claimed again. A timeout, storage failure after synthesis, or worker termination after reservation stops for **Owner attention required**. It is never automatically retried, because Azure may already have charged it. Existing successful units remain saved.

For an attention job, inspect its private row, current unit, provider usage and deterministic Storage paths with a trusted operator. Existing registered recordings can be verified and reviewed using the normal media tools. Do not reset `provider_started`, delete reservations or blindly requeue the unit. Recover a stored provider result first; authorize any new provider attempt only after resolving the possible charge. The implementation deliberately has no public force-retry route.

## Deployment and activation

1. The approved additive migration was applied once to `mrlljcfrybwwhdcbouqr` and recorded by the hosted tool as `20261127144541`, `guided_tour_generation_jobs`. Its exact approved-file hash is in the production report. Do not reapply the local preparation-timestamp file or blindly apply other pending migrations.
2. `guided-tour-generation`, `guided-tour-generation-worker` and the updated `guided-tour-media` are deployed with their relative `_shared` modules. They validate user identity/building permission or a separate worker secret inside the handler. `verify_jwt=false` is intentional for the public media GET route and custom worker authentication; authorization remains enforced by their handlers and RPCs.
3. The frontend is live from release commit `cced4818eca87167d516be8e86b219c8752f8ae0`. All three generation/provider flags are explicitly false. No tour was published. Genuine hosted owner save/upload checks remain pending at the owner's request.
4. The secured worker processor is deployed in the existing Supabase project, and scheduling is inactive. After hosting/scheduling approval, run `npm run worker:guided-tour-generation` under an approved server process supervisor, with server-only `SUPABASE_URL` and the matching `GUIDED_TOUR_WORKER_SECRET`. It polls the processor sequentially and resumes persisted jobs after restarts. It handles SIGTERM/SIGINT without starting new units. **A scheduler/poller is required for enabled generation**: the enqueue wake-up processes only one unit. This release provisions no new paid worker service or database scheduling extensions.
5. After explicit approval of credentials and charges for **both providers**, configure the server secrets in [supabase/functions/.env.example](../../supabase/functions/.env.example). Supply separate Speech and Translator keys/regions, owner-reviewed cost rates, daily character caps and a random worker secret of at least 32 characters. Only then enable all three flags. These secrets must never be Vite variables or committed values.
6. Run a short live seven-language, both-voice generation smoke test. Listen to all fourteen voices, check language quality/captions, real Storage persistence in a second browser/device and the provider ledger. Approve only after review. Verify live Matterport movement and physical target devices before production acceptance. No workflow action automatically publishes a tour.

The worker uses a 30-second Translator deadline, an 85-second Speech deadline and a ten-minute database lease. Its process polls at five-second intervals with failure backoff. If a platform deadline terminates a unit, the lease and provider reservation retain enough evidence to stop safely for review.

## Visitor behavior and actual QA

Public playback only fetches a recording selected from an already published manifest. Switching language/voice retains the audio player, iframe, viewer connection and camera controller. Audio is not generated from a visitor action. There is no audio prefetch; only the current selected recording is requested, which also avoids speculative cellular downloads. The existing manifest contains translation/caption metadata for its published variants, but startup requests no MP3 assets.

See [AUTOMATED_NARRATION_QA.md](AUTOMATED_NARRATION_QA.md) for predeployment checks and the [production report](AUTOMATED_NARRATION_PRODUCTION_DEPLOYMENT.md) for deployed observations. Real Chrome decoded locally encoded MP3 data. Provider responses were fixtures; live Azure voice quality, hosted generated-object persistence and physical-device performance remain activation checks. Deployment changed only the reviewed schema/functions and frontend, preserving existing tour content and publication state.

Provider/platform references: [Azure Translator v3 multi-target translation](https://learn.microsoft.com/en-us/azure/ai-services/translator/text-translation/reference/v3/translate), [Azure Speech REST formats](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-text-to-speech), and [Supabase background-task lifetime limits](https://supabase.com/docs/guides/functions/background-tasks). Database leases and a supervised worker are used because an Edge background task alone is not a durable scheduler.
