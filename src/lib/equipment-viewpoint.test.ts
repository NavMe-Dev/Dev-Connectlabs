import { describe, it, expect } from "vitest";
import type { MpSdk } from "@matterport/sdk";
import {
  captureEquipmentViewpoint,
  equipmentViewpoint,
} from "./equipment-viewpoint";
import { nearestEquipmentSweep, equipmentFocusPoseReady } from "./equipment";
const scan = { id: "scan", building_id: "building", model_id: "model" };
const item = {
  id: "item",
  scan_id: "scan",
  building_id: "building",
  model_id: "model",
  position_x: 100,
  position_y: 1,
  position_z: 100,
};
const sweep = {
  id: "authored",
  sid: "authored",
  enabled: true,
  position: { x: 4, y: 5, z: 6 },
} as MpSdk.Sweep.ObservableSweepData;
const pose = {
  mode: "mode.inside",
  sweep: "authored",
  position: sweep.position,
  rotation: { x: 12, y: 45 },
} as MpSdk.Camera.Pose;
describe("equipment camera framing", () => {
  it("captures a real model-bound camera independently of marker coordinates", () => {
    const original = structuredClone(item);
    const saved = captureEquipmentViewpoint(scan, item, pose, sweep, [sweep]);
    expect(item).toEqual(original);
    expect(saved).toEqual({
      viewpoint_sweep_id: "authored",
      viewpoint_model_id: "model",
      viewpoint_rotation_x: 12,
      viewpoint_rotation_y: 45,
    });
  });
  it("rejects a different model, disabled capture and a camera still in transit", () => {
    expect(() =>
      captureEquipmentViewpoint(
        scan,
        { ...item, model_id: "other" },
        pose,
        sweep,
        [sweep],
      ),
    ).toThrow();
    expect(() =>
      captureEquipmentViewpoint(scan, item, pose, sweep, [
        { ...sweep, enabled: false },
      ]),
    ).toThrow();
    expect(() =>
      captureEquipmentViewpoint(
        scan,
        item,
        { ...pose, position: { x: 7, y: 5, z: 6 } },
        sweep,
        [sweep],
      ),
    ).toThrow();
  });
  it("prefers an authored capture over a closer marker and verifies the saved framing", () => {
    const saved = {
      ...item,
      ...captureEquipmentViewpoint(scan, item, pose, sweep, [sweep]),
    };
    const closer = {
      ...sweep,
      id: "near-marker",
      sid: "near-marker",
      position: { x: 100, y: 1, z: 100 },
    };
    expect(nearestEquipmentSweep(saved, [closer, sweep])).toBe(sweep);
    expect(equipmentFocusPoseReady(saved, pose, sweep, sweep)).toBe(true);
    expect(
      equipmentFocusPoseReady(
        saved,
        { ...pose, rotation: { x: 12, y: 70 } },
        sweep,
        sweep,
      ),
    ).toBe(false);
    expect(nearestEquipmentSweep(saved, [closer])).toBeUndefined();
  });
  it("does not apply stale model metadata or partial/nonfinite framing", () => {
    const saved = {
      ...item,
      ...captureEquipmentViewpoint(scan, item, pose, sweep, [sweep]),
    };
    expect(
      equipmentViewpoint({ ...saved, model_id: "replacement" }),
    ).toBeUndefined();
    expect(
      equipmentViewpoint({ ...saved, viewpoint_rotation_x: NaN }),
    ).toBeUndefined();
    expect(
      equipmentViewpoint({ ...saved, viewpoint_rotation_y: null }),
    ).toBeUndefined();
  });
});
