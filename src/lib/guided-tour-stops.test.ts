import { describe, expect, it } from "vitest";
import { emptyData, type Data } from "./data";
import {
  guidedAmenityCandidates,
  guidedEquipmentCandidates,
  guidedTourStops,
} from "./guided-tour-stops";
import type { Row } from "./types";

const scan: Row = {
  id: "scan",
  building_id: "building",
  model_id: "model",
};
function fixture(): Data {
  return structuredClone({
    ...emptyData,
    buildings: [{ id: "building", public_published: true }],
    floors: [{ id: "floor", building_id: "building", public_published: true }],
    scans: [scan],
    scan_floors: [
      {
        id: "scan-floor",
        scan_id: scan.id,
        floor_id: "floor",
        building_id: scan.building_id,
      },
    ],
    spaces: [
      {
        id: "amenity",
        building_id: "building",
        floor_id: "floor",
        office_number: "C-2",
        category: "Common",
        type: "Cafe",
        name: "Cafe",
        public_published: true,
      },
    ],
    room_viewpoints: [
      {
        id: "viewpoint",
        building_id: "building",
        scan_id: scan.id,
        model_id: scan.model_id,
        space_id: "amenity",
        sweep_id: "sweep",
        position_x: 1,
        position_y: 2,
        position_z: 3,
        rotation_x: 0,
        rotation_y: 45,
      },
    ],
    equipment: [
      {
        id: "equipment",
        building_id: "building",
        floor_id: "floor",
        scan_id: scan.id,
        model_id: scan.model_id,
        space_id: "amenity",
        matterport_tag_id: "native-tag",
        name: "Microscope 2",
        review_status: "Approved",
        public_published: true,
        position_x: 1,
        position_y: 2,
        position_z: 3,
      },
    ],
  });
}

describe("guided amenities and equipment stops", () => {
  it("includes an approved unpinned inventory item in its verified room chapter without inventing an anchor", () => {
    const data = fixture();
    Object.assign(data.equipment[0], {
      matterport_tag_id: "connectlabs:inventory",
      position_x: null,
      position_y: null,
      position_z: null,
    });
    const before = structuredClone(data.equipment[0]);
    expect(guidedTourStops(data, scan, true).equipment).toHaveLength(1);
    expect(data.equipment[0]).toEqual(before);
    data.room_viewpoints = [];
    expect(guidedTourStops(data, scan, true).equipment).toHaveLength(0);
  });
  it("groups selected instruments by explicit room while retaining unassigned stops and editor order", () => {
    const data = fixture();
    data.equipment.push(
      {
        ...data.equipment[0],
        id: "second",
        name: "Second",
        matterport_tag_id: "second-tag",
      },
      {
        ...data.equipment[0],
        id: "unassigned",
        name: "Unassigned",
        matterport_tag_id: "unassigned-tag",
        space_id: undefined,
      },
    );
    data.scans[0].guided_equipment_ids = ["second", "unassigned", "equipment"];
    const before = structuredClone(data);
    const chapters = guidedTourStops(data, scan, true).equipment;
    expect(chapters).toHaveLength(2);
    expect(chapters[0].id).toBe("equipment-room:floor:amenity");
    expect(chapters[0].items!.map((item) => item.id)).toEqual([
      "second",
      "equipment",
    ]);
    expect(chapters[1].room).toBeUndefined();
    expect(chapters[1].items!.map((item) => item.id)).toEqual(["unassigned"]);
    expect(data).toEqual(before);
  });
  it("uses matching saved targets without changing source records", () => {
    const data = fixture();
    const before = structuredClone(data);
    const stops = guidedTourStops(data, scan, false);
    expect(stops.amenities.map((stop) => stop.id)).toEqual(["amenity:amenity"]);
    expect(stops.equipment.map((stop) => stop.id)).toEqual([
      "equipment:equipment",
    ]);
    expect(stops.amenities[0].row).toBe(data.spaces[0]);
    expect(data).toEqual(before);
  });

  it("accepts omitted parent flags only from the published projection", () => {
    const data = fixture();
    delete data.buildings[0].public_published;
    delete data.floors[0].public_published;
    delete data.spaces[0].public_published;
    // Public scan-floor projections need not repeat the building ID.
    delete data.scan_floors[0].building_id;
    expect(guidedTourStops(data, scan, true).amenities).toHaveLength(1);
    expect(guidedTourStops(data, scan, true).equipment).toHaveLength(1);
    expect(guidedTourStops(data, scan, false)).toEqual({
      amenities: [],
      equipment: [],
    });
  });

  it.each(["Common", "Amenities"])(
    "uses the existing %s amenity category",
    (category) => {
      const data = fixture();
      data.spaces[0].category = category;
      expect(guidedTourStops(data, scan, false).amenities).toHaveLength(1);
    },
  );

  it("does not infer amenities from names or change other inventory categories", () => {
    const data = fixture();
    data.spaces[0].category = "Lab";
    data.spaces[0].name = "Cafe lobby wellness conference lab";
    expect(guidedTourStops(data, scan, false).amenities).toEqual([]);
    expect(data.spaces[0].category).toBe("Lab");
  });

  it.each([
    ["buildings", "public_published", false],
    ["floors", "public_published", false],
    ["floors", "building_id", "other"],
    ["scan_floors", "scan_id", "other"],
    ["scan_floors", "floor_id", "other"],
    ["scan_floors", "building_id", "other"],
    ["scans", "model_id", "other"],
    ["scans", "building_id", "other"],
    ["spaces", "public_published", false],
    ["spaces", "archived_at", "2026-11-19"],
    ["spaces", "building_id", "other"],
    ["spaces", "floor_id", "other"],
  ])("rejects mismatched or unpublished %s.%s", (entity, field, value) => {
    const data = fixture();
    data[entity as "buildings"][0][String(field)] = value;
    expect(guidedTourStops(data, scan, false)).toEqual({
      amenities: [],
      equipment: [],
    });
    expect(guidedTourStops(data, scan, true)).toEqual({
      amenities: [],
      equipment: [],
    });
  });

  it.each([
    { model_id: "other" },
    { scan_id: "other" },
    { building_id: "other" },
    { space_id: "other" },
    { position_x: NaN },
    { rotation_y: Infinity },
    { sweep_id: " " },
  ])("excludes an amenity with an invalid viewpoint %j", (changes) => {
    const data = fixture();
    Object.assign(data.room_viewpoints[0], changes);
    expect(guidedTourStops(data, scan, false).amenities).toEqual([]);
    // An equipment destination uses its own native tag, not the room viewpoint.
    expect(guidedTourStops(data, scan, false).equipment).toHaveLength(1);
  });

  it("excludes rooms without viewpoints while preserving room-optional equipment", () => {
    const data = fixture();
    data.room_viewpoints = [];
    delete data.equipment[0].space_id;
    expect(guidedTourStops(data, scan, false).amenities).toEqual([]);
    expect(guidedTourStops(data, scan, false).equipment).toHaveLength(1);
    data.spaces = [];
    expect(guidedTourStops(data, scan, false).equipment).toHaveLength(1);
  });

  it("includes newly captured amenities in automatic tours and honors an explicit ordered list", () => {
    const data = fixture();
    data.spaces.push(
      { ...data.spaces[0], id: "pending", office_number: "C-3" },
      {
        ...data.spaces[0],
        id: "private",
        office_number: "C-4",
        public_published: false,
      },
    );
    expect(
      guidedAmenityCandidates(data, scan).map(({ readiness }) => readiness),
    ).toEqual(["ready", "missing-viewpoint", "unpublished"]);
    expect(
      guidedTourStops(data, scan, false).amenities.map(({ row }) => row.id),
    ).toEqual(["amenity"]);

    data.room_viewpoints.push({
      ...data.room_viewpoints[0],
      id: "new-viewpoint",
      space_id: "pending",
    });
    expect(
      guidedTourStops(data, scan, false).amenities.map(({ row }) => row.id),
    ).toEqual(["amenity", "pending"]);

    data.scans[0].guided_amenity_space_ids = [
      "pending",
      "private",
      "amenity",
      "pending",
    ];
    expect(
      guidedTourStops(data, scan, true).amenities.map(({ row }) => row.id),
    ).toEqual(["pending", "amenity"]);
    data.scans[0].guided_amenity_space_ids = [];
    expect(guidedTourStops(data, scan, true).amenities).toEqual([]);
    expect(guidedTourStops(data, scan, true).equipment).toHaveLength(1);
  });

  it.each([
    { review_status: "Pending" },
    { review_status: "Rejected" },
    { public_published: false },
    { public_published: undefined },
    { visible: false },
    { building_id: "other" },
    { scan_id: "other" },
    { model_id: "other" },
    { floor_id: "other" },
    { floor_id: undefined },
    { space_id: "missing" },
    { matterport_tag_id: "connectlabs:custom-tag" },
    { matterport_tag_id: "" },
    { matterport_tag_id: " " },
    { matterport_tag_id: undefined },
    { position_x: undefined },
    { position_y: null },
    { position_z: "" },
    { position_z: Infinity },
    { position_z: "invalid" },
  ])(
    "rejects equipment without an approved matching native target %j",
    (changes) => {
      const data = fixture();
      Object.assign(data.equipment[0], changes);
      data.room_viewpoints = [];
      expect(guidedTourStops(data, scan, false).equipment).toEqual([]);
      expect(guidedTourStops(data, scan, true).equipment).toEqual([]);
    },
  );

  it("keeps equipment order independent from Amenities and other equipment navigation", () => {
    const data = fixture();
    data.equipment.push(
      {
        ...data.equipment[0],
        id: "mixer",
        name: "Vortex Mixer",
        matterport_tag_id: "mixer-tag",
      },
      {
        ...data.equipment[0],
        id: "draft",
        matterport_tag_id: "draft-tag",
        public_published: false,
      },
    );
    data.scans[0].guided_equipment_ids = [
      "mixer",
      "draft",
      "equipment",
      "mixer",
    ];
    expect(
      guidedTourStops(data, scan, true).equipment.flatMap((stop) =>
        stop.items!.map((row) => row.id),
      ),
    ).toEqual(["mixer", "equipment"]);

    data.scans[0].guided_equipment_ids = [];
    const stops = guidedTourStops(data, scan, true);
    expect(stops.equipment).toEqual([]);
    expect(stops.amenities).toHaveLength(1);
    expect(
      guidedEquipmentCandidates(data, scan, true).map(({ id }) => id),
    ).toEqual(["equipment", "mixer"]);

    data.scans[0].guided_equipment_ids = null;
    expect(
      guidedTourStops(data, scan, false).equipment.flatMap((stop) =>
        stop.items!.map((row) => row.id),
      ),
    ).toEqual(["equipment", "mixer"]);
  });

  it("requires an assigned room to be on the equipment's exact floor", () => {
    const data = fixture();
    data.floors.push({
      id: "floor-2",
      building_id: "building",
      public_published: true,
    });
    data.scan_floors.push({
      id: "link-2",
      building_id: "building",
      scan_id: scan.id,
      floor_id: "floor-2",
    });
    data.equipment[0].floor_id = "floor-2";
    expect(guidedTourStops(data, scan, true).equipment).toEqual([]);
    delete data.equipment[0].space_id;
    expect(guidedTourStops(data, scan, true).equipment).toHaveLength(1);
  });

  it("naturally orders and deduplicates stops and native tag identities", () => {
    const data = fixture();
    for (const number of [10, 1]) {
      data.spaces.push({
        ...data.spaces[0],
        id: `room-${number}`,
        office_number: `C-${number}`,
      });
      data.room_viewpoints.push({
        ...data.room_viewpoints[0],
        id: `view-${number}`,
        space_id: `room-${number}`,
      });
      data.equipment.push({
        ...data.equipment[0],
        id: `equipment-${number}`,
        matterport_tag_id: `tag-${number}`,
        name: `Microscope ${number}`,
      });
    }
    data.spaces.push({ ...data.spaces[0] });
    data.equipment.push(
      { ...data.equipment[0] },
      { ...data.equipment[0], id: "duplicate-tag", name: "Z duplicate" },
    );
    const stops = guidedTourStops(data, scan, false);
    expect(stops.amenities.map((stop) => stop.row.office_number)).toEqual([
      "C-1",
      "C-2",
      "C-10",
    ]);
    expect(
      stops.equipment.flatMap((stop) => stop.items!.map((row) => row.name)),
    ).toEqual(["Microscope 1", "Microscope 2", "Microscope 10"]);
  });
});
