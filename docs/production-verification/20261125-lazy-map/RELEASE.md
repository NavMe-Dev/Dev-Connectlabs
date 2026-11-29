# Native 2D entry and lazy 3D release

Live at <https://connectlabs.navme.space/experience>.

- Application commit: `e51a32a3ed98804fa7941f96f19469c91cee7629`.
- Render deployment: `dep-dc3bjog473hc73fi1aug`, confirmed live at **2026-11-25 10:35:46 UTC / 16:05:46 IST**.
- 511 unit tests and 27 targeted browser checks passed. TypeScript, build, formatting and diff checks passed.
- All 108 checked served application assets and entry pages match the tested build.
- Real desktop (1440 px), phone (390 px) and phone landscape (844 px) checks passed with no page errors or attempted backend mutations. Tracking was disabled for the checks.

The reception homepage requests neither the 3D viewer component nor its provider document. Explore opens the native published floor plan, retaining the seven footer actions and separate map-style navigation. An explicit 3D action starts a single provider iframe, which is retained across repeated view switches. Search and the footer floor-plan action remain usable while the model initializes behind 2D.

Observed production timings include publication requests and network variation: entry actions became enabled in 4,022 ms on desktop and 2,423 ms on phone. The native plan appeared 853 ms / 549 ms after Explore, and entering a seven-character search while 3D loaded took 473 ms / 474 ms (including the scripted typing delay). After returning to 2D, the provider finished connecting in another 7,966 ms / 6,969 ms. These are observations from this run, not guarantees of total model-loading time. The reception photograph paints independently of publication and provider readiness.

The top page recorded one 76 ms long task on desktop and none on phone during the run; it did not wait for the model to accept search and view-switch input. The provider still loads its normal model and imagery; no visual-quality reduction was introduced.

Evidence: [validation](validation.json), [deployment](deployment.json), [served assets](served-assets.json), [real-provider checks](live/results.json), [desktop](live/1440-native-2d.png), [phone](live/390-native-2d.png), [landscape](live/844-native-2d.png).
