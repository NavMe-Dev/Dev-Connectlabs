# Custom marker popup fix — 6 November 2026

## Root cause

ConnectLabs created its custom markers with `Tag.add` and left Matterport's default billboard actions enabled. Its `Tag.openTags` listener then opened a separate ConnectLabs card on selection/hover. Selecting the same custom marker could therefore display two information panels. The custom card used estimated dimensions and clamped offsets rather than measuring the rendered card, and View details did not clear the quick-popup state before opening the owner drawer. The company line also used an unconditional “No company assigned” fallback even for an owner-confirmed Occupied room.

## Changes

- `useOccupancyTags.ts` applies supported `Tag.allowAction` settings only to SDK IDs created by ConnectLabs: opening, navigation, docking and sharing are disabled for those custom tags. Marker clicks use the SDK's supported tag-click event and open one ConnectLabs card. Any force-opened duplicate billboard is closed only when its ID belongs to ConnectLabs. Clicking an original tag closes the ConnectLabs card without mutating that original tag.
- `custom-tag-actions.ts` waits for the new custom ID to appear in `Tag.data` before configuration. Live testing exposed a player-registration race after `Tag.add`; the helper also bounds retries for that specific transient mapping error. It cancels its registration subscription and does not retry unrelated errors.
- `MarkerPopup.tsx` measures the rendered card with ResizeObserver, follows the marker's projected model position, and uses `popup-layout.ts` to try right, left, above and below. Placements stay inside the viewer's safe area and avoid visible application overlays. Top/bottom reservations preserve the native navigation-control area. A compact mobile sheet is used when no adjacent placement fits. No cross-origin iframe DOM or CSS is modified.
- View details clears the quick popup before opening the owner panel. Open account/scan/space panels suppress the quick popup; search and occupancy-summary overlays collapse when a marker preview opens. Escape and Close dismiss the single selected card.
- Shared `occupancyText` uses the real active company name, “Occupancy confirmed — company not recorded.” for a confirmed Occupied room without an assignment, “Vacant · No company assigned” only for owner-confirmed Available, and explicit Reserved/Unknown messages. Current data is resolved on every render; company/status edits update marker descriptions and popup copy.
- `sdkError` now preserves plain-string SDK rejections while retaining application-key redaction, making the registration issue diagnosable.

## Verification

Unit tests cover all viewer edges, flipping, obstacle avoidance, mobile sheets, occupancy copy, delayed SDK registration and bounded mapping retries. Browser tests cover custom-only suppression, all four edges at 390 and 1440 pixels, single-popup behavior, drawer handoff, original-tag IDs remaining untouched, inline company assignment and subsequent vacancy updates, plus the existing workspace regressions.

Real-model checks use the authorized `3fQTGVuERsL` iframe and SDK with isolated API metadata. Actual custom-disc clicks in walkthrough, dollhouse and floorplan opened the ConnectLabs popup while SDK `openTags` reported no selected or docked native billboard. Desktop reopen and mobile popup/details workflows also passed. Screenshots are in `test-results/popup-live/`. The model reports zero original native tags; preservation of independently owned native-tag IDs is therefore checked with isolated browser fixtures rather than claimed as a live original-tag interaction.

No database records, coordinates, Auth settings, RLS, schema, original scan tags, domains or Render services were modified by this fix. No deployment occurred. Live verification metadata is test-only and does not change the owner's office/company assignments.

Official SDK references: [Tag.allowAction](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/tag.html#allowaction), [Tag.close](https://matterport.github.io/showcase-sdk/docs/reference/current/modules/tag.html#close).

Final results: **43 unit tests**, **30 browser regressions**, production build, formatting and `git diff --check` passed. The final real SDK run verified actual custom-disc clicks with duplicate billboard suppression in all three modes on both 1440 × 1000 desktop and 390 × 844 mobile, plus desktop reopen and owner-panel handoff. No JavaScript errors or horizontal overflow were reported. Final corrected screenshots: `test-results/popup-live/1440-dollhouse.png` and `test-results/popup-live/390-dollhouse.png` (real model, isolated office/company metadata).
