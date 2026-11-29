import { afterEach, describe, expect, it, vi } from "vitest";
import {
  capturePanoramaFrame,
  createPanoramaTransition,
  type PanoramaTransitionSurface,
} from "./panorama-transition";

const photograph = "data:image/jpg;base64,/9j/AAAA";
const otherPhotograph = "data:image/jpeg;base64,/9j/BBBB";
const imageSize = { width: 1920, height: 1080 };
const decode = () => Promise.resolve(imageSize);
const settle = async () => {
  for (let turn = 0; turn < 12; turn++) await Promise.resolve();
};
afterEach(() => vi.useRealTimers());

describe("native panorama snapshot", () => {
  it("captures exact viewport density with supported visibility options and validates decoded size", async () => {
    const takeScreenShot = vi.fn().mockResolvedValue(photograph);
    expect(
      await capturePanoramaFrame(
        { takeScreenShot },
        { width: 960, height: 540, pixelRatio: 2 },
        decode,
      ),
    ).toBe(photograph);
    expect(takeScreenShot).toHaveBeenCalledExactlyOnceWith(imageSize, {
      measurements: false,
      mattertags: false,
      sweeps: false,
      views: false,
    });
    expect(
      await capturePanoramaFrame(
        { takeScreenShot },
        { width: 960, height: 540, pixelRatio: 2 },
        async () => ({ width: 960, height: 540 }),
      ),
    ).toBeUndefined();
  });

  it("uses the opaque fallback for oversized or invalid displays instead of downscaling", async () => {
    const takeScreenShot = vi.fn().mockResolvedValue(photograph);
    for (const viewport of [
      { width: 3840, height: 2160, pixelRatio: 2 },
      { width: 4096, height: 4096 },
      { width: 960, height: 540, pixelRatio: Infinity },
      { width: 0, height: 540 },
    ])
      expect(
        await capturePanoramaFrame({ takeScreenShot }, viewport, decode),
      ).toBeUndefined();
    expect(takeScreenShot).not.toHaveBeenCalled();
  });

  it("rejects remote URLs, undecodable results and unavailable providers", async () => {
    const takeScreenShot = vi
      .fn()
      .mockResolvedValue("https://example.com/view.jpg");
    expect(
      await capturePanoramaFrame({ takeScreenShot }, imageSize, decode),
    ).toBeUndefined();
    takeScreenShot.mockResolvedValue(photograph);
    expect(
      await capturePanoramaFrame({ takeScreenShot }, imageSize, async () => {
        throw new Error("Invalid JPEG");
      }),
    ).toBeUndefined();
    expect(await capturePanoramaFrame(null, imageSize, decode)).toBeUndefined();
  });
});

describe("covered panorama navigation", () => {
  it("covers immediately during capture and releases after observed image readiness without a fixed dwell", async () => {
    vi.useFakeTimers();
    const present = vi.fn();
    let captured = (_: string) => {};
    let ready = (_: boolean) => {};
    const move = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          ready = resolve;
        }),
    );
    const controller = createPanoramaTransition({
      capture: () =>
        new Promise<string>((resolve) => {
          captured = resolve;
        }),
      present,
      decode,
      paint: async () => {},
      arrivalWarmupMs: 0,
      holdBeforeCapture: true,
    });
    const run = controller.run(move, () => true);
    expect(present).toHaveBeenLastCalledWith({ phase: "holding" });
    expect(move).not.toHaveBeenCalled();
    captured(photograph);
    await settle();
    expect(present).toHaveBeenLastCalledWith({
      phase: "holding",
      url: photograph,
    });
    expect(move).toHaveBeenCalledExactlyOnceWith(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(present).toHaveBeenLastCalledWith({
      phase: "holding",
      url: photograph,
    });
    ready(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(present).toHaveBeenLastCalledWith({
      phase: "releasing",
      url: photograph,
    });
    await vi.advanceTimersByTimeAsync(400);
    expect(await run).toBe(true);
    expect(present).toHaveBeenLastCalledWith({ phase: "idle" });
  });
  it("paints the decoded photograph before moving and holds it for five seconds after real arrival", async () => {
    vi.useFakeTimers();
    const surfaces: PanoramaTransitionSurface[] = [];
    let finishPaint = () => {};
    let arrive = (_: string) => {};
    const paint = vi.fn(
      () => new Promise<void>((resolve) => (finishPaint = resolve)),
    );
    const move = vi.fn(
      () => new Promise<string>((resolve) => (arrive = resolve)),
    );
    const controller = createPanoramaTransition({
      capture: async () => photograph,
      decode,
      present: (surface) => surfaces.push(surface),
      paint,
    });
    const run = controller.run(move, () => true);
    await settle();
    expect(surfaces.at(-1)).toEqual({ phase: "holding", url: photograph });
    expect(move).not.toHaveBeenCalled();
    finishPaint();
    await settle();
    expect(move).toHaveBeenCalledExactlyOnceWith(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(surfaces.at(-1)?.phase).toBe("holding");
    arrive("actual-target");
    await settle();
    await vi.advanceTimersByTimeAsync(4999);
    expect(surfaces.at(-1)?.phase).toBe("holding");
    await vi.advanceTimersByTimeAsync(1);
    expect(surfaces.at(-1)).toEqual({ phase: "releasing", url: photograph });
    await vi.advanceTimersByTimeAsync(400);
    expect(await run).toBe("actual-target");
    expect(surfaces.at(-1)).toEqual({ phase: "idle" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("paints an opaque surface and permits native fade when snapshot capture times out", async () => {
    vi.useFakeTimers();
    const present = vi.fn();
    const move = vi.fn().mockResolvedValue(true);
    const controller = createPanoramaTransition({
      capture: () => new Promise(() => {}),
      decode,
      present,
      paint: async () => {},
    });
    const run = controller.run(move, () => true);
    await vi.advanceTimersByTimeAsync(2499);
    expect(move).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(present).toHaveBeenCalledWith({ phase: "holding" });
    expect(move).toHaveBeenCalledExactlyOnceWith(false);
    await vi.advanceTimersByTimeAsync(5400);
    expect(await run).toBe(true);
    expect(present).toHaveBeenLastCalledWith({ phase: "idle" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retains navigation through an opaque fallback when capture or decode fails", async () => {
    vi.useFakeTimers();
    for (const capture of [
      async () => undefined,
      async () => "https://example.com/frame.jpg",
      async () => photograph,
    ]) {
      const present = vi.fn();
      const move = vi.fn().mockResolvedValue("target");
      const controller = createPanoramaTransition({
        capture,
        decode: async () => {
          throw new Error("Could not decode");
        },
        present,
        paint: async () => {},
      });
      const run = controller.run(move, () => true);
      await settle();
      expect(present).toHaveBeenCalledWith({ phase: "holding" });
      expect(move).toHaveBeenCalledExactlyOnceWith(false);
      await vi.advanceTimersByTimeAsync(5400);
      expect(await run).toBe("target");
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores late captures from cancelled generations without covering a newer destination", async () => {
    vi.useFakeTimers();
    let finishOldCapture = (_: string) => {};
    const capture = vi
      .fn()
      .mockImplementationOnce(
        () => new Promise<string>((resolve) => (finishOldCapture = resolve)),
      )
      .mockResolvedValue(otherPhotograph);
    const present = vi.fn();
    const oldMove = vi.fn();
    const newMove = vi.fn().mockResolvedValue("new-target");
    const controller = createPanoramaTransition({
      capture,
      decode,
      present,
      paint: async () => {},
    });
    const oldRun = controller.run(oldMove, () => true);
    const newRun = controller.run(newMove, () => true);
    await settle();
    expect(await oldRun).toBeUndefined();
    finishOldCapture(photograph);
    await settle();
    expect(oldMove).not.toHaveBeenCalled();
    expect(present).not.toHaveBeenCalledWith({
      phase: "holding",
      url: photograph,
    });
    expect(present).toHaveBeenLastCalledWith({
      phase: "holding",
      url: otherPhotograph,
    });
    await vi.advanceTimersByTimeAsync(5400);
    expect(await newRun).toBe("new-target");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears promptly when a native command is in flight and cancellation or SDK disposal occurs", async () => {
    vi.useFakeTimers();
    for (const action of ["cancel", "dispose", "stale"] as const) {
      const present = vi.fn();
      let current = true;
      let finish = (_: boolean) => {};
      const controller = createPanoramaTransition({
        capture: async () => photograph,
        decode,
        present,
        paint: async () => {},
      });
      let settled = false;
      const run = controller
        .run(
          () => new Promise<boolean>((resolve) => (finish = resolve)),
          () => current,
        )
        .then((value) => {
          settled = true;
          return value;
        });
      await settle();
      if (action === "stale") {
        current = false;
        await vi.advanceTimersByTimeAsync(32);
      } else controller[action]();
      expect(present).toHaveBeenLastCalledWith({ phase: "idle" });
      await settle();
      expect(settled).toBe(false);
      finish(true);
      expect(await run).toBeUndefined();
      expect(present).toHaveBeenLastCalledWith({ phase: "idle" });
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits for an earlier native command before capturing or moving only the latest generation", async () => {
    vi.useFakeTimers();
    let finishFirstMove = (_: string) => {};
    const capture = vi.fn().mockResolvedValue(photograph);
    const firstMove = vi.fn(
      () => new Promise<string>((resolve) => (finishFirstMove = resolve)),
    );
    const supersededMove = vi.fn().mockResolvedValue("superseded-target");
    const latestMove = vi.fn().mockResolvedValue("latest-target");
    const controller = createPanoramaTransition({
      capture,
      decode,
      present: vi.fn(),
      paint: async () => {},
    });
    const firstRun = controller.run(firstMove, () => true);
    await settle();
    expect(firstMove).toHaveBeenCalledTimes(1);
    const supersededRun = controller.run(supersededMove, () => true);
    const latestRun = controller.run(latestMove, () => true);
    await settle();
    expect(capture).toHaveBeenCalledTimes(1);
    expect(supersededMove).not.toHaveBeenCalled();
    expect(latestMove).not.toHaveBeenCalled();
    finishFirstMove("first-target");
    await settle();
    expect(await firstRun).toBeUndefined();
    expect(await supersededRun).toBeUndefined();
    expect(capture).toHaveBeenCalledTimes(2);
    expect(supersededMove).not.toHaveBeenCalled();
    expect(latestMove).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5400);
    expect(await latestRun).toBe("latest-target");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not move through an unpainted cover and clears after a failed native command", async () => {
    vi.useFakeTimers();
    const present = vi.fn();
    const move = vi.fn().mockResolvedValue(true);
    const stalled = createPanoramaTransition({
      capture: async () => photograph,
      decode,
      present,
      paint: () => new Promise(() => {}),
    });
    const stalledRun = stalled.run(move, () => true);
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await stalledRun).toBeUndefined();
    expect(move).not.toHaveBeenCalled();
    expect(present).toHaveBeenLastCalledWith({ phase: "idle" });
    const failed = createPanoramaTransition({
      capture: async () => photograph,
      decode,
      present,
      paint: async () => {},
    });
    const failedRun = failed.run(
      async () => {
        throw new Error("Native navigation failed");
      },
      () => true,
    );
    await expect(failedRun).rejects.toThrow("Native navigation failed");
    expect(present).toHaveBeenLastCalledWith({ phase: "idle" });
    expect(vi.getTimerCount()).toBe(0);
  });
});
