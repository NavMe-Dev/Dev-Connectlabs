import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cameraSequenceActions,
  compileCameraSequence,
  createCameraSequence,
  createCameraSequenceProgress,
  isDraftCameraSequence,
  runCameraSequence,
  skipCameraSequenceAction,
  resolveCameraSequenceTimeline,
  invalidateCameraCueTimings,
  invalidateCameraPointCueTimings,
  isCapturedSequenceViewpoint,
  quickSetupDraft,
  type CameraMovementType,
  type CameraSequencePoint,
  type CameraSequenceRuntime,
} from "./guided-camera-sequence";

const viewpoint = {
  buildingId: "building",
  scanId: "scan",
  modelId: "model",
  floorId: "floor",
  sweepId: "sweep-a",
  rotationX: 3,
  rotationY: 175,
  positionX: 1,
  positionY: 2,
  positionZ: 3,
};
const context = {
  buildingId: "building",
  scanId: "scan",
  modelId: "model",
  publishedFloorIds: ["floor"],
};
function sequence(mode: CameraMovementType = "panorama") {
  const result = createCameraSequence(viewpoint, true);
  result.movementType = mode;
  result.reviewed = true;
  if (["walkthrough", "showcase", "cinematic"].includes(mode))
    result.points.push({
      ...result.points[0],
      id: "second",
      name: "Seating",
      viewpoint: { ...viewpoint, sweepId: "sweep-b", positionX: 4 },
      rotation: undefined,
    });
  return result;
}
function runtime(
  overrides: Partial<CameraSequenceRuntime> = {},
): CameraSequenceRuntime {
  return {
    isCurrent: () => true,
    navigate: vi.fn(async () => true),
    rotate: vi.fn(async () => true),
    orient: vi.fn(async () => true),
    frame: vi.fn(async () => true),
    getNarrationMs: () => performance.now(),
    isNarrationComplete: () => true,
    getNarrationDurationMs: () => 30_000,
    ...overrides,
  };
}
afterEach(() => vi.useRealTimers());

describe("flexible camera sequence projection", () => {
  it.each([
    "static",
    "panorama",
    "walkthrough",
    "showcase",
    "cinematic",
  ] as const)("compiles %s into the actual storyboard", (mode) => {
    const draft = sequence(mode);
    const compiled = compileCameraSequence(draft, context);
    expect(compiled.error).toBeUndefined();
    expect(compiled.plan?.actions).toEqual(cameraSequenceActions(draft));
    expect(
      compiled.plan?.actions.filter((action) => action.type === "navigate"),
    ).toHaveLength(["static", "panorama"].includes(mode) ? 1 : 2);
    if (mode === "static")
      expect(
        compiled.plan?.actions.some((action) => action.type === "rotate"),
      ).toBe(false);
  });

  it("supports independent angles, holds, transitions and timestamps without creating storytelling stops", () => {
    const draft = sequence("cinematic");
    draft.points[0].rotation!.angle = 110;
    draft.points[0].holdMs = 2000;
    draft.points[1].rotation = {
      enabled: true,
      angle: 180,
      direction: -1,
      durationMs: 20000,
      speed: 9,
    };
    draft.points[1].transition = "fade";
    draft.points[1].cueMs = 1200;
    draft.points[1].waitForNarration = true;
    const actions = compileCameraSequence(draft, context).plan!.actions;
    expect(
      actions
        .filter((action) => action.type === "rotate")
        .map((action) => [action.angle, action.direction]),
    ).toEqual([
      [110, 1],
      [180, -1],
    ]);
    expect(actions).toContainEqual(
      expect.objectContaining({ type: "hold", durationMs: 2000 }),
    );
    expect(actions).toContainEqual(
      expect.objectContaining({
        type: "navigate",
        pointId: "second",
        transition: "fade",
      }),
    );
    expect(actions).toContainEqual(
      expect.objectContaining({ type: "wait-cue", atMs: 1200 }),
    );
    expect(actions.at(-1)?.type).toBe("wait-narration");
  });

  it("allows static mode to retain unused unreviewed points for later reuse", () => {
    const draft = sequence("cinematic");
    draft.points[1].reviewed = false;
    draft.points[0].endOrientation = { x: 0, y: -120 };
    draft.movementType = "static";
    const before = JSON.stringify(draft);
    const plan = compileCameraSequence(draft, context).plan!;
    expect(plan.points).toHaveLength(1);
    expect(plan.actions.some((action) => action.type === "orient")).toBe(false);
    expect(JSON.stringify(draft)).toBe(before);
    draft.movementType = "cinematic";
    expect(compileCameraSequence(draft, context).error).toContain("confirm");
  });

  it("rejects malformed data, excessive sequences, missing reviews, mismatched models and invalid action order", () => {
    const draft = sequence();
    expect(isDraftCameraSequence({ ...draft, maxPoints: 33 })).toBe(false);
    expect(
      isDraftCameraSequence({
        ...draft,
        points: [
          {
            ...draft.points[0],
            viewpoint: { ...viewpoint, rotationX: Infinity },
          },
        ],
      }),
    ).toBe(false);
    expect(
      compileCameraSequence({ ...draft, reviewed: false }, context).error,
    ).toContain("Review this");
    expect(
      compileCameraSequence(draft, { ...context, modelId: "other" }).error,
    ).toContain("different model");
    expect(
      compileCameraSequence(draft, { ...context, publishedFloorIds: [] }).error,
    ).toContain("published floor");
    expect(
      compileCameraSequence({ ...draft, movementType: "showcase" }, context)
        .error,
    ).toContain("at least two");
    expect(
      compileCameraSequence(
        {
          ...draft,
          movementType: "showcase",
          points: [draft.points[0], { ...draft.points[0], id: "copy" }],
        },
        context,
      ).error,
    ).toContain("distinct viewpoints");
    expect(
      compileCameraSequence(
        {
          ...draft,
          movementType: "custom",
          actions: [{ id: "rotate", type: "rotate", angle: 90, direction: 1 }],
        },
        context,
      ).error,
    ).toContain("Start a custom");
    expect(
      compileCameraSequence(
        {
          ...draft,
          movementType: "custom",
          actions: [{ id: "go", type: "navigate", pointId: "absent" }],
        },
        context,
      ).error,
    ).toContain("missing scan point");
  });

  it("accepts a JPG thumbnail returned by a Matterport capture", () => {
    const draft = sequence("static");
    draft.points[0].viewpoint = {
      ...viewpoint,
      thumbnailDataUrl: "data:image/jpg;base64,/9j/AA==",
    };
    expect(isCapturedSequenceViewpoint(draft.points[0].viewpoint)).toBe(true);
    expect(isDraftCameraSequence(draft)).toBe(true);
  });
});

describe("camera sequence execution", () => {
  it("paces an uncued multi-point story across narration and completes every point after early voice completion", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const draft = sequence("showcase");
    draft.points[0].rotation = undefined;
    draft.points[0].holdMs = 0;
    draft.points[1].holdMs = 0;
    draft.points.push({
      ...draft.points[1],
      id: "third",
      name: "Final mural",
      viewpoint: { ...viewpoint, sweepId: "sweep-c", positionX: 7 },
    });
    const plan = compileCameraSequence(draft, context).plan!;
    const arrivals: Array<[string, number]> = [];
    const host = runtime({
      getNarrationMs: () => performance.now(),
      getNarrationDurationMs: () => 1000,
      isNarrationComplete: () => false,
      navigate: vi.fn(async (point) => {
        arrivals.push([point.id, performance.now()]);
        return true;
      }),
    });
    const running = runCameraSequence(
      plan,
      createCameraSequenceProgress(),
      host,
    );
    await vi.advanceTimersByTimeAsync(400);
    expect(arrivals.map(([id]) => id)).toEqual([draft.points[0].id]);
    await vi.advanceTimersByTimeAsync(60);
    expect(arrivals.map(([id]) => id)).toEqual([draft.points[0].id, "second"]);
    await vi.advanceTimersByTimeAsync(450);
    expect(await running).toBe("complete");
    expect(arrivals.map(([id]) => id)).toEqual([
      draft.points[0].id,
      "second",
      "third",
    ]);
    expect(arrivals[2][1]).toBeGreaterThanOrEqual(850);

    let voiceFinished = false;
    const earlyArrivals: string[] = [];
    const early = runCameraSequence(plan, createCameraSequenceProgress(), {
      ...host,
      getNarrationDurationMs: () => 30_000,
      isNarrationComplete: () => voiceFinished,
      navigate: vi.fn(async (point) => {
        earlyArrivals.push(point.id);
        return true;
      }),
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(earlyArrivals).toEqual([draft.points[0].id]);
    voiceFinished = true;
    await vi.advanceTimersByTimeAsync(100);
    expect(await early).toBe("complete");
    expect(earlyArrivals).toEqual([draft.points[0].id, "second", "third"]);
  });

  it("requires reviewed subject timing for later paintings/equipment without inventing timestamps", async () => {
    const draft = sequence("cinematic");
    draft.subjectCueTimingsRequired = true;
    const plan = compileCameraSequence(draft, context).plan!;
    const required = plan.actions.find(
      (action) => action.pointId === "second" && action.type === "wait-cue",
    );
    expect(required).toMatchObject({ cueTimings: {} });
    expect(required?.atMs).toBeUndefined();
    const host = runtime({
      narrationTimeline: { language: "en-US", profile: "female" },
    });
    const state = createCameraSequenceProgress();
    expect(await runCameraSequence(plan, state, host)).toBe("error");
    expect(host.navigate).not.toHaveBeenCalled();
    draft.points[1].cueTimings = {
      "en-US": { female: { atMs: 0, reviewed: true } },
    };
    expect(
      resolveCameraSequenceTimeline(
        compileCameraSequence(draft, context).plan!,
        { language: "en-US", profile: "female" },
      ).plan,
    ).toBeDefined();
  });

  it("retains source-based sequence completeness when calculating Quick Setup progress", () => {
    const configured = sequence("cinematic");
    const original = {
      order: [],
      updatedAt: "",
      stops: {
        legacy: { cameraSequence: configured, locationReviewed: true },
        mapped: {
          cameraSequence: configured,
          locationReviewed: true,
          locationSource: {
            type: "existing_equipment" as const,
            id: "equipment",
            fingerprint: "current",
          },
        },
      },
    };
    const next = quickSetupDraft(original);
    expect(next.stops.legacy.cameraSequence).toBe(configured);
    expect(next.stops.mapped.cameraSequence).toBe(configured);
    expect(original.stops.legacy.cameraSequence).toBe(configured);
  });
  it("uses reviewed language and voice timings and never a generic fallback for another recording", () => {
    const draft = sequence("static");
    draft.points[0].cueMs = 50;
    draft.points[0].cueTimings = {
      "en-US": {
        female: { atMs: 1200, reviewed: true },
        male: { atMs: 2400, reviewed: true },
      },
      "es-US": { female: { atMs: 1800, reviewed: true } },
    };
    const plan = compileCameraSequence(draft, context).plan!;
    for (const [language, profile, atMs] of [
      ["en-US", "female", 1200],
      ["en-US", "male", 2400],
      ["es-US", "female", 1800],
    ] as const) {
      expect(
        resolveCameraSequenceTimeline(plan, { language, profile }).plan
          ?.actions[0].atMs,
      ).toBe(atMs);
    }
    expect(
      resolveCameraSequenceTimeline(plan, {
        language: "es-US",
        profile: "male",
      }).error,
    ).toContain("es-US male");
    expect(resolveCameraSequenceTimeline(plan).error).toContain(
      "Select a narration",
    );
    expect(plan.actions[0].atMs).toBe(50);
    draft.points[0].cueTimings["en-US"]!.female!.reviewed = false;
    expect(
      resolveCameraSequenceTimeline(
        compileCameraSequence(draft, context).plan!,
        { language: "en-US", profile: "female" },
      ).error,
    ).toContain("Review");
  });

  it("validates variant data and invalidates only timings for edited narration", () => {
    const draft = sequence("static");
    draft.points[0].cueTimings = {
      "en-US": {
        female: { atMs: 4000, reviewed: true },
        male: { atMs: 6000, reviewed: true },
      },
      "es-US": { female: { atMs: 5000, reviewed: true } },
    };
    const original = JSON.stringify(draft);
    const next = invalidateCameraCueTimings(draft, "en-US");
    expect(next.reviewed).toBe(false);
    expect(next.points[0].cueTimings?.["en-US"]).toEqual({
      female: { atMs: 4000, reviewed: false },
      male: { atMs: 6000, reviewed: false },
    });
    expect(next.points[0].cueTimings?.["es-US"]?.female?.reviewed).toBe(true);
    expect(JSON.stringify(draft)).toBe(original);
    for (const invalid of [
      { "en-US": { female: { atMs: -1, reviewed: true } } },
      { "en-US": { female: { atMs: 1000, reviewed: "yes" } } },
      { "de-DE": { female: { atMs: 1000, reviewed: true } } },
      { "en-US": { unknown: { atMs: 1000, reviewed: true } } },
    ]) {
      expect(
        isDraftCameraSequence({
          ...draft,
          points: [{ ...draft.points[0], cueTimings: invalid }],
        }),
      ).toBe(false);
    }
  });

  it("keeps a reviewed 360-degree camera sequence when narration has no timing cues", () => {
    const draft = sequence("panorama");
    draft.reviewed = true;
    expect(draft.points[0].cueTimings).toBeUndefined();
    const next = invalidateCameraCueTimings(draft, "en-US");
    expect(next.reviewed).toBe(true);
    expect(next.points).toEqual(draft.points);
    expect(next.actions).toEqual(draft.actions);
  });

  it("clears every language and voice cue review when a subject viewpoint is replaced", () => {
    const point = sequence("static").points[0];
    point.cueTimings = {
      "en-US": {
        female: { atMs: 2000, reviewed: true },
        male: { atMs: 3000, reviewed: true },
      },
      "es-US": { female: { atMs: 4000, reviewed: true } },
    };
    const original = JSON.stringify(point);
    const next = invalidateCameraPointCueTimings(point);
    expect(next.reviewed).toBe(false);
    expect(next.cueTimings).toEqual({
      "en-US": {
        female: { atMs: 2000, reviewed: false },
        male: { atMs: 3000, reviewed: false },
      },
      "es-US": { female: { atMs: 4000, reviewed: false } },
    });
    expect(next.viewpoint).toBe(point.viewpoint);
    expect(JSON.stringify(point)).toBe(original);
    expect(
      invalidateCameraPointCueTimings({ ...point, cueTimings: undefined })
        .cueTimings,
    ).toBeUndefined();
  });

  it("uses the selected voice clock before focusing a subject, including a custom timestamp action", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const draft = sequence("static");
    draft.movementType = "custom";
    draft.actions = [
      { id: "go", type: "navigate", pointId: "primary" },
      {
        id: "focus",
        type: "orient",
        pointId: "primary",
        rotationX: 3,
        rotationY: 90,
        sync: "timestamp",
        atMs: 50,
        cueTimings: {
          "en-US": {
            female: { atMs: 1000, reviewed: true },
            male: { atMs: 2000, reviewed: true },
          },
        },
      },
    ];
    const host = runtime({
      narrationTimeline: { language: "en-US", profile: "male" },
      isNarrationComplete: () => false,
    });
    const running = runCameraSequence(
      compileCameraSequence(draft, context).plan!,
      createCameraSequenceProgress(),
      host,
    );
    await vi.advanceTimersByTimeAsync(1900);
    expect(host.orient).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(150);
    expect(await running).toBe("complete");
    expect(host.orient).toHaveBeenCalledWith(3, 90, expect.any(Function));
  });

  it("blocks unconfigured voice cues before camera work and permits explicit silent camera inspection", async () => {
    const draft = sequence("static");
    draft.points[0].cueTimings = {
      "en-US": { female: { atMs: 1000, reviewed: true } },
    };
    const plan = compileCameraSequence(draft, context).plan!;
    const state = createCameraSequenceProgress();
    const host = runtime({
      narrationTimeline: { language: "en-US", profile: "male" },
    });
    expect(await runCameraSequence(plan, state, host)).toBe("error");
    expect(host.navigate).not.toHaveBeenCalled();
    expect(state.error).toContain("en-US male");
    expect(
      await runCameraSequence(plan, state, {
        ...host,
        withoutVoice: () => true,
      }),
    ).toBe("complete");
    expect(host.navigate).toHaveBeenCalledOnce();
  });

  it("does not require a new language timing for a subject already completed or explicitly skipped", async () => {
    const draft = sequence("static");
    draft.points[0].cueTimings = {
      "en-US": { female: { atMs: 1000, reviewed: true } },
    };
    const plan = compileCameraSequence(draft, context).plan!;
    const state = createCameraSequenceProgress();
    const host = runtime({
      narrationTimeline: { language: "es-US", profile: "female" },
    });
    expect(await runCameraSequence(plan, state, host)).toBe("error");
    skipCameraSequenceAction(state);
    expect(await runCameraSequence(plan, state, host)).toBe("complete");
    expect(host.navigate).toHaveBeenCalledOnce();
  });

  it("accepts an approved equipment sweep without fabricated XYZ and rejects marker-only or partial positions", () => {
    const { positionX: _x, positionY: _y, positionZ: _z, ...pose } = viewpoint;
    expect(
      isCapturedSequenceViewpoint({
        ...pose,
        positionSource: "approved-equipment",
        sourceEquipmentId: "equipment",
      }),
    ).toBe(true);
    expect(isCapturedSequenceViewpoint(pose)).toBe(false);
    expect(
      isCapturedSequenceViewpoint({
        ...pose,
        positionSource: "approved-equipment",
      }),
    ).toBe(false);
    expect(
      isCapturedSequenceViewpoint({
        ...pose,
        positionSource: "approved-equipment",
        sourceEquipmentId: "equipment",
        positionX: 10,
      }),
    ).toBe(false);
    expect(
      isCapturedSequenceViewpoint({
        positionX: 1,
        positionY: 2,
        positionZ: 3,
        sourceEquipmentId: "equipment",
      }),
    ).toBe(false);
  });
  it.each([45, 90, 110, 270, 360])(
    "turns %s degrees exactly once, continuously in the requested direction",
    async (angle) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
      const draft = sequence();
      draft.points[0].rotation = {
        enabled: true,
        angle,
        direction: -1,
        durationMs: 1000,
        speed: 10,
      };
      const plan = compileCameraSequence(draft, context).plan!;
      const state = createCameraSequenceProgress();
      const host = runtime();
      const running = runCameraSequence(plan, state, host);
      await vi.advanceTimersByTimeAsync(2000);
      expect(await running).toBe("complete");
      const calls = vi.mocked(host.rotate).mock.calls;
      expect(calls.reduce((total, [degrees]) => total + degrees, 0)).toBe(
        -angle,
      );
      expect(calls.every(([degrees]) => degrees < 0 && degrees >= -6)).toBe(
        true,
      );
      const count = calls.length;
      expect(await runCameraSequence(plan, state, host)).toBe("complete");
      expect(host.rotate).toHaveBeenCalledTimes(count);
    },
  );

  it("keeps static focus still while preserving a configured hold", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const draft = sequence("static");
    draft.points[0].holdMs = 1200;
    const host = runtime();
    const running = runCameraSequence(
      compileCameraSequence(draft, context).plan!,
      createCameraSequenceProgress(),
      host,
    );
    await vi.advanceTimersByTimeAsync(1100);
    expect(host.rotate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(await running).toBe("complete");
    expect(host.rotate).not.toHaveBeenCalled();
  });

  it("retains required holds under reduced motion and does not count time spent paused", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const draft = sequence("static");
    draft.points[0].holdMs = 1200;
    const plan = compileCameraSequence(draft, context).plan!;
    let active = true;
    const host = runtime({ isCurrent: () => active, reducedMotion: true });
    const state = createCameraSequenceProgress();
    const running = runCameraSequence(plan, state, host);
    await vi.advanceTimersByTimeAsync(500);
    active = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(await running).toBe("interrupted");
    expect(state.holdElapsedMs).toBeLessThanOrEqual(500);
    active = true;
    const resumed = runCameraSequence(plan, state, host);
    await vi.advanceTimersByTimeAsync(1200 - state.holdElapsedMs);
    expect(await resumed).toBe("complete");
    expect(host.rotate).not.toHaveBeenCalled();
  });

  it("runs custom navigate, rotate, hold, framing and narration waits on one audio timeline", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const draft = sequence("cinematic");
    draft.movementType = "custom";
    draft.actions = [
      { id: "go", type: "navigate", pointId: "primary" },
      {
        id: "turn",
        type: "rotate",
        pointId: "primary",
        angle: 90,
        direction: 1,
        durationMs: 1000,
      },
      { id: "hold", type: "hold", durationMs: 500 },
      { id: "cue", type: "wait-cue", atMs: 2000 },
      { id: "go-b", type: "navigate", pointId: "second", transition: "direct" },
      { id: "frame", type: "framing", zoom: 1.3 },
      { id: "orient", type: "orient", rotationX: 5, rotationY: -179 },
      { id: "voice", type: "wait-narration" },
    ];
    const host = runtime({
      isNarrationComplete: () => performance.now() >= 3000,
    });
    const state = createCameraSequenceProgress();
    const running = runCameraSequence(
      compileCameraSequence(draft, context).plan!,
      state,
      host,
    );
    await vi.advanceTimersByTimeAsync(3200);
    expect(await running).toBe("complete");
    expect(
      vi.mocked(host.navigate).mock.calls.map(([point]) => point.id),
    ).toEqual(["primary", "second"]);
    expect(host.frame).toHaveBeenCalledWith(1.3, expect.any(Function));
    expect(host.orient).toHaveBeenCalledWith(5, -179, expect.any(Function));
    expect(state.complete).toBe(true);
  });

  it("preserves a settled travel action and partial turn across pause/resume", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    let active = true;
    let settle = (_result: boolean) => {};
    const host = runtime({
      isCurrent: () => active,
      navigate: vi.fn(
        () =>
          new Promise<boolean>((resolve) => {
            settle = resolve;
          }),
      ),
    });
    const plan = compileCameraSequence(sequence(), context).plan!;
    const state = createCameraSequenceProgress();
    const moving = runCameraSequence(plan, state, host);
    active = false;
    settle(true);
    expect(await moving).toBe("interrupted");
    expect(state.settledActionId).toBe("primary:navigate");
    active = true;
    const turning = runCameraSequence(plan, state, host);
    await vi.advanceTimersByTimeAsync(1000);
    active = false;
    await vi.advanceTimersByTimeAsync(40);
    expect(await turning).toBe("interrupted");
    const partial = vi
      .mocked(host.rotate)
      .mock.calls.reduce((sum, [angle]) => sum + angle, 0);
    expect(partial).toBeGreaterThan(0);
    expect(partial).toBeLessThan(300);
    active = true;
    const resumed = runCameraSequence(plan, state, host);
    await vi.advanceTimersByTimeAsync(30000);
    expect(await resumed).toBe("complete");
    expect(host.navigate).toHaveBeenCalledOnce();
    expect(
      vi
        .mocked(host.rotate)
        .mock.calls.reduce((sum, [angle]) => sum + angle, 0),
    ).toBe(300);
  });

  it("reports failed actions and permits an explicit skip without silently succeeding", async () => {
    const plan = compileCameraSequence(sequence("static"), context).plan!;
    const state = createCameraSequenceProgress();
    const host = runtime({ navigate: vi.fn(async () => false) });
    expect(await runCameraSequence(plan, state, host)).toBe("error");
    expect(state.actionIndex).toBe(0);
    expect(state.error).toContain("Retry or skip");
    skipCameraSequenceAction(state);
    expect(await runCameraSequence(plan, state, host)).toBe("complete");
  });

  it("does not wait forever on a cue beyond the selected narration's duration", async () => {
    const draft = sequence("static");
    draft.points[0].cueMs = 9000;
    const state = createCameraSequenceProgress();
    expect(
      await runCameraSequence(
        compileCameraSequence(draft, context).plan!,
        state,
        runtime({ getNarrationMs: () => 1000 }),
      ),
    ).toBe("error");
    expect(state.error).toContain("Narration ended before this cue");
  });
});

it("paces browser-speech subjects without requiring recording profiles or changing saved cues", async () => {
  const draft = sequence("cinematic");
  draft.subjectCueTimingsRequired = true;
  draft.points.forEach((point) => {
    point.rotation = undefined;
    point.holdMs = 0;
  });
  const plan = compileCameraSequence(draft, context).plan!;
  const original = structuredClone(plan);
  const host = runtime({
    narrationTimeline: {
      source: "browser-speech",
      language: "en-US",
      profile: "female",
    },
  });
  expect(
    await runCameraSequence(plan, createCameraSequenceProgress(), host),
  ).toBe("complete");
  expect(host.navigate).toHaveBeenCalledTimes(2);
  expect(plan).toEqual(original);
  expect(
    resolveCameraSequenceTimeline(plan, {
      language: "en-US",
      profile: "female",
    }).error,
  ).toContain("Review");
});

it("keeps authored browser timestamps instead of another recording's cue", () => {
  const draft = sequence("static");
  draft.points[0].cueMs = 500;
  draft.points[0].cueTimings = {
    "en-US": { female: { atMs: 9000, reviewed: true } },
  };
  const plan = compileCameraSequence(draft, context).plan!;
  const resolved = resolveCameraSequenceTimeline(plan, {
    source: "browser-speech",
    language: "en-US",
    profile: "female",
  }).plan!;
  expect(resolved.actions[0].atMs).toBe(500);
  expect(resolved.actions[0].cueTimings).toBeUndefined();
  expect(resolved.actions).toHaveLength(plan.actions.length);
});
