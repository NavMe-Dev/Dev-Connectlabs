# Google Photorealistic 3D Maps setup

ConnectLabs loads Google's official Maps JavaScript `maps3d` library in the browser. It never downloads, extracts or rehosts Google's 3D mesh. Native Google attribution and map controls remain part of the map element.

## Google Cloud configuration

1. Sign in to Google Cloud Console and select the project that will own ConnectLabs map usage. Do not reuse a server-side or unrelated application's key.
2. Open **Billing → My projects** and confirm that this exact project is linked to an active billing account. Google requires billing for a standard production Maps JavaScript API key.
3. Open **APIs & Services → Library**, search for **Maps JavaScript API**, open it, and choose **Enable**. The service name used by Google is `maps-backend.googleapis.com`; there is no separate unrestricted credential required for the `maps3d` library.
4. Open **Google Maps Platform → Keys & Credentials → Create credentials → API key**. Name it `ConnectLabs web maps`.
5. Edit the new key and set **Application restrictions → Websites**. Add only:
   - `http://127.0.0.1:5173/*`
   - `http://localhost:5173/*` only if that hostname is used
   - `https://connectlabs.onrender.com/*` after that site is approved for release
6. Set **API restrictions → Restrict key → Maps JavaScript API**. Do not authorize Places, Geocoding, Routes, server APIs, Android, or iOS unless a separately reviewed feature needs them.
7. Save and allow several minutes for the restriction and API enablement to propagate.
8. Open **APIs & Services → Maps JavaScript API → Quotas & System Limits** and set a reviewed quota alert/limit appropriate for expected traffic. Also create a Cloud Billing budget and notification thresholds. A budget alert is notification only; use quotas to constrain request volume.
9. Set `VITE_GOOGLE_MAPS_API_KEY` in the ignored local `.env`, then restart Vite. Do not paste the key into TypeScript, documentation, screenshots, tickets, or Git. For a future Render release, set the same variable in the service environment and rebuild because Vite variables are embedded at build time.

Verify the restriction before using the key:

- The credential shows **Websites** rather than IP addresses, Android, iOS, or unrestricted.
- Only the listed HTTP/HTTPS referrers are present.
- **Maps JavaScript API** is the only API restriction.
- Billing is linked to the same project in which the API and key were created.
- Browser Network tools show the Maps script request succeeding from `127.0.0.1`, while an unlisted origin is rejected.

The repository contains no Google key. Adding the variable to `render.yaml` only makes Render request it during setup; it does not deploy or change an existing service.

## Owner approval workflow

1. Open Admin Mode and **Building Experience** for 905 Pearl Park.
2. Enter the exact, owner-confirmed latitude and longitude for the intended building—not a district centroid or nearby address.
3. Tune the initial camera, fly-to camera and marker altitude in Preview.
4. Check the coordinate attestation, then enable Google Photorealistic 3D Maps and save.
5. Preview the published journey: exterior marker → building card → Level 7 → existing Matterport scan.
6. Test `/experience` while logged out on desktop and mobile before any deployment.

Google Maps must remain disabled until step 2 is complete. Saving camera values alone does not publish them: the owner must explicitly attest to the pin and enable Google Maps. The database rejects `google_maps_enabled=true` when verified coordinates are absent.

Unverified coordinates are not returned by the anonymous publishing RPC, and the database prevents an unverified map from being enabled. Google imagery coverage and appearance can vary by location and over time. If the API, key, configuration or imagery is unavailable, ConnectLabs displays the illustrative exterior instead; Level 7 and Matterport records are not recreated or changed.

Official references: [3D Maps overview](https://developers.google.com/maps/documentation/javascript/3d/overview), [camera controls](https://developers.google.com/maps/documentation/javascript/3d/camera-position), [camera animation](https://developers.google.com/maps/documentation/javascript/3d/animate-camera), [API key setup](https://developers.google.com/maps/documentation/javascript/get-api-key), and [API security best practices](https://developers.google.com/maps/api-security-best-practices).
