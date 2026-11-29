import { afterEach, describe, expect, it, vi } from "vitest";
import type { MpSdk } from "@matterport/sdk";
import {
  navigateTourViewpoint,
  planTourSweepRoute,
} from "./guided-tour-navigation";

type Sweep = MpSdk.Sweep.ObservableSweepData;
function sweep(id: string, x: number, neighbors: string[] = []): Sweep {
  return {
    id,
    sid: `legacy-${id}`,
    uuid: `uuid-${id}`,
    enabled: true,
    position: { x, y: 1.6, z: 0 },
    neighbors,
  } as Sweep;
}
const sweeps = [
  sweep("a", 0, ["b", "d"]),
  sweep("b", 1, ["c"]),
  sweep("c", 2),
  sweep("d", 20, ["c"]),
];
const target = {
  id: "room-target",
  sweep_id: "c",
  rotation_x: 12,
  rotation_y: -80,
};
const current = () => true;
function mockSdk() {
  const moveTo = vi.fn().mockResolvedValue("c");
  const lookAt = vi.fn().mockResolvedValue(undefined);
  const setRotation = vi.fn().mockResolvedValue(undefined);
  return {
    moveTo,
    lookAt,
    setRotation,
    sdk: {
      Sweep: {
        moveTo,
        Transition: { FLY: "fly", FADEOUT: "fade", INSTANT: "instant" },
      },
      Camera: {
        lookAt,
        setRotation,
        TransitionType: { FLY: "fly", FADEOUT: "fade", INSTANT: "instant" },
      },
      Mattertag: { navigateToTag: vi.fn() },
    } as unknown as MpSdk,
  };
}
afterEach(() => vi.useRealTimers());

describe("preview Matterport point routes", () => {
  it("uses canonical SDK neighbor data when the current panorama observable omits graph metadata", async () => {
    vi.useFakeTimers();
    const { sdk, moveTo } = mockSdk();
    const sparse = (point: Sweep) => {
      const { neighbors: _neighbors, ...current } = point;
      return current as Sweep;
    };
    let observed = sparse(sweeps[0]);
    let pose = {
      sweep: "a",
      mode: "mode.inside",
      position: sweeps[0].position,
      rotation: { x: 0, y: -90 },
    } as MpSdk.Camera.Pose;
    moveTo.mockImplementation(
      async (id: string, options: { rotation: { x: number; y: number } }) => {
        const destination = sweeps.find((point) => point.id === id)!;
        observed = sparse(destination);
        pose = {
          ...pose,
          sweep: id,
          position: destination.position,
          rotation: options.rotation,
        };
        return id;
      },
    );
    const movement = navigateTourViewpoint(sdk, target, sweeps, {
      isCurrent: current,
      getCurrentSweep: () => observed,
      getCameraPose: () => pose,
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await movement).toBe(true);
    expect(moveTo.mock.calls.map(([id]) => id)).toEqual(["b", "c"]);
    expect(
      moveTo.mock.calls.every(([, options]) => options.transition === "fly"),
    ).toBe(true);
    expect(observed.neighbors).toBeUndefined();
  });
  it("chooses the distance-weighted route using only directed SDK neighbors without modifying data", () => {
    const before = structuredClone(sweeps);
    const route = planTourSweepRoute(sweeps, "a", "c");
    expect(route.connected).toBe(true);
    expect(route.points.map((point) => point.id)).toEqual(["b", "c"]);
    expect(sweeps).toEqual(before);
    // Reverse connectivity is not fabricated.
    expect(planTourSweepRoute(sweeps, "c", "a")).toEqual({
      points: [sweeps[0]],
      connected: false,
    });
  });

  it("resolves source, destination and neighbor aliases to enabled SDK IDs", () => {
    const points = [
      sweep("a", 0, ["legacy-b"]),
      sweep("b", 1, ["uuid-c"]),
      sweep("c", 2),
    ];
    expect(
      planTourSweepRoute(points, "uuid-a", "legacy-c").points.map(
        (point) => point.id,
      ),
    ).toEqual(["b", "c"]);
  });

  it("rejects unavailable targets and excludes disabled or non-finite intermediate points", () => {
    expect(
      planTourSweepRoute([{ ...sweeps[2], enabled: false }], "a", "c").points,
    ).toEqual([]);
    expect(
      planTourSweepRoute(
        [{ ...sweeps[2], position: { x: NaN, y: 1, z: 0 } }],
        "a",
        "c",
      ).points,
    ).toEqual([]);
    const disabledMiddle = [
      sweeps[0],
      { ...sweeps[1], enabled: false },
      sweeps[2],
    ];
    expect(planTourSweepRoute(disabledMiddle, "a", "c")).toEqual({
      points: [sweeps[2]],
      connected: false,
    });
  });

  it("falls back to one real enabled target when the graph is absent, disconnected or too long", () => {
    for (const fromId of [undefined, "missing"])
      expect(planTourSweepRoute(sweeps, fromId, "c")).toEqual({
        points: [sweeps[2]],
        connected: false,
      });
    expect(planTourSweepRoute(sweeps, "a", "c", 1)).toEqual({
      points: [sweeps[2]],
      connected: false,
    });
    expect(
      planTourSweepRoute([sweep("a", 0), sweep("c", 2)], "a", "c").connected,
    ).toBe(false);
    expect(
      planTourSweepRoute(sweeps, "c", "c").points.map((point) => point.id),
    ).toEqual(["c"]);
  });

  it("uses native travel through real neighbor points facing the route before the final saved heading", async () => {
    const { sdk, moveTo, setRotation } = mockSdk();
    const progress = vi.fn();
    expect(
      await navigateTourViewpoint(sdk, target, sweeps, {
        fromSweepId: "a",
        isCurrent: current,
        onProgress: progress,
      }),
    ).toBe(true);
    expect(moveTo.mock.calls.map(([id]) => id)).toEqual(["b", "c"]);
    expect(moveTo).toHaveBeenNthCalledWith(1, "b", {
      transition: "fly",
      transitionTime: 1100,
      rotation: { x: 0, y: -90 },
    });
    expect(moveTo).toHaveBeenNthCalledWith(2, "c", {
      transition: "fly",
      transitionTime: 1265,
      rotation: { x: 12, y: -80 },
    });
    expect(setRotation).not.toHaveBeenCalled();
    expect(progress).toHaveBeenLastCalledWith({
      completed: 2,
      total: 2,
      connected: true,
      sweepId: "c",
      phase: "arrived",
    });
  });

  it("applies each stop's bounded arrival duration to the final leg while retaining the real route", async () => {
    for (const [requested, expected] of [
      [2800, 2800],
      [-10, 500],
      [20000, 8000],
    ]) {
      const { sdk, moveTo } = mockSdk();
      expect(
        await navigateTourViewpoint(sdk, target, sweeps, {
          fromSweepId: "a",
          isCurrent: current,
          arrivalTransitionMs: requested,
        }),
      ).toBe(true);
      expect(moveTo.mock.calls.map(([id]) => id)).toEqual(["b", "c"]);
      expect(moveTo.mock.calls[0][1].transitionTime).toBe(1100);
      expect(moveTo.mock.calls.at(-1)?.[1]).toMatchObject({
        transitionTime: expected,
        rotation: { x: 12, y: -80 },
      });
    }
  });

  it("honors reduced motion even when a per-stop arrival animation is configured", async () => {
    const { sdk, moveTo } = mockSdk();
    expect(
      await navigateTourViewpoint(sdk, target, sweeps, {
        fromSweepId: "a",
        isCurrent: current,
        reducedMotion: true,
        arrivalTransitionMs: 8000,
      }),
    ).toBe(true);
    expect(moveTo).toHaveBeenCalledExactlyOnceWith("c", {
      transition: "instant",
      rotation: { x: 12, y: -80 },
    });
  });

  it("cancels in-flight native travel without visiting later points or announcing arrival", async () => {
    const { sdk, moveTo, setRotation, lookAt } = mockSdk();
    const progress = vi.fn();
    let resolve: (id: string) => void = () => {};
    moveTo.mockImplementationOnce(
      () =>
        new Promise<string>((done) => {
          resolve = done;
        }),
    );
    let active = true;
    const movement = navigateTourViewpoint(sdk, target, sweeps, {
      fromSweepId: "a",
      isCurrent: () => active,
      onProgress: progress,
    });
    expect(moveTo).toHaveBeenCalledTimes(1);
    active = false;
    resolve("b");
    expect(await movement).toBe(false);
    expect(moveTo).toHaveBeenCalledTimes(1);
    expect(setRotation).not.toHaveBeenCalled();
    expect(lookAt).not.toHaveBeenCalled();
    expect(progress).not.toHaveBeenCalledWith(
      expect.objectContaining({ phase: "arrived" }),
    );
  });

  it("uses a safe native fade when the graph cannot establish a connected route", async () => {
    const { sdk, moveTo } = mockSdk();
    expect(
      await navigateTourViewpoint(sdk, target, sweeps, { isCurrent: current }),
    ).toBe(true);
    expect(moveTo).toHaveBeenCalledExactlyOnceWith("c", {
      transition: "fade",
      transitionTime: 650,
      rotation: { x: 12, y: -80 },
    });
  });

  it("uses one direct fade if a provider cannot expose native travel even for a connected route", async () => {
    const { sdk, moveTo } = mockSdk();
    Reflect.deleteProperty(sdk.Camera.TransitionType, "FLY");
    Reflect.deleteProperty(sdk.Sweep.Transition, "FLY");
    expect(
      await navigateTourViewpoint(sdk, target, sweeps, {
        fromSweepId: "a",
        isCurrent: current,
      }),
    ).toBe(true);
    expect(moveTo).toHaveBeenCalledExactlyOnceWith("c", {
      transition: "fade",
      transitionTime: 650,
      rotation: { x: 12, y: -80 },
    });
  });

  it("waits for each native neighbor's observed position and forward heading before the next leg", async () => {
    vi.useFakeTimers();
    const { sdk, moveTo } = mockSdk();
    let observedSweep = sweeps[0];
    let pose = {
      sweep: "a",
      mode: "mode.inside",
      position: sweeps[0].position,
      rotation: { x: 0, y: 0 },
    } as MpSdk.Camera.Pose;
    const progress = vi.fn();
    const movement = navigateTourViewpoint(sdk, target, sweeps, {
      fromSweepId: "a",
      isCurrent: current,
      getCurrentSweep: () => observedSweep,
      getCameraPose: () => pose,
      onProgress: progress,
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(moveTo).toHaveBeenCalledTimes(1);
    observedSweep = sweeps[1];
    pose = { ...pose, sweep: "b", position: sweeps[1].position };
    await vi.advanceTimersByTimeAsync(160);
    expect(moveTo).toHaveBeenCalledTimes(1);
    pose = { ...pose, rotation: { x: 0, y: -90 } };
    await vi.advanceTimersByTimeAsync(160);
    expect(moveTo).toHaveBeenCalledTimes(2);
    expect(progress).not.toHaveBeenCalledWith(
      expect.objectContaining({ phase: "arrived" }),
    );
    observedSweep = sweeps[2];
    pose = {
      ...pose,
      sweep: "c",
      position: sweeps[2].position,
      rotation: { x: 12, y: -80 },
    };
    await vi.advanceTimersByTimeAsync(160);
    expect(await movement).toBe(true);
    expect(progress).toHaveBeenLastCalledWith({
      completed: 2,
      total: 2,
      connected: true,
      sweepId: "c",
      phase: "arrived",
    });
  });

  it("frames the destination in the fade and never publishes a premature arrival", async () => {
    vi.useFakeTimers();
    const { sdk, moveTo, setRotation } = mockSdk();
    let observed = sweeps[0];
    const progress = vi.fn();
    const movement = navigateTourViewpoint(
      sdk,
      target,
      [{ ...sweeps[0], neighbors: [] }, sweeps[2]],
      {
        isCurrent: current,
        getCurrentSweep: () => observed,
        onProgress: progress,
      },
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(moveTo).toHaveBeenCalledTimes(1);
    expect(setRotation).not.toHaveBeenCalled();
    expect(progress).not.toHaveBeenCalledWith(
      expect.objectContaining({ phase: "arrived" }),
    );
    observed = sweeps[2];
    await vi.advanceTimersByTimeAsync(160);
    expect(await movement).toBe(true);
    expect(moveTo).toHaveBeenCalledExactlyOnceWith("c", {
      transition: "fade",
      transitionTime: 650,
      rotation: { x: 12, y: -80 },
    });
    expect(setRotation).not.toHaveBeenCalled();
  });

  it("frames each native route leg without requiring a separate setRotation API", async () => {
    const { sdk, moveTo } = mockSdk();
    Reflect.deleteProperty(sdk.Camera, "setRotation");
    expect(
      await navigateTourViewpoint(sdk, target, sweeps, {
        fromSweepId: "a",
        isCurrent: current,
      }),
    ).toBe(true);
    expect(moveTo.mock.calls.map(([id]) => id)).toEqual(["b", "c"]);
    expect(moveTo).toHaveBeenLastCalledWith("c", {
      transition: "fly",
      transitionTime: 1265,
      rotation: { x: 12, y: -80 },
    });
  });

  it("uses one instant movement under reduced motion and never requests a zero-duration animation", async () => {
    const { sdk, moveTo, lookAt } = mockSdk();
    const anchor = { x: 2, y: 1.6, z: -2 };
    expect(
      await navigateTourViewpoint(
        sdk,
        { id: "equipment", sweep_id: "c" },
        sweeps,
        {
          fromSweepId: "a",
          isCurrent: current,
          reducedMotion: true,
          focusAnchor: anchor,
        },
      ),
    ).toBe(true);
    expect(moveTo).toHaveBeenCalledTimes(1);
    expect(moveTo).toHaveBeenCalledWith("c", {
      rotation: { x: 0, y: -0 },
      transition: "instant",
    });
    expect(lookAt).toHaveBeenCalledWith(anchor, {
      moveToClosestSweep: false,
      transition: "instant",
    });
  });

  it("uses a stable instant fallback when a provider exposes no fade transition", async () => {
    const { sdk, moveTo } = mockSdk();
    Reflect.deleteProperty(sdk.Camera.TransitionType, "FADEOUT");
    Reflect.deleteProperty(sdk.Sweep.Transition, "FADEOUT");
    expect(
      await navigateTourViewpoint(sdk, target, sweeps, {
        isCurrent: current,
      }),
    ).toBe(true);
    expect(moveTo).toHaveBeenCalledWith(
      "c",
      expect.objectContaining({ transition: "instant" }),
    );
  });

  it("focuses the saved equipment anchor from an actual sweep without jumping to a native tag", async () => {
    const { sdk, moveTo, lookAt } = mockSdk();
    const anchor = { x: 4, y: 2, z: -2 };
    expect(
      await navigateTourViewpoint(
        sdk,
        { id: "equipment", sweep_id: "c" },
        sweeps,
        { fromSweepId: "a", isCurrent: current, focusAnchor: anchor },
      ),
    ).toBe(true);
    expect(moveTo.mock.calls.map(([id]) => id)).toEqual(["b", "c"]);
    expect(moveTo.mock.calls[0][1]).toEqual({
      transition: "fly",
      transitionTime: 1100,
      rotation: { x: 0, y: -90 },
    });
    expect(moveTo.mock.calls[1][1].transition).toBe("fly");
    expect(moveTo.mock.calls[1][1].rotation.y).toBe(-45);
    expect(moveTo.mock.calls[1][1].rotation.x).toBeCloseTo(8.0494669755);
    expect(lookAt).toHaveBeenCalledWith(anchor, {
      moveToClosestSweep: false,
      transition: "instant",
    });
    expect(sdk.Mattertag.navigateToTag).not.toHaveBeenCalled();
  });

  it("does not invent a viewing direction for a camera coincident with an equipment anchor", async () => {
    const { sdk, moveTo, lookAt } = mockSdk();
    expect(
      await navigateTourViewpoint(
        sdk,
        { id: "equipment", sweep_id: "c" },
        sweeps,
        {
          fromSweepId: "c",
          isCurrent: current,
          focusAnchor: sweeps[2].position,
        },
      ),
    ).toBe(true);
    expect(moveTo.mock.calls[0][1]).not.toHaveProperty("rotation");
    expect(lookAt).not.toHaveBeenCalled();
  });

  it("waits for an observed camera and sweep after an early-resolving provider promise", async () => {
    vi.useFakeTimers();
    const { sdk, moveTo } = mockSdk();
    let observedSweep: Sweep = sweeps[0];
    let pose = {
      sweep: "a",
      mode: "mode.inside",
      position: sweeps[0].position,
      rotation: { x: 0, y: 0 },
    } as MpSdk.Camera.Pose;
    const progress = vi.fn();
    const movement = navigateTourViewpoint(
      sdk,
      target,
      [{ ...sweeps[0], neighbors: [] }, sweeps[2]],
      {
        fromSweepId: undefined,
        isCurrent: current,
        onProgress: progress,
        getCurrentSweep: () => observedSweep,
        getCameraPose: () => pose,
      },
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(moveTo).toHaveBeenCalledTimes(1);
    expect(progress).not.toHaveBeenCalledWith(
      expect.objectContaining({ phase: "arrived" }),
    );
    observedSweep = sweeps[2];
    pose = {
      ...pose,
      sweep: "c",
      position: sweeps[2].position,
      rotation: { x: 12, y: -80 },
    };
    await vi.advanceTimersByTimeAsync(160);
    expect(await movement).toBe(true);
    expect(progress).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: "arrived", completed: 1 }),
    );
  });

  it("stops on an unavailable observed destination instead of claiming successful arrival", async () => {
    vi.useFakeTimers();
    const { sdk, moveTo } = mockSdk();
    const movement = navigateTourViewpoint(sdk, target, sweeps, {
      isCurrent: current,
      getCurrentSweep: () => sweeps[0],
    });
    await vi.advanceTimersByTimeAsync(8100);
    expect(await movement).toBe(false);
    expect(moveTo).toHaveBeenCalledTimes(1);
  });

  it("waits for the saved heading as well as the destination before revealing arrival", async () => {
    vi.useFakeTimers();
    const { sdk } = mockSdk();
    let rotation = { x: 0, y: 0 };
    const progress = vi.fn();
    const movement = navigateTourViewpoint(sdk, target, sweeps, {
      isCurrent: current,
      onProgress: progress,
      getCurrentSweep: () => sweeps[2],
      getCameraPose: () =>
        ({
          sweep: "c",
          mode: "mode.inside",
          position: sweeps[2].position,
          rotation,
        }) as MpSdk.Camera.Pose,
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(progress).not.toHaveBeenCalledWith(
      expect.objectContaining({ phase: "arrived" }),
    );
    rotation = { x: 12, y: -80 };
    await vi.advanceTimersByTimeAsync(160);
    expect(await movement).toBe(true);
    expect(progress).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: "arrived", completed: 1, total: 1 }),
    );
  });

  it("handles cancelled/invalid targets and provider failures without issuing later commands", async () => {
    const { sdk, moveTo } = mockSdk();
    expect(
      await navigateTourViewpoint(sdk, target, sweeps, {
        isCurrent: () => false,
      }),
    ).toBe(false);
    expect(
      await navigateTourViewpoint(sdk, { ...target, rotation_x: NaN }, sweeps, {
        isCurrent: current,
      }),
    ).toBe(false);
    expect(
      await navigateTourViewpoint(
        sdk,
        { ...target, sweep_id: "unpublished" },
        sweeps,
        { isCurrent: current },
      ),
    ).toBe(false);
    expect(moveTo).not.toHaveBeenCalled();
    moveTo.mockRejectedValueOnce(new Error("Provider unavailable"));
    expect(
      await navigateTourViewpoint(sdk, target, sweeps, {
        fromSweepId: "a",
        isCurrent: current,
      }),
    ).toBe(false);
    expect(moveTo).toHaveBeenCalledTimes(1);
  });

  it("uses the actual observed capture instead of a stale supplied starting point", async () => {
    vi.useFakeTimers();
    const { sdk, moveTo, setRotation } = mockSdk();
    let observed = sweeps[0];
    let pose = {
      sweep: "a",
      mode: "mode.inside",
      position: observed.position,
      rotation: { x: 0, y: -90 },
    } as MpSdk.Camera.Pose;
    moveTo.mockImplementation(
      async (id: string, options: { rotation: { x: number; y: number } }) => {
        observed = sweeps.find((point) => point.id === id)!;
        pose = {
          ...pose,
          sweep: id,
          position: observed.position,
          rotation: options.rotation,
        };
        return id;
      },
    );
    const movement = navigateTourViewpoint(sdk, target, sweeps, {
      fromSweepId: "c",
      isCurrent: current,
      getCurrentSweep: () => observed,
      getCameraPose: () => pose,
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(await movement).toBe(true);
    expect(moveTo.mock.calls.map(([id]) => id)).toEqual(["b", "c"]);
    expect(moveTo.mock.calls[1][1]).toMatchObject({
      transition: "fly",
      transitionTime: 1265,
      rotation: { x: 12, y: -80 },
    });
    expect(setRotation).not.toHaveBeenCalled();
  });

  it("requires the real SDK capture position to remain stable for 120ms and ignores saved-row XYZ", async () => {
    vi.useFakeTimers();
    const { sdk, moveTo } = mockSdk();
    const point = sweeps[2];
    let position = { ...point.position, x: point.position.x + 0.3 };
    const progress = vi.fn();
    const movement = navigateTourViewpoint(
      sdk,
      {
        ...target,
        position_x: position.x,
        position_y: position.y,
        position_z: position.z,
      },
      sweeps,
      {
        isCurrent: current,
        onProgress: progress,
        getCurrentSweep: () => point,
        getCameraPose: () =>
          ({
            sweep: point.id,
            mode: "mode.inside",
            position,
            rotation: { x: 12, y: -80 },
          }) as MpSdk.Camera.Pose,
      },
    );
    await vi.advanceTimersByTimeAsync(256);
    expect(progress).not.toHaveBeenCalledWith(
      expect.objectContaining({ phase: "arrived" }),
    );
    position = { ...point.position };
    await vi.advanceTimersByTimeAsync(64);
    position = { ...point.position, x: point.position.x + 0.3 };
    await vi.advanceTimersByTimeAsync(64);
    position = { ...point.position };
    await vi.advanceTimersByTimeAsync(96);
    expect(progress).not.toHaveBeenCalledWith(
      expect.objectContaining({ phase: "arrived" }),
    );
    await vi.advanceTimersByTimeAsync(64);
    expect(await movement).toBe(true);
    expect(moveTo).toHaveBeenCalledTimes(1);
  });

  it("rechecks the observed heading before the next leg and cuts a new sharp turn", async () => {
    vi.useFakeTimers();
    const { sdk, moveTo } = mockSdk();
    let observed = sweeps[0];
    let pose = {
      sweep: "a",
      mode: "mode.inside",
      position: observed.position,
      rotation: { x: 0, y: -90 },
    } as MpSdk.Camera.Pose;
    moveTo.mockImplementation(
      async (id: string, options: { rotation: { x: number; y: number } }) => {
        observed = sweeps.find((point) => point.id === id)!;
        pose = {
          ...pose,
          sweep: id,
          position: observed.position,
          rotation: options.rotation,
        };
        return id;
      },
    );
    const movement = navigateTourViewpoint(
      sdk,
      { ...target, rotation_y: 0 },
      sweeps,
      {
        fromSweepId: "a",
        isCurrent: current,
        getCurrentSweep: () => observed,
        getCameraPose: () => pose,
        onProgress: (progress) => {
          if (progress.completed === 1 && progress.phase === "moving")
            pose = { ...pose, rotation: { x: 0, y: 150 } };
        },
      },
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(await movement).toBe(true);
    expect(
      moveTo.mock.calls.map(([id, options]) => [id, options.transition]),
    ).toEqual([
      ["b", "fly"],
      ["c", "fade"],
    ]);
    expect(moveTo.mock.calls[1][1]).toMatchObject({
      transitionTime: 650,
      rotation: { x: 12, y: 0 },
    });
  });

  it("executes the budgeted POI cut followed by its longest real final approach", async () => {
    const { sdk, moveTo } = mockSdk();
    const points = Array.from({ length: 11 }, (_, index) =>
      sweep(String(index), index, index < 10 ? [String(index + 1)] : []),
    );
    const progress = vi.fn();
    expect(
      await navigateTourViewpoint(
        sdk,
        { ...target, sweep_id: "10", rotation_y: -90 },
        points,
        {
          fromSweepId: "0",
          purpose: "poi",
          isCurrent: current,
          onProgress: progress,
        },
      ),
    ).toBe(true);
    expect(moveTo.mock.calls.map(([id]) => id)).toEqual([
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "10",
    ]);
    expect(moveTo.mock.calls[0][1]).toMatchObject({
      transition: "fade",
      transitionTime: 650,
    });
    expect(
      moveTo.mock.calls
        .slice(1)
        .every(([, options]) => options.transition === "fly"),
    ).toBe(true);
    expect(
      moveTo.mock.calls.reduce(
        (sum, [, options]) => sum + options.transitionTime,
        0,
      ),
    ).toBeLessThanOrEqual(10_000);
    expect(progress).toHaveBeenLastCalledWith(
      expect.objectContaining({ phase: "arrived", completed: 9, total: 9 }),
    );
  });

  it("cancels during the arrival stability window without issuing another native command", async () => {
    vi.useFakeTimers();
    const { sdk, moveTo } = mockSdk();
    let active = true;
    const progress = vi.fn();
    const movement = navigateTourViewpoint(sdk, target, sweeps, {
      isCurrent: () => active,
      onProgress: progress,
      getCurrentSweep: () => sweeps[2],
      getCameraPose: () =>
        ({
          sweep: "c",
          mode: "mode.inside",
          position: sweeps[2].position,
          rotation: { x: 12, y: -80 },
        }) as MpSdk.Camera.Pose,
    });
    await vi.advanceTimersByTimeAsync(64);
    active = false;
    await vi.advanceTimersByTimeAsync(32);
    expect(await movement).toBe(false);
    expect(moveTo).toHaveBeenCalledTimes(1);
    expect(progress).not.toHaveBeenCalledWith(
      expect.objectContaining({ phase: "arrived" }),
    );
  });

  it.each(["b", "c"])(
    "keeps mesh avoidance as one native dissolve to %s, including an adjacent enabled sweep, and waits for stable actual arrival",
    async (destinationId) => {
      vi.useFakeTimers();
      const { sdk, moveTo, setRotation } = mockSdk();
      const destination = sweeps.find((point) => point.id === destinationId)!;
      let observed = sweeps[0];
      let pose = {
        sweep: "a",
        mode: "mode.inside",
        position: observed.position,
        rotation: { x: 0, y: -90 },
      } as MpSdk.Camera.Pose;
      const progress = vi.fn();
      const movement = navigateTourViewpoint(
        sdk,
        { ...target, sweep_id: destinationId },
        sweeps,
        {
          fromSweepId: "a",
          avoidMeshTravel: true,
          isCurrent: current,
          onProgress: progress,
          getCurrentSweep: () => observed,
          getCameraPose: () => pose,
        },
      );
      expect(moveTo).toHaveBeenCalledExactlyOnceWith(destinationId, {
        transition: "fade",
        transitionTime: 650,
        rotation: { x: 12, y: -80 },
      });
      await vi.advanceTimersByTimeAsync(500);
      expect(progress).not.toHaveBeenCalledWith(
        expect.objectContaining({ phase: "arrived" }),
      );
      observed = destination;
      pose = {
        ...pose,
        sweep: destinationId,
        position: destination.position,
        rotation: { x: 12, y: -80 },
      };
      await vi.advanceTimersByTimeAsync(96);
      expect(progress).not.toHaveBeenCalledWith(
        expect.objectContaining({ phase: "arrived" }),
      );
      await vi.advanceTimersByTimeAsync(64);
      expect(await movement).toBe(true);
      expect(moveTo).toHaveBeenCalledTimes(1);
      expect(setRotation).not.toHaveBeenCalled();
      expect(progress).toHaveBeenLastCalledWith({
        completed: 1,
        total: 1,
        connected: true,
        sweepId: destinationId,
        phase: "arrived",
      });
    },
  );

  it("cancels a direct photographic dissolve without issuing later commands or announcing arrival", async () => {
    const { sdk, moveTo, lookAt } = mockSdk();
    let finish: (id: string) => void = () => {};
    moveTo.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    let active = true;
    const progress = vi.fn();
    const movement = navigateTourViewpoint(sdk, target, sweeps, {
      fromSweepId: "a",
      avoidMeshTravel: true,
      isCurrent: () => active,
      onProgress: progress,
    });
    expect(moveTo).toHaveBeenCalledExactlyOnceWith("c", {
      transition: "fade",
      transitionTime: 650,
      rotation: { x: 12, y: -80 },
    });
    active = false;
    finish("c");
    expect(await movement).toBe(false);
    expect(moveTo).toHaveBeenCalledTimes(1);
    expect(lookAt).not.toHaveBeenCalled();
    expect(progress).not.toHaveBeenCalledWith(
      expect.objectContaining({ phase: "arrived" }),
    );
  });
});
