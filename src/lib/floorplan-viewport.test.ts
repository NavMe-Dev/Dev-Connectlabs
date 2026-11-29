import { describe, expect, it } from "vitest";
import {
  fitFloorplanViewport,
  revealFloorplanPoint,
  type FloorplanViewBox,
} from "./floorplan-viewport";
import type { ViewportRect } from "./viewer-viewport";

const bounds = { x: 110, y: 450, w: 2820, h: 960 };
function project(
  view: FloorplanViewBox,
  canvas: ViewportRect,
  point: readonly [number, number],
) {
  const scale = Math.min(canvas.width / view.w, canvas.height / view.h);
  return [
    canvas.x + canvas.width / 2 + (point[0] - view.x - view.w / 2) * scale,
    canvas.y + canvas.height / 2 + (point[1] - view.y - view.h / 2) * scale,
  ];
}
describe("floorplan viewport fit", () => {
  it.each([
    [
      { x: 0, y: 100, width: 1440, height: 800 },
      { x: 380, y: 116, width: 1044, height: 768 },
    ],
    [
      { x: 20, y: 170, width: 730, height: 800 },
      { x: 36, y: 186, width: 698, height: 400 },
    ],
    [
      { x: 0, y: 80, width: 390, height: 700 },
      { x: 16, y: 96, width: 358, height: 300 },
    ],
  ])(
    "projects the complete plan inside the measured unobstructed region",
    (canvas, visible) => {
      const view = fitFloorplanViewport(bounds, canvas, visible);
      const topLeft = project(view, canvas, [bounds.x, bounds.y]);
      const bottomRight = project(view, canvas, [
        bounds.x + bounds.w,
        bounds.y + bounds.h,
      ]);
      expect(topLeft[0]).toBeGreaterThanOrEqual(visible.x - 0.001);
      expect(topLeft[1]).toBeGreaterThanOrEqual(visible.y - 0.001);
      expect(bottomRight[0]).toBeLessThanOrEqual(
        visible.x + visible.width + 0.001,
      );
      expect(bottomRight[1]).toBeLessThanOrEqual(
        visible.y + visible.height + 0.001,
      );
      expect(
        (bottomRight[0] - topLeft[0]) / (bottomRight[1] - topLeft[1]),
      ).toBeCloseTo(bounds.w / bounds.h);
      expect((topLeft[0] + bottomRight[0]) / 2).toBeCloseTo(
        visible.x + visible.width / 2,
      );
      expect((topLeft[1] + bottomRight[1]) / 2).toBeCloseTo(
        visible.y + visible.height / 2,
      );
    },
  );

  it("reveals a selected room hidden by a panel without changing zoom or coordinates", () => {
    const canvas = { x: 0, y: 0, width: 1400, height: 700 };
    const visible = { x: 380, y: 16, width: 1004, height: 668 };
    const view = { x: 0, y: 0, w: 1400, h: 700 };
    const point = [150, 350] as const;
    const next = revealFloorplanPoint(view, canvas, visible, point);
    expect(next.w).toBe(view.w);
    expect(next.h).toBe(view.h);
    expect(project(next, canvas, point)).toEqual([882, 350]);
    expect(point).toEqual([150, 350]);
    expect(revealFloorplanPoint(next, canvas, visible, point)).toBe(next);
  });
});
