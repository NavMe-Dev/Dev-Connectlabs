import { describe, expect, it } from "vitest";
import {
  AMENITIES_FILTER,
  filterSpaceDiscovery,
  isAmenity,
  discoveryCategories,
} from "./space-discovery";
import type { Row } from "./types";
const spaces = [
  {
    id: "cafe",
    office_number: "C-3",
    category: "Common",
    type: "Cafe",
    published_status: "Available",
  },
  {
    id: "restroom",
    office_number: "R701",
    category: "Amenities",
    type: "Women",
    published_status: "Available",
  },
  {
    id: "electrical",
    category: "Support / Circulation",
    type: "Electrical",
    published_status: "Available",
  },
  {
    id: "lab",
    category: "Lab",
    type: "Small Lab",
    name: "Cafe research lab",
    published_status: "Available",
  },
  {
    id: "office",
    category: "Office",
    type: "Office",
    published_status: "Occupied",
  },
] as Row[];
describe("visitor amenities", () => {
  it("groups existing common facilities and restrooms without guessing from names", () => {
    expect(spaces.filter(isAmenity).map((s) => s.id)).toEqual([
      "cafe",
      "restroom",
    ]);
  });
  it("combines amenity search and status without changing input records or other categories", () => {
    const before = JSON.stringify(spaces);
    const options = {
      query: "C-3",
      category: AMENITIES_FILTER,
      status: "Available",
      getStatus: (s: Row) => String(s.published_status),
    };
    expect(filterSpaceDiscovery(spaces, options).map((s) => s.id)).toEqual([
      "cafe",
    ]);
    expect(
      filterSpaceDiscovery(spaces, {
        ...options,
        query: "",
        category: "Lab",
      }).map((s) => s.id),
    ).toEqual(["lab"]);
    expect(
      filterSpaceDiscovery(spaces, {
        ...options,
        query: "",
        status: "Occupied",
      }),
    ).toEqual([]);
    expect(JSON.stringify(spaces)).toBe(before);
  });
});

it("visitor category counts are exclusive and preserve inventory categories", () => {
  const before = structuredClone(spaces);
  const options = {
    query: "",
    status: "All",
    getStatus: (s: Row) => String(s.published_status),
  };
  const categories = discoveryCategories(spaces);
  expect(categories).not.toContain("Common");
  expect(categories).not.toContain("Support / Circulation");
  const groups = categories.map((category) =>
    filterSpaceDiscovery(spaces, { ...options, category }),
  );
  expect(groups.flat().length).toBe(spaces.length - 1);
  expect(new Set(groups.flat().map((s) => s.id)).size).toBe(spaces.length - 1);
  expect(
    filterSpaceDiscovery(spaces, {
      ...options,
      category: "Support / Circulation",
    }).map((s) => s.id),
  ).toEqual(["electrical"]);
  expect(spaces).toEqual(before);
});
