# Matterport local integration check — 6 November 2026

Origin: http://127.0.0.1:5173
Model: 3fQTGVuERsL (905 Pearl Park)
No Render deployment performed. The key remains in ignored .env; no key is recorded here.

## Live results

The configured VITE_MATTERPORT_SDK_KEY is present. The iframe includes applicationKey and the official @matterport/sdk initializer connects to that existing iframe. No static image or simulated 3D viewer is substituted.

Earlier attempts failed with a sanitized `KeyReferrerMismatchError` and an unrecognized-application response. After the Matterport application and allowed-origin settings were corrected, Vite was restarted and the exact requested command was rerun in normal Chrome:

```sh
node scripts/probe-matterport.mjs --headed
```

The current result is successful:

```text
connected: true
phase: PLAYING
Pointer API: available
Tag API: available
Renderer raycast: passed
temporary SDK tag add/observe/remove: passed
native tags returned by this model: 0
```

The temporary tag used a real position returned by `Renderer.getWorldPositionData`; no coordinate was invented. It was observed through `Tag.data` and removed before the browser closed. The same lifecycle passed at 390 x 844. At that time, the only console error was the local app's missing `/favicon.ico` (HTTP 404), which was unrelated to Matterport authentication or SDK operation.

Production-readiness update: `/favicon.ico` is now present and returns HTTP 200. The same SDK/raycast/tag lifecycle also passed from the genuine document origin `https://spatialstudio.navme.space`, confirming that origin is authorized for the configured Matterport application key. A separate real Supabase workflow persisted the marker, company and occupancy, restored them after refresh and a fresh login, and passed on desktop and 390 x 844 mobile.

The original viewer **without applicationKey** also renders the actual 905 Pearl Park walkthrough. Native dollhouse, floorplan, Explore 3D Space and measurement controls are present. Previous automated native mode-button clicks timed out, so those individual mode transitions are not reported as automated passes.

A forced software graphics configuration caused WebGL initialization errors in an earlier run; normal Chrome with default graphics settings rendered the model. Use --headed/default graphics for further local diagnostics.

## Adapter improvements completed

- Connection status, bounded timeout, retry, and explicit native viewer fallback.
- Redaction of SDK application keys in displayed errors and probe output.
- Abort cleanup, observable cleanup, and disconnection of late SDK connections.
- Desktop/mobile click or tap placement through Renderer.getWorldPositionData, without supplying an invented plane or XYZ values. Pointer.intersection remains available as a fallback.
- Placement remains disabled unless the real SDK connects and provides the required capabilities.
- Existing marker popups, owner panel and Supabase storage paths are preserved.

Unit tests exercise connection cleanup, timeout/abort, key redaction and supported raycast use with isolated SDK test doubles. The current live probe additionally verifies those capabilities against the real model.

## ConnectLabs workflow verification

The existing dashboard was tested without rebuilding it. An isolated browser API fixture supplied a building, floor, office, company, occupancy and saved scan while the iframe and SDK remained live. This verified:

- real model surface placement and custom SDK tag rendering;
- office/company quick popup;
- owner details drawer;
- marker restoration after reopening the editor;
- the same restored-marker, popup and drawer flow at 390 x 844;
- no horizontal overflow on desktop or mobile.

NavMe-2.0 persistence was verified separately with the existing transactional authorization suite. It inserted, read after save, updated and re-read marker XYZ/details under the authenticated single-Superadmin RLS policies, then rolled back. A follow-up query confirmed zero test users, buildings and markers remained. No unrelated Supabase data changed.

The browser workflow used an isolated API fixture because no reusable test-account credentials were provided. A final manual check with a signed-in real account is still appropriate before release to confirm the full browser-to-Supabase round trip in one session. This does not block the verified SDK connection, real placement, UI behavior, or database persistence paths.

Final repository checks: 24 unit tests passed, the production build passed, formatting passed, and `git diff --check` passed. No Render deployment was performed.

Official references: [SDK setup](https://matterport.github.io/showcase-sdk/sdk_tutorials_package.html), [Pointer](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/pointer.html), [Renderer](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/renderer.html), [Tag](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/tag.html).
