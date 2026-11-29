# Experience features in Admin

Admin (`/admin` and `/editor`) now uses the Experience navigation and arrival
presentation while retaining its authenticated inventory and editing tools.

- Admin uses the same floating Experience shell, header treatment, responsive
  breakpoints, right-side **3D / 2D / Search** switcher, direction/zoom pad,
  bottom tool dock, **Ask Craig** action, and MetaDigi credit. Admin-only
  **Edit Spaces** and account actions stay in the shared header; on phones they
  collapse to icons so they do not create a separate Admin layout.
- The existing Pearl workspace offers **Replay Intro** in the shared header and
  **Home** inside the Admin account drawer. Home has **Explore the Space** and
  **View Available Spaces**; the latter opens Admin's Available filter. Admin
  still opens directly into the editor. The geographic introduction is
  available only for the existing configured Pearl property.
- Viewing controls persist across the model and the 2D drawing. Desktop arrows
  and zoom operate on the active surface. Full View includes the header, search,
  and controls. Switching views keeps the connected iframe.
- The model's **View Floor Plan** action retains native Matterport floorplan
  mode; **2D** opens the editable drawing. The persistent footer can return to
  the walkthrough and open Accessibility or Guided tours from the drawing.
- Global search covers the authenticated workspace's active rooms, companies,
  amenities, and equipment across floors and scans, including unpublished
  records. Its discovery console uses the same right-side placement, responsive
  width, compact filters, large-screen two-column results, and adjacent view
  switcher as Experience. Selecting a result uses its validated scan
  association. Existing current-scan filters, archived rooms, and editing
  actions remain.
- Room navigation uses the existing photographic arrival, real saved capture,
  cancellable look-around, **Look left**, **Look right**, and **Saved view**.
  Initial panorama checks and blank-render recovery apply in Admin too.
- Sharing appears only after arrival for explicitly published rooms/equipment
  with published ancestors. Admin links use stable IDs and resolve through the
  existing anonymous Experience publication rules. Private owner fields are
  never embedded in links.
- Editing cancels automatic camera work and disables competing presentation and
  navigation actions. Native manual movement remains available for placement.
- Existing languages, Arabic layout, themes, reduced motion, responsive tools,
  tours, accessibility, and owner management flows remain available. **Home**
  is translated in all seven catalogs. Admin's Ask Craig shortcut opens the
  owner's existing enquiry management.

No database schema, publication settings, hosted inventory, or deployment is
changed by this implementation. Browser regressions use isolated auth, API, and
Matterport fixtures; they do not certify live provider texture quality.

Focused browser coverage lives in `tests/admin-experience-parity.spec.ts`,
`tests/admin-sharing.spec.ts`, and the existing workspace regressions. Catalog
search behavior is covered by `src/lib/admin-catalog-search.test.ts`.

Local validation on 26 November 2026 passed the production build, all 524 unit
tests, and 33 distinct Admin browser checks across focused runs (seven feature
parity, nine sharing/authoring, and 17 existing workspace regressions). The
navigation regressions check observed camera arrival and saved composition,
rather than requiring redundant SDK moves when already at the destination.

The broader public Experience run passed 30 of 32 checks. Its intermittent
manual-camera cancellation assertion and tablet drawing-footer overlap also
reproduce on unchanged commit `83657dc`; they remain existing Experience issues,
not resolved by this Admin change.
