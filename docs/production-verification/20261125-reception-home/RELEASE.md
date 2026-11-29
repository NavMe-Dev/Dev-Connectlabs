# Live reception homepage — 25 November 2026

[ConnectLabs](https://connectlabs.navme.space/experience) opens on the requested
reception landing. Application commit `b950c3e2d89f3dcc2d4ec3586a3984cf14710a5b`
was published by Render deploy `dep-dc39nae8bjmc73biu950`, which reached `live`
at 08:26:36 UTC. [Deployment metadata](deployment.json).

The photograph and caption remain visible while the provider loads and after
the 3D connection is ready. The opaque homepage covers the initial Powered by
Matterport presentation. Explore the Space enters the existing viewer; View
Available Spaces opens the directory with its Available filter. Ask Craig,
language, theme and Admin remain available. Replay Intro appears after entry.

## Live verification

- All 107 checked HTML, JavaScript, stylesheet and reception asset responses from
  the public domain match the tested build. [Served-file hashes](served-assets.json).
- Fresh visible Chrome sessions at 1440 × 900 and 390 × 844 displayed the complete
  homepage while the real published model was still connecting. Its opaque
  reception layer covered the full viewport above the iframe. The initial home
  was observed after 1.76 s and 1.85 s in these unthrottled browser checks.
- The real SDK connected after 9.27 s and 9.31 s. Desktop retained the homepage
  after connection, switched all seven languages including Arabic RTL, opened
  and closed Ask Craig, and entered the existing 3D iframe through Explore.
  Complete 2D/3D switching retained that same iframe.
- Phone opened Available Spaces while the SDK was still connecting, retained
  the Available filter and the same iframe, and subsequently connected normally.
- Both sessions passed with zero runtime errors and zero backend writes.
  [Live browser results](live-browser.json).

Local validation passed 504 unit tests, TypeScript, the production build and 35
distinct targeted browser checks. The final white-caption layout was visually
reviewed on desktop and phone. Three local throttled production-build timing
checks retained the two-second image/header budget: 1.78 s desktop, 1.10 s phone
and 1.92 s on the 4 Mbps phone profile. [Timing samples](local-performance.json).
Those lab values and browser-emulated phone checks do not establish a universal
network bound or physical-device certification.

The prior multilingual, analytics and viewer recovery release remains in place.
No backend schema, application configuration, publication, scan or inventory
records changed in this release. The unrelated manual relink SQL remains
uncommitted and was not executed. [Screenshot hashes](screenshots.json).
