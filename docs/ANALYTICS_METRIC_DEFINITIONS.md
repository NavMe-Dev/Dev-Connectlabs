# Analytics metric definitions and U.S. reporting review

Reviewed on 25 November 2026. This review concerns the operational property and
digital-engagement dashboard. It does not certify the underlying property
measurements, lease records, or financial statements.

## Reporting basis

For office properties, NCREIF's percent-leased methodology uses net rentable
square footage under an executed lease obligation, including leases that have
not commenced. Property-type aggregates combine the underlying square footage.
Counting rooms or future reservations cannot establish this rate.
[NCREIF methodology](https://user.ncreif.org/globalassets/public-site/percentleased-aggregation.pdf)

BOMA's office measurement standard addresses rentable area and applies to office
and life science uses. The application's saved room areas and converted square
meters have no verified measurement basis or documented allocation of shared
space. They remain recorded room area rather than certified rentable area.
[BOMA measurement standards](https://boma.org/boma-standards/)

Market availability concerns space marketed for lease; vacancy concerns
unoccupied inventory. An owner-maintained Available status does not establish
either market measure. A Reserved status also does not establish an executed
lease. These distinctions follow the industry's separate definitions.
[CREDA/NAIOP industry glossary](https://www.credaglobal.org/education-and-career/industry-terms-and-definitions)

## Supported dashboard measures

| Displayed measure                         | Calculation or population                                                                                   | Required interpretation                                                                                                                                |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Occupied space share                      | Occupied records ÷ (Occupied + Available + Reserved records) × 100                                          | A count-based share of classified, current records. Common and Unknown records are shown separately. An empty denominator is unavailable.              |
| Recorded-area occupied share              | Sum of occupied recorded square feet ÷ sum of classified recorded square feet × 100                         | A custom area-weighted operational measure. Withheld if any non-common record has unknown status or missing/invalid area. Not rentable-area occupancy. |
| Available space records and recorded area | Current Available count; sum of known positive recorded area for those records                              | Missing area is disclosed and never imputed as zero. This is not a vacancy or market-availability rate.                                                |
| Reserved space records                    | Current Reserved count                                                                                      | Holds or future assignments, separate from Occupied. No claim of lease execution.                                                                      |
| Space selections                          | Recorded selection events in the selected UTC window                                                        | Deduplicated per space and browser-tab analytics session; not unique people or on-site inspections.                                                    |
| Virtual-tour arrivals                     | Recorded navigation arrivals in the selected UTC window                                                     | Deduplicated separately per space and browser-tab analytics session; not physical visits.                                                              |
| Inquiry submissions and status            | Successfully recorded submissions received in the selected window, grouped by their current workflow status | Submission counts, not unique or qualified leads. Closed is not a lease, sale, or successful conversion.                                               |
| New inquiries awaiting action             | All submissions currently marked New, across all dates                                                      | A snapshot backlog. More than seven days is a custom review threshold, not a response-time SLA.                                                        |
| Digital engagement by space               | Current records ranked by selections, virtual-tour arrivals, then linked submissions                        | An interaction ranking, not measured market demand or a verified conversion funnel.                                                                    |
| Country shares                            | Selection counts by estimated country, including unknown locations                                          | IP estimates can reflect VPNs. The denominator includes all recorded location buckets.                                                                 |
| Language shares                           | Selection counts by recorded interface language, excluding missing language values                          | Interface selection, not nationality or preferred contact language. Unknown counts are disclosed.                                                      |
| Tour configuration                        | Publication and saved-navigation-target counts                                                              | Configuration indicators, not successful live-tour checks or operational utilization.                                                                  |

For example, two occupied rooms of 200 and 300 sq ft plus one available room of
500 sq ft give a 66.7% occupied space share and a 50% recorded-area occupied
share. The portfolio rate uses the sums, not an average of category percentages.
Adding a non-common record with unknown status or missing area withholds the
area share until coverage is complete.

The tab session is maintained in session storage without an inactivity timeout;
it is not a Google Analytics session. If session storage is blocked, deduplication
can only persist for the loaded page. Privacy controls and staff browsing affect
collection. A visitor can select several spaces and therefore generate several
events. [Google Analytics session definition](https://support.google.com/analytics/answer/9191807?hl=en)

Form submission, lead qualification, and successful conversion are distinct
events in Google's lead-event model. This application does not infer the latter
two from its generic inquiry statuses.
[Google Analytics lead events](https://developers.google.com/analytics/devguides/collection/ga4/reference/events#generate_lead)

## Time windows and comparisons

Activity uses rolling 7, 30, or 90 periods of 24 hours, in UTC. Current activity
runs from the start timestamp through the snapshot timestamp. The immediately
preceding equal-length period ends before the current start, preventing overlap.
Daily buckets can include partial boundary dates. Exact UTC timestamps are shown
separately from the current inventory/backlog snapshot; these windows are not
calendar months or property-local business-day reports.

Relative count change is `(current − previous) ÷ previous × 100`. It is
unavailable for a zero prior denominator or insufficient observation history.
Rate differences, if introduced later, must use percentage points or clearly
identified basis points rather than being mislabeled as relative growth.
[BLS percent-change method](https://www.bls.gov/cpi/factsheets/calculating-percent-changes.htm)

The management overview preserves historical activity for spaces subsequently
archived. The selection-detail report covers current, unarchived records only;
their totals can differ. The detail query now caps events at its own snapshot,
matching the overview's exclusion of future-dated events.

ISO timestamps are isolated for left-to-right display within translated RTL
sentences. Exports retain ordinary ISO timestamps without display controls.

## Metrics requiring additional source data

Rentable-area occupancy, percent leased, market vacancy, economic occupancy,
NOI, realized rent, first-response time, lease conversion, and actual facility
utilization are not calculated from the present payload. Those require the
corresponding verified measurement basis, physical/lease state, financial ledger,
workflow timestamps, linked outcomes, or time-based use observations. They must
not be inferred from room-count shares, reservation flags, publication settings,
or website interactions.

## Implementation and validation

The calculation contract is in `src/lib/business-metrics.ts`; management
aggregation, category aggregation, UI guidance, chart labels, audience
denominators, and CSV headings use the corrected definitions. Database event and
JSON field names remain compatible with deployed clients.

Local verification passed:

- `npm test -- --reporter=dot`: 499 tests in 61 files.
- `node scripts/test-database.mjs`: all 39 migrations, 22 SQL suites, inventory
  checks, and rollback rehearsal. The visitor-query regression includes future
  selection and arrival events and verifies their exclusion.
- `npx playwright test tests/client-analytics.spec.ts tests/demo-analytics.spec.ts tests/i18n.spec.ts`:
  all 48 browser tests. These include unequal recorded areas, missing/unknown
  data, empty denominators, legacy statuses, exports, scoped access, all seven
  languages, and mobile layouts at 200% text size.
- `npm run build`, changed-file Prettier checks, and `git diff --check`.

The database tests use embedded PostgreSQL with stubbed Supabase auth/storage
schemas and the real application migrations. The local Supabase CLI advisor
could not connect because no local Supabase stack was running; authorization
and RLS behavior were exercised by the SQL suites.

The forward-only migration is
`supabase/migrations/20261125074524_visitor_analytics_snapshot_bounds.sql`.
It preserves existing authorization and function grants. The migration was applied
to the existing ConnectLabs project on 25 November 2026; hosted verification
confirmed all three rolling UTC periods, unchanged execute privileges, and
rejection of invalid periods and unrelated users. The browser release is tracked
in the deployment verification report.
