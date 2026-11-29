# 905 Pearl Park Level 7 assignment review

Status: **review only — no assignment or publication has been executed**.

## Live inventory reviewed 9 November 2026

- Canonical property: one `905 Pearl Park` building.
- Target: one existing, published `Level 7` floor.
- Scan association: the existing scan `dAEG5d4UhFo`; no scan will be created or replaced.
- Spaces: 40 total, all currently unassigned to a floor.
- Existing linked artifacts: 40 linked polygons, 8 visible markers and 11 saved viewpoints. The blueprint retains 42 source polygons in total; 2 are unlinked and unapproved.
- Occupancy-history rows: 0. Space statuses and any private company records are still preserved exactly.
- Existing publication selections: 5 rooms have `public_published=true`; 6 have the company-field option selected. They remain invisible publicly while unassigned, but assignment must not be treated as fresh publication approval.
- Duplicate removal: owner-approved deletion removed inactive, unmarked space `d0f534b0-6a6c-4171-afbb-8fd8c0aa4edc`. The source polygon was retained as unlinked and unapproved. Available, marked L-28 `c5dd40fb-7520-43e7-ba96-230b78f8f735` remains the only L-28 space.

Run [`review-905-level-7-space-assignment.sql`](../scripts/review-905-level-7-space-assignment.sql) to reproduce the inventory. It is a read-only transaction and returns every space ID, proposed floor ID, status, publication flags, marker, polygon and viewpoint relationship.

## Marked-space constraint

The database intentionally rejects changing a space's floor while it has a marker. This protects marker/space floor consistency, but means eight marked rooms cannot be assigned with an ordinary Admin `UPDATE`. Their existing markers are:

| Room | Space ID                               | Marker ID                              | Viewpoint |
| ---- | -------------------------------------- | -------------------------------------- | --------- |
| L-1  | `b32688e0-bc1d-4847-b51d-35b67d103a80` | `d85558b3-78b9-4972-a1a0-e8d5abf512e0` | Yes       |
| L-21 | `d346ac0d-b974-4606-874f-391cddb76317` | `58e3cf71-6844-43a4-814d-2238e4ce3f02` | Yes       |
| L-27 | `c1c64a86-212a-4313-b00a-476eaa7e5a0a` | `8ba47ef0-068c-4cbd-be76-02683f864ee1` | No        |
| L-28 | `c5dd40fb-7520-43e7-ba96-230b78f8f735` | `4ec8d59e-36a6-443d-8e18-54fe6ca942d4` | Yes       |
| L-29 | `5f1c9278-b153-48a5-89ad-73da7c21a5c8` | `06340d17-b95d-4287-83bd-6752414210e1` | Yes       |
| L-3  | `4214f154-eec1-4985-a0e0-4404e62e6426` | `0381fa69-133b-49cc-a0e0-0ff8477d95b0` | Yes       |
| L-30 | `93ca75ef-4a8b-4a99-874b-a4bc1c6cda8f` | `af6d168d-dde8-42eb-9cf9-bcbd3c600324` | Yes       |
| O-10 | `08ceec74-053c-4b9e-9d8e-0a74b739f196` | `ab58dec9-64e0-4af9-9d14-5fee63b28f30` | No        |

## Proposed transaction after owner approval

1. Re-run the read-only review and require exactly one property, floor and scan link, plus 40 spaces, 40 linked polygons, 8 markers and 11 viewpoints.
2. Lock only the 40 property spaces and their 8 markers.
3. Snapshot all canonical rows and publication flags.
4. Temporarily suspend only the named `guard_spatial_space_floor` trigger inside the transaction; do not disable RLS or other marker validation.
5. Set `floor_id` to the existing Level 7 ID on the same 40 space rows, preserving their IDs and all other fields.
6. Set `floor_id` to the same Level 7 ID on the existing 8 marker rows, preserving marker IDs and XYZ coordinates.
7. Re-enable the guard before validation.
8. Assert that the scan-floor relationship exists and that every marker floor matches its space and scan.
9. Compare preservation fingerprints for spaces (excluding `floor_id`/`updated_at`), markers (excluding `floor_id`/`updated_at`), viewpoints, polygons and occupancies.
10. Assert that no publication, description, image, occupancy or company-visibility flag changed. Roll back the whole transaction on any mismatch.
11. Commit only after reviewing the transaction output. Keep a reverse transaction ready to return these exact 40 space and 8 marker `floor_id` values to `NULL` if the owner rejects the association after visual testing.

This plan does not alter room statuses, create records, publish rooms, expose private company fields or modify unrelated NavMe data.

## Post-assignment review

After assignment, `/experience` may expose the five rooms whose publication flags were previously selected. Before applying the assignment, the owner must review those five rooms and every approved public field in **Publish & preview**. Unpublish anything not intentionally approved before the floor assignment is committed.
