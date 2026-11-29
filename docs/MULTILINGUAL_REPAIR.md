# Multilingual interface repair

Verified locally on 25 November 2026 and published in release `66c0e0a`.
Live desktop and phone checks switched all seven public languages, retained
the live 3D iframe, and verified Arabic/RTL on the protected admin login. See the
[deployment report](production-verification/20261125-homepage/RELEASE.md).

This document records the language-repair checkpoint. Subsequent analytics
definition corrections and their validation are documented in
[Analytics metric definitions](ANALYTICS_METRIC_DEFINITIONS.md).

The language selector was working, but newer screens called translation keys
that were absent from every catalog. Existing key-parity tests could not detect
this because every catalog omitted the same keys. Demo analytics also rendered
English copy directly. Some messages were translated before being stored in
React state, so they retained their previous language after a switch.

## Navigation and global search — 25 November 2026

Persistent viewing controls now work in both the model and published 2D drawing.
The added arrows, zoom actions, global search, result summary and boundary message
have matching translations in English, Spanish, French, Arabic, Japanese,
Portuguese and Simplified Chinese. Search matches translated category labels
while preserving registered space numbers, company names and equipment names.

## Changes

- Added 545 missing entries to each of the seven catalogs: English, Spanish,
  French, Arabic, Simplified Chinese, Japanese, and Portuguese. Each catalog
  contained 2,104 entries at that checkpoint.
- Localized live and demo analytics, chart descriptions, metric guidance,
  account management, shared sections, Master Data labels, validation messages,
  enquiry options, viewer notices, and cinematic accessibility labels.
- Added missing language subscriptions and resolved stored workflow messages at
  render time. Equipment import results and accessibility announcements now
  follow language changes.
- Localized number, date, area, and percentage formatting. CSV headings and
  known status/category values translate; identifiers, raw numeric values,
  property/company names, and formula escaping are preserved.
- Corrected Arabic layout anchors and logical spacing. Chart coordinates stay
  chronological from left to right while surrounding controls follow RTL.
- Removed language from the tour preview reset key so a locale change does not
  reset playback. Existing language persistence remains scoped to the session.

## Verification

- `npm test -- --reporter=dot`: 491 tests passed in 60 files.
- `npm run build`: passed.
- 74 distinct browser tests passed across the affected admin, analytics, enquiry,
  Master Data, shared-workspace, visitor, accessibility, and tour checks.
- Browser locale loops cover all seven languages, form and filter preservation,
  viewer retention, reload persistence, RTL, mobile overflow, translated enquiry
  validation, and accessibility with enlarged text.
- Changed source files pass Prettier and `git diff --check`.

The browser checks use isolated backend and Matterport fixtures. The Arabic
analytics screenshot was also reviewed locally; production accounts and live
Matterport services were not changed.

## Preventing regressions

`src/i18n/catalog-coverage.test.ts` checks literal translation calls, simple
conditional translation calls, dynamic Master Data labels and workflow statuses,
catalog parity, nonempty entries, and interpolation names. Add every new UI key
to all catalogs; register additional dynamic label collections in the coverage
test. Unknown server text and user-authored content continue to pass through
unless they have an explicit translation.
