# Workbook production import

Source: `Pearl_L7_Connect_Labs_Space_Inventory_Updated.xlsx`
SHA-256: `ca10df4e1c7dc69884602a6b05014db003a4e2d5ac8f41c3523a23cedade001e`

All five worksheets were read. The Summary cache is stale; totals below use unique All Spaces identities.

| Category              | Unique spaces |
| --------------------- | ------------: |
| Equipment             |             4 |
| Lab                   |            28 |
| Office                |            12 |
| Amenities             |            11 |
| Support / Circulation |            17 |
| Shared Work Space     |             2 |

| Occupancy | Spaces |
| --------- | -----: |
| Occupied  |     27 |
| Available |     13 |
| Reserved  |      7 |
| Common    |     27 |

74 physical spaces; 22 equipment assets; 44 desks are separate entity counts. Shared rows repeat R717/R721 and do not add spaces or floor area. Labeled area totals 20,198 SF. Unknown areas remain null for L-22, R731, R732, R734, R736.

R717: desks 19–44 (26 total), 7 assigned and 19 unassigned. R721: desks 1–18 (18 total), 8 assigned and 10 unassigned. The 15 explicitly assigned desks are Occupied even though the sheet repeats the parent Available state. The 29 remaining desks have nullable/unconfirmed occupancy until an owner verifies them. They support Ask Craig confirmation enquiries and are excluded from confirmed Available-desk results. Parent spaces retain the workbook Available state.

## Company enrichment

Logos are linked only to matching assets on the [official member showcase](https://www.wexfordconnectlabs.com/member-showcase). Websites were checked against company-controlled sources. Contact information and historic assignments remain private.

| Workbook member             | Public name                 | Website                                                                        | Showcase logo |
| --------------------------- | --------------------------- | ------------------------------------------------------------------------------ | ------------- |
| Trac Bio                    | Tract Bio                   | [https://tractbio.com/](https://tractbio.com/)                                 | Matched       |
| Clarametyx Biosciences      | Clarametyx Biosciences      | [https://clarametyx.com/](https://clarametyx.com/)                             | Matched       |
| Pentax Medical              | PENTAX Medical              | [https://www.pentaxmedical.com/us](https://www.pentaxmedical.com/us)           | Matched       |
| Sonovivo                    | SonoVivo                    | [https://www.sonovivo.co/](https://www.sonovivo.co/)                           | Matched       |
| HealthTech Partner Global   | HealthTech Partners Global  | [https://healthtechpartnersglobal.com/](https://healthtechpartnersglobal.com/) | Matched       |
| Continuum Care Services     | Continuum Care Services     | [https://continuumcareservices.com/](https://continuumcareservices.com/)       | Matched       |
| Cushman & Wakefield         | Cushman & Wakefield         | [https://www.cushmanwakefield.com/](https://www.cushmanwakefield.com/)         | Matched       |
| Mindmaze therapeutics       | MindMaze Therapeutics       | [https://mindmazetherapeutics.com/](https://mindmazetherapeutics.com/)         | Matched       |
| Hippocratic AI              | Hippocratic AI              | [https://hippocraticai.com/](https://hippocraticai.com/)                       | Matched       |
| Predoc                      | Predoc                      | [https://www.predoc.ai/](https://www.predoc.ai/)                               | Matched       |
| Eshelman innovation         | Eshelman Innovation         | [https://eshelmaninnovation.org/](https://eshelmaninnovation.org/)             | Matched       |
| Advisory 5                  | Advisory5                   | [https://www.advisory5.com/](https://www.advisory5.com/)                       | Matched       |
| 5 Stones Growth Systems     | 5 Stones Growth Systems     | [https://5stonesgrowth.com/](https://5stonesgrowth.com/)                       | Matched       |
| Portheas                    | Portheas                    | Not verified                                                                   | Matched       |
| Gravity Cruch               | Gravity Cruch               | Not verified                                                                   | Matched       |
| Telemedicine                | Telemedicine                | Not verified                                                                   | Matched       |
| Lind                        | Lind                        | Not verified                                                                   | Not verified  |
| ibeam                       | ibeam                       | Not verified                                                                   | Not verified  |
| global ridge Pharmaceutical | global ridge Pharmaceutical | Not verified                                                                   | Not verified  |

Shared Lab, Connect Labs Office, Investor Corner and Economic Development remain member labels rather than invented verified legal-company identities. Workbook spelling is preserved in provenance.

## Implementation and verification

Migration: `20261112144250_workbook_spaces_desks.sql`. Import: `python3 scripts/import-pearl-workbook.py /path/to/workbook.xlsx`; generate SQL with `node scripts/generate-workbook-reconciliation.mjs`. The generated DML is `scripts/reconcile-pearl-workbook.sql` and should be reviewed before execution.

The importer is idempotent and building/model scoped. Existing company and lease history, marker IDs/positions and viewpoints are retained. Exact, already approved Floor Plan polygons can be associated with matching space IDs; no geometry or camera poses are invented. Unlisted spaces/assets remain in Admin and are unpublished. The previous importer is historical and must not be rerun over the updated workbook.

Admin → Master Data → Shared desks provides CRUD, member assignment, status, availability confirmation and publication controls. Company profiles support approved public logo URLs and verified website edits. A desk must have both a status and availability confirmation before being advertised with that status.

Ask Craig records the desk ID, desk number and server-derived space category. Desk context is validated against the parent space and publication gates. Company and phone are optional; throttling, idempotency, honeypot and email delivery remain in the existing backend.

Verification: unit suite, full SQL migration/RLS suites, idempotent workbook rehearsal, privacy/redaction and cross-account desk tests, desktop/mobile Common filters, partial desk availability and desk-specific enquiry submission tests.
