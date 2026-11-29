import { describe, expect, it } from "vitest";
import {
  canonicalStatus,
  inAssistantScanScope,
  summarizeRooms,
} from "../../supabase/functions/_shared/space-summary";
import { resolveOccupancy } from "./occupancy";

describe("assistant workspace summary parity", () => {
  it("counts the screenshot example using the workspace scan scope and distinct IDs", () => {
    const rooms = Array.from({ length: 44 }, (_, i) => ({
      id: `room-${i}`,
      office_number: "same-number",
      building_id: "building",
      floor_id: i % 2 ? "floor" : null,
      status:
        i < 26
          ? "Occupied"
          : i < 39
            ? "Available"
            : i === 39
              ? "Reserved"
              : "Inactive",
    }));
    const records = [
      ...rooms,
      { ...rooms[0], id: "archived", archived_at: "2026-11-09" },
      { ...rooms[0], id: "other-floor", floor_id: "other-floor" },
      { ...rooms[0], id: "other-building", building_id: "other" },
    ];
    const scope = records.filter((room) =>
      inAssistantScanScope(room, "building", ["floor"]),
    );
    expect(
      summarizeRooms(
        scope.map((room) => ({ status: canonicalStatus(room, []) })),
      ),
    ).toEqual({
      total: 44,
      occupied: 26,
      available: 13,
      reserved: 5,
    });
  });

  it("matches the UI resolver for active, future, ended, expired, and legacy statuses", () => {
    for (const status of ["Inactive", "Available", "Occupied", "Reserved"]) {
      for (const history of [
        [],
        [
          {
            id: "a",
            space_id: "room",
            starts_on: "2026-11-01",
            ends_on: "2026-11-10",
          },
        ],
        [{ id: "a", space_id: "room", starts_on: "2026-11-10" }],
        [
          {
            id: "a",
            space_id: "room",
            starts_on: "2026-11-01",
            ends_on: "2026-11-09",
          },
        ],
        [
          {
            id: "a",
            space_id: "room",
            starts_on: "2026-11-01",
            ended_at: "2026-11-08",
          },
        ],
      ]) {
        const room = { id: "room", status };
        expect(canonicalStatus(room, history, "2026-11-09")).toBe(
          resolveOccupancy(room, history, [], "2026-11-09").status,
        );
      }
    }
  });
});
