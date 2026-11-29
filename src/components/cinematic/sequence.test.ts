import { describe, expect, it } from "vitest";
import {
  arrivalScene,
  INTRO_DURATION_MS,
  PEARL_LOCATION,
  pearlApproachCamera,
  floorplanReveal,
  smooth,
  sharedArrivalScene,
  SHARED_INTRO_DURATION_MS,
  destinationPlanView,
} from "./sequence";

describe("cinematic arrival timing", () => {
  it("finishes in 15 seconds, below the requested 30-second maximum", () => {
    expect(INTRO_DURATION_MS).toBeLessThan(30_000);
    expect(
      [0, 3000, 6000, 9000, 10500, 13200, 15000, 45_000].map(arrivalScene),
    ).toEqual([
      "globe",
      "charlotte",
      "city",
      "building",
      "floorplan",
      "matterport",
      "complete",
      "complete",
    ]);
  });
  it("bounds camera easing and uses the verified building footprint", () => {
    expect([-1, 0, 0.5, 1, 2].map(smooth)).toEqual([0, 0, 0.5, 1, 1]);
    expect(PEARL_LOCATION.lat).toBeCloseTo(35.21447, 5);
    expect(PEARL_LOCATION.lng).toBeCloseTo(-80.84229, 5);
  });
});

it("gives shared rooms time for a floorplan highlight and full room preview within 30 seconds", () => {
  expect(SHARED_INTRO_DURATION_MS).toBeLessThan(30_000);
  expect(sharedArrivalScene(14_000)).toBe("floorplan");
  expect(sharedArrivalScene(16_000)).toBe("matterport");
  expect(sharedArrivalScene(27_500)).toBe("complete");
  expect(arrivalScene(15_000)).toBe("complete");
});

it("zooms to the entire room outline with context and stays inside the published plan", () => {
  const bounds = { x: 100, y: 200, w: 2200, h: 1400 };
  const points = [
    [1646, 1186],
    [1835, 1186],
    [1835, 1378],
    [1646, 1378],
  ];
  expect(destinationPlanView(bounds, points, 10_500)).toEqual(bounds);
  const zoomed = destinationPlanView(bounds, points, 14_000);
  expect(zoomed.w).toBeLessThan(bounds.w);
  for (const [x, y] of points) {
    expect(x).toBeGreaterThan(zoomed.x);
    expect(x).toBeLessThan(zoomed.x + zoomed.w);
    expect(y).toBeGreaterThan(zoomed.y);
    expect(y).toBeLessThan(zoomed.y + zoomed.h);
  }
  expect(zoomed.x).toBeGreaterThanOrEqual(bounds.x);
  expect(zoomed.y).toBeGreaterThanOrEqual(bounds.y);
  expect(zoomed.x + zoomed.w).toBeLessThanOrEqual(bounds.x + bounds.w);
  expect(zoomed.y + zoomed.h).toBeLessThanOrEqual(bounds.y + bounds.h);
  expect(destinationPlanView(bounds, [], 14_000)).toEqual(bounds);
});

describe("Pearl approach and orbit", () => {
  it("approaches the approved location, orbits and moves closer before the handoff", () => {
    const city = pearlApproachCamera(6000);
    const building = pearlApproachCamera(9000);
    const floor = pearlApproachCamera(10500);
    expect(city.center).toEqual([PEARL_LOCATION.lng, PEARL_LOCATION.lat]);
    expect(building.zoom).toBeGreaterThan(city.zoom);
    expect(floor.zoom).toBeGreaterThan(building.zoom);
    expect(floor.bearing - building.bearing).toBe(100);
    expect(floor.pitch).toBe(66);
  });
  it("is deterministic when paused and stops moving after the floor handoff", () => {
    expect(pearlApproachCamera(10500)).toEqual(pearlApproachCamera(10500));
    expect(pearlApproachCamera(15000)).toEqual(pearlApproachCamera(12000));
  });
});

it("levels the camera into top view and reveals the floorplan on the same pause-aware clock", () => {
  expect(pearlApproachCamera(11500).pitch).toBe(0);
  expect(pearlApproachCamera(11500).bearing).toBe(0);
  expect(floorplanReveal(10500).opacity).toBe(0);
  expect(floorplanReveal(11200)).toEqual({ opacity: 1, scale: 1, tilt: 0 });
});
