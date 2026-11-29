import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { destinationLookAround } from "./destination-look-around";
import {
  createTourPlayback,
  type TourNavigationContext,
  type TourPlaybackOptions,
} from "./tour-playback";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
});
afterEach(() => vi.useRealTimers());

const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

function fixture(overrides: Partial<TourPlaybackOptions> = {}) {
  const navigate = vi.fn(async () => true);
  const options: TourPlaybackOptions = {
    stopIds: ["amenity", "equipment"],
    resetKey: "publication-1",
    durationFor: (id) => (id === "amenity" ? 10000 : 20000),
    navigate,
    reducedMotion: false,
    ...overrides,
  };
  return { controller: createTourPlayback(options), navigate, options };
}

describe("preview tour playback clock", () => {
  it("waits for explicit start and counts a full destination dwell only after confirmed arrival", async () => {
    let arrive = (_value: boolean) => {};
    const navigate = vi
      .fn<TourPlaybackOptions["navigate"]>()
      .mockImplementationOnce(
        () => new Promise((resolve) => (arrive = resolve)),
      )
      .mockResolvedValue(true);
    const { controller } = fixture({ navigate });
    expect(controller.getSnapshot()).toMatchObject({
      phase: "ready",
      elapsedMs: 0,
      totalMs: 30000,
    });
    await vi.advanceTimersByTimeAsync(30000);
    expect(navigate).not.toHaveBeenCalled();
    void controller.start();
    await vi.advanceTimersByTimeAsync(40000);
    expect(controller.getSnapshot()).toMatchObject({
      phase: "traveling",
      remainingMs: 10000,
      elapsedMs: 0,
    });
    arrive(true);
    await settle();
    await vi.advanceTimersByTimeAsync(9900);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().remainingMs).toBe(100);
    await vi.advanceTimersByTimeAsync(100);
    expect(navigate).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toMatchObject({
      index: 1,
      phase: "exploring",
      remainingMs: 20000,
      elapsedMs: 10000,
    });
    await vi.advanceTimersByTimeAsync(20000);
    expect(controller.getSnapshot()).toMatchObject({
      phase: "complete",
      remainingMs: 0,
      elapsedMs: 30000,
    });
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("preserves exact remaining dwell while paused rather than restarting its timer", async () => {
    const { controller, navigate } = fixture();
    await controller.start();
    await vi.advanceTimersByTimeAsync(3500);
    controller.pause();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "paused",
      remainingMs: 6500,
      elapsedMs: 3500,
    });
    await vi.advanceTimersByTimeAsync(60000);
    expect(controller.getSnapshot().remainingMs).toBe(6500);
    expect(navigate).toHaveBeenCalledTimes(1);
    controller.resume();
    await vi.advanceTimersByTimeAsync(6400);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().remainingMs).toBe(100);
    await vi.advanceTimersByTimeAsync(100);
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("cancels a paused path, ignores its late progress and re-navigates on resume", async () => {
    const contexts: TourNavigationContext[] = [];
    const arrivals: Array<(value: boolean) => void> = [];
    const navigate = vi.fn<TourPlaybackOptions["navigate"]>((_id, context) => {
      contexts.push(context);
      return new Promise((resolve) => arrivals.push(resolve));
    });
    const { controller } = fixture({ navigate });
    void controller.start();
    contexts[0].onProgress({ point: 1, total: 3 });
    expect(controller.getSnapshot().travelProgress).toEqual({
      point: 1,
      total: 3,
    });
    controller.pause();
    expect(contexts[0].isCurrent()).toBe(false);
    contexts[0].onProgress({ point: 3, total: 3 });
    arrivals[0](true);
    await settle();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "paused",
      travelProgress: { point: 1, total: 3 },
    });
    void controller.resume();
    expect(navigate.mock.calls.map(([id]) => id)).toEqual([
      "amenity",
      "amenity",
    ]);
    expect(contexts[1].isCurrent()).toBe(true);
    arrivals[1](true);
    await settle();
    expect(controller.getSnapshot().phase).toBe("exploring");
  });

  it("requires an explicit retry after navigation failure and never spends dwell time during errors", async () => {
    const navigate = vi
      .fn<TourPlaybackOptions["navigate"]>()
      .mockRejectedValueOnce(new Error("Provider unavailable"))
      .mockResolvedValue(true);
    const { controller } = fixture({ navigate });
    await controller.start();
    await vi.advanceTimersByTimeAsync(60000);
    expect(controller.getSnapshot()).toMatchObject({
      index: 0,
      phase: "error",
      remainingMs: 10000,
      elapsedMs: 0,
    });
    expect(navigate).toHaveBeenCalledTimes(1);
    await controller.retry();
    expect(controller.getSnapshot().phase).toBe("exploring");
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])(
    "revisits a stop after an external view change, preserving remaining dwell (already paused: %s)",
    async (alreadyPaused) => {
      let arrive = (_value: boolean) => {};
      const navigate = vi
        .fn<TourPlaybackOptions["navigate"]>()
        .mockResolvedValueOnce(true)
        .mockImplementationOnce(
          () => new Promise((resolve) => (arrive = resolve)),
        )
        .mockResolvedValue(true);
      const { controller } = fixture({ navigate });
      await controller.start();
      await vi.advanceTimersByTimeAsync(4000);
      if (alreadyPaused) controller.pause();
      controller.pause(true);
      expect(controller.getSnapshot()).toMatchObject({
        phase: "paused",
        remainingMs: 6000,
        elapsedMs: 4000,
      });
      void controller.resume();
      expect(navigate.mock.calls.map(([id]) => id)).toEqual([
        "amenity",
        "amenity",
      ]);
      await vi.advanceTimersByTimeAsync(20000);
      expect(controller.getSnapshot()).toMatchObject({
        phase: "traveling",
        remainingMs: 6000,
        elapsedMs: 4000,
      });
      arrive(true);
      await settle();
      await vi.advanceTimersByTimeAsync(5900);
      expect(navigate).toHaveBeenCalledTimes(2);
      expect(controller.getSnapshot().remainingMs).toBe(100);
      await vi.advanceTimersByTimeAsync(100);
      expect(navigate).toHaveBeenCalledTimes(3);
      expect(controller.getSnapshot()).toMatchObject({
        index: 1,
        phase: "exploring",
        elapsedMs: 10000,
      });
    },
  );

  it("invalidates pending navigation and timers on stop, publication reset and disposal", async () => {
    const contexts: TourNavigationContext[] = [];
    const navigate = vi.fn<TourPlaybackOptions["navigate"]>(
      async (_id, context) => {
        contexts.push(context);
        return true;
      },
    );
    const { controller } = fixture({ navigate });
    await controller.start();
    controller.stop();
    expect(contexts[0].isCurrent()).toBe(false);
    await vi.advanceTimersByTimeAsync(30000);
    expect(navigate).toHaveBeenCalledTimes(1);
    await controller.start();
    controller.configure({
      stopIds: ["equipment"],
      resetKey: "publication-2",
      reducedMotion: false,
    });
    expect(contexts[1].isCurrent()).toBe(false);
    expect(controller.getSnapshot()).toMatchObject({
      index: -1,
      phase: "ready",
      totalMs: 20000,
      stopDurationMs: 20000,
    });
    await controller.start();
    controller.dispose();
    expect(contexts[2].isCurrent()).toBe(false);
    await vi.advanceTimersByTimeAsync(60000);
    expect(navigate).toHaveBeenCalledTimes(3);
  });

  it("supports manual reduced-motion stops and pauses when reduced motion becomes active", async () => {
    const { controller, navigate } = fixture({ reducedMotion: true });
    await controller.start();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "paused",
      index: 0,
    });
    await vi.advanceTimersByTimeAsync(60000);
    controller.resume();
    expect(navigate).toHaveBeenCalledTimes(1);
    await controller.next();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "paused",
      index: 1,
    });
    controller.configure({
      stopIds: ["amenity", "equipment"],
      resetKey: "publication-1",
      reducedMotion: false,
    });
    controller.resume();
    await vi.advanceTimersByTimeAsync(2500);
    controller.configure({
      stopIds: ["amenity", "equipment"],
      resetKey: "publication-1",
      reducedMotion: true,
    });
    expect(controller.getSnapshot()).toMatchObject({
      phase: "paused",
      remainingMs: 17500,
    });
    await vi.advanceTimersByTimeAsync(30000);
    expect(controller.getSnapshot().phase).toBe("paused");
  });

  it("starts manual next/previous selections at their own stop and ignores invalid indices", async () => {
    const { controller, navigate } = fixture();
    await controller.next();
    await controller.next();
    expect(controller.getSnapshot()).toMatchObject({
      index: 1,
      elapsedMs: 10000,
    });
    await controller.previous();
    expect(controller.getSnapshot()).toMatchObject({ index: 0, elapsedMs: 0 });
    await controller.goTo(99);
    await controller.goTo(-1);
    expect(navigate).toHaveBeenCalledTimes(3);
    await controller.goTo(1);
    expect(controller.getSnapshot().index).toBe(1);
  });

  it("bounds invalid durations and travel counts without starting an empty itinerary", async () => {
    const { controller, navigate } = fixture({ stopIds: [] });
    await controller.start();
    await controller.next();
    expect(navigate).not.toHaveBeenCalled();
    expect(controller.getSnapshot().totalMs).toBe(0);
    const pending = fixture({
      stopIds: ["a", "a", "b", "c"],
      durationFor: (id) => ({ a: -1, b: Infinity, c: 999999 })[id] || 0,
      navigate: async (_id, context) => {
        context.onProgress({ point: Infinity, total: 4 });
        context.onProgress({ point: 99, total: 3 });
        return true;
      },
    }).controller;
    expect(pending.getSnapshot().totalMs).toBe(196000);
    await pending.start();
    expect(pending.getSnapshot().travelProgress).toEqual({
      point: 3,
      total: 3,
    });
  });
});

describe("guided destination look-around", () => {
  it("starts the effective viewing clock at confirmed arrival and waits if rotation takes longer", async () => {
    let arrive = (_value: boolean) => {};
    let finishRotation = (_value: boolean) => {};
    const lookAround = vi
      .fn<NonNullable<TourPlaybackOptions["lookAround"]>>()
      .mockImplementationOnce(
        () => new Promise((resolve) => (finishRotation = resolve)),
      )
      .mockResolvedValue(true);
    const navigate = vi
      .fn<TourPlaybackOptions["navigate"]>()
      .mockImplementationOnce(
        () => new Promise((resolve) => (arrive = resolve)),
      )
      .mockResolvedValue(true);
    const { controller } = fixture({ lookAround, navigate });
    const duration =
      destinationLookAround.durationMs + destinationLookAround.settleMs;
    void controller.start();
    await vi.advanceTimersByTimeAsync(duration);
    expect(lookAround).not.toHaveBeenCalled();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "traveling",
      remainingMs: duration,
    });
    arrive(true);
    await settle();
    expect(lookAround).toHaveBeenCalledOnce();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "exploring",
      lookingAround: true,
      remainingMs: duration,
      totalMs: duration * 2,
    });
    lookAround.mock.calls[0][1].onProgress(180);
    await vi.advanceTimersByTimeAsync(duration + 1000);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().remainingMs).toBeGreaterThan(0);
    finishRotation(true);
    await settle();
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("resumes from the last completed segment without another trip and discards stale stops", async () => {
    const pending: Array<(value: boolean) => void> = [];
    const lookAround = vi.fn<NonNullable<TourPlaybackOptions["lookAround"]>>(
      () => new Promise((resolve) => pending.push(resolve)),
    );
    const { controller, navigate } = fixture({ lookAround });
    await controller.start();
    const first = lookAround.mock.calls[0][1];
    first.onProgress(72);
    await vi.advanceTimersByTimeAsync(6000);
    controller.pause();
    const remainingMs = controller.getSnapshot().remainingMs;
    expect(first.isCurrent()).toBe(false);
    // One segment can finish after Pause; Resume must account for it.
    controller.resume();
    expect(lookAround).toHaveBeenCalledTimes(1);
    first.onProgress(78);
    pending[0](false);
    await settle();
    expect(lookAround).toHaveBeenCalledTimes(2);
    expect(lookAround.mock.calls[1][1].degrees).toBe(78);
    expect(controller.getSnapshot().remainingMs).toBe(remainingMs);
    expect(navigate).toHaveBeenCalledTimes(1);
    await controller.next();
    const second = lookAround.mock.calls[1][1];
    expect(second.isCurrent()).toBe(false);
    second.onProgress(360);
    pending[1](true);
    await settle();
    expect(lookAround.mock.calls[2][1].degrees).toBe(0);
    controller.stop();
    pending[2](true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(controller.getSnapshot().phase).toBe("ready");
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("preserves extra viewing time when look-around finishes behind schedule", async () => {
    let finishRotation = (_value: boolean) => {};
    const lookAround = vi
      .fn<NonNullable<TourPlaybackOptions["lookAround"]>>()
      .mockImplementationOnce(
        () => new Promise((resolve) => (finishRotation = resolve)),
      )
      .mockResolvedValue(true);
    const { controller, navigate } = fixture({
      lookAround,
      durationFor: () => 45000,
    });
    const extra =
      45000 - destinationLookAround.durationMs - destinationLookAround.settleMs;
    await controller.start();
    await vi.advanceTimersByTimeAsync(50_000);
    finishRotation(true);
    await settle();
    expect(controller.getSnapshot().remainingMs).toBe(extra);
    await vi.advanceTimersByTimeAsync(extra - 1);
    expect(navigate).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it("keeps longer scheduled viewing time and skips automatic look-around with reduced motion", async () => {
    const lookAround = vi.fn(async () => true);
    const { controller, navigate } = fixture({
      lookAround,
      durationFor: () => 45000,
    });
    await controller.start();
    expect(controller.getSnapshot().totalMs).toBe(90000);
    await vi.advanceTimersByTimeAsync(44000);
    expect(navigate).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(navigate).toHaveBeenCalledTimes(2);
    const manual = fixture({ lookAround, reducedMotion: true }).controller;
    await manual.start();
    expect(manual.getSnapshot()).toMatchObject({
      phase: "paused",
      lookingAround: false,
      totalMs: 30000,
    });
    expect(lookAround).toHaveBeenCalledTimes(2);
  });
});
