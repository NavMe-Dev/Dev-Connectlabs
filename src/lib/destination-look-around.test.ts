import type { MpSdk } from "@matterport/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  destinationLookAround,
  rotateDestination,
  stopNativeTour,
} from "./destination-look-around";

const playState = {
  ACTIVE: "tour.active",
  INACTIVE: "tour.inactive",
  STOP_SCHEDULED: "tour.stopscheduled",
} as typeof MpSdk.Tour.PlayState;

function nativeTour(initial: MpSdk.Tour.PlayState) {
  let observer: (state: MpSdk.Tour.CurrentStateData) => void = () => {};
  const stop = vi.fn(async () => {});
  const cancel = vi.fn();
  const sdk = {
    Tour: {
      PlayState: playState,
      stop,
      state: {
        subscribe: (callback: typeof observer) => {
          observer = callback;
          observer({ current: initial });
          return { cancel };
        },
      } as unknown as MpSdk.Tour["state"],
    },
  };
  return {
    sdk,
    stop,
    cancel,
    emit: (current: MpSdk.Tour.PlayState) => observer({ current }),
  };
}

afterEach(() => vi.useRealTimers());

describe("stopNativeTour", () => {
  it("accepts an observed inactive state and leaves the native tour alone", async () => {
    const { sdk, stop, cancel } = nativeTour(playState.INACTIVE);
    expect(await stopNativeTour(sdk, () => true)).toBe(true);
    expect(stop).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("waits for inactivity even after stop resolves", async () => {
    vi.useFakeTimers();
    const { sdk, stop, cancel, emit } = nativeTour(playState.ACTIVE);
    const result = stopNativeTour(sdk, () => true);
    expect(stop).toHaveBeenCalledOnce();
    emit(playState.STOP_SCHEDULED);
    await vi.advanceTimersByTimeAsync(250);
    expect(cancel).not.toHaveBeenCalled();
    emit(playState.INACTIVE);
    await vi.advanceTimersByTimeAsync(32);
    expect(await result).toBe(true);
    expect(stop).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("cancels an observed stop wait promptly and fails closed without state", async () => {
    vi.useFakeTimers();
    const { sdk, stop, cancel } = nativeTour(playState.STOP_SCHEDULED);
    let active = true;
    const result = stopNativeTour(sdk, () => active);
    active = false;
    await vi.advanceTimersByTimeAsync(32);
    expect(await result).toBe(false);
    expect(await stopNativeTour({}, () => true)).toBe(false);
    expect(stop).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledOnce();
  });
});

describe("rotateDestination", () => {
  it("stops exactly after the first 110-degree leg", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const rotate = vi.fn(async () => {});
    const running = rotateDestination(
      { Camera: { rotate } },
      {
        isCurrent: () => true,
        canRotate: () => true,
        endDegrees: 110,
        speedDegreesPerSecond: 12,
      },
    );
    await vi.advanceTimersByTimeAsync(16_000);
    expect(await running).toBe(true);
    expect(rotate).toHaveBeenCalledTimes(19);
    expect(rotate).toHaveBeenLastCalledWith(2, 0, { speed: 12 });
  });
  it("uses the supplied narration pace for a complete orbit", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const rotate = vi.fn(async () => {});
    const running = rotateDestination(
      { Camera: { rotate } },
      {
        isCurrent: () => true,
        canRotate: () => true,
        speedDegreesPerSecond: 18,
      },
    );
    await vi.advanceTimersByTimeAsync(21_000);
    expect(await running).toBe(true);
    expect(rotate).toHaveBeenCalledTimes(60);
    expect(rotate).toHaveBeenLastCalledWith(6, 0, { speed: 18 });
  });
  it("paces one full turn over 30 seconds even when the SDK resolves immediately", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const rotate = vi.fn(async () => {});
    const onProgress = vi.fn();
    const result = rotateDestination(
      { Camera: { rotate } },
      { isCurrent: () => true, canRotate: () => true, onProgress },
    );
    await vi.advanceTimersByTimeAsync(499);
    expect(rotate).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(destinationLookAround.durationMs - 499);
    expect(await result).toBe(true);
    expect(rotate).toHaveBeenCalledTimes(60);
    expect(rotate.mock.calls).toEqual(
      Array.from({ length: 60 }, () => [6, 0, { speed: 12 }]),
    );
    expect(onProgress).toHaveBeenLastCalledWith(360);
  });

  it("accounts for a completed in-flight segment on pause and resumes from it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    let resolveRotation = () => {};
    const rotate = vi
      .fn(async () => {})
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveRotation = resolve;
          }),
      );
    const onProgress = vi.fn();
    let canRotate = true;
    const options = {
      isCurrent: () => true,
      canRotate: () => canRotate,
      onProgress,
    };
    const sdk = { Camera: { rotate } };
    const running = rotateDestination(sdk, { ...options, startDegrees: 348 });
    canRotate = false;
    resolveRotation();
    expect(await running).toBe(false);
    expect(rotate).toHaveBeenCalledOnce();
    expect(onProgress).toHaveBeenLastCalledWith(354);

    canRotate = true;
    const resumed = rotateDestination(sdk, { ...options, startDegrees: 354 });
    await vi.advanceTimersByTimeAsync(500);
    expect(await resumed).toBe(true);
    expect(rotate).toHaveBeenCalledTimes(2);
    expect(onProgress).toHaveBeenLastCalledWith(360);
  });

  it("stops scheduling yaw when the camera context is invalidated", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const rotate = vi.fn(async () => {});
    let active = true;
    const running = rotateDestination(
      { Camera: { rotate } },
      { isCurrent: () => active, canRotate: () => true },
    );
    await vi.advanceTimersByTimeAsync(32);
    active = false;
    await vi.advanceTimersByTimeAsync(32);
    expect(await running).toBe(false);
    expect(rotate).toHaveBeenCalledOnce();
  });
});
