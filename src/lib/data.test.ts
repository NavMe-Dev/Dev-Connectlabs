import { describe, it, expect } from "vitest";
import {
  canManageBuilding,
  emptyData,
  occupancy,
  spaceStatus,
  spaceAssignment,
  roomLabel,
  spaceTypeLabel,
} from "./data";
const data = {
  ...emptyData,
  buildings: [{ id: "a", owner_id: "owner" }],
  occupancies: [
    { id: "o", space_id: "s", starts_on: "2026-01-01", ends_on: "2026-02-01" },
  ],
};
describe("permissions and occupancy presentation", () => {
  it("gives a Superadmin full control of their own buildings only", () => {
    expect(canManageBuilding(data, "a", "owner")).toBe(true);
    expect(canManageBuilding(data, "a", "outsider")).toBe(false);
    expect(canManageBuilding(data, "b", "owner")).toBe(false);
  });
  it("uses exclusive occupancy end dates", () => {
    expect(occupancy(data, "s", "2026-01-01")?.id).toBe("o");
    expect(occupancy(data, "s", "2026-02-01")).toBeUndefined();
  });
  it("maps unresolved legacy room statuses to Reserved", () => {
    for (const status of [undefined, "Inactive", "Maintenance"])
      expect(spaceStatus(data, { id: "unassigned", status })).toBe("Reserved");
    expect(spaceStatus(data, { id: "vacant", status: "Available" })).toBe(
      "Available",
    );
  });
  it("marks an actively assigned space occupied", () => {
    const d = {
      ...data,
      occupancies: [{ id: "current", space_id: "s", starts_on: "2020-01-01" }],
    };
    expect(spaceStatus(d, { id: "s", status: "Available" })).toBe("Occupied");
    expect(spaceStatus(d, { id: "other", status: "Maintenance" })).toBe(
      "Reserved",
    );
  });
});

it("restores a scheduled company for Reserved without marking it Occupied", () => {
  const d = {
    ...emptyData,
    occupancies: [
      {
        id: "future",
        space_id: "room",
        company_id: "company",
        starts_on: "2099-01-01",
        ends_on: null,
      },
    ],
  };
  expect(
    spaceAssignment(d, { id: "room", status: "Reserved" }, "2026-11-06")
      ?.company_id,
  ).toBe("company");
  expect(spaceStatus(d, { id: "room", status: "Reserved" })).toBe("Reserved");
  expect(
    spaceAssignment(d, { id: "room", status: "Available" }, "2026-11-06"),
  ).toMatchObject({ id: "future" });
});

it("labels a room by its number when the optional name is blank", () => {
  expect(roomLabel({ id: "room", office_number: "L-31", name: "" })).toBe(
    "L-31",
  );
  expect(roomLabel({ id: "room", office_number: "L-31", name: "  " })).toBe(
    "L-31",
  );
});

it("presents the canonical private-office value in title case", () => {
  expect(spaceTypeLabel("Private office")).toBe("Private Office");
  expect(spaceTypeLabel("Meeting room")).toBe("Meeting room");
  expect(spaceTypeLabel("Ciuculation")).toBe("Circulation");
  expect(spaceTypeLabel("circulation")).toBe("Circulation");
  expect(spaceTypeLabel(undefined)).toBe("Space");
});
it("excludes explicitly ended stays and cancelled reservations", () => {
  const d = {
    ...emptyData,
    occupancies: [
      {
        id: "ended",
        space_id: "room",
        starts_on: "2000-01-01",
        ends_on: "2099-01-01",
        ended_at: "2026-11-06T10:00:00Z",
      },
      {
        id: "cancelled",
        space_id: "room",
        starts_on: "2099-01-01",
        ends_on: "2099-01-01",
        ended_at: "2026-11-06T10:00:00Z",
      },
    ],
  };
  expect(occupancy(d, "room", "2026-11-06")).toBeUndefined();
  expect(
    spaceAssignment(d, { id: "room", status: "Reserved" }, "2026-11-06"),
  ).toBeUndefined();
  expect(spaceStatus(d, { id: "room", status: "Available" })).toBe("Available");
});
