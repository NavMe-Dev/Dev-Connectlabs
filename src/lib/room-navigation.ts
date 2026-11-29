import type { MpSdk } from "@matterport/sdk";
import type { Row } from "./types";
import type { Data } from "./data";
import { parseScan, validPosition } from "./matterport";

// Load a saved location in the portal's existing iframe if its SDK cannot
// connect. Rebuild from the approved host/model; never forward application keys.
export function viewpointUrl(scan: Row, target: Row) {
  const parsed = parseScan(String(scan.original_url));
  if (
    parsed.model_id !== scan.model_id ||
    target.model_id !== scan.model_id ||
    target.scan_id !== scan.id ||
    target.building_id !== scan.building_id ||
    typeof target.sweep_id !== "string" ||
    !target.sweep_id.trim()
  )
    throw new Error("The saved viewpoint does not belong to this scan.");
  const url = new URL(`https://${parsed.host}/show/`);
  url.searchParams.set("m", parsed.model_id);
  url.searchParams.set("ss", target.sweep_id);
  url.searchParams.set("play", "1");
  url.searchParams.set("qs", "1");
  return url.href;
}

export function viewpointRoom(data: Data, scan: Row, spaceId: string) {
  const room = data.spaces.find(
    (space) =>
      space.id === spaceId &&
      space.building_id === scan.building_id &&
      !space.archived_at,
  );
  if (
    !room ||
    !scan.id ||
    !scan.model_id ||
    (room.floor_id &&
      !data.scan_floors.some(
        (link) => link.scan_id === scan.id && link.floor_id === room.floor_id,
      ))
  )
    throw new Error(
      "The selected room does not belong to this scan. Close viewpoint setup and select the room again.",
    );
  const existing = data.room_viewpoints.find(
    (row) => row.scan_id === scan.id && row.space_id === room.id,
  );
  if (
    existing &&
    (existing.model_id !== scan.model_id ||
      existing.building_id !== scan.building_id)
  )
    throw new Error(
      "The saved viewpoint belongs to a different model. It cannot be replaced in this scan.",
    );
  return { room, existing };
}

export function roomViewpoint(data: Data, scan: Row, spaceId: string) {
  return data.room_viewpoints.find(
    (v) =>
      v.space_id === spaceId &&
      v.scan_id === scan.id &&
      v.building_id === scan.building_id &&
      v.model_id === scan.model_id &&
      typeof v.sweep_id === "string" &&
      v.sweep_id.length > 0 &&
      [
        v.position_x,
        v.position_y,
        v.position_z,
        v.rotation_x,
        v.rotation_y,
      ].every((n) => typeof n === "number" && Number.isFinite(n)),
  );
}

export function captureViewpoint(
  scan: Row,
  space: Row,
  pose: MpSdk.Camera.Pose | null,
  current: MpSdk.Sweep.ObservableSweepData | null,
  sweeps: MpSdk.Sweep.ObservableSweepData[],
) {
  if (space.building_id !== scan.building_id)
    throw new Error("This room does not belong to the active building.");
  return {
    ...captureTourViewpoint(scan, pose, current, sweeps),
    space_id: space.id,
  };
}

export function captureTourViewpoint(
  scan: Row,
  pose: MpSdk.Camera.Pose | null,
  current: MpSdk.Sweep.ObservableSweepData | null,
  sweeps: MpSdk.Sweep.ObservableSweepData[],
) {
  const sweep = sweeps.find((s) => s.id === current?.id && s.enabled);
  if (
    !pose ||
    pose.mode !== "mode.inside" ||
    !sweep ||
    !pose.sweep ||
    ![sweep.id, sweep.sid, sweep.uuid].includes(pose.sweep) ||
    !validPosition(pose.position) ||
    !validPosition(sweep.position) ||
    !Number.isFinite(pose.rotation.x) ||
    !Number.isFinite(pose.rotation.y) ||
    Math.abs(pose.rotation.x) > 90 ||
    Math.abs(pose.rotation.y) > 360
  )
    throw new Error(
      "Walk to a room entrance in Inside view and wait for movement to finish before setting its viewpoint.",
    );
  // During transitions the current sweep and camera can briefly disagree.
  if (
    Math.hypot(
      pose.position.x - sweep.position.x,
      pose.position.y - sweep.position.y,
      pose.position.z - sweep.position.z,
    ) > 0.25
  )
    throw new Error(
      "Wait for the camera to arrive at the entrance before capturing.",
    );
  return {
    building_id: scan.building_id,
    scan_id: scan.id,
    model_id: scan.model_id,
    sweep_id: sweep.id,
    position_x: pose.position.x,
    position_y: pose.position.y,
    position_z: pose.position.z,
    rotation_x: pose.rotation.x,
    rotation_y: pose.rotation.y,
  };
}

export async function navigateToRoom(
  sdk: MpSdk,
  target: Row,
  sweeps: MpSdk.Sweep.ObservableSweepData[],
  reducedMotion = false,
) {
  const sweep = sweeps.find(
    (s) => s.enabled && [s.id, s.sid, s.uuid].includes(String(target.sweep_id)),
  );
  if (!sweep)
    throw new Error(
      "The saved sweep is unavailable. Set Room Viewpoint again at this entrance.",
    );
  if (!sdk.Sweep?.moveTo)
    throw new Error("Room navigation is unavailable in this SDK connection.");
  await sdk.Sweep.moveTo(sweep.id, {
    rotation: { x: Number(target.rotation_x), y: Number(target.rotation_y) },
    transition: reducedMotion
      ? sdk.Sweep.Transition.INSTANT
      : sdk.Sweep.Transition.FADEOUT,
  });
}
