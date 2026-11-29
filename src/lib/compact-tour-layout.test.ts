import { describe, expect, it } from "vitest";
import { placeCompactTour } from "./compact-tour-layout";
import type { ViewportRect } from "./viewer-viewport";

const overlaps = (a: ViewportRect, b: ViewportRect) =>
  a.x < b.x + b.width &&
  a.x + a.width > b.x &&
  a.y < b.y + b.height &&
  a.y + a.height > b.y;

function expectClear(
  placed: ViewportRect,
  viewport: ViewportRect,
  obstacles: ViewportRect[],
) {
  expect(placed.x).toBeGreaterThanOrEqual(viewport.x);
  expect(placed.y).toBeGreaterThanOrEqual(viewport.y);
  expect(placed.x + placed.width).toBeLessThanOrEqual(
    viewport.x + viewport.width,
  );
  expect(placed.y + placed.height).toBeLessThanOrEqual(
    viewport.y + viewport.height,
  );
  expect(obstacles.some((rect) => overlaps(placed, rect))).toBe(false);
}

describe("compact guided tour placement", () => {
  it("stacks a phone player just above the existing model dock", () => {
    const viewport = { x: 0, y: 0, width: 390, height: 844 };
    const obstacles = [
      { x: 6, y: 6, width: 378, height: 76 },
      { x: 228, y: 92, width: 150, height: 48 },
      { x: 12, y: 662, width: 366, height: 50 },
      { x: 198, y: 722, width: 180, height: 110 },
    ];
    const placed = placeCompactTour(
      viewport,
      { width: 366, height: 120 },
      obstacles,
    );
    expect(placed).toEqual({ x: 12, y: 530, width: 366, height: 120 });
    expectClear(placed, viewport, obstacles);
    expect((placed.width * placed.height) / (390 * 844)).toBeLessThan(0.14);
  });

  it("fits a short phone landscape player between the header and docks", () => {
    const viewport = { x: 0, y: 0, width: 844, height: 390 };
    const obstacles = [
      { x: 6, y: 6, width: 832, height: 70 },
      { x: 682, y: 88, width: 150, height: 48 },
      { x: 12, y: 208, width: 820, height: 50 },
      { x: 652, y: 268, width: 180, height: 110 },
    ];
    const placed = placeCompactTour(
      viewport,
      { width: 540, height: 84 },
      obstacles,
    );
    expect(placed).toEqual({ x: 12, y: 112, width: 540, height: 84 });
    expectClear(placed, viewport, obstacles);
    expect((placed.width * placed.height) / (844 * 390)).toBeLessThan(0.15);
  });

  it("keeps the desktop player left aligned above the original bottom dock", () => {
    const viewport = { x: 0, y: 0, width: 1440, height: 900 };
    const obstacles = [
      { x: 6, y: 6, width: 1428, height: 70 },
      { x: 1278, y: 88, width: 150, height: 48 },
      { x: 10, y: 838, width: 680, height: 54 },
      { x: 1230, y: 778, width: 198, height: 110 },
    ];
    const placed = placeCompactTour(
      viewport,
      { width: 420, height: 108 },
      obstacles,
    );
    expect(placed).toEqual({ x: 12, y: 718, width: 420, height: 108 });
    expectClear(placed, viewport, obstacles);
  });

  it("centers a portrait kiosk player clear of the original credit", () => {
    const viewport = { x: 0, y: 0, width: 1080, height: 1920 };
    const obstacles = [
      { x: 6, y: 6, width: 1068, height: 70 },
      { x: 10, y: 1858, width: 680, height: 54 },
      { x: 870, y: 1798, width: 198, height: 110 },
    ];
    const placed = placeCompactTour(
      viewport,
      { width: 460, height: 112 },
      obstacles,
      "center",
    );
    expect(placed.x).toBe(310);
    expect(placed.y).toBe(1734);
    expectClear(placed, viewport, obstacles);
  });

  it("responds to taller accessibility docks and a resized visual viewport", () => {
    const initial = { x: 0, y: 0, width: 390, height: 844 };
    const dock = { x: 12, y: 600, width: 366, height: 112 };
    const placed = placeCompactTour(initial, { width: 366, height: 132 }, [
      dock,
    ]);
    expect(placed.y + placed.height).toBe(588);
    const visual = { x: 18, y: 50, width: 340, height: 580 };
    const resized = placeCompactTour(visual, { width: 366, height: 132 }, [
      dock,
    ]);
    expect(resized.width).toBe(316);
    expect(resized.y + resized.height).toBe(588);
    expectClear(resized, visual, [dock]);
  });

  it("moves to a free column when search occupies the preferred corner", () => {
    const viewport = { x: 0, y: 0, width: 1200, height: 800 };
    const obstacles = [
      { x: 0, y: 0, width: 1200, height: 80 },
      { x: 12, y: 96, width: 420, height: 692 },
      { x: 950, y: 678, width: 238, height: 110 },
    ];
    const placed = placeCompactTour(
      viewport,
      { width: 420, height: 112 },
      obstacles,
    );
    expect(placed).toEqual({ x: 444, y: 676, width: 420, height: 112 });
    expectClear(placed, viewport, obstacles);
  });

  it("uses smaller available space rather than covering enlarged controls", () => {
    const viewport = { x: 0, y: 0, width: 390, height: 400 };
    const obstacles = [
      { x: 0, y: 0, width: 390, height: 130 },
      { x: 0, y: 230, width: 390, height: 170 },
    ];
    const placed = placeCompactTour(
      viewport,
      { width: 366, height: 132 },
      obstacles,
    );
    expect(placed).toEqual({ x: 12, y: 142, width: 366, height: 76 });
    expectClear(placed, viewport, obstacles);
  });

  it("places expanded landscape details in a separate free area", () => {
    const viewport = { x: 0, y: 0, width: 844, height: 390 };
    const obstacles = [
      { x: 6, y: 6, width: 832, height: 70 },
      { x: 682, y: 88, width: 150, height: 48 },
      { x: 12, y: 208, width: 820, height: 50 },
      { x: 652, y: 268, width: 180, height: 110 },
      { x: 12, y: 112, width: 540, height: 84 },
    ];
    const details = placeCompactTour(
      viewport,
      { width: 320, height: 240 },
      obstacles,
    );
    expect(details).toEqual({ x: 12, y: 270, width: 320, height: 108 });
    expectClear(details, viewport, obstacles);
  });

  it("can use a free right column for details beside a short-screen player", () => {
    const viewport = { x: 0, y: 0, width: 1024, height: 600 };
    const obstacles = [
      { x: 6, y: 6, width: 1012, height: 70 },
      { x: 12, y: 478, width: 1000, height: 110 },
      { x: 12, y: 100, width: 540, height: 366 },
    ];
    const details = placeCompactTour(
      viewport,
      { width: 320, height: 240 },
      obstacles,
    );
    expect(details).toEqual({ x: 564, y: 226, width: 320, height: 240 });
    expectClear(details, viewport, obstacles);
  });

  it("always returns finite clamped coordinates for unusable measurements", () => {
    const placed = placeCompactTour(
      { x: Number.NaN, y: Number.POSITIVE_INFINITY, width: -10, height: 0 },
      { width: Number.NaN, height: 132 },
      [{ x: Number.NaN, y: 0, width: 100, height: 100 }],
    );
    expect(placed).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(Object.values(placed).every(Number.isFinite)).toBe(true);
  });
});
