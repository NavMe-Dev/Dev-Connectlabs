# NavMe progressive loading

## A. Performance audit

ConnectLabs runs on React 19.3.1, React Router 7.18.5 and Vite 8.3.6. Render serves the SPA and its fingerprinted build assets. The public route resolves the approved Supabase publication and equipment inventory before rendering the floor explorer. The embed uses Matterport SDK 1.6.2 and one viewer instance for navigation on the selected scan.

The entry bundle contains seven translation catalogs totaling 824,187 bytes of source JSON and the authenticated Workspace entry. Before the first view, the intro can request the full-resolution reception photo and 2D floor plan ahead of their animation stages. The globe and Charlotte flyover already use separate imports. The latter starts after three seconds. The viewer streams the first panorama while the intro plays. A room link resolves the saved destination and can trigger an additional panorama download in that same viewer. The app uses system fonts and has no service worker.

The prior live cold-cache measurements were 13.5 MB phone, 12.7 MB tablet and 15.9 MB desktop with the intro. Skip Intro used 11.2 MB, 11.4 MB and 12.8 MB respectively. The phone L-2 link used 19.0 MB at entry and 20.4 MB 15 seconds later. The largest measured source was Matterport. The ordinary phone intro also requested a 1.64 MB reception image.

The first pass ranks locale and Admin code splitting first for startup across all routes. Intro asset scheduling is next for Skip Intro. Both preserve original content. Changing the Matterport startup sweep or the production CDN config carries a separate navigation or operational risk.

## B. Implementation

The visitor route now imports Admin only for authenticated workspace routes. English stays in the initial bundle. The other six catalogs load when selected or restored, before rendering the saved interface language. The intro requests the original reception image and floor plan when the city sequence starts. The interactive 2D map mounts on its first visit and remains mounted across later 2D and 3D switches. No dependencies changed.

The changes are in App.tsx, AdminApp.tsx, main.tsx, the i18n entry, PublicExperience.tsx and CinematicArrival.tsx. The branch includes targeted tests for locale parity, staged media and the existing navigation. If asset scheduling needs reversal, revert the rollout commit.

## C. Before and after

| Build artifact       |    Before |     After | Reduction |
| -------------------- | --------: | --------: | --------: |
| Initial JS, minified | 991.58 kB | 217.08 kB |     78.1% |
| Initial JS, gzip     | 306.86 kB |  63.23 kB |     79.4% |

These numbers are from production builds and refer to the entry chunk. They exclude other initial chunks and Matterport traffic. To capture live transfers and lab timings, run `node scripts/measure-experience-performance.mjs`. Use `--resources` for resource-level output, `--extended` for warm-cache and throttled phone checks, or `--long-room` for a five-minute room sample. `EXPERIENCE_CASE=phone:room` selects a single case. The interaction metric is a lab maximum from tested interactions. Field INP needs real visitor telemetry.

### Live cold-cache validation

Chromium tested the same production origin with fresh desktop, tablet and Pixel 7 profiles. MB counts completed compressed response bodies. The browser harness measured the first usable view after the intro closed. Each row is a lab sample. Map tiles and Matterport transfers can vary between samples.

| Scenario                                    |   Before |    After | Difference |
| ------------------------------------------- | -------: | -------: | ---------: |
| Phone, first 3D view with intro             | 13.26 MB | 12.30 MB |   −0.96 MB |
| Tablet, first 3D view with intro            | 14.33 MB | 12.36 MB |   −1.97 MB |
| Desktop, first 3D view with intro           | 16.35 MB | 14.74 MB |   −1.61 MB |
| Phone, first 3D view with Skip              | 11.37 MB |  9.19 MB |   −2.18 MB |
| Tablet, first 3D view with Skip             | 11.38 MB |  9.19 MB |   −2.19 MB |
| Desktop, first 3D view with Skip            | 13.47 MB | 11.58 MB |   −1.89 MB |
| Phone, L-2 direct room | 20.83 MB | 20.82 MB | −0.01 MB |
| Phone, L-2 after 30 seconds of look-around  |        — | 22.87 MB |          — |
| Phone, L-2 lab LCP                          |        — |   4.12 s |          — |
| Phone, L-2 lab CLS                          |        — |    0.075 |          — |

The phone Skip transfer attributable to ConnectLabs fell from 3.07 MB to 0.88 MB. The phone shell at the visible intro used 0.75 MB before and 0.76 MB after. ConnectLabs transfers on the matched L-2 run fell from 1.73 MB to 1.50 MB. The separate L-2 timing sample opened at 18.28 MB, showing normal third-party transfer variation. It did not include a qualifying interaction for INP. The 6–8 MB mobile 3D target, 2.5 s LCP target and 10–14 MB 30-second room exploration target remain open. Five-minute, warm-cache, throttled 4G, physical Android, field INP, and active room-to-room transfer measurements remain outstanding.

## D. Visual verification

All 459 unit tests passed. Browser tests verified all seven locales, Admin route protection, original intro staging, 2D and 3D equipment navigation, a retained viewer, and reduced-motion room links. Model assets, camera destinations, image sources and styling are inherited from the baseline. Matched live desktop reception captures were pixel-identical. The original image measured 1672 × 941 in both runs and shared the same SHA-256. The actual Matterport viewer connected after the captured scene in both builds. This compares one production frame. It does not certify every visual frame or physical device.

## E. Platform limits

Render serves fingerprinted assets and revalidates HTML. The deployed service currently sends browser max-age zero and a 300-second shared-cache TTL. Its release invalidation and the app's one-time stale-chunk recovery already exist. The cache rules in the checked-in blueprint are a separate hosting configuration.

Matterport's Embed SDK owns panorama, mesh and texture delivery. This pass leaves its URLs, camera instructions, streaming behavior and identity with the provider. [Matterport Embed SDK documentation](https://developers.matterport.com/overview/).
