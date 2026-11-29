# Initial English Female production release — 27 November 2026

The production dashboard integration is deployed for **ConnectLabs QA Tour 2711-1549**. Three real Chatterbox recordings and their synchronized captions are uploaded to private production Storage. The tour remains a draft until the administrator listens, approves each recording and explicitly publishes it in the normal signed-in dashboard. No owner session, password or token needs to be shared with the coding agent.

## Administrator review and publication

1. Open [production Guided Tours](https://connectlabs.navme.space/admin/guided-tours), sign in normally and select **ConnectLabs QA Tour 2711-1549**.
2. Open **Narration**. The prepared C-3, paintaing and R705 English Female recordings import automatically through the existing owner-authorized media registration and verification flow. **Load prepared narration** retries that operation if needed. It does not regenerate speech or approve recordings.
3. Select each stop and **English / Female**, play its entire recording, inspect the synchronized captions and stored voice-rights evidence, and confirm the rights/content review checkboxes. Click **Approve narration** separately for each exact recording.
4. Save staged media bindings if prompted. Run **Check publication readiness** with English Female selected. Other language/voice variants are optional; panorama, saved camera sequence, location, media and narration approvals remain required.
5. Preview the saved tour on a WebGL-capable device. Confirm camera movement, narration timing, subtitles, transition order and completion. Then use the separate final publication confirmation.
6. After publication, open [the visitor experience](https://connectlabs.navme.space/experience) in an incognito browser. **Start Guided Tour** must explicitly show English Female and start C-3 → paintaing → R705. All seven interface language options remain available without implying that other narration recordings exist.

Saving scripts or changing their hashes invalidates the prepared recording match. A changed script requires replacement audio and new review. Publication is never an import side effect.

## Actual recordings and commercial voice source

The existing saved English scripts were used verbatim. No new room facts or stop names were invented. Final files are exclusively under `artifacts/guided-tour-english-release/licensed/`; earlier VCTK draft artifacts are historical and were not uploaded as this release.

| Stop | MP3 duration | MP3 bytes | Caption cues |
| --- | ---: | ---: | ---: |
| [C-3](../../artifacts/guided-tour-english-release/licensed/c-3/female.mp3) | 12.504 s | 125,280 | 2 |
| [paintaing](../../artifacts/guided-tour-english-release/licensed/paintaing/female.mp3) | 25.968 s | 259,920 | 4 |
| [R705](../../artifacts/guided-tour-english-release/licensed/r705/female.mp3) | 24.744 s | 247,680 | 4 |
| Total | 63.216 s | 632,880 | 10 |

All three files came from fresh local Chatterbox inference with one model load. The replacement reference is newly synthesized **Flite v2.2 CMU-US-SLT** stock speech, bound to SHA-256 `1940ad28b7ea7143f9338ff80aaf99d052479d5654853fa38d8ee9278b841907`. Its official distribution and voice-source notices expressly allow commercial use. It replaces the VCTK profile whose separate voice rights were unresolved. This is a documented technical permission basis, while administrator listening and project publication approval remain separate.

The [licence review](ENGLISH_FEMALE_STOCK_VOICE_LICENSE.md) records the pinned official sources and all conditions. Public [narration notices](https://connectlabs.navme.space/legal/guided-tour-narration-notices.txt) retain the Flite/CMU and Chatterbox notices, describe the modifications and disclaim endorsement. The engine/model/dependency findings remain in [the local integration report](LOCAL_AUTOMATED_NARRATION_QA.md). No model runtime or voice reference is shipped to visitors; they receive stored MP3 and captions.

MP3 gapless decoding, exact file/reference/script hashes, acoustic screening and caption bounds passed. Offline ASR character error rates were 0.000, 0.012 and 0.009 respectively. Recognition discrepancies are listening-review flags, not a naturalness certification. Human listening, pronunciation and caption synchronization review are still required.

## Production resources and storage

| Resource | Result |
| --- | --- |
| Existing Supabase project | `mrlljcfrybwwhdcbouqr` |
| Existing tour | `3fbdff56-d7fc-4324-a69c-03b4562c2be5` |
| Preserved draft snapshot | Revision 145; draft version `9bf20393-d657-4562-888c-f52b770dc8d4` |
| Existing Render service | `srv-dbngu5qjnfac73cbkc10`, confirmed MetaDigi Labs workspace |
| Frontend source | `d46911cca6f3c02464b0288b0da020cf1c988c64` |
| Initial frontend deploy | `dep-dc4ricq9lscs73eoag8g`, live at 17:09:31 UTC |
| Media Edge Function | `guided-tour-media` ACTIVE v11; bundle SHA-256 `36e76910cdb43c919589dcf8bb8cf833932de6c33dfe6d6211fa964c876b05dc` |
| Prepared release | `c87c7e831e09afee021f` |
| Database migration | **None added or applied for this release** |
| Azure/provider activation | Remains disabled; no paid generation or translation request |

The existing private `guided-tour-drafts` bucket contains three MP3s, three WebVTTs, three caption JSON files and one active prepared manifest. All nine immutable file checksums were verified after upload. The object prefix is:

```text
4db5f210-a003-4408-abfd-dfbf3beb94ad/3fbdff56-d7fc-4324-a69c-03b4562c2be5/prepared/c87c7e831e09afee021f/
```

The only bucket configuration change was adding `text/vtt` to the existing draft bucket's allowed MIME types. Both existing buckets remain private. No new table, duplicate translation/media/review structure or SQL migration was needed. The earlier separately approved generation-job migration remains unchanged and must not be reapplied.

Media records are registered by the actual owner when they open Narration. The agent's production upload did not create a review, pretend to be an owner or insert media approvals. The importer checks current saved English script hashes, strict generated object paths, MP3 bytes/checksum/duration and matching WebVTT/JSON before registration. Encoded traversal, query/fragment syntax, controls and malformed segments are rejected before privileged downloads (36 attack combinations covered). It uses existing guarded RPCs, matches the complete stop/language/voice/media identity during duplicate recovery, rejects duplicate manifest audio paths and never calls publish. Missing prepared manifests use the pinned SDK's NoSuchKey classification so unrelated tours retain normal manual-media behavior. Subsequent review uses `guided_tour_reviews`; publication uses existing immutable tour versions.

## Verification results and limits

- **811/811 unit tests passed** in the isolated release checkout with public fixture configuration; production build and strict Edge type checks passed.
- **8/8 Chrome browser scenarios passed**: actual licensed MP3 decoding/listening UI, separate fixture approvals/publication, explicit English-only availability, three-stop completion, mobile/tablet/desktop/kiosk controls, one player/viewer and launcher pointer hit-testing. Auth, database and Matterport in those scenarios are fixtures; they are not live administrator review or real 3D playback results.
- **33 production security/frontend checks passed**: owner authentication required, invalid tokens rejected, foreign origins denied, all anonymous draft audio/caption/manifest probes denied, anonymous published list empty until owner publication.
- Snapshot comparison preserved **2 tours, all 146 existing version document/manifest fingerprints, all 25 captured RLS policies**, stop order, viewpoints and full saved camera sequences. RLS remains enabled on all ten guided-tour tables and Storage objects. Before owner import there were zero media/review rows; they are deliberately created through the owner's normal workflow.
- Generation was local, with no Azure or external speech/translation API use. Visitor code uses stored selected-variant playback, next-stop prefetch, one audio player and the existing Matterport SDK instance. The Mac is unnecessary after upload.

Real production owner review, media registration/approval, publication and post-publication incognito playback remain pending. This environment's available Chrome reports WebGL1/WebGL2 unavailable, so actual Matterport rendering, saved camera movement and physical-device mobile performance cannot honestly be certified here. Production high-concurrency results are also not claimed; [the existing controlled load-test report](AUTOMATED_NARRATION_LOAD_TESTING.md) documents what has and has not been measured.

Evidence is in [audio-verification.json](../../artifacts/guided-tour-english-release/licensed/audio-verification.json), [production-storage-upload.json](../../artifacts/guided-tour-english-release/production-storage-upload.json), [production-readonly-verification.json](../../artifacts/guided-tour-english-release/production-readonly-verification.json), [public-player-browser-qa.json](../../artifacts/guided-tour-english-release/public-player-browser-qa.json) and [owner-review-ui-fixture-qa.json](../../artifacts/guided-tour-english-release/owner-review-ui-fixture-qa.json). These artifacts distinguish technical permission from human approval.

## Rollback

No database down-migration is needed. Do not delete or restore whole tour tables, reset approved records, or overwrite immutable versions.

1. Restore the previous Render deployment `dep-dc4poagae00c73e0scd0` / source `cced4818eca87167d516be8e86b219c8752f8ae0` using the existing service's rollback action. Confirm its static assets and routes are live.
2. If the new importer must be removed, deploy the saved **media v7** source bundle in `artifacts/guided-tour-english-release/previous-media-v7.json` under the same function name, keeping the existing custom authentication/public playback behavior. Edge redeployment creates a new version; do not infer that version numbers can be decremented.
3. Keep the private prepared files and existing media/reviews as retained evidence; disabling the importer or removing the private prepared-manifest pointer is enough to stop further imports. Do not delete recordings that an owner has since reviewed or published.
4. If the owner has published and needs to withdraw the tour, use the existing **Unpublish** action. It preserves the draft and version history. Do not change published-version JSON directly.

The rollback targets were captured before deployment. A destructive production rollback was not performed as a test. Re-run negative authentication/private-Storage probes after any rollback, and leave Azure/paid provider gates disabled.
