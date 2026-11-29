import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyTourWideFraming,
  hasAuthoredTourFraming,
} from "./guided-tour-framing";
function camera(initial = 1) {
  let level = initial;
  let listener: (value: { level: number }) => void = () => {};
  const cancel = vi.fn();
  const change = (value: number) => {
    level = value;
    listener({ level });
  };
  return {
    change,
    cancel,
    zoomTo: vi.fn(async (value: number) => {
      change(value);
      return value;
    }),
    zoom: {
      subscribe: (callback: typeof listener) => {
        listener = callback;
        callback({ level });
        return { cancel };
      },
    },
  };
}
afterEach(() => vi.useRealTimers());
describe("playback-only wider tour framing", () => {
  it("uses one framing command and does not repeat at the same zoom level", async () => {
    const c = camera();
    await applyTourWideFraming(c as never, () => true);
    expect(c.zoomTo).toHaveBeenCalledExactlyOnceWith(0.85);
    await applyTourWideFraming(c as never, () => true);
    expect(c.zoomTo).toHaveBeenCalledTimes(1);
    expect(c.cancel).toHaveBeenCalledTimes(2);
  });
  it("uses one command for reduced motion", async () => {
    const c = camera(1.5);
    await applyTourWideFraming(c as never, () => true, true);
    expect(c.zoomTo).toHaveBeenCalledExactlyOnceWith(0.85);
  });
  it("does not narrow an already wider manual view", async () => {
    const c = camera(0.8);
    await applyTourWideFraming(c as never, () => true);
    expect(c.zoomTo).not.toHaveBeenCalled();
  });
  it("does not adjust framing after cancellation", async () => {
    const c = camera();
    await applyTourWideFraming(c as never, () => false);
    expect(c.zoomTo).not.toHaveBeenCalled();
  });
  it("does not fail playback when zoom is unavailable or rejected", async () => {
    await expect(
      applyTourWideFraming(
        {
          zoomTo: async () => {
            throw Error("Unavailable");
          },
        } as never,
        () => true,
      ),
    ).resolves.toBeUndefined();
  });
  it("recognizes per-point and custom-action closeups without mutating the plan", () => {
    const point = { id: "art", framing: { zoom: 1.6 } };
    const plan = {
      actions: [{ type: "framing", pointId: "detail", zoom: 1.8 }],
    };
    const before = JSON.stringify({ point, plan });
    expect(hasAuthoredTourFraming(point as never)).toBe(true);
    expect(
      hasAuthoredTourFraming({ id: "detail" } as never, plan as never),
    ).toBe(true);
    expect(hasAuthoredTourFraming({ id: "room" } as never, plan as never)).toBe(
      false,
    );
    expect(JSON.stringify({ point, plan })).toBe(before);
  });
});
