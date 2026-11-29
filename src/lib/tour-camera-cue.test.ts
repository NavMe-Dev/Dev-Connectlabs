import type { MpSdk } from "@matterport/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TourCameraCue } from "./narrated-tour";
import {
  runDefaultTourFocus,
  runTourCameraCue,
  validTourCameraCue,
} from "./tour-camera-cue";

afterEach(() => vi.useRealTimers());

const cue: TourCameraCue = {
  atMs: 0,
  segmentIndex: 0,
  horizontalDegrees: 15,
  verticalDegrees: 3,
  speedDegreesPerSecond: 5,
  zoom: { level: 1.4, inMs: 400, holdMs: 0, outMs: 400 },
};

describe("guided tour camera cue", () => {
  it("pans both ways, tilts, zooms in and out, then returns to the saved heading", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const rotate = vi.fn(async () => {});
    const zoomTo = vi.fn(async (level: number) => level);
    const zoomReset = vi.fn(async () => {});
    const sdk = {
      Camera: { rotate, zoomTo, zoomReset },
    } as unknown as Pick<MpSdk, "Camera">;
    let step = 0;
    const running = runDefaultTourFocus(
      sdk,
      () => step,
      (next) => {
        step = next;
      },
      () => true,
    );
    await vi.advanceTimersByTimeAsync(2500);
    expect(await running).toBe(true);
    expect(step).toBe(4);
    expect(rotate.mock.calls).toEqual([
      [6, 2, { speed: 6 }],
      [-12, -2, { speed: 6 }],
      [6, 0, { speed: 6 }],
    ]);
    expect(zoomTo.mock.calls.some(([level]) => level > 1.1)).toBe(true);
    expect(zoomTo).toHaveBeenLastCalledWith(1);
    expect(zoomReset).toHaveBeenCalledOnce();
  });
  it("pans in the correct axes, eases in and out, and restores the wide view", async () => {
    const rotate = vi.fn(async () => {});
    const zoomTo = vi.fn(async (level: number) => level);
    const zoomReset = vi.fn(async () => {});
    const sdk = {
      Camera: { rotate, zoomTo, zoomReset },
    } as unknown as Pick<MpSdk, "Camera">;

    expect(await runTourCameraCue(sdk, cue, () => true)).toBe(true);
    expect(rotate).toHaveBeenCalledWith(15, 3, { speed: 5 });
    const levels = zoomTo.mock.calls.map(([level]) => level);
    const peak = levels.indexOf(Math.max(...levels));
    expect(levels[0]).toBeGreaterThan(1);
    expect(levels[peak]).toBeCloseTo(1.4);
    expect(levels.at(-1)).toBeCloseTo(1);
    expect(levels.slice(0, peak + 1)).toEqual(
      [...levels.slice(0, peak + 1)].sort((a, b) => a - b),
    );
    expect(levels.slice(peak)).toEqual(
      [...levels.slice(peak)].sort((a, b) => b - a),
    );
    expect(zoomReset).toHaveBeenCalledOnce();
  });

  it("stops a superseded cue and restores zoom", async () => {
    let current = true;
    const zoomTo = vi.fn(async (level: number) => {
      current = false;
      return level;
    });
    const zoomReset = vi.fn(async () => {});
    const sdk = {
      Camera: { rotate: vi.fn(async () => {}), zoomTo, zoomReset },
    } as unknown as Pick<MpSdk, "Camera">;

    expect(await runTourCameraCue(sdk, cue, () => current)).toBe(false);
    expect(zoomTo).toHaveBeenCalledOnce();
    expect(zoomReset).toHaveBeenCalledOnce();
  });

  it("rejects uncomfortably large motion before touching the camera", async () => {
    const invalid = { ...cue, zoom: { ...cue.zoom!, level: 4 } };
    const rotate = vi.fn(async () => {});
    const sdk = { Camera: { rotate } } as unknown as Pick<MpSdk, "Camera">;

    expect(validTourCameraCue(invalid)).toBe(false);
    expect(await runTourCameraCue(sdk, invalid, () => true)).toBe(false);
    expect(rotate).not.toHaveBeenCalled();
  });
});
