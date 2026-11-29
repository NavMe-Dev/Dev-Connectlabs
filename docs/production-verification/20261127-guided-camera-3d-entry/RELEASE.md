# Guided camera sequences and 3D entry release

Live at [ConnectLabs](https://connectlabs.navme.space/experience).

- Application commit: `ae122d14257381d7ff624112dc09ce9347faa816`.
- Render deployment: `dep-dc4iou0473hc739kug00`, confirmed live at **2026-11-27 07:09:02 UTC / 12:39:02 IST**.
- Target: the existing ConnectLabs static site in the user-confirmed MetaDigi Labs Workspace, deployed automatically from `main`.
- Validation: 639 unit tests in 78 files; 52 distinct targeted browser cases; TypeScript, production build, formatting, and diff checks passed. The existing bundle-size advisory remains.
- All 110 served asset and entry-route checks match the tested local production build, including `/experience/` and `/admin/guided-tours`.

Explore the Space now selects the 3D walkthrough immediately. View Available Spaces continues to open the filtered 2D directory. The editor includes Deleted bin restore/permanent deletion, single-view Quick setup, and optional flexible camera sequences. Release review corrected native-speech camera timing and repeated-pose zoom inheritance, with regression coverage.

The live anonymous browser check used real publication data and provider responses with tracking disabled. Desktop Explore entered 3D with one provider iframe; switching to 2D retained that iframe. Available Spaces opened filtered 2D on desktop and phone without a provider request. These three flows passed with no runtime errors or attempted backend writes.

Matterport requested human verification during the desktop Explore check. The verifier recorded it without interaction or bypass and stopped further provider attempts; phone Explore was explicitly skipped. Real-model SDK connection, advanced camera movement, and full narration playback therefore remain unverified by this release check. Isolated browser tests cover the phone entry behavior and camera sequences separately.

Drafts remain scoped to the current browser origin, administrator, scan, and model. Export a localhost draft and import it while signed in on the live site to preview that same content there. Deployment does not transfer local storage or publish a draft to visitors. No database migration, domain change, service configuration change, or public tour publication was performed.

Evidence: [deployment](deployment.json), [served assets](served-assets.json), [live browser report](live/report.json), and [camera sequence QA](../../guided-tour/CAMERA_SEQUENCE_QA.md). Reproduce the live entry check with `node scripts/verify-3d-entry-release.mjs` using fresh anonymous contexts; stop if the provider requests human verification.
