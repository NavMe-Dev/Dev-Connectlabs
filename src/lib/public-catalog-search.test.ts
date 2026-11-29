import { describe, expect, it } from "vitest";
import { emptyExperience } from "./experience";
import { searchPublicCatalog } from "./public-catalog-search";
const data = {
  ...emptyExperience,
  buildings: [{ id: "b", name: "Pearl", public_published: true }],
  floors: [
    { id: "f7", name: "Level 7", building_id: "b" },
    { id: "f8", name: "Level 8", building_id: "b" },
  ],
  spaces: [
    {
      id: "lab",
      office_number: "L-3",
      type: "Medium Lab",
      amenities: ["Cold storage"],
      published_company: "Café Bio",
      building_id: "b",
      floor_id: "f7",
    },
    {
      id: "office",
      office_number: "O-3",
      category: "Office",
      building_id: "b",
      floor_id: "f8",
    },
  ],
  equipment: [
    {
      id: "scope",
      name: "Microscope",
      manufacturer: "Zeiss",
      keywords: ["Confocal"],
      space_id: "lab",
      floor_id: "f7",
      building_id: "b",
      review_status: "Approved",
      public_published: true,
    },
    {
      id: "private",
      name: "Secret confocal",
      floor_id: "f7",
      building_id: "b",
      review_status: "Pending",
      public_published: false,
    },
  ],
};
describe("published global search", () => {
  it("matches room numbers without punctuation, companies, accents and amenities", () => {
    for (const query of ["L3", "l-3", "cafe bio", "cold storage"])
      expect(searchPublicCatalog(data, query)[0]?.id).toBe("space:lab");
    expect(searchPublicCatalog(data, "L3").map((item) => item.id)).toEqual([
      "space:lab",
      "equipment:scope",
    ]);
  });
  it("includes other floors and searches approved equipment metadata", () => {
    expect(searchPublicCatalog(data, "Level 8")[0]).toMatchObject({
      id: "space:office",
      context: "Pearl · Level 8",
    });
    expect(
      searchPublicCatalog(data, "zeiss confocal").map((item) => item.id),
    ).toEqual(["equipment:scope"]);
  });
  it("excludes unapproved or unpublished equipment, including native candidates", () => {
    expect(searchPublicCatalog(data, "secret", data.equipment)).toEqual([]);
    expect(
      searchPublicCatalog(data, "confocal", data.equipment).map(
        (item) => item.id,
      ),
    ).toEqual(["equipment:scope"]);
  });
  it("matches localized categories and requires all query words", () => {
    expect(
      searchPublicCatalog(data, "bureau", [], (value) =>
        value === "Office" ? "Bureau" : value,
      )[0]?.id,
    ).toBe("space:office");
    expect(searchPublicCatalog(data, "L3 nonexistent")).toEqual([]);
    expect(searchPublicCatalog(data, "  ")).toEqual([]);
  });
});

it("global search includes approved facility aliases without converting tenant names into amenities", () => {
  const catalog = {
    ...data,
    spaces: [
      ...data.spaces,
      {
        id: "cafe",
        office_number: "C-3",
        type: "Cafe",
        category: "Amenities",
        building_id: "b",
        floor_id: "f7",
      },
      {
        id: "restroom",
        office_number: "R702",
        type: "Men",
        category: "Amenities",
        building_id: "b",
        floor_id: "f7",
      },
      {
        id: "conference",
        office_number: "C-1",
        type: "Conference",
        category: "Amenities",
        building_id: "b",
        floor_id: "f7",
      },
    ],
  };
  expect(
    searchPublicCatalog(catalog, "kitchen").map((item) => item.id),
  ).toEqual(["space:cafe"]);
  expect(
    searchPublicCatalog(catalog, "restroom").map((item) => item.id),
  ).toEqual(["space:restroom"]);
  expect(
    searchPublicCatalog(catalog, "meeting").map((item) => item.id),
  ).toEqual(["space:conference"]);
});

it("an exact C3 room search does not match the letters in Artec 3D Scanner", () => {
  const catalog = {
    ...data,
    spaces: [
      ...data.spaces,
      { ...data.spaces[0], id: "cafe", office_number: "C-3", type: "Cafe" },
    ],
    equipment: [
      ...data.equipment,
      { ...data.equipment[0], id: "artec", name: "Artec 3D Scanner" },
    ],
  };
  expect(searchPublicCatalog(catalog, "c3").map((result) => result.id)).toEqual(
    ["space:cafe"],
  );
});
