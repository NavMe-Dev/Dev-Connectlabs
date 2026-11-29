import { describe, expect, it } from "vitest";
import { filterAdminNavigatorSpaces, naturalRoomSort } from "./RoomNavigator";
import { emptyData } from "../lib/data";
import { ALL_CATEGORIES } from "../lib/space-categories";
import { AMENITIES_FILTER } from "../lib/space-discovery";
import type { Row } from "../lib/types";

describe("RoomNavigator", () => {
  it("sorts room identifiers naturally", () => {
    const rooms = ["L-30", "L-10", "L-3", "L-2", "L-1"].map(
      (office_number, index) => ({ id: String(index), office_number }) as Row,
    );

    expect(
      rooms.sort(naturalRoomSort).map((room) => room.office_number),
    ).toEqual(["L-1", "L-2", "L-3", "L-10", "L-30"]);
  });
});

describe("admin navigator filtering", () => {
  const spaces: Row[] = [
    { id: "lab", category: "Lab", office_number: "L-4", status: "Available" },
    {
      id: "office",
      category: "Office",
      office_number: "O-4",
      status: "Occupied",
    },
    {
      id: "amenity",
      category: "Amenities",
      office_number: "A-1",
      status: "Available",
    },
    {
      id: "common",
      category: "Common",
      office_number: "C-4",
      status: "Common",
    },
    {
      id: "custom",
      category: "Storage",
      office_number: "S-4",
      status: "Reserved",
    },
    {
      id: "equipment",
      category: "Equipment rooms",
      office_number: "E-4",
      status: "Available",
    },
  ];
  const data = {
    ...emptyData,
    companies: [
      { id: "bio", name: "Acme Bio", contact_email: "labs@example.test" },
    ],
    occupancies: [
      {
        id: "assignment",
        space_id: "office",
        company_id: "bio",
        starts_on: "2025-01-01",
      },
    ],
    equipment: [{ id: "mixer", space_id: "lab", name: "Test centrifuge" }],
  };

  const ids = (category: string, status: string, query = "") =>
    filterAdminNavigatorSpaces(spaces, data, { category, status, query }).map(
      ({ id }) => id,
    );

  it("combines category and occupancy without losing custom or Equipment rooms mappings", () => {
    expect(ids(ALL_CATEGORIES, "Available")).toEqual([
      "lab",
      "amenity",
      "equipment",
    ]);
    expect(ids("Lab", "Available")).toEqual(["lab"]);
    expect(ids("Office", "Available")).toEqual([]);
    expect(ids("Office", "Occupied")).toEqual(["office"]);
    expect(ids("Equipment", "Available")).toEqual(["equipment"]);
    expect(ids("Storage", "Reserved")).toEqual(["custom"]);
  });

  it("groups both amenity categories independently of occupancy", () => {
    expect(ids(AMENITIES_FILTER, "Occupied")).toEqual(["amenity", "common"]);
    expect(ids(ALL_CATEGORIES, "Common")).toEqual(["common"]);
  });

  it("retains room, company contact and registered equipment lookup with both filters", () => {
    expect(ids("Lab", "Available", "l4")).toEqual(["lab"]);
    expect(ids("Office", "Occupied", "labs@example.test")).toEqual(["office"]);
    expect(ids("Lab", "Available", "centrifuge")).toEqual(["lab"]);
    expect(ids("Lab", "Reserved", "centrifuge")).toEqual([]);
  });
});
