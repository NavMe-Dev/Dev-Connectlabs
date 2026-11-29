# Reception homepage — 25 November 2026

Ordinary visits to `/experience` now open the reception landing requested in the
reference: the existing photograph, Connect Labs by Wexford caption and address,
Explore the Space and View Available Spaces actions, plus Ask Craig and the
existing MetaDigi/NavMe credit. The reception remains visible after the live 3D
connection is ready; entering the experience is an explicit visitor action.

The opaque reception layer covers the provider iframe throughout initial
loading, including its Powered by Matterport loading presentation. Explore
opens the 3D walkthrough first, with its reception preparation cover until the
viewer is ready. Visitors can switch to 2D and back using the same iframe.
View Available Spaces opens the existing directory with the Available
filter without requiring the 3D connection to finish. Ask Craig remains usable
on the landing. Replay Intro appears after entering the viewer.

The existing lossless viewport crops and early document preload are reused.
There is no new image, lossy compression, startup animation or separate SDK
connection. The homepage credit uses the existing responsive logo variants.
The underlying explorer is inert and hidden from assistive technology while the
landing is in front of it. Header language, theme and Admin controls stay usable.

Saved room/equipment links and explicit preview URLs keep their existing entry
behavior. Owner preview, publication errors and unpublished-building messages
also retain their existing behavior. No backend, publication, scan, camera or
inventory records were changed.

## Validation

- 504 unit tests, TypeScript and the production build passed.
- 35 distinct targeted browser checks passed: both home actions, persistent
  landing after SDK readiness, provider-loading occlusion, retained iframe,
  Ask Craig, shared links, Replay Intro, accessibility, seven languages, kiosk
  resets, pre-JavaScript painting, orientation and lossless image pixels.
- The final white caption and responsive desktop/phone layout were visually
  reviewed. Initial test failures were caused by treating the default public
  redesign as an explicit preview and by existing helpers skipping the newly
  required Explore action. Both were corrected before deployment.
- Three local production-build timing checks passed the existing 2,000 ms
  image-and-header budget with 4× CPU slowdown: desktop 1.78 s, phone 1.10 s,
  and the 4 Mbps phone profile 1.92 s. These are lab samples, not a universal
  bound on real network or provider connection time.

Release `b950c3e` was deployed to [ConnectLabs](https://connectlabs.navme.space/experience) on 25 November.
Both live desktop and phone flows passed then with the real model, unchanged iframe,
zero runtime errors and no backend writes. See the
[deployment and live verification](production-verification/20261125-reception-home/RELEASE.md).

The 27 November update changes Explore to enter 3D first. Current deployment,
served-asset checks, and the provider verification limitation are recorded in
the [3D entry release](production-verification/20261127-guided-camera-3d-entry/RELEASE.md).
