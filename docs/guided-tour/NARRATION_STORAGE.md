# Guided tour narration and public playback

The shared draft and publication migration is additive and remains subject to the production release review. These files do not approve recordings, import the configured tour, or deploy an Edge Function automatically.

## Private recordings

`guided-tour-drafts` contains administrator uploads. `guided-tour-published` contains immutable, checksum-named copies made by the verification service. Both buckets remain private. The existing `guided-tour-audio` bucket is retained for compatibility.

An owner uploads a new object path rather than replacing an approved file. The browser computes SHA-256, decodes the supported container, and registers the current saved stop, language, voice, exact UTF-8 script hash, measured duration, timed captions, source, usage-rights evidence, and attribution. The server independently binds registration to the saved draft. Registration alone establishes neither verification nor approval.

The `guided-tour-media` Edge Function downloads the actual private bytes, verifies SHA-256, decodes every supported WAV sample, checks duration and caption bounds, and writes an immutable private publication copy. Its service-only database receipt includes the actual byte count and the verified copy path. An idempotent retry verifies an existing copy by checksum; it never overwrites that copy. The verification receipt does not approve content.

The initial trusted decoder supports PCM and IEEE-float WAV recordings up to 30 MB. Compressed MP3, AAC, and Ogg files require conversion to WAV before upload. Container metadata alone is not accepted as proof of a playable compressed recording. Adding another decoder requires independent byte-level verification and tests.

The administrator listens to the exact uploaded recording and confirms review of the script, translation, pronunciation, voice, captions, and usage rights before approving. Approval records the actor, time, content revision, script checksum, localized-content checksum, recording checksum, and caption checksum. Changing the script invalidates the existing recording binding. Changing a title, description, or audio description requires an explicit content review; it does not require resynthesizing an unchanged spoken script. Replacement recordings use fresh paths. Timestamped camera cue approvals also bind to the exact asset ID, audio checksum, and script hash.

`NarrationApprovalPanel` shows the seven-language, two-voice matrix and offers script/content review, local draft generation when available, private playback, upload/replacement, caption review, byte verification, and explicit approval. Native browser speech and development audio remain previews. Existing local model/source notices are in [VOICE_MODEL_LICENSES.md](VOICE_MODEL_LICENSES.md); those notices do not automatically approve a recording for publication.

## Edge Function contract

Deploy `guided-tour-media` with gateway JWT verification disabled because approved public playback must support anonymous visitors. The handler independently authenticates every administrative POST with `auth.getUser` and exact building ownership, then reads the asset or scan through the caller's RLS context. Public GET requests pass a separate publication/version/asset membership check.

| Request                                                      | Purpose                                                                 |
| ------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `POST {action:"verify",assetId}` with owner JWT              | Verify registered private recording bytes and copy them privately.      |
| `POST {action:"verify-model",scanId,modelId}` with owner JWT | Obtain a trusted model panorama catalogue from Matterport's server API. |
| `GET ?version=<uuid>&asset=<uuid>`                           | Stream only an approved asset allowed for that published version.       |

Required server-side configuration uses the existing project: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `ALLOWED_ORIGINS`. No service key is included in browser code or media URLs. The project runtime normally provides the Supabase variables; confirm their availability during the reviewed release.

Trusted model verification additionally needs existing authorized `MATTERPORT_API_TOKEN_ID` and `MATTERPORT_API_TOKEN_SECRET` credentials. The verifier calls Matterport's documented Model API endpoint with server-side Basic authentication and obtains Showcase-tagged locations. It never accepts a browser-supplied list as trusted verification. Missing credentials, denied access, an unsupported response, or an API/SDK identifier mismatch leaves publication blocked. The code does not enable a subscription or buy API access. Check the existing account's access before configuring this optional verifier.

Matterport references: [Model API overview](https://developers.matterport.com/api/model/overview/), [sample location queries](https://developers.matterport.com/api/model/samples/), and [SDK Sweep data](https://developers.matterport.com/reference/sweep/). The live SDK and authoritative API identity mapping still require a successful integration check for the intended model.

## Published playback

`loadPublishedGuidedTour` uses the anonymous visitor client and the server's deliberate public projection. A missing publication returns `null`; there is no local draft or reference-template fallback. Only the explicitly published language/voice variants appear in the player.

`PublishedGuidedTourPlayer` pins its immutable manifest, uses the existing tour controller and recorded narrator, and delegates movement to the existing viewer's single SDK connection. Switching narration variants uses the pinned content. Editing an administrator draft does not replace an active visitor session.

Audio requests go through the checked Edge streaming endpoint. Each request revalidates version visibility, approval, revocation, and asset membership, then verifies downloaded bytes against the approved checksum. Responses use `Cache-Control: no-store`; storage paths and service credentials are not exposed as public audio URLs. Normal unpublication preserves already pinned sessions as specified by the database policy. Urgent revocation denies subsequent byte requests and is checked by the player every 15 seconds and on focus/online events through the small `guided_tour_public_status` response. Already downloaded audio cannot be recalled; an offline visitor cannot receive a new revocation signal until connectivity returns.

## Validation and limits

The centralized readiness library uses the same complete draft for header, Quick Setup, stop status, and full preview. It distinguishes captured/reviewed viewpoints, valid camera sequences, location readiness, trusted sweep verification, and approved narration variants. One reviewed capture is valid for a single-point stop. Server publication independently validates the persisted document and current database/storage state; client readiness cannot authorize publication.

Unit coverage includes exact SHA-256 revisions, lossless draft/bin materialization, location/count parity, missing and revoked assets, multilingual variant requirements, script/content/caption checks, actual WAV decoding, owner denial, forged checksum denial, private-copy receipts, public revocation, immutable manifest projection, and selected-variant playback. These deterministic tests do not establish that the configured production draft was recovered, that narration was approved, or that a live Matterport model was successfully verified.
