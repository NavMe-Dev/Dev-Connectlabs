import type { MpSdk } from "@matterport/sdk";
import type { Row } from "./types";
import { panoramaReady } from "./panorama-readiness";

export function equipmentViewpoint(item: Row) {
  if (
    typeof item.viewpoint_sweep_id !== "string" ||
    !item.viewpoint_sweep_id.trim() ||
    !item.model_id ||
    item.viewpoint_model_id !== item.model_id ||
    typeof item.viewpoint_rotation_x !== "number" ||
    !Number.isFinite(item.viewpoint_rotation_x) ||
    Math.abs(item.viewpoint_rotation_x) > 90 ||
    typeof item.viewpoint_rotation_y !== "number" ||
    !Number.isFinite(item.viewpoint_rotation_y) ||
    Math.abs(item.viewpoint_rotation_y) > 360
  )
    return undefined;
  return {
    id: item.id,
    sweep_id: item.viewpoint_sweep_id,
    rotation_x: item.viewpoint_rotation_x,
    rotation_y: item.viewpoint_rotation_y,
  };
}

export function captureEquipmentViewpoint(
  scan: Row,
  item: Row,
  pose: MpSdk.Camera.Pose | null,
  current: MpSdk.Sweep.ObservableSweepData | null,
  sweeps: MpSdk.Sweep.ObservableSweepData[],
) {
  if (
    item.scan_id !== scan.id ||
    item.model_id !== scan.model_id ||
    item.building_id !== scan.building_id
  )
    throw new Error(
      "Open the associated 3D Space to adjust this equipment viewpoint.",
    );
  if (
    !panoramaReady({ pose, current, sweeps }) ||
    !pose ||
    !current ||
    Math.abs(pose.rotation.x) > 90 ||
    Math.abs(pose.rotation.y) > 360
  )
    throw new Error(
      "Stand at a captured position in Walkthrough mode, face the equipment, and wait for movement to finish.",
    );
  return {
    viewpoint_model_id: scan.model_id,
    viewpoint_sweep_id: current.id,
    viewpoint_rotation_x: pose.rotation.x,
    viewpoint_rotation_y: pose.rotation.y,
  };
}
