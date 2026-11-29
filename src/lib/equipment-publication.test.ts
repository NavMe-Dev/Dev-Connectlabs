import { describe, expect, it } from "vitest";
import { emptyData, type Data } from "./data";
import {
  equipmentIsPublic,
  equipmentPublicationBlocker,
} from "./equipment-publication";
import type { Row } from "./types";

const item: Row = {
  id: "equipment",
  building_id: "building",
  floor_id: "floor",
  scan_id: "scan",
  model_id: "model",
  space_id: "room",
  review_status: "Approved",
  visible: true,
  public_published: true,
};
function fixture(): Data {
  return {
    ...emptyData,
    buildings: [{ id: "building", public_published: true }],
    floors: [{ id: "floor", building_id: "building", public_published: true }],
    scans: [{ id: "scan", building_id: "building", model_id: "model" }],
    scan_floors: [
      {
        id: "link",
        scan_id: "scan",
        building_id: "building",
        floor_id: "floor",
      },
    ],
    spaces: [
      {
        id: "room",
        building_id: "building",
        floor_id: "floor",
        public_published: true,
        archived_at: null,
      },
    ],
  };
}
describe("equipment publication matches the existing public SQL policy", () => {
  it("allows approved visible equipment with published ancestors, including explicitly unassigned equipment", () => {
    expect(equipmentIsPublic(fixture(), item)).toBe(true);
    expect(
      equipmentIsPublic(fixture(), {
        ...item,
        space_id: null as unknown as string,
      }),
    ).toBe(true);
    expect(
      equipmentIsPublic(fixture(), { ...item, public_published: false }),
    ).toBe(false);
    expect(
      equipmentPublicationBlocker(fixture(), {
        ...item,
        public_published: false,
      }),
    ).toBe("");
  });
  it.each([
    { review_status: "Pending" },
    { review_status: "Rejected" },
    { visible: false },
    { visible: null },
    { floor_id: undefined },
    { building_id: "other" },
    { scan_id: "missing" },
    { model_id: "other" },
    { space_id: "missing" },
  ])("fails closed for equipment fields %j", (change) => {
    expect(equipmentIsPublic(fixture(), { ...item, ...change })).toBe(false);
  });
  it.each([
    ["buildings", "public_published", false],
    ["floors", "public_published", false],
    ["floors", "building_id", "other"],
    ["scans", "building_id", "other"],
    ["scan_floors", "scan_id", "other"],
    ["scan_floors", "floor_id", "other"],
    ["scan_floors", "building_id", "other"],
    ["spaces", "building_id", "other"],
    ["spaces", "floor_id", "other"],
    ["spaces", "public_published", false],
    ["spaces", "archived_at", "2026-01-01"],
  ])("rejects mismatched or unpublished %s.%s", (entity, key, value) => {
    const data = fixture();
    data[
      entity as Exclude<
        keyof Data,
        "_master_data_ready" | "amenities" | "desks"
      >
    ][0][key as string] = value;
    expect(equipmentIsPublic(data, item)).toBe(false);
  });
});
