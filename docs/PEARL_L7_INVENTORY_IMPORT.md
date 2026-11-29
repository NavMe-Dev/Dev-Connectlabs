# Pearl Level 7 inventory import — 7 November 2026

Source: `Pearl_L7_Connect_Labs_Space_Inventory.csv` (Excel workbook despite the extension), SHA-256 `91c0b9f41dfdc6fce4a6280d9f7fb4d9a97c230abb4de8e7faa259da1874354d`.

## Result

The rollback rehearsal passed before the production transaction was committed. The import added 33 missing rentable rooms to building `4db5f210-a003-4408-abfd-dfbf3beb94ad` and brought the registered-room count from 8 to 41.

Every new room has an empty optional name, stored status `Inactive` (resolved by the application as **Unknown**), zero square metres, no company assignment, no occupancy record, no Matterport marker and no navigation viewpoint. Inventory square feet and exact source room types are stored on the linked blueprint draft rows. All 33 linked candidate polygons remain unapproved.

The eight pre-existing room rows and their linked marker, approved polygon and viewpoint rows were compared as complete JSON records inside the transaction and were unchanged. Marker count remains 8, viewpoint count remains 4, company count remains 0 and occupancy count remains 0.

## Row-by-row manifest

| Room | Inventory type | Area (SF) | Import result     | Polygon                         | Doorway marker | Viewpoint |
| ---- | -------------- | --------: | ----------------- | ------------------------------- | -------------- | --------- |
| L-2  | Small Lab      |       207 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-4  | Small Lab      |       207 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-5  | Medium Lab     |       429 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-6  | Small Lab      |       212 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-7  | Flex Lab       |       426 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-8  | Small Lab      |       207 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-9  | Flex Lab       |       429 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-10 | Small Lab      |       206 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-11 | Medium Lab     |       423 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-12 | Small Lab      |       205 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-13 | Medium Lab     |       369 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-14 | Medium Lab     |       420 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-16 | Small Lab      |       198 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-17 | Large Lab      |       597 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-18 | Small Lab      |       220 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-19 | Medium Lab     |       440 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-20 | Medium Lab     |       460 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-22 | Medium Lab     |         — | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-23 | Medium Lab     |       462 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-24 | Small Lab      |       149 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-28 | Medium Lab     |       815 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| L-33 | Medium Lab     |       670 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| O-1  | Office         |       111 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| O-2  | Office         |       111 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| O-3  | Office         |       112 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| O-4  | Office         |       112 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| O-5  | Office         |       112 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| O-6  | Office         |       112 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| O-7  | Office         |       122 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| O-8  | Office         |       121 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| O-9  | Office         |       124 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| O-11 | Office         |       160 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |
| O-12 | Office         |        94 | Created — Unknown | Linked draft; approval required | Unplaced       | Not set   |

## Manual review

### Nine source-type conflicts

| Room | Inventory              | Blueprint inventory             |
| ---- | ---------------------- | ------------------------------- |
| L-1  | Core Lab               | Showcase Lab / Shared Equipment |
| L-13 | Medium Lab             | Med Lab                         |
| L-14 | Medium Lab             | Med Lab                         |
| L-19 | Medium Lab             | Med Lab                         |
| L-20 | Medium Lab             | Med Lab                         |
| L-21 | Medium Lab             | Med Lab                         |
| L-33 | Medium Lab             | Med Lab                         |
| L-35 | Glass Wash / AutoClave | Glass Wash                      |
| C-4  | Wellness               | Conference                      |

The exact inventory value is retained on each newly created polygon row. Existing L-1 and L-21 were not changed. L-35 and C-4 remain unmanaged source labels.

### Five missing source areas

The inventory and blueprint both omit an area for L-22, R731, R732, R734 and R736. L-22 was imported with `area_sf = null`; the other four remain unmanaged source labels. No square-foot value was converted into or written as square metres.

### Member/company review

The workbook's Member column is unverified source information, not an occupancy ledger. No company or occupancy row was created.

- `Trac Bio` appears on L-7, L-9, L-10, L-11, L-26, L-27, L-30, L-33, O-2, O-12 and R727. Existing L-27 and L-30 are named `Tract Bio` in Supabase, so the spelling discrepancy requires owner confirmation.
- `Shared Lab` appears on L-1, while the protected Supabase room name is `Core Labs`.
- L-21 has no inventory Member value, while its protected Supabase name/status are `You Belong Here` / Occupied.
- `Economic Development` appears on O-10 and matches the protected room name, but there is still no company/assignment record; its protected Available status was not changed.
- Other unconfirmed Member values are Clarametyx Biosciences (O-1), Connect Labs Office (L-2), Pentax Medical (L-19 and O-7), HealthTech Partner Global (L-28), Investor Corner (O-8), Mindmaze therapeutics (O-9), Sonovivo (L-24), and cushman & Wakefield (O-6).

Vacancy comments and all other Member values were deliberately ignored for occupancy. Colors continue to resolve only from confirmed Supabase room/assignment records.

## Remaining owner actions

All 33 imported rooms require the same three explicit actions: inspect/correct and approve the linked candidate polygon, select a real Matterport doorway surface to create the marker, and capture a valid enabled-sweep navigation viewpoint. Company assignment and occupancy confirmation remain separate owner decisions.

The 33 unregistered common/support regions remain blueprint source labels and were not converted into managed spaces. No Render deployment or unrelated NavMe write was performed.
