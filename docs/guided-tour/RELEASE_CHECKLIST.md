# Guided Tour release checklist

Current state: **hold for client and engineering review**.

- [x] Reuse existing scan, iframe, SDK, and navigation arrival checks.
- [x] Draft the exact 16-stop sequence, with English and six draft translations.
- [x] Preserve all 16 positions when locations or translations are pending; never guess or silently skip a panorama.
- [x] Require explicit per-stop placement review; expose camera framing, arrival duration, settling pause and narration pan controls.
- [x] Browser voice development preview with subtitles and automatic progression.
- [x] Local admin draft editor and viewpoint capture option.
- [x] Additive schema and rollback proposals; isolated SQL tests pass.
- [ ] Approve the walkthrough, all seven translations, and audio descriptions.
- [ ] Verify and approve every stop viewpoint, artwork attribution, tenant/privacy scope, and equipment claim.
- [ ] Supply or approve all seven recorded narration tracks and timed captions.
- [ ] Author and review camera cues on the live Matterport model.
- [ ] Complete database-backed draft saves, media approval, publish/rollback RPC, version pinning, and privacy-safe analytics.
- [ ] Security review for RLS, storage, and anonymous public reads.
- [ ] Test iOS, Android, tablet, desktop, reduced motion, and real SDK playback.
- [ ] Obtain explicit approval before applying a production migration or deployment.

Rollback proposal: [`rollback-narrated-guided-tour.sql`](../../scripts/rollback-narrated-guided-tour.sql). The script is manual and destructive for tour records. Archive any media first; it leaves a populated private bucket intact. Existing Matterport rooms, markers, occupancy, and legacy tours are not altered by the proposal.
