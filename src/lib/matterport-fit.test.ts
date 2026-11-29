import { describe, expect, it } from "vitest";
import {
  boundsCorners,
  dollhouseViewportFit,
  floorplanViewportFit,
} from "./matterport-fit";

const bounds = { min: { x: -30, y: -2, z: -10 }, max: { x: 30, y: 4, z: 10 } };

describe("3D overview viewport fitting", () => {
  for (const [width, height, panel] of [
    [1440, 900, 390],
    [900, 1100, 350],
    [390, 844, 0],
  ]) {
    it(`keeps all perspective model corners inside the usable region at ${width}px`, () => {
      const viewport = { x: 20, y: 70, width, height };
      const safe = panel
        ? {
            x: 20 + panel,
            y: 110,
            width: width - panel - 20,
            height: height - 120,
          }
        : { x: 36, y: 120, width: width - 32, height: 300 };
      const rotation = { x: -35, y: 28 };
      const f = 1 / Math.tan(Math.PI / 6);
      const projection = [
        f / (width / height),
        0,
        0,
        0,
        0,
        f,
        0,
        0,
        0,
        0,
        -1,
        -1,
        0,
        0,
        -0.2,
        0,
      ];
      const fit = dollhouseViewportFit(
        bounds,
        rotation,
        projection,
        viewport,
        safe,
      )!;
      expect(fit).not.toBeNull();
      const camera = {
        x: fit.target.x + fit.offset.x,
        y: fit.target.y + fit.offset.y,
        z: fit.target.z + fit.offset.z,
      };
      const p = (rotation.x * Math.PI) / 180,
        y = (rotation.y * Math.PI) / 180;
      const right = { x: Math.cos(y), y: 0, z: -Math.sin(y) };
      const up = {
        x: Math.sin(y) * Math.sin(p),
        y: Math.cos(p),
        z: Math.cos(y) * Math.sin(p),
      };
      const forward = {
        x: -Math.sin(y) * Math.cos(p),
        y: Math.sin(p),
        z: -Math.cos(y) * Math.cos(p),
      };
      for (const corner of boundsCorners(bounds)) {
        const d = {
          x: corner.x - camera.x,
          y: corner.y - camera.y,
          z: corner.z - camera.z,
        };
        const dot = (v: typeof d) => d.x * v.x + d.y * v.y + d.z * v.z;
        const depth = dot(forward);
        expect(depth).toBeGreaterThan(0);
        const x =
          viewport.x + (((dot(right) / depth) * projection[0] + 1) * width) / 2;
        const screenY =
          viewport.y + ((1 - (dot(up) / depth) * projection[5]) * height) / 2;
        expect(x).toBeGreaterThanOrEqual(safe.x);
        expect(x).toBeLessThanOrEqual(safe.x + safe.width);
        expect(screenY).toBeGreaterThanOrEqual(safe.y);
        expect(screenY).toBeLessThanOrEqual(safe.y + safe.height);
      }
    });
  }

  it("uses floorplan screen axes to shift toward a right-hand usable area", () => {
    const viewport = { x: 20, y: 70, width: 1440, height: 900 };
    const safe = { x: 420, y: 110, width: 1020, height: 720 };
    const fit = floorplanViewportFit(bounds, viewport, safe, 5, (p) => ({
      x: 720 + p.x * 10,
      y: 450 + p.z * 10,
    }))!;
    const scale = 5 / fit.zoom;
    for (const corner of boundsCorners(bounds)) {
      const x = viewport.x + 720 + (corner.x - fit.target.x) * 10 * scale;
      const y = viewport.y + 450 + (corner.z - fit.target.z) * 10 * scale;
      expect(x).toBeGreaterThanOrEqual(safe.x);
      expect(x).toBeLessThanOrEqual(safe.x + safe.width);
      expect(y).toBeGreaterThanOrEqual(safe.y);
      expect(y).toBeLessThanOrEqual(safe.y + safe.height);
    }
  });

  it("skips unavailable camera data rather than guessing a camera command", () => {
    const viewport = { x: 0, y: 0, width: 800, height: 600 };
    expect(
      dollhouseViewportFit(bounds, { x: 0, y: 0 }, [], viewport, viewport),
    ).toBeNull();
    expect(
      floorplanViewportFit(bounds, viewport, viewport, 5, () => ({
        x: 1,
        y: 1,
      })),
    ).toBeNull();
  });
});
