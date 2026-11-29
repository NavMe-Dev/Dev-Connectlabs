# L-30 owner editor — 6 November 2026

The real L-30 record was inspected before implementation. Its room/space name is `Tract Bio`, status is `Occupied`, and it has one marker with no company/occupancy assignment. The application preserves that room label and shows **Occupied — company not recorded**. A room label is never used as evidence of a company assignment.

## Owner workflow

The owner editor uses a non-modal right drawer on desktop and a bottom sheet on mobile. It keeps the real Matterport iframe visible, focusable and interactive, with no blocking backdrop. Room number/name, space type, capacity, occupancy, company selection and saved marker metadata appear in separate sections. The room summary labels Company separately from the room name.

For L-30 without an assignment, an editable **TractBio** suggestion appears explicitly marked unconfirmed. Editing the suggestion does not write any data. Use suggestion selects an existing company in the same property or prepares a new company form; it still does not create or confirm an assignment. Only Save persists approved company/assignment changes. Cancel discards unsaved fields. The existing room name remains independently editable.

Company search, inline creation, private contacts and dated assignments use the existing tables and authenticated client under unchanged RLS. Active assignments take priority as Occupied. Reserved restores its scheduled company and future dates without marking it Occupied today. Available is owner-confirmed vacancy; Unknown uses the existing Inactive value. Validation rejects overlapping dates, invalid date/status combinations and duplicate company names before ordinary writes; database constraints remain authoritative for concurrent requests.

The marker section shows the linked scan, visibility, marker ID and read-only XYZ. Visibility changes are staged until Save. Remove Marker requires an inline confirmation and removes only that scan's marker, preserving the space, companies and occupancy. Edit Marker Position closes the editor and returns to the existing SDK surface picker; unsaved field changes require explicit discard confirmation. An existing unmarked room can also place a marker without creating a duplicate space. Coordinates are never generated from arbitrary screen pixels or edited as free text.

View Details clears the quick popup before opening the drawer. Existing editor/account/scan controls prevent another custom panel from opening concurrently. Opening the owner editor collapses search/summary overlays and placement controls. Successful saves refresh metadata and reconcile only ConnectLabs SDK tags without reconnecting or reloading the model. Multi-record saves retain the existing sequential API behavior: errors report partial persistence and retained IDs allow retry; this is not an atomic multi-table transaction.

## Lifecycle correction

Hosted logout verification exposed custom-tag event unsubscription running after SDK disconnection, causing the error boundary to appear. Tag subscriptions now use layout-phase cleanup before passive connection teardown, and cleanup tolerates an already-disconnected player. Original native tags and the SDK authentication adapter are preserved.

## Verification

- 44 unit tests and 34 browser regressions passed. The focused L-30 desktop/mobile scenarios also passed after the final company-summary refinement.
- Browser coverage includes suggestion editing without assignment, Cancel without writes, explicit approval/save, search/creation, marker confirmation and staged visibility, company/status updates, reservation restoration, iframe interaction while editing, single custom panel, no iframe navigation during saves, refresh/relogin and unauthorized contact fields not being rendered.
- A real confirmed temporary account exercised real NavMe-2.0 Auth/Data/Storage and the authorized 905 Pearl Park SDK. An isolated L-30 room began Occupied with no assignment, displayed the unconfirmed suggestion, then saved TractBio only after explicit confirmation in the test UI. The company edit, room/marker and assignment restored after refresh, explicit logout/fresh login, and on a 390px mobile viewport. Owner signed-image access passed and anonymous access was denied. The temporary account, sessions, identity, building, child records and image were cleaned up afterward.
- The actual owner's L-30 record was re-read after cleanup: room name `Tract Bio`, Occupied, zero assignments, and the original marker ID and XYZ were unchanged. No actual TractBio assignment was invented or saved.
- Production build, formatting and `git diff --check` passed. No schema migration, RLS change, unrelated NavMe edit, domain/service modification or Render deployment occurred.

Screenshots under `test-results/l30-owner-editor-1440.png` and `test-results/l30-owner-editor-390.png` illustrate the drawer/sheet with isolated browser-fixture data. They are not screenshots of a confirmed company assignment in the owner's real account.

## Room lifecycle follow-up

See `ROOM_LIFECYCLE.md` for optional space names, required room numbers, doorway preview/adjustment, in-place SDK tag updates and assignment endings that preserve history. The later migration is documented there; the original L-30 record remains unchanged.
