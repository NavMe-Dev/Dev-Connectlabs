# Search Spaces refresh

Frontend update for the Public Experience, 12 November 2026.

- Search icon, clear action, consistent field spacing and separated count badges.
- All inventory categories and occupancy/equipment filters remain visible in wrapping grids, without horizontal scrolling.
- Amenities is a visitor filter derived from existing Common rooms and exact facility types (lobby, conference, cafe, wellness, phone, restrooms, shared work and collaboration). It does not create or persist an inventory category. Counts follow the existing public visibility rules.
- Compact space cards and a taller mobile search sheet retain the equipment accordions and existing navigation. The sheet reserves space for the header, view controls and bottom actions.
- Light/dark themes, keyboard focus, clear search and translated Amenities labels in all seven locales.
- The public floorplan uses an inset visual border so its measured SVG viewport matches its camera fitting dimensions.

No database, publication, occupancy, equipment, viewpoint, marker, SDK lifecycle or authentication changes.

Verification: TypeScript/production build and 189 unit tests passed. Thirteen distinct browser checks passed, including desktop/mobile search, light/dark filters, equipment associations/navigation, category persistence in isolated fixtures, retained iframe and saved room navigation. Stale assertions for the existing top-right branding and Dollhouse-only automatic fitting were updated; native SDK Floorplan preserves its camera. Existing build chunk-size advisories remain. ESLint is not configured in this repository.

Read-only integration against actual published data passed at 1920 × 1080 and 390 × 844: SDK connected to `dAEG5d4UhFo`, 51 spaces, 4 Amenities matches and 19 visible equipment items. No backend mutation requests were sent. These are visibility counts at verification time, not total database inventory.

## Filter clarity update

The Public Experience now starts with two separate views: **Spaces** and **Equipment**. Equipment is no longer presented as an occupancy status. Switching to Equipment hides room-only filters and shows all visible equipment independently of the remembered space filters. Returning to Spaces restores those selections.

Spaces has two explicitly labelled groups:

- **Space category** → **Any category**, Lab, Office, Support / circulation, Amenities (plus any existing custom categories).
- **Availability** → **Any status**, Occupied, Available, Reserved.

Amenities replaces the visitor-facing Common grouping and includes shared facilities previously also counted under Support. Each space is counted in only one visitor category. Inventory categories and records are unchanged; Admin continues to use its original categories. Category counts respect search and availability, and availability counts respect search and category. View totals at the top stay separate from the filtered result count. Reset Filters clears the current view's filters/search.

The duplicate floating availability controls are hidden while the panel is open. Outside the panel, their public reset label is also Any status. On mobile, the lower view-mode dock temporarily hides while searching to leave more room for results; the top 3D/2D controls, close button and Ask Craig remain accessible. Closing search restores the dock. All filter choices remain visible without horizontal scrolling, with existing themes and occupancy colors.

Verification for this update: TypeScript/production build and 191 unit tests passed. Eight browser checks passed, covering category/status combinations, empty results, reset, remembered selections when switching views, exclusive Amenities counts, equipment details/navigation, and retained room navigation. `scripts/verify-search-ux.mjs` uses actual published data and the live SDK, blocks backend mutations, and captures desktop/mobile light/dark screenshots. It confirms 51 spaces, 13 available labs and 19 equipment items at verification time, with the same iframe retained.
