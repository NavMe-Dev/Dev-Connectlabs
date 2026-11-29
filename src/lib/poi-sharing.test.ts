import { describe, expect, it } from "vitest";
import { emptyData } from "./data";
import type { ExperienceData } from "./experience";
import {
  canonicalPoiSearch,
  poiShareUrl,
  resolveSharedPoi,
} from "./poi-sharing";

function published(): ExperienceData {
  return {
    ...structuredClone(emptyData),
    buildings: [{ id: "b1" }, { id: "b2" }],
    floors: [
      { id: "f1", building_id: "b1" },
      { id: "f2", building_id: "b2" },
    ],
    scans: [{ id: "scan1", building_id: "b1", model_id: "model1" }],
    scan_floors: [{ id: "sf1", scan_id: "scan1", floor_id: "f1" }],
    spaces: [
      { id: "s1", building_id: "b1", floor_id: "f1", office_number: "L-3" },
    ],
    room_viewpoints: [
      {
        id: "v1",
        space_id: "s1",
        building_id: "b1",
        scan_id: "scan1",
        model_id: "model1",
        sweep_id: "sweep1",
        position_x: 1,
        position_y: 2,
        position_z: 3,
        rotation_x: 0,
        rotation_y: 50,
      },
    ],
    blueprints: [{ id: "plan1", building_id: "b1", scan_id: "scan1" }],
    // Anonymous RPC omits approved: membership already represents publication.
    polygons: [
      {
        id: "p1",
        blueprint_id: "plan1",
        space_id: "s1",
        points: [
          [0, 0],
          [20, 0],
          [20, 20],
        ],
      },
    ],
    equipment: [
      {
        id: "e1",
        name: "Bambu Printer",
        building_id: "b1",
        floor_id: "f1",
        space_id: "s1",
        scan_id: "scan1",
        model_id: "model1",
        matterport_tag_id: "tag-1",
        position_x: 0,
        position_y: 2,
        position_z: 3,
        review_status: "Approved",
        public_published: true,
      },
    ],
  };
}

describe("published POI share resolution", () => {
  it("resolves stable room IDs and the existing L-3 link to the saved camera and floorplan", () => {
    for (const query of [
      "?category=space:s1",
      "?category=L-3",
      "?poi=space:s1",
      "?room=L-3",
    ]) {
      expect(resolveSharedPoi(published(), query).poi).toMatchObject({
        kind: "space",
        id: "s1",
        label: "L-3",
        buildingId: "b1",
        floorId: "f1",
        scanId: "scan1",
        navigation: "viewpoint",
        viewpoint: { id: "v1" },
        polygon: { id: "p1" },
      });
    }
  });

  it("shares an approved equipment record by its database ID and validates its native position", () => {
    expect(
      resolveSharedPoi(published(), "?category=equipment:e1").poi,
    ).toMatchObject({ kind: "equipment", id: "e1", navigation: "equipment" });
    expect(
      resolveSharedPoi(published(), "?poi=equipment:e1").poi,
    ).toMatchObject({
      kind: "equipment",
      id: "e1",
      label: "Bambu Printer",
      navigation: "equipment",
      equipment: { matterport_tag_id: "tag-1" },
      space: { id: "s1" },
    });
    expect(resolveSharedPoi(published(), "?poi=equipment:tag-1")).toEqual({
      requested: true,
    });
  });

  it("keeps public rooms shareable without inventing a camera when viewpoints or scans are absent", () => {
    const data = published();
    data.room_viewpoints = [];
    expect(resolveSharedPoi(data, "?poi=space:s1").poi?.navigation).toBe(
      "floorplan",
    );
    data.scans = [];
    expect(resolveSharedPoi(data, "?poi=space:s1").poi?.navigation).toBe(
      "card",
    );
  });

  it("does not use another model's saved viewpoint or polygon", () => {
    const data = published();
    data.room_viewpoints[0].model_id = "other-model";
    data.polygons[0].blueprint_id = "private-plan";
    expect(resolveSharedPoi(data, "?poi=space:s1").poi).toMatchObject({
      navigation: "card",
      viewpoint: undefined,
      polygon: undefined,
    });
  });

  it("ignores all share selectors during owner preview", () => {
    expect(resolveSharedPoi(published(), "?poi=space:s1", true)).toEqual({
      requested: false,
    });
    expect(resolveSharedPoi(published(), "?poi=space:s1&preview=1")).toEqual({
      requested: false,
    });
    expect(resolveSharedPoi(published(), "?category=L-3&preview=1")).toEqual({
      requested: false,
    });
  });

  it("rejects unpublished records and broken building/floor relationships", () => {
    expect(resolveSharedPoi(published(), "?poi=space:private-room")).toEqual({
      requested: true,
    });
    for (const mutate of [
      (data: ExperienceData) => {
        data.buildings = [];
      },
      (data: ExperienceData) => {
        data.floors[0].building_id = "b2";
      },
      (data: ExperienceData) => {
        data.spaces[0].archived_at = "2026-11-13";
      },
    ]) {
      const data = published();
      mutate(data);
      expect(resolveSharedPoi(data, "?poi=space:s1").poi).toBeUndefined();
    }
  });

  it("does not choose arbitrarily between duplicate legacy room labels", () => {
    const data = published();
    data.spaces.push({
      id: "s2",
      office_number: "L-3",
      building_id: "b2",
      floor_id: "f2",
    });
    expect(resolveSharedPoi(data, "?room=L-3").poi).toBeUndefined();
    expect(resolveSharedPoi(data, "?category=L-3").poi).toBeUndefined();
    expect(resolveSharedPoi(data, "?category=space:s1").poi?.id).toBe("s1");
    expect(resolveSharedPoi(data, "?poi=space:s1").poi?.id).toBe("s1");
  });

  it("rejects mixed/duplicate selectors and malformed IDs", () => {
    for (const query of [
      "?poi=space:s1&room=L-3",
      "?category=L-3&room=L-3",
      "?category=space:s1&poi=space:s1",
      "?category=L-3&category=L-3",
      "?category=space:",
      "?category=space:../s1",
      "?poi=space:s1&poi=equipment:e1",
      "?room=L-3&room=L-3",
      "?poi=space:",
      "?poi=space:../s1",
      "?poi=javascript:alert(1)",
    ]) {
      expect(resolveSharedPoi(published(), query)).toEqual({ requested: true });
    }
    expect(resolveSharedPoi(published(), "?filter=All")).toEqual({
      requested: false,
    });
  });

  it("requires explicit equipment approval and publication regardless of native tag", () => {
    for (const patch of [
      { review_status: "Pending" },
      { public_published: false },
      { visible: false },
      { building_id: "b2" },
      { floor_id: "f2" },
      { scan_id: "private-scan" },
      { model_id: "other-model" },
      { space_id: "private-room" },
    ]) {
      const data = published();
      Object.assign(data.equipment[0], patch);
      expect(resolveSharedPoi(data, "?poi=equipment:e1").poi).toBeUndefined();
    }
  });

  it("falls back to a public card or floorplan for workbook-only or unpositioned equipment", () => {
    for (const patch of [
      { matterport_tag_id: "connectlabs:workbook:item1" },
      { position_x: null },
      { matterport_tag_id: "" },
    ]) {
      const data = published();
      Object.assign(data.equipment[0], patch);
      expect(resolveSharedPoi(data, "?poi=equipment:e1").poi?.navigation).toBe(
        "floorplan",
      );
      data.polygons = [];
      expect(resolveSharedPoi(data, "?poi=equipment:e1").poi?.navigation).toBe(
        "card",
      );
    }
  });
});

describe("canonical location URLs", () => {
  it("shares equipment by name while leaving room numbers and legacy ID links valid", () => {
    const data = published();
    const shareEquipment = () =>
      new URL(
        poiShareUrl(
          "https://connectlabs.navme.space",
          "equipment",
          "e1",
          data.spaces,
          data.equipment,
        ),
      );
    const link = shareEquipment();
    expect(link.search).toBe("?category=bambu-printer");
    expect(resolveSharedPoi(data, link.search).poi?.id).toBe("e1");
    expect(resolveSharedPoi(data, "?category=equipment%3Ae1").poi?.id).toBe(
      "e1",
    );
    data.equipment.push({
      ...data.equipment[0],
      id: "other",
      name: "Bambu - Printer",
      public_published: false,
    });
    expect(shareEquipment().search).toBe(link.search);
    data.equipment[1].public_published = true;
    expect(resolveSharedPoi(data, link.search).poi).toBeUndefined();
    expect(shareEquipment().searchParams.get("category")).toBe("equipment:e1");
    data.spaces[0].office_number = "BAMBU-PRINTER";
    expect(resolveSharedPoi(data, link.search).poi?.id).toBe("s1");
  });

  it("shares the exact readable space number and resolves back to the same published location", () => {
    const data = published();
    const url = poiShareUrl(
      "https://connectlabs.navme.space",
      "space",
      "s1",
      data.spaces,
    );
    expect(url).toBe("https://connectlabs.navme.space/experience?category=L-3");
    expect(resolveSharedPoi(data, new URL(url).search).poi?.id).toBe("s1");
    data.spaces[0].office_number = "Office A & B";
    const escaped = new URL(
      poiShareUrl(
        "https://connectlabs.navme.space",
        "space",
        "s1",
        data.spaces,
      ),
    );
    expect(escaped.searchParams.get("category")).toBe("Office A & B");
    expect(resolveSharedPoi(data, escaped.search).poi?.id).toBe("s1");
  });

  it("uses a stable target when public numbers collide across properties or have reserved syntax", () => {
    const data = published();
    data.spaces.push({
      id: "s2",
      building_id: "b2",
      floor_id: "f2",
      office_number: " l-3 ",
    });
    const url = new URL(
      poiShareUrl(
        "https://connectlabs.navme.space",
        "space",
        "s1",
        data.spaces,
      ),
    );
    expect(url.searchParams.get("category")).toBe("space:s1");
    expect(resolveSharedPoi(data, url.search).poi?.id).toBe("s1");
    data.spaces[0].office_number = "equipment:e1";
    expect(
      new URL(
        poiShareUrl(
          "https://connectlabs.navme.space",
          "space",
          "s1",
          data.spaces,
        ),
      ).searchParams.get("category"),
    ).toBe("space:s1");
  });

  it("drops preview, credentials, filters and hash while keeping only the stable target", () => {
    const url = new URL(
      poiShareUrl(
        "https://user:secret@connectlabs.navme.space/editor?preview=1&token=secret#camera",
        "space",
        "s1",
      ),
    );
    expect(url.origin).toBe("https://connectlabs.navme.space");
    expect(url.pathname).toBe("/experience");
    expect([...url.searchParams]).toEqual([["category", "space:s1"]]);
    expect(url.hash).toBe("");
    expect(url.username).toBe("");
    expect(poiShareUrl("http://127.0.0.1:5191", "equipment", "e1")).toBe(
      "http://127.0.0.1:5191/experience?category=equipment%3Ae1",
    );
  });

  it("does not turn arbitrary URLs or unsafe target strings into share links", () => {
    expect(() => poiShareUrl("javascript:alert(1)", "space", "s1")).toThrow();
    expect(() =>
      poiShareUrl("https://connectlabs.navme.space", "space", "s1?preview=1"),
    ).toThrow();
  });
});

describe("legacy location URL normalization", () => {
  it("renames room and poi selectors while preserving their exact target and unrelated parameters", () => {
    const friendly = new URLSearchParams(
      canonicalPoiSearch("?room=L-3&language=en"),
    );
    expect([...friendly]).toEqual([
      ["language", "en"],
      ["category", "L-3"],
    ]);
    expect(canonicalPoiSearch("?poi=equipment%3Ae1")).toBe(
      "?category=equipment%3Ae1",
    );
    for (const legacy of ["?room=L-3", "?poi=space:s1", "?poi=equipment:e1"]) {
      expect(resolveSharedPoi(published(), canonicalPoiSearch(legacy))).toEqual(
        resolveSharedPoi(published(), legacy),
      );
    }
  });

  it("leaves previews, existing category URLs, and ambiguous selectors unchanged", () => {
    for (const search of [
      "?room=L-3&preview=1",
      "?poi=space:s1&preview=1",
      "?category=L-3",
      "?category=L-3&room=L-3",
      "?room=L-3&room=L-3",
      "?room=L-3&poi=space:s1",
      "?language=en",
      "",
    ]) {
      expect(canonicalPoiSearch(search)).toBe(search);
    }
  });
});
