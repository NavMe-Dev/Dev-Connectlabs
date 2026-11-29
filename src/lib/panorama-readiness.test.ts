import { afterEach, expect, it, vi } from "vitest";
import type { MpSdk } from "@matterport/sdk";
import {
  panoramaReady,
  waitForPanorama,
  type PanoramaObservation,
} from "./panorama-readiness";

const sweep = {
  id: "capture",
  sid: "legacy-capture",
  enabled: true,
  position: { x: 1, y: 2, z: 3 },
} as MpSdk.Sweep.ObservableSweepData;
const pose = {
  mode: "mode.inside",
  sweep: sweep.id,
  position: { ...sweep.position },
  rotation: { x: 10, y: 20 },
} as MpSdk.Camera.Pose;
const observation = { pose, current: sweep, sweeps: [sweep] };
afterEach(() => vi.useRealTimers());

it("accepts only an enabled photographic panorama with matching observed camera position", () => {
  expect(panoramaReady(observation)).toBe(true);
  expect(panoramaReady(observation, sweep.sid)).toBe(true);
  expect(panoramaReady(observation, "another-room")).toBe(false);
  expect(panoramaReady({ ...observation, current: null })).toBe(false);
  expect(panoramaReady({ ...observation, sweeps: [] })).toBe(false);
  expect(
    panoramaReady({ ...observation, sweeps: [{ ...sweep, enabled: false }] }),
  ).toBe(false);
  for (const replacement of [
    { ...pose, mode: "mode.dollhouse" },
    { ...pose, sweep: "old-capture" },
    { ...pose, position: { x: 8, y: 2, z: 3 } },
    { ...pose, rotation: { x: NaN, y: 20 } },
  ] as MpSdk.Camera.Pose[])
    expect(panoramaReady({ ...observation, pose: replacement })).toBe(false);
});

it("keeps the cover until destination observations remain settled", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
  let current: PanoramaObservation = {
    ...observation,
    pose: { ...pose, sweep: "previous" },
  };
  let completed = false;
  const result = waitForPanorama(
    () => current,
    () => true,
    sweep.id,
  ).then((ready) => {
    completed = true;
    return ready;
  });
  await vi.advanceTimersByTimeAsync(160);
  expect(completed).toBe(false);
  current = observation;
  await vi.advanceTimersByTimeAsync(64);
  expect(completed).toBe(false);
  await vi.advanceTimersByTimeAsync(160);
  expect(await result).toBe(true);
});

it("does not reveal a cancelled or unavailable panorama", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
  let active = true;
  const cancelled = waitForPanorama(
    () => observation,
    () => active,
  );
  await vi.advanceTimersByTimeAsync(32);
  active = false;
  await vi.advanceTimersByTimeAsync(32);
  expect(await cancelled).toBe(false);
  const missing = waitForPanorama(
    () => ({ ...observation, current: null }),
    () => true,
    undefined,
    100,
  );
  await vi.advanceTimersByTimeAsync(128);
  expect(await missing).toBe(false);
});

it("supports a longer initial quality allowance without changing the normal arrival default", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
  let completed = false;
  const result = waitForPanorama(
    () => observation,
    () => true,
    sweep.id,
    15_000,
    5000,
  ).then((ready) => {
    completed = true;
    return ready;
  });
  await vi.advanceTimersByTimeAsync(4999);
  expect(completed).toBe(false);
  await vi.advanceTimersByTimeAsync(33);
  expect(await result).toBe(true);
});
