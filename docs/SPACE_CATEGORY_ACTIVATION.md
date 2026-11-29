# Space Category activation — completed

The schema-only Category migration was applied to project
`kzpvhzyefdtrtidrbuxb` on 2026-11-11, recorded remotely as
`20261111083902_space_categories`.

`public.spatial_spaces.category` now supports the exact values Lab, Office,
Common, and Support / circulation. The existing public RPC includes Category
only for rooms already authorized by its publication/owner-preview gates.

The owner approved schema support only. No inventory backfill ran; existing
Category values start NULL, and the established reviewed inventory mapping
continues to supply legacy search/display fallback. Owner Create/Edit saves
persist the selected value independently of Space Type.

Both forms retain the capability preflight for older databases. It now passes
on this project; obsolete migration errors are not shown on successful saves.

The approved private snapshot and complete audit, rollback paths, preservation
checks, and migration mapping are documented in
[CONNECTLABS_DATABASE_COMPATIBILITY.md](CONNECTLABS_DATABASE_COMPATIBILITY.md).
