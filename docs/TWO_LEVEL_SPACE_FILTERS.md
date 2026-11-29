# Two-level space filtering

The Public Experience uses occupancy (Occupied, Available, Reserved, All) and category (Lab, Equipment, Office, Amenities, Support / Circulation, Shared Work Space, All). Filters combine by intersection with the search query. Selecting an active filter deselects it. Reset clears both levels and search. Each option’s count includes the opposite level’s selection. Empty combinations show an empty state.

Colors are consistent across Admin, space cards, markers, Floor Plan and legends: purple `#8B5CF6` Occupied, green `#16A34A` Available, amber `#D99000` Reserved. Labels accompany colors. Touch targets are at least 44px; the filter section and results scroll independently on short screens. Visible English terminology uses “space.” Internal database/API identifiers retain compatibility.

The user-reviewed inventory lives in `data/pearl-discovery-inventory.json`. L-26 is Lab / Reserved. C-7 is Wellness / Amenities / Occupied. Every otherwise unspecified occupancy is Reserved, as explicitly confirmed by the owner.

| Category              | Occupied | Available | Reserved | Total |
| --------------------- | -------: | --------: | -------: | ----: |
| Lab                   |       13 |         9 |        6 |    28 |
| Equipment             |        1 |         0 |        3 |     4 |
| Office                |        5 |         1 |        5 |    11 |
| Amenities             |        7 |         0 |        3 |    10 |
| Support / Circulation |        0 |         0 |        4 |     4 |
| Shared Work Space     |        0 |         0 |        2 |     2 |
| Total                 |       26 |        10 |       23 |    59 |

`20261112133152_reviewed_inventory_status.sql` adds an availability source. Existing records default to dated assignment resolution. Reviewed inventory records use their saved status while retaining company assignments/history. Admin space editing explains this mode; Master Data can restore `occupancy_source=assignment` when date-based status is desired. Both portals read the same saved status for inventory records.

Run `node scripts/generate-discovery-reconciliation.mjs` to regenerate `scripts/reconcile-pearl-discovery.sql`. The guarded, idempotent DML targets the reviewed Matterport model and Level 7 only. It reconciles master categories/types, updates the supplied space identities, adds missing logical spaces, and removes unlisted spaces from public publication. Existing excluded records remain in Admin. Descriptions, company approval and image privacy remain intact.

Missing logical spaces are added without invented camera poses or marker coordinates. Only already approved, exact-number Floor Plan polygons are linked, incrementing their revisions. A space without a saved 360° viewpoint shows the existing navigation-unavailable message until an admin configures it.

Database verification covers exact totals, idempotency, approved geometry association and preservation of company/assignment/marker records. Browser verification covers every filter combination, exact space IDs, SDK marker reconciliation, Floor Plan shapes, reset and responsive themes. Existing sync and admin edit tests protect save/refetch behavior.
