import { describe, expect, it } from "vitest";
import {
  ALL_CATEGORIES,
  filterDiscoverableSpaces,
  PEARL_L7_CATEGORY_BY_ROOM_ID,
  SPACE_CATEGORIES,
  requireSpaceCategory,
  spaceCategory,
  spaceCategoryCounts,
  spaceCategoryOptions,
} from "./space-categories";
import type { Row } from "./types";

describe("space categories", () => {
  it("matches the reviewed inventory totals", () => {
    const values = Object.values(PEARL_L7_CATEGORY_BY_ROOM_ID);
    expect(values.filter((value) => value === "Lab")).toHaveLength(32);
    expect(values.filter((value) => value === "Office")).toHaveLength(12);
    expect(values.filter((value) => value === "Common")).toHaveLength(7);
    expect(
      values.filter((value) => value === "Support / circulation"),
    ).toHaveLength(23);
  });

  it("uses stored category data before the inventory fallback", () => {
    expect(
      spaceCategory({ id: "one", office_number: "L-1", category: "Office" }),
    ).toBe("Office");
    expect(spaceCategory({ id: "two", office_number: "o-9" })).toBe("Office");
  });

  it("accepts saved custom categories and rejects empty or search-only values", () => {
    for (const category of SPACE_CATEGORIES)
      expect(requireSpaceCategory(category)).toBe(category);
    expect(requireSpaceCategory("Research Annex")).toBe("Research Annex");
    for (const invalid of [undefined, null, "", "All Categories"])
      expect(() => requireSpaceCategory(invalid)).toThrow("Choose a Category");
  });

  it("recounts saved category changes independently of Space Type", () => {
    const rooms = [
      {
        id: "lab",
        office_number: "L-1",
        type: "Private office",
        category: "Lab",
      },
      {
        id: "office",
        office_number: "O-1",
        type: "Private office",
        category: "Office",
      },
    ];
    expect(spaceCategoryCounts(rooms)).toEqual({
      Lab: 1,
      Office: 1,
      Common: 0,
      "Support / circulation": 0,
    });
    const saved = rooms.map((room) =>
      room.id === "lab" ? { ...room, category: "Common" } : room,
    );
    expect(spaceCategoryCounts(saved)).toEqual({
      Lab: 0,
      Office: 1,
      Common: 1,
      "Support / circulation": 0,
    });
    expect(saved[0].type).toBe("Private office");
  });

  it("includes configured categories with zero rooms in owner filters", () => {
    const categories = ["Innovation Lab"];
    expect(spaceCategoryOptions([], categories)).toContain("Innovation Lab");
    expect(spaceCategoryCounts([], categories)["Innovation Lab"]).toBe(0);
  });

  it("combines category, occupancy, and text with AND logic", () => {
    const spaces = [
      {
        id: "one",
        office_number: "L-3",
        type: "Medium Lab",
        status: "Available",
      },
      {
        id: "two",
        office_number: "L-4",
        type: "Small Lab",
        status: "Occupied",
      },
      {
        id: "three",
        office_number: "O-9",
        type: "Private Office",
        status: "Available",
      },
    ];
    expect(
      filterDiscoverableSpaces(spaces, {
        query: "medium",
        category: "Lab",
        status: "Available",
        getStatus: (space) => String(space.status),
      }).map((space) => space.office_number),
    ).toEqual(["L-3"]);
    expect(
      filterDiscoverableSpaces(spaces, {
        query: "",
        category: ALL_CATEGORIES,
        status: "All",
        getStatus: (space) => String(space.status),
      }),
    ).toHaveLength(3);
  });

  it("searches owner-approved equipment through the shared filter", () => {
    const spaces = [
      { id: "lab", office_number: "L-3", type: "Medium Lab" },
      { id: "office", office_number: "O-9", type: "Private Office" },
    ];
    expect(
      filterDiscoverableSpaces(spaces, {
        query: "centrifuge",
        category: ALL_CATEGORIES,
        status: "All",
        getStatus: () => "Available",
        getEquipment: (space) =>
          space.id === "lab" ? "Centrifuge refrigerated equipment" : "",
      }).map((space) => space.id),
    ).toEqual(["lab"]);
  });

  it("searches room names and matches every word across company and equipment fields", () => {
    const spaces = [
      { id: "lab", office_number: "L-33", name: "Tissue Research Room" },
      { id: "office", office_number: "O-9", name: "Private office" },
    ];
    const options = {
      query: "tract bio",
      category: ALL_CATEGORIES,
      status: "All",
      getStatus: () => "Available",
      getCompany: (space: Row) =>
        space.id === "lab" ? "Tract Bio contact@example.test" : "",
      getEquipment: (space: Row) =>
        space.id === "lab" ? "Centrifuge refrigerated unit" : "",
    };
    expect(
      filterDiscoverableSpaces(spaces, options).map((space) => space.id),
    ).toEqual(["lab"]);
    expect(
      filterDiscoverableSpaces(spaces, {
        ...options,
        query: "tractbio",
      }).map((space) => space.id),
    ).toEqual(["lab"]);
    expect(
      filterDiscoverableSpaces(spaces, {
        ...options,
        query: "research room",
      }).map((space) => space.id),
    ).toEqual(["lab"]);
    expect(
      filterDiscoverableSpaces(spaces, {
        ...options,
        query: "centrifuge refrigerated",
      }).map((space) => space.id),
    ).toEqual(["lab"]);
    expect(
      filterDiscoverableSpaces(spaces, {
        ...options,
        query: "/",
      }),
    ).toEqual([]);
  });

  it("finds approved amenity types using familiar visitor terms", () => {
    const spaces = [
      { id: "cafe", office_number: "C-3", category: "Common", type: "Cafe" },
      { id: "cafeteria", category: "Common", type: "Cafeteria" },
      { id: "men", office_number: "R701", type: "Men" },
      { id: "women", office_number: "R702", type: "Women" },
      { id: "wc", type: "WC" },
      { id: "restroom", type: "Accessible Restroom" },
      { id: "conference", office_number: "C-1", type: "Conference" },
      { id: "meeting", type: "Meeting Room" },
      {
        id: "lab",
        office_number: "L-15",
        category: "Lab",
        type: "Small Lab",
        name: "Cafe and Women research lab",
      },
    ];
    const find = (query: string) =>
      filterDiscoverableSpaces(spaces, {
        query,
        category: ALL_CATEGORIES,
        status: "All",
        getStatus: () => "Available",
      }).map((space) => space.id);
    for (const query of ["kitchen", "coffee"])
      expect(find(query)).toEqual(["cafe", "cafeteria"]);
    for (const query of ["restroom", "bathroom", "toilet"])
      expect(find(query)).toEqual(["men", "women", "wc", "restroom"]);
    for (const query of ["meeting", "conference"])
      expect(find(query)).toEqual(["conference", "meeting"]);
    expect(find("nonexistent facility")).toEqual([]);
  });

  it("uses facility labels conservatively and keeps alias searches inside active filters", () => {
    const spaces = [
      {
        id: "available-cafe",
        category: "Common",
        name: "Cafeteria",
        status: "Available",
      },
      {
        id: "occupied-cafe",
        category: "Common",
        type: "Cafe",
        status: "Occupied",
      },
      {
        id: "lab",
        category: "Lab",
        type: "Small Lab",
        name: "Cafe research",
        description: "Samples collected near the WC",
        status: "Available",
      },
    ];
    const before = structuredClone(spaces);
    const options = {
      query: "kitchen",
      category: "Common",
      status: "Available",
      getStatus: (space: Row) => String(space.status),
      getCompany: (space: Row) => (space.id === "lab" ? "Cafe Industries" : ""),
      getEquipment: (space: Row) =>
        space.id === "lab" ? "Coffee grinder" : "",
    };
    expect(
      filterDiscoverableSpaces(spaces, options).map((space) => space.id),
    ).toEqual(["available-cafe"]);
    expect(
      filterDiscoverableSpaces(spaces, {
        ...options,
        category: ALL_CATEGORIES,
        query: "bathroom",
      }),
    ).toEqual([]);
    expect(
      filterDiscoverableSpaces(spaces, {
        ...options,
        category: "Lab",
        query: "coffee grinder",
      }).map((space) => space.id),
    ).toEqual(["lab"]);
    expect(spaces).toEqual(before);
  });

  it("matches a complete room code only against the normalized room number", () => {
    const spaces = [
      {
        id: "c1",
        office_number: "C-1",
        category: "Common",
        status: "Available",
      },
      {
        id: "c10",
        office_number: "C-10",
        category: "Common",
        status: "Available",
      },
      { id: "l1", office_number: "L-1", category: "Lab", status: "Occupied" },
      {
        id: "l12",
        office_number: "L-12",
        category: "Lab",
        status: "Available",
      },
      {
        id: "l15",
        office_number: "L-15",
        category: "Lab",
        status: "Available",
        description: "Next to C-1 and L-12",
      },
    ];
    const options = {
      query: "C-1",
      category: ALL_CATEGORIES,
      status: "All",
      getStatus: (space: Row) => String(space.status),
      getCompany: () => "Company C1",
      getEquipment: () => "Plate C-1 CO2 incubator",
    };
    const find = (query: string) =>
      filterDiscoverableSpaces(spaces, { ...options, query }).map(
        (space) => space.id,
      );
    for (const query of ["C-1", "C1", " c 1 "])
      expect(find(query)).toEqual(["c1"]);
    expect(find("L12")).toEqual(["l12"]);
    expect(find("L1")).toEqual(["l1"]);
    expect(find("L-99")).toEqual([]);
    // An unfinished code is still a partial text query. Other equipment and
    // company identifiers are not treated as codes from an unrelated room family.
    expect(
      filterDiscoverableSpaces(spaces, {
        ...options,
        query: "L-",
        getCompany: undefined,
        getEquipment: undefined,
      }).map((space) => space.id),
    ).toEqual(["l1", "l12", "l15"]);
    expect(find("CO2")).toHaveLength(spaces.length);
    expect(find("company")).toHaveLength(spaces.length);
    expect(find("C1 company")).toHaveLength(spaces.length);
    expect(
      filterDiscoverableSpaces(spaces, { ...options, category: "Lab" }),
    ).toEqual([]);
    expect(
      filterDiscoverableSpaces(spaces, { ...options, status: "Occupied" }),
    ).toEqual([]);
  });
});
