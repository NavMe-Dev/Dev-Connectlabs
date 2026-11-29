import { describe, expect, it } from "vitest";
import {
  allVisitorSpaces,
  visitorSpaceTypes,
  distinctVisitorSpaces,
  filterVisitorSpaces,
  withVisitorStatuses,
  withVisitorTypes,
  type VisitorSearchSelection,
} from "./visitor-search";
import type { Row } from "./types";

const inventory: Row[] = [
  { id: "lab-available", category: "Lab", published_status: "Available" },
  { id: "lab-reserved", category: "Lab", published_status: "Reserved" },
  { id: "lab-no-status", category: "Lab", type: "Equipment" },
  { id: "equipment", category: "Equipment", published_status: "Reserved" },
  {
    id: "equipment-room",
    category: "Equipment rooms",
    published_status: "Invalid",
  },
  { id: "office", category: "Office", published_status: "Occupied" },
  { id: "shared", category: "Shared Workspace", published_status: "Available" },
  { id: "amenity", category: "Amenities", published_status: "Occupied" },
  { id: "legacy-amenity", category: "Common", published_status: "Common" },
  {
    id: "circulation",
    category: "Support / Circulation",
    name: "Cafe",
    published_status: "Occupied",
  },
];

function results(selection: VisitorSearchSelection) {
  return filterVisitorSpaces(inventory, selection).map((space) => space.id);
}

describe("visitor space search", () => {
  it("retains the entire permitted inventory for the default selection", () => {
    expect(results(allVisitorSpaces)).toEqual(
      inventory.map((space) => space.id),
    );
  });

  it("accepts type-only, status-only and combined selections", () => {
    expect(results({ type: "labs", status: "all" })).toEqual([
      "lab-available",
      "lab-reserved",
      "lab-no-status",
    ]);
    expect(results({ type: "all", status: "Occupied" })).toEqual([
      "office",
      "amenity",
      "circulation",
    ]);
    expect(results({ type: "labs", status: "Available" })).toEqual([
      "lab-available",
    ]);
    expect(results({ type: "labs", status: "Reserved" })).toEqual([
      "lab-reserved",
    ]);
    expect(results({ type: "offices", status: "Occupied" })).toEqual([
      "office",
    ]);
    expect(results({ type: "shared", status: "Available" })).toEqual([
      "shared",
    ]);
    expect(results({ type: "offices", status: "Available" })).toEqual([]);
  });

  it("unions choices within each category and intersects the two categories", () => {
    expect(
      results({ type: "labs", status: "all", types: ["labs", "offices"] }),
    ).toEqual(["lab-available", "lab-reserved", "lab-no-status", "office"]);
    expect(
      results({
        type: "all",
        status: "Available",
        statuses: ["Available", "Reserved"],
      }),
    ).toEqual(["lab-available", "lab-reserved", "equipment", "shared"]);
    expect(
      results({
        type: "labs",
        status: "Available",
        types: ["labs", "offices"],
        statuses: ["Available", "Reserved"],
      }),
    ).toEqual(["lab-available", "lab-reserved"]);
    expect(
      results({
        type: "labs",
        status: "Available",
        types: ["labs", "offices"],
      }),
    ).toEqual(["lab-available"]);
    expect(
      results({
        type: "labs",
        status: "Available",
        types: ["labs", "amenities"],
      }),
    ).toEqual(["lab-available"]);
    expect(
      results(
        withVisitorStatuses(
          withVisitorTypes(allVisitorSpaces, ["labs", "offices"]),
          ["Available"],
        ),
      ),
    ).toEqual(["lab-available"]);
  });

  it("matches stored equipment-room categories independently from room subtypes", () => {
    expect(results({ type: "equipment", status: "all" })).toEqual([
      "equipment",
      "equipment-room",
    ]);
    expect(results({ type: "equipment", status: "Reserved" })).toEqual([
      "equipment",
    ]);
  });

  it("ignores occupancy for amenities while retaining the selected status", () => {
    const selection = { type: "amenities", status: "Reserved" } as const;
    expect(results(selection)).toEqual(["amenity", "legacy-amenity"]);
    expect(selection.status).toBe("Reserved");
    expect(results({ ...selection, type: "labs" })).toEqual(["lab-reserved"]);
  });

  it("keeps distinct space IDs available when a filter broadens", () => {
    const floor = distinctVisitorSpaces([...inventory, inventory[0]]);
    expect(
      filterVisitorSpaces(floor, { type: "labs", status: "Available" }),
    ).toEqual([inventory[0]]);
    expect(filterVisitorSpaces(floor, allVisitorSpaces)).toEqual(inventory);
  });
});

it("every rentable inventory item belongs to exactly one visitor filter type", () => {
  const groups = visitorSpaceTypes
    .filter((type) => type !== "all")
    .flatMap((type) =>
      filterVisitorSpaces(inventory, { type, status: "all" }).map(
        (space) => space.id,
      ),
    );
  expect(groups.sort()).toEqual(
    inventory
      .filter((space) => space.id !== "circulation")
      .map((space) => space.id)
      .sort(),
  );
  expect(
    filterVisitorSpaces(
      [
        {
          id: "r727",
          category: "Support / Circulation",
          type: "Office",
          published_status: "Common",
        },
      ],
      { type: "offices", status: "Common" },
    ),
  ).toHaveLength(1);
  expect(
    filterVisitorSpaces(inventory, { type: "all", status: "Unknown" }).map(
      (space) => space.id,
    ),
  ).toEqual(["lab-no-status", "equipment-room"]);
});
