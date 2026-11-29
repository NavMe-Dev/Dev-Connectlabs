# Guided tours: browser speech publishing — 28 November 2026

The normal workflow is **add stop → capture location → enter description → configure camera → preview → publish**. Descriptions autosave to Supabase. Browser-speech tours have no mandatory Narration tab, media uploads, generated captions, worker dependency or recording approval.

Select **English browser speech** in the editor. The saved draft explicitly uses `playbackMode: "browser-speech"`; the immutable public manifest carries the same mode. Preview and visitor playback use the existing `createSpeechTourNarrator` and guided-tour controller. Samantha is preferred; other known English female voices and suitable English device voices are fallbacks. Camera and narration completion both gate advancement. Pause, resume, replay, previous, next, mute and exit remain available. If speech is unavailable, the description remains visible with a Continue without voice action.

## Production deployment

- Frontend: `b3d061696321b9e4019c8400f6598c01d5898023`, Render deployment `dep-dc4te6g473hc73a3tkmg` is live.
- Existing Supabase project: `mrlljcfrybwwhdcbouqr`.
- Server migrations replace validation, public manifest projection and public availability checks. No tables or policies were added or changed.
- Generation API and worker bridge v7 reject browser-speech generation requests and exclude browser-speech drafts from automatic queue scans.
- Existing recordings, translations, approvals, buckets and seven-language website localization are preserved. Recorded playback still requires genuine approved media and rights verification. No missing recording is marked approved.

## Current C-3 publication

Published `connectlabs experience`, tour `430d873c-9d7b-41ce-a445-3caef5a958ee`, revision 34, as version 35 (`5b4f85e6-a971-40b2-a0c2-6c76601bd3c6`). The latest saved tour contained one active stop, C-3; concurrent administrator edits and removed stops were preserved.

C-3 retains its existing 431-character English description, saved viewpoint and 360-degree camera sequence. Publishing used the existing owner-authorized, revision-checked RPC. Production validation returned **ready=true, required_assets=0, approved_assets=0**. The anonymous public manifest contains the description and script hash, with no audio asset/storage reference. Anonymous public list and availability RPCs return this published tour and `available=true`.

Open [the public experience](https://connectlabs.navme.space/experience), choose **Explore the Space**, then **Start Guided Tour**.

## Verification

- Production frontend build passed; 827 unit tests passed.
- Isolated real SQL regression verifies that browser speech skips only recorded-media requirements, keeps location/camera blockers, rejects empty descriptions, and denies anonymous publication.
- Fresh desktop and mobile-sized browser contexts exercised browser speech, pause/resume, previous/next and exit without audio-asset or generation requests. These deterministic interaction tests mock speech events and Matterport navigation; they are not physical-device listening tests.
- Anonymous production reads confirm publication and availability without media assets. The live page exposes the tour launcher.
- A separate real production desktop run spoke all four saved C-3 sentences with Samantha, recorded four speech start/end event pairs, completed the camera sequence and reached **Tour complete**. It made zero media-storage or generation requests and produced no browser errors.
- Fresh anonymous production Chrome contexts on desktop and mobile emulation reached the actual C-3 Matterport viewpoint and emitted real Web Speech `start` events using Samantha (`en-US`). No media-storage or generation requests occurred. Physical iPhone/Android listening has not been verified.
- The live check exposed missing `public_published` fields in the intentionally restricted public data projection. The visitor loader now restores the publication fact for rows returned by that authoritative public-only RPC; administrator previews and explicit private flags are unchanged. This fixed public navigation before speech starts.

No Azure integration, new paid service or speech-generation worker is needed for this playback mode. Historical recording-generation evidence remains in `artifacts/guided-tour-autospeech`; it is not a publishing prerequisite for browser speech.
