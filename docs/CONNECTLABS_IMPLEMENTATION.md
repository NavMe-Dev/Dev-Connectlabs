# ConnectLabs implementation plan

6 November 2026. Enhance the existing application; preserve the real SDK adapter, Supabase tables/RLS, private images, and legacy routes. Work locally only.

1. Rebrand the interface, browser metadata and current documentation. Protect spatialstudio.navme.space and NavMe_Dashboard; no deployment, DNS, Auth configuration or service changes.
2. Make / and /editor the unified viewer workspace. Automatically restore a saved scan, with compact selection and contextual property/floor/scan setup.
3. Reuse real surface raycasting for Add Space and repositioning. Keep placement pending while creating a space; enforce one marker per scan/space using the existing database uniqueness constraint.
4. Add a space drawer/mobile sheet with inline company creation, selection, contact editing, assignment dates and occupancy confirmation. Preserve existing exclusion constraints and private storage.
5. Add status colors, accessible labels, summaries, search and filters that also control custom SDK tags. Preserve the iframe on metadata changes and keep native tags untouched.
6. Verify responsive layouts, regression tests, production build and formatting. Re-run the authorized live model probe and report limitations separately from fixture-based browser coverage.

Unknown uses the existing Inactive database status and is displayed as Unknown. No branding migration is needed. Nameplate recognition is optional and deferred because no permitted image-recognition integration is configured. Native Matterport floor controls remain the source for actual model floors; property floor associations are not claimed to be SDK geometry.
