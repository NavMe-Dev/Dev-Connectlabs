import { expect, it } from "vitest";
import { tourStopDuration } from "./tour-preview";

it("keeps native walkthrough stops brief and allows more time for authored content", () => {
  expect(tourStopDuration("")).toBe(18_000);
  expect(tourStopDuration("A short introduction.")).toBe(18_000);
  expect(tourStopDuration("wall detail ".repeat(100))).toBe(78_000);
  expect(tourStopDuration("detail ".repeat(1000))).toBe(120_000);
  expect(tourStopDuration("A short introduction.", "relaxed")).toBe(36_000);
});
