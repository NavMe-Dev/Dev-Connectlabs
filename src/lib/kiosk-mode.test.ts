import { describe, expect, it, vi } from "vitest";
import {
  createKioskIdleController,
  createKioskViewerActivityObserver,
  isKioskMode,
  KIOSK_IDLE_MS,
  kioskRestartUrl,
} from "./kiosk-mode";

function clock() {
  let time = 0;
  let sequence = 0;
  const timers = new Map<
    ReturnType<typeof setTimeout>,
    { at: number; callback: () => void }
  >();
  return {
    now: () => time,
    schedule(callback: () => void, delay: number) {
      const id = ++sequence as ReturnType<typeof setTimeout>;
      timers.set(id, { at: time + delay, callback });
      return id;
    },
    cancel(id: ReturnType<typeof setTimeout>) {
      timers.delete(id);
    },
    advance(ms: number) {
      const target = time + ms;
      while (true) {
        const next = [...timers.entries()]
          .filter(([, timer]) => timer.at <= target)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        time = next[1].at;
        timers.delete(next[0]);
        next[1].callback();
      }
      time = target;
    },
    delayWithoutTimers(ms: number) {
      time += ms;
    },
    pending: () => timers.size,
  };
}

describe("optional kiosk sessions", () => {
  it("requires an explicit query and restarts without visitor selectors", () => {
    for (const search of ["", "?kiosk=0", "?kiosk=true", "?tourPreview=1"])
      expect(isKioskMode(search)).toBe(false);
    expect(isKioskMode("?tourPreview=1&kiosk=1")).toBe(true);
    expect(
      kioskRestartUrl(
        "?kiosk=1&tourPreview=1&v=review&room=L-12&space=private&equipment=one&search=person&category=Lab",
      ),
    ).toBe("/experience?kiosk=1&tourPreview=1&v=review");
    expect(kioskRestartUrl("?room=L-12")).toBe("/experience");
  });

  it("resets once after three minutes and activity extends the same timer", () => {
    const time = clock();
    const reset = vi.fn();
    const idle = createKioskIdleController({ ...time, onIdle: reset });
    time.advance(120_000);
    idle.activity();
    expect(time.pending()).toBe(1);
    time.advance(KIOSK_IDLE_MS - 1);
    expect(reset).not.toHaveBeenCalled();
    time.advance(1);
    expect(reset).toHaveBeenCalledTimes(1);
    idle.activity();
    time.advance(KIOSK_IDLE_MS * 2);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(time.pending()).toBe(0);
  });

  it("checks an expired hidden session immediately on return without extending it", () => {
    const time = clock();
    const reset = vi.fn();
    const idle = createKioskIdleController({ ...time, onIdle: reset });
    time.advance(60_000);
    idle.pause();
    expect(time.pending()).toBe(0);
    time.advance(KIOSK_IDLE_MS);
    idle.activity();
    expect(reset).not.toHaveBeenCalled();
    idle.resume();
    expect(reset).toHaveBeenCalledTimes(1);
    expect(time.pending()).toBe(0);
  });

  it("retains the original deadline after a short hidden interval", () => {
    const time = clock();
    const reset = vi.fn();
    const idle = createKioskIdleController({ ...time, onIdle: reset });
    time.advance(60_000);
    idle.pause();
    time.advance(60_000);
    idle.resume();
    time.advance(59_999);
    expect(reset).not.toHaveBeenCalled();
    time.advance(1);
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("clears an expired session before a late input can revive it", () => {
    const time = clock();
    const reset = vi.fn();
    const idle = createKioskIdleController({ ...time, onIdle: reset });
    time.delayWithoutTimers(KIOSK_IDLE_MS + 1);
    idle.activity();
    expect(reset).toHaveBeenCalledTimes(1);
    expect(time.pending()).toBe(0);
    idle.dispose();
  });

  it("cancels pending callbacks when leaving kiosk mode", () => {
    const time = clock();
    const reset = vi.fn();
    const idle = createKioskIdleController({ ...time, onIdle: reset });
    idle.dispose();
    idle.activity();
    idle.pause();
    idle.resume();
    time.advance(KIOSK_IDLE_MS * 2);
    expect(reset).not.toHaveBeenCalled();
    expect(time.pending()).toBe(0);
  });
});

describe("kiosk scan activity", () => {
  it("ignores unchanged poses and small jitter, and throttles actual motion", () => {
    let time = 0;
    const activity = vi.fn();
    const observe = createKioskViewerActivityObserver({
      enabled: true,
      now: () => time,
      onActivity: activity,
    });
    const pose = {
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0 },
      mode: "mode.inside",
    };
    observe(pose);
    observe(pose);
    observe({ ...pose, rotation: { x: 0, y: 0.1 } });
    expect(activity).not.toHaveBeenCalled();
    observe({ ...pose, rotation: { x: 0, y: 1 } });
    expect(activity).toHaveBeenCalledTimes(1);
    time = 500;
    observe({ ...pose, rotation: { x: 0, y: 2 } });
    expect(activity).toHaveBeenCalledTimes(1);
    time = 1_000;
    observe({ ...pose, rotation: { x: 0, y: 2 } });
    expect(activity).toHaveBeenCalledTimes(2);
    time = 2_000;
    observe({ ...pose, position: { x: 1, y: 0, z: 0 } });
    expect(activity).toHaveBeenCalledTimes(3);
  });

  it("keeps snapshots independent of mutated SDK objects and handles angular wrap", () => {
    const activity = vi.fn();
    let time = 0;
    const observe = createKioskViewerActivityObserver({
      enabled: true,
      now: () => time,
      onActivity: activity,
    });
    const pose = { rotation: { x: 0, y: 359.9 } };
    observe(pose);
    pose.rotation.y = 0.1;
    observe(pose);
    expect(activity).not.toHaveBeenCalled();
    time = 1_000;
    pose.rotation.y = 3;
    observe(pose);
    expect(activity).toHaveBeenCalledTimes(1);
  });

  it("does nothing for regular visitors", () => {
    const activity = vi.fn();
    const observe = createKioskViewerActivityObserver({
      enabled: false,
      onActivity: activity,
    });
    observe({ rotation: { x: 0, y: 0 } });
    observe({ rotation: { x: 90, y: 90 } });
    expect(activity).not.toHaveBeenCalled();
  });
});
