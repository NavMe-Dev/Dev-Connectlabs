import { afterEach, describe, expect, it, vi } from "vitest";
import {
  guidedTourTurnDegrees,
  runSingleViewTourRotation,
} from "./guided-tour-rotation";

afterEach(() => vi.useRealTimers());

describe("single-view guided tour rotation", () => {
  it("turns forward once and holds before reaching the opening side again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const rotate = vi.fn(async () => {});
    let progress = 0;
    const options = {
      durationMs: 30_000,
      getProgress: () => progress,
      onProgress: (degrees: number) => {
        progress = degrees;
      },
      isCurrent: () => true,
      canRotate: () => true,
    };
    const sdk = { Camera: { rotate } };
    const running = runSingleViewTourRotation(sdk, options);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await running).toBe(true);
    expect(progress).toBe(guidedTourTurnDegrees);
    expect(progress).toBeLessThan(360);
    expect(rotate.mock.calls).toEqual(
      Array.from({ length: 50 }, () => [6, 0, { speed: 10 }]),
    );
    expect(await runSingleViewTourRotation(sdk, options)).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(rotate).toHaveBeenCalledTimes(50);
  });

  it("counts a completed in-flight turn and resumes without repeating it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    let finish = () => {};
    const rotate = vi
      .fn(async () => {})
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
    let progress = 288;
    let active = true;
    const options = {
      durationMs: 30_000,
      getProgress: () => progress,
      onProgress: (degrees: number) => {
        progress = degrees;
      },
      isCurrent: () => active,
      canRotate: () => true,
    };
    const sdk = { Camera: { rotate } };
    const running = runSingleViewTourRotation(sdk, options);
    active = false;
    finish();
    expect(await running).toBe(false);
    expect(progress).toBe(294);
    active = true;
    const resumed = runSingleViewTourRotation(sdk, options);
    await vi.advanceTimersByTimeAsync(600);
    expect(await resumed).toBe(true);
    expect(progress).toBe(300);
    expect(rotate).toHaveBeenCalledTimes(2);
  });

  it("stops after cancellation without scheduling a reverse or extra segment", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const rotate = vi.fn(async () => {});
    let active = true;
    const running = runSingleViewTourRotation(
      { Camera: { rotate } },
      {
        durationMs: 30_000,
        getProgress: () => 0,
        onProgress: () => {},
        isCurrent: () => active,
        canRotate: () => true,
      },
    );
    await vi.advanceTimersByTimeAsync(32);
    active = false;
    await vi.advanceTimersByTimeAsync(32);
    expect(await running).toBe(false);
    expect(rotate).toHaveBeenCalledOnce();
    expect(rotate).toHaveBeenCalledWith(6, 0, { speed: 10 });
  });
});
