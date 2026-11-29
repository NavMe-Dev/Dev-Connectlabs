import { describe, expect, it } from "vitest";
import { unobstructedViewport } from "./viewer-viewport";

describe("unobstructed viewer area", () => {
  it("fits to the right of a left search panel without changing the canvas", () => {
    expect(
      unobstructedViewport(
        { x: 0, y: 0, width: 1440, height: 900 },
        [
          { x: 24, y: 100, width: 360, height: 720 },
          { x: 0, y: 0, width: 1440, height: 80 },
          { x: 0, y: 840, width: 1440, height: 60 },
        ],
        12,
      ),
    ).toEqual({ x: 396, y: 92, width: 1032, height: 736 });
  });
  it("uses the area above a mobile bottom sheet and respects fullscreen offsets", () => {
    expect(
      unobstructedViewport(
        { x: 10, y: 40, width: 390, height: 700 },
        [
          { x: 10, y: 480, width: 390, height: 200 },
          { x: 10, y: 40, width: 390, height: 60 },
        ],
        10,
      ),
    ).toEqual({ x: 20, y: 110, width: 370, height: 360 });
  });
  it("restores full area on close and returns no area when fully obstructed", () => {
    const canvas = { x: 0, y: 0, width: 800, height: 600 };
    expect(unobstructedViewport(canvas, [], 12)).toEqual({
      x: 12,
      y: 12,
      width: 776,
      height: 576,
    });
    expect(unobstructedViewport(canvas, [canvas], 12).width).toBe(0);
  });
});
