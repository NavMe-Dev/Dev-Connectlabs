# Tracker review — 25 November 2026

Release `e4d5b52` is live. [Production verification](production-verification/20261125-tracker/RELEASE.md).

The supplied 23 November tracker contains 60 issues. The dated review tab in the
updated local workbook retains all original issue columns and adds exactly
Updated Timestamp, Remarks and Issue Status. All six historical worksheets are
preserved. The workbook and private source evidence are excluded from Git.

This repair adds:

- Approved amenity aliases to global search, including kitchen/cafe,
  restroom/men/women and conference/meeting.
- Support/circulation, Common and Not specified filter choices. Explicit office
  subtypes within support inventory remain discoverable as Offices without
  changing the authoritative category or creating inventory records.
- Visible share-copy confirmation and a readable URL when clipboard access is
  denied. New feedback is translated in all seven languages.
- Explicit room/floor location on equipment rows and cards. Unassigned equipment
  says Location not recorded; geometry proximity is not used to invent a room.
- Two-line room/status map labels, reciprocal zoom buttons and a fitted zoom-out
  limit. Double-click enters the mapped room while single-click retains details.
- A dedicated /kiosk entry, 44px minimum kiosk controls and scoped external-link
  interception while preserving attribution text and original credit URLs.
- Narrow-screen discovery below the 3D/2D/search controls, keeping those controls
  visible and accessible.

The current reception-first homepage, direct room details, automatic 3D space
selection and persistent footer supersede several historical test assumptions.
Tests now enter the reception deliberately, retain selected mobile labels and
separate single-click details from double-click 3D entry. Pause during the globe
is verified against the frozen shared timeline.

Read-only publication audit: 75 spaces, 57 saved viewpoints and 22 approved public
equipment records. All 22 equipment records have room associations; Mayku
Replicator is assigned to L-1. L-12, L-21 and L-29 have correct Lab types. Missing
L-25, L-31, L-32 and L-34 are not fabricated: neither the current publication nor
the reviewed room source supplies them. Owner confirmation is required.

The review distinguishes verified software behavior from provider rendering,
Cloudflare/venue-network policy, browser/OS window closure, physical touch and
actual browser zoom. These external or physical checks remain explicitly open
for retest in the workbook. A fixture pass is not recorded as a physical kiosk
sign-off.

Workbook creation uses scripts/update-issue-tracker.py with only the Python
standard library. The result is ZIP/XML-validated and read independently with
openpyxl; all 60 rows have the three new fields, and all original worksheet parts
remain byte-identical. No workbook formulas, historical instructions, remote
images or linked files are executed during processing.
