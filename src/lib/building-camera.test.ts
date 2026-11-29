import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { fitBuildingCamera, type BuildingCameraPoint } from "./building-camera";

// Bounds from the supplied building_exterior.glb, including its ground plinth.
const bounds = {
  min: [-35.65, -0.26, -18.1] as BuildingCameraPoint,
  max: [35.65, 41.65, 18.535] as BuildingCameraPoint,
};

describe("building camera fit", () => {
  it.each([390 / 850, 768 / 1000, 1440 / 900, 1920 / 1080])(
    "keeps every exterior corner within the padded viewport at aspect %s",
    (aspect) => {
      const frame = fitBuildingCamera({ ...bounds, aspect, verticalFov: 38 });
      const camera = new PerspectiveCamera(38, aspect, frame.near, frame.far);
      camera.position.fromArray(frame.position);
      camera.up.fromArray(frame.up);
      camera.lookAt(new Vector3().fromArray(frame.target));
      camera.updateMatrixWorld();
      for (const x of [bounds.min[0], bounds.max[0]])
        for (const y of [bounds.min[1], bounds.max[1]])
          for (const z of [bounds.min[2], bounds.max[2]]) {
            const projected = new Vector3(x, y, z).project(camera);
            expect(Math.abs(projected.x)).toBeLessThanOrEqual(1 / 1.15 + 1e-10);
            expect(Math.abs(projected.y)).toBeLessThanOrEqual(1 / 1.15 + 1e-10);
            expect(projected.z).toBeGreaterThan(-1);
            expect(projected.z).toBeLessThan(1);
          }
      expect(frame.minDistance).toBeLessThan(frame.distance);
      expect(frame.maxDistance).toBeGreaterThan(frame.distance);
    },
  );

  it("backs the camera away for portrait displays instead of clipping the model horizontally", () => {
    const portrait = fitBuildingCamera({
      ...bounds,
      aspect: 390 / 850,
      verticalFov: 38,
    });
    const landscape = fitBuildingCamera({
      ...bounds,
      aspect: 1440 / 900,
      verticalFov: 38,
    });
    expect(portrait.distance).toBeGreaterThan(landscape.distance * 1.5);
  });

  it("centers translated geometry and preserves the requested view direction", () => {
    const frame = fitBuildingCamera({
      min: [100, 200, -300],
      max: [120, 240, -290],
      aspect: 1,
      verticalFov: 45,
      direction: [-1, 0.5, -1],
    });
    expect(frame.target).toEqual([110, 220, -295]);
    const direction = new Vector3()
      .fromArray(frame.position)
      .sub(new Vector3().fromArray(frame.target))
      .normalize();
    expect(
      direction.distanceTo(new Vector3(-1, 0.5, -1).normalize()),
    ).toBeLessThan(1e-10);
  });

  it("frames an overhead view without a singular camera basis", () => {
    const frame = fitBuildingCamera({
      ...bounds,
      aspect: 0.5,
      verticalFov: 38,
      direction: [0, 1, 0],
    });
    const camera = new PerspectiveCamera(38, 0.5, frame.near, frame.far);
    camera.position.fromArray(frame.position);
    camera.up.fromArray(frame.up);
    camera.lookAt(new Vector3().fromArray(frame.target));
    camera.updateMatrixWorld();
    for (const x of [bounds.min[0], bounds.max[0]])
      for (const y of [bounds.min[1], bounds.max[1]])
        for (const z of [bounds.min[2], bounds.max[2]]) {
          const projected = new Vector3(x, y, z).project(camera);
          expect(Math.abs(projected.x)).toBeLessThanOrEqual(1 / 1.15 + 1e-10);
          expect(Math.abs(projected.y)).toBeLessThanOrEqual(1 / 1.15 + 1e-10);
        }
  });

  it("returns usable clipping and orbit limits for degenerate bounds", () => {
    const frame = fitBuildingCamera({
      min: [0, 0, 0],
      max: [0, 0, 0],
      aspect: 1,
      verticalFov: 38,
    });
    expect(frame.distance).toBeGreaterThan(0);
    expect(frame.near).toBeGreaterThan(0);
    expect(frame.far).toBeGreaterThan(frame.near);
    expect(frame.position.every(Number.isFinite)).toBe(true);
  });

  it("rejects invalid camera inputs rather than producing NaN transforms", () => {
    for (const invalid of [
      { aspect: 0 },
      { verticalFov: 180 },
      { padding: 0.5 },
      { direction: [0, 0, 0] as BuildingCameraPoint },
      { max: [NaN, 1, 1] as BuildingCameraPoint },
    ])
      expect(() =>
        fitBuildingCamera({
          ...bounds,
          aspect: 1,
          verticalFov: 38,
          ...invalid,
        }),
      ).toThrow();
  });
});
