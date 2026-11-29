# Saved-scan fix and optional floors — 6 November 2026

## Exact cause

Before this fix, a direct hosted inspection found zero rows in `spatial_buildings`, `spatial_floors` and `spatial_scans`. Earlier real 905 Pearl Park loads were isolated verification runs; their temporary database records were intentionally removed during test cleanup. Other browser tests used intercepted API fixtures. Neither left a permanent owner scan. Local storage contains only a selected scan ID, not the scan record, and cannot restore deleted test records. The empty database result is not an RLS filtering issue: the administrative inspection also found no records.

A second UI defect made failures misleading: `loadData` failures set `loading=false` while the initial empty data remained in state, so the empty-state screen could appear alongside a request error. The new loading flow distinguishes pending data, successful empty results, authentication failure, permission denial and connection/data failure. The existing Matterport SDK maintains its own separate connection state. Cached viewer data remains visible during metadata refresh; stale requests cannot replace a newer result.

## Changes

- `ScanSetup.tsx` offers URL, optional scan name and property selection/name only. For the requested setup it prefills the user-provided 905 Pearl Park name and URL. No viewer record is constructed from these defaults; the viewer opens only from a saved database row.
- Setup validates the current identity using hosted `getUser`, reuses an existing owner model before creating a property, reuses an exact existing owner property name, and saves through the existing authenticated `spatial_save_scan` RPC with an empty floor list.
- `scan-management.ts` centralizes URL validation, duplicate reuse and retry handling. Reusing a scan preserves its metadata and existing floor associations. The database's existing `(building_id, model_id)` uniqueness remains in effect.
- `UnifiedWorkspace.tsx` restores the account's last selected saved scan; 905 Pearl Park is preferred among saved rows if the prior selection is unavailable. The selector omits the “No saved scan” option when a saved scan exists. Account settings display the signed-in account identity.
- Rooms without an assigned floor are included in the property workspace, searches, summaries and marker linking. Add Space works without floor associations. The room editor saves `floor_id=NULL`; no floor names or numbers are invented.
- The existing SDK adapter, native modes, company/occupancy editor, status colors and private storage remain in use.

## Migration

`20261106143927_optional_space_floors.sql` is applied and recorded in hosted migration history. It only changes ConnectLabs objects: makes space/marker floor IDs nullable, adds explicit scan/property and space/property foreign keys for floorless markers, and adds invoker triggers enforcing null-safe room/marker floor consistency and guarding floor changes while markers exist. Existing floor-specific constraints, uniqueness, ownership/RLS policies, grants and records are preserved. The Supabase security advisor produced no new ConnectLabs-specific finding; unrelated legacy findings remain outside this change.

## Verification

- Production build, 25 unit tests, formatting and `git diff --check` passed.
- 27 browser regressions passed, including URL-only property/scan setup, scan reuse, auth/permission/server-error distinctions, refresh, existing room/company workflows and responsive widths 375/390/768/1024/1440. The additional focused floorless room/marker regression also passed (28 browser tests passed across these runs).
- Both hosted SQL suites passed and rolled back: existing authorization/persistence tests, plus optional-floor tests proving no invented floor, null marker persistence, cross-property and duplicate-marker rejection, floor consistency and owner isolation.
- The real authorized Matterport UI passed desktop, desktop reopen and 390px mobile with real raycasting, marker restoration, company popup, owner panel and no horizontal overflow or reported JavaScript errors.
- A fresh isolated real hosted account passed the floorless Supabase/Matterport round trip: no floor created, marker placement, company contact editing from the owner panel, refresh, explicit logout/fresh login, desktop/mobile and private-image owner/anonymous checks. Its building, children, image, sessions, identity and user were removed. No existing owner record was deleted.

## Permanent owner save

The user's existing Chrome tab was identified and opened at `http://127.0.0.1:5173/editor`. Its session cannot be inspected/controlled with the available automation: Chrome JavaScript via Apple Events is disabled and OS accessibility automation is unavailable. No browser security setting was changed, no token was extracted, and no account was guessed from unrelated Auth users.

The user completed **Add Matterport Scan → Save & open scan** in the authenticated tab. Hosted verification now confirms the permanent owner record: scan `84051b73-3995-469c-bdb7-d35f1cf4917a`, name/property **905 Pearl Park**, model `3fQTGVuERsL`, and the correct original Matterport URL. Exactly one scan for this model exists under that owner, with zero assigned floors. A read executed as the authenticated owner under unchanged RLS also returned this scan. The permanent record was preserved and is not a test-cleanup target. The workspace restores this database record on refresh and login; its SDK remains a separate connection lifecycle.

No Render deployment, DNS change, domain reassignment or change to `spatialstudio.navme.space` or `NavMe_Dashboard` was made.
