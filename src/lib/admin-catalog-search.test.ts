import { describe, expect, it } from "vitest";
import { emptyData, type Data } from "./data";
import { searchAdminCatalog } from "./admin-catalog-search";

const data: Data = {
  ...emptyData,
  buildings: [{ id: "building", name: "Pearl", public_published: false }],
  floors: [
    { id: "floor-7", name: "Level 7", building_id: "building" },
    { id: "floor-8", name: "Level 8", building_id: "building" },
  ],
  scans: [
    { id: "scan-7", building_id: "building", model_id: "model-7" },
    { id: "scan-8", building_id: "building", model_id: "model-8" },
  ],
  scan_floors: [
    { id: "link-7", scan_id: "scan-7", floor_id: "floor-7" },
    { id: "link-8", scan_id: "scan-8", floor_id: "floor-8" },
  ],
  spaces: [
    {
      id: "lab",
      office_number: "L-3",
      type: "Medium Lab",
      amenities: ["Cold storage"],
      building_id: "building",
      floor_id: "floor-7",
      status: "Occupied",
      public_published: false,
    },
    {
      id: "office",
      office_number: "O-3",
      category: "Office",
      building_id: "building",
      floor_id: "floor-8",
    },
    {
      id: "archive",
      name: "Archived lab",
      office_number: "L-4",
      building_id: "building",
      floor_id: "floor-7",
      archived_at: "2026-01-01",
    },
  ],
  occupancies: [
    {
      id: "assignment",
      space_id: "lab",
      company_id: "company",
      starts_on: "2020-01-01",
    },
  ],
  companies: [
    { id: "company", name: "Café Bio", description: "Cell research" },
  ],
  equipment: [
    {
      id: "scope",
      name: "Confocal Microscope",
      manufacturer: "Zeiss",
      equipment_model: "LSM 980",
      space_id: "lab",
      scan_id: "scan-7",
      model_id: "model-7",
      review_status: "Pending",
      public_published: false,
      visible: false,
    },
    {
      id: "artec",
      name: "Artec 3D Scanner",
      building_id: "building",
      floor_id: "floor-7",
    },
    { id: "old", name: "Archived scope", space_id: "archive" },
    { id: "deleted", name: "Deleted scope", archived_at: "2026-01-01" },
  ],
};

describe("authenticated workspace global search", () => {
  it("includes private spaces, pending equipment and all loaded floors", () => {
    expect(searchAdminCatalog(data, "L3").map((result) => result.id)).toEqual([
      "space:lab",
      "equipment:scope",
    ]);
    expect(searchAdminCatalog(data, "level 8")[0]).toMatchObject({
      id: "space:office",
      context: "Pearl · Level 8",
      scanId: "scan-8",
    });
    expect(searchAdminCatalog(data, "zeiss 980")[0]).toMatchObject({
      id: "equipment:scope",
      scanId: "scan-7",
      context: "Pearl · Level 7 · L-3",
    });
  });

  it("matches normalized room IDs, current companies, amenities and translations", () => {
    for (const query of ["l-3", "cafe bio", "cell research", "cold storage"])
      expect(searchAdminCatalog(data, query)[0]?.id).toBe("space:lab");
    expect(
      searchAdminCatalog(data, "bureau", (value) =>
        value === "Office" ? "Bureau" : value,
      )[0]?.id,
    ).toBe("space:office");
    expect(searchAdminCatalog(data, "L3 missing")).toEqual([]);
    expect(searchAdminCatalog(data, "  ")).toEqual([]);
  });

  it("omits archived inventory and associations outside the supplied snapshot", () => {
    expect(searchAdminCatalog(data, "archived")).toEqual([]);
    const catalog = {
      ...data,
      spaces: [
        ...data.spaces,
        { id: "foreign", name: "Secret room", building_id: "unloaded" },
      ],
      equipment: [
        ...data.equipment,
        { id: "foreign", name: "Secret scope", space_id: "unloaded" },
      ],
    };
    expect(searchAdminCatalog(catalog, "secret")).toEqual([]);
  });

  it("does not confuse room aliases with matching letters in equipment names", () => {
    expect(
      searchAdminCatalog(data, "L3").map((result) => result.id),
    ).not.toContain("equipment:artec");
  });

  it("prefers a saved room viewpoint and never selects a scan from another floor", () => {
    const catalog = {
      ...data,
      scans: [
        ...data.scans,
        { id: "scan-7b", building_id: "building", model_id: "model-7b" },
      ],
      scan_floors: [
        ...data.scan_floors,
        { id: "link-7b", scan_id: "scan-7b", floor_id: "floor-7" },
      ],
      room_viewpoints: [{ id: "view", space_id: "lab", scan_id: "scan-7b" }],
    };
    expect(searchAdminCatalog(catalog, "L3")[0]?.scanId).toBe("scan-7b");
    const conflictingEquipment = {
      ...catalog,
      equipment: [{ ...data.equipment[0], scan_id: "scan-8" }],
    };
    expect(searchAdminCatalog(conflictingEquipment, "Zeiss")[0]?.scanId).toBe(
      "",
    );
    expect(
      searchAdminCatalog({ ...data, scan_floors: [] }, "L3")[0]?.scanId,
    ).toBe("");
  });
});
