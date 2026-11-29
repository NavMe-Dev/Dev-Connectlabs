import { describe, it, expect } from "vitest";
import {
  businessDate,
  draftAssignmentStatus,
  resolveOccupancy,
  occupancyColors,
  occupancyStatusLabel,
  sdkColor,
} from "./occupancy";
const room = { id: "room", status: "Available" },
  company = { id: "co", name: "Confirmed tenant" };
const stay = {
  id: "stay",
  space_id: "room",
  company_id: "co",
  starts_on: "2026-11-07",
  ends_on: "2026-11-10",
};
describe("single effective occupancy resolver", () => {
  it("reserves future stays regardless of the stale stored status and activates on the UTC start", () => {
    for (const status of ["Available", "Occupied", "Reserved", "Inactive"]) {
      const reserved = resolveOccupancy(
        { ...room, status },
        [stay],
        [company],
        "2026-11-06",
      );
      expect(reserved.status).toBe("Reserved");
      expect(reserved.reservation?.id).toBe("stay");
      expect(reserved.company).toBe(company);
      expect(
        resolveOccupancy({ ...room, status }, [stay], [company], "2026-11-07")
          .status,
      ).toBe("Occupied");
    }
  });
  it("uses exclusive ends and never keeps an expired assignment red", () => {
    expect(
      resolveOccupancy(
        { ...room, status: "Occupied" },
        [stay],
        [company],
        "2026-11-10",
      ),
    ).toMatchObject({ status: "Available", company: undefined });
  });
  it("retains confirmed legacy occupancy but never invents a company", () => {
    expect(
      resolveOccupancy({ ...room, status: "Occupied" }, [], [company]),
    ).toMatchObject({
      status: "Occupied",
      company: undefined,
      label: "Occupied — company not recorded",
    });
    expect(resolveOccupancy({ ...room, status: "Inactive" }, []).status).toBe(
      "Reserved",
    );
  });
  it("ends same-day stays, retains history and allows another stay", () => {
    const ended = {
      ...stay,
      ends_on: stay.starts_on,
      ended_at: "2026-11-07T12:00:00Z",
    };
    expect(
      resolveOccupancy(room, [ended], [company], "2026-11-07").status,
    ).toBe("Available");
    const current = { ...stay, id: "new" };
    expect(
      resolveOccupancy(room, [ended, current], [company], "2026-11-07").active
        ?.id,
    ).toBe("new");
  });
  it("prioritizes active over future, excludes cancellations, and picks the earliest reservation", () => {
    const active = {
      ...stay,
      id: "active",
      starts_on: "2026-11-01",
      ends_on: "2026-11-07",
    };
    expect(
      resolveOccupancy(room, [stay, active], [company], "2026-11-06").assignment
        ?.id,
    ).toBe("active");
    expect(
      resolveOccupancy(
        room,
        [{ ...stay, ended_at: "now" }],
        [company],
        "2026-11-06",
      ).status,
    ).toBe("Available");
  });
  it("derives editor status from dates without an Occupied selection", () => {
    expect(draftAssignmentStatus("2026-11-07", "", "2026-11-06")).toBe(
      "Reserved",
    );
    expect(draftAssignmentStatus("2026-11-06", "", "2026-11-06")).toBe(
      "Occupied",
    );
    expect(
      draftAssignmentStatus("2026-11-01", "2026-11-06", "2026-11-06"),
    ).toBe("Available");
  });
  it("shares exact colors with the SDK and uses UTC even across local date boundaries", () => {
    expect(occupancyColors).toEqual({
      Occupied: "#C4B5D4",
      Available: "#B8C9B1",
      Reserved: "#E8D59E",
      Common: "#ADC7D5",
    });
    expect(sdkColor("Occupied")).toEqual({
      r: 196 / 255,
      g: 181 / 255,
      b: 212 / 255,
    });
    expect(businessDate(new Date("2026-11-07T00:30:00+05:30"))).toBe(
      "2026-11-06",
    );
  });
  it("normalizes every legacy unresolved status to Reserved", () => {
    expect(occupancyStatusLabel("Unknown")).toBe("Reserved");
    expect(occupancyStatusLabel("Inactive")).toBe("Reserved");
    expect(occupancyStatusLabel("Available")).toBe("Available");
  });
});

it("uses an owner-reviewed inventory status without deleting company history", () => {
  const assignments = [{ ...stay, starts_on: "2026-01-01", ends_on: null }];
  const result = resolveOccupancy(
    { ...room, status: "Reserved", occupancy_source: "inventory" },
    assignments,
    [company],
    "2026-11-06",
  );
  expect(result.status).toBe("Reserved");
  expect(result.company?.id).toBe(company.id);
  expect(result.active?.space_id).toBe(room.id);
  expect(assignments).toHaveLength(1);
});
