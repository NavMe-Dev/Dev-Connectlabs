import { describe, expect, it, vi } from "vitest";
import type { MpSdk } from "@matterport/sdk";
import {
  captureViewpoint,
  navigateToRoom,
  roomViewpoint,
  viewpointRoom,
  viewpointUrl,
} from "./room-navigation";
import { emptyData } from "./data";
const scan = { id: "scan", building_id: "b", model_id: "3fQTGVuERsL" };
const room = { id: "L30", building_id: "b" };
const sweep = {
  id: "actual-sdk-sweep",
  sid: "legacy-sweep",
  enabled: true,
  position: { x: 1, y: 2, z: 3 },
} as MpSdk.Sweep.ObservableSweepData;
const pose = {
  position: { x: 1, y: 2, z: 3 },
  rotation: { x: 12, y: -42 },
  sweep: sweep.id,
  mode: "mode.inside",
} as MpSdk.Camera.Pose;
describe("saved room navigation", () => {
  it("captures a live enabled sweep and camera orientation independently of markers", () => {
    expect(captureViewpoint(scan, room, pose, sweep, [sweep])).toMatchObject({
      sweep_id: sweep.id,
      rotation_x: 12,
      rotation_y: -42,
      space_id: "L30",
    });
  });
  it.each([
    { ...pose, mode: "mode.dollhouse" },
    { ...pose, sweep: "another-sweep" },
    { ...pose, position: { x: 9, y: 2, z: 3 } },
    { ...pose, rotation: { x: NaN, y: 0 } },
  ])("rejects non-walkthrough or transitioning camera capture", (p) => {
    expect(() =>
      captureViewpoint(scan, room, p as MpSdk.Camera.Pose, sweep, [sweep]),
    ).toThrow();
  });
  it("rejects disabled sweeps", () => {
    expect(() =>
      captureViewpoint(scan, room, pose, sweep, [{ ...sweep, enabled: false }]),
    ).toThrow();
  });
  it("requires matching model, property and scan when resolving a target", () => {
    const target = {
      id: "target",
      ...captureViewpoint(scan, room, pose, sweep, [sweep]),
    };
    const data = { ...emptyData, room_viewpoints: [target] };
    expect(roomViewpoint(data, scan, room.id)).toBe(target);
    expect(
      roomViewpoint(data, { ...scan, model_id: "different" }, room.id),
    ).toBeUndefined();
    expect(
      roomViewpoint(data, { ...scan, id: "different" }, room.id),
    ).toBeUndefined();
    expect(
      roomViewpoint(data, { ...scan, building_id: "different" }, room.id),
    ).toBeUndefined();
  });
  it("uses Sweep.moveTo and saved rotation; rejects missing sweeps without movement", async () => {
    const moveTo = vi.fn().mockResolvedValue(sweep.id);
    const sdk = {
      Sweep: { moveTo, Transition: { FADEOUT: "fadeout" } },
    } as unknown as MpSdk;
    const target = {
      id: "target",
      ...captureViewpoint(scan, room, pose, sweep, [sweep]),
    };
    await navigateToRoom(sdk, target, [sweep]);
    expect(moveTo).toHaveBeenCalledWith(sweep.id, {
      rotation: { x: 12, y: -42 },
      transition: "fadeout",
    });
    await expect(navigateToRoom(sdk, target, [])).rejects.toThrow(
      "unavailable",
    );
    expect(moveTo).toHaveBeenCalledTimes(1);
    (sdk.Sweep.Transition as unknown as Record<string, string>).INSTANT =
      "instant";
    await navigateToRoom(sdk, target, [sweep], true);
    expect(moveTo).toHaveBeenLastCalledWith(sweep.id, {
      rotation: { x: 12, y: -42 },
      transition: "instant",
    });
  });
  it("resolves saved sweep aliases to the enabled SDK sweep ID", async () => {
    const moveTo = vi.fn().mockResolvedValue(sweep.id);
    const sdk = {
      Sweep: { moveTo, Transition: { FADEOUT: "fadeout" } },
    } as unknown as MpSdk;
    const target = {
      id: "target",
      ...captureViewpoint(scan, room, pose, sweep, [sweep]),
      sweep_id: sweep.sid,
    };
    await navigateToRoom(sdk, target, [sweep]);
    expect(moveTo).toHaveBeenCalledWith(sweep.id, expect.any(Object));
    await expect(
      navigateToRoom(sdk, target, [{ ...sweep, enabled: false }]),
    ).rejects.toThrow("unavailable");
    expect(moveTo).toHaveBeenCalledTimes(1);
  });
  it("builds a native saved-location fallback without forwarding SDK credentials", () => {
    const linkedScan = {
      ...scan,
      original_url: `https://my.matterport.com/show/?m=${scan.model_id}&applicationKey=private-key`,
    };
    const target = {
      id: "target",
      ...captureViewpoint(scan, room, pose, sweep, [sweep]),
    };
    const url = new URL(viewpointUrl(linkedScan, target));
    expect(url.origin).toBe("https://my.matterport.com");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      m: scan.model_id,
      ss: sweep.id,
      play: "1",
      qs: "1",
    });
    expect(() =>
      viewpointUrl(linkedScan, { ...target, model_id: "other" }),
    ).toThrow();
    expect(() =>
      viewpointUrl(
        {
          ...linkedScan,
          original_url: "https://example.com/show/?m=3fQTGVuERsL",
        },
        target,
      ),
    ).toThrow();
  });
});

describe("viewpoint replacement identity", () => {
  const data = {
    ...emptyData,
    spaces: [{ ...room, floor_id: "floor" }],
    scan_floors: [{ id: "link", scan_id: scan.id, floor_id: "floor" }],
    room_viewpoints: [
      {
        id: "preserved-id",
        ...captureViewpoint(scan, room, pose, sweep, [sweep]),
      },
    ],
  };
  it("resolves the existing record without generating a new identity", () => {
    expect(viewpointRoom(data, scan, room.id).existing?.id).toBe(
      "preserved-id",
    );
  });
  it("rejects another model, another floor, an archived room and a stale selection", () => {
    expect(() =>
      viewpointRoom(data, { ...scan, model_id: "another" }, room.id),
    ).toThrow("different model");
    expect(() =>
      viewpointRoom({ ...data, scan_floors: [] }, scan, room.id),
    ).toThrow("does not belong");
    expect(() =>
      viewpointRoom(
        { ...data, spaces: [{ ...data.spaces[0], archived_at: "2026-11-12" }] },
        scan,
        room.id,
      ),
    ).toThrow();
    expect(() => viewpointRoom(data, scan, "other-room")).toThrow();
  });
});
