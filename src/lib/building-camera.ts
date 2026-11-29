export type BuildingCameraPoint = readonly [number, number, number];

export type BuildingCameraFrame = {
  target: BuildingCameraPoint;
  position: BuildingCameraPoint;
  up: BuildingCameraPoint;
  distance: number;
  near: number;
  far: number;
  minDistance: number;
  maxDistance: number;
};

function dot(a: BuildingCameraPoint, b: BuildingCameraPoint) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(
  a: BuildingCameraPoint,
  b: BuildingCameraPoint,
): BuildingCameraPoint {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function normalized(point: BuildingCameraPoint): BuildingCameraPoint {
  const length = Math.hypot(...point);
  if (!Number.isFinite(length) || length === 0)
    throw new Error("Camera direction must be a finite, nonzero vector.");
  return [point[0] / length, point[1] / length, point[2] / length];
}

/** Frame a world-space box from the target-to-camera direction, with Y up. */
export function fitBuildingCamera({
  min,
  max,
  aspect,
  verticalFov,
  direction = [1, 0.55, 1],
  padding = 1.15,
}: {
  min: BuildingCameraPoint;
  max: BuildingCameraPoint;
  aspect: number;
  verticalFov: number;
  direction?: BuildingCameraPoint;
  padding?: number;
}): BuildingCameraFrame {
  if (
    !Number.isFinite(aspect) ||
    aspect <= 0 ||
    !Number.isFinite(verticalFov) ||
    verticalFov <= 0 ||
    verticalFov >= 180 ||
    !Number.isFinite(padding) ||
    padding < 1 ||
    min.some(
      (value, index) =>
        !Number.isFinite(value) ||
        !Number.isFinite(max[index]) ||
        value > max[index],
    )
  )
    throw new Error(
      "Camera framing requires finite bounds, a positive aspect, a FOV between 0 and 180 degrees, and padding of at least 1.",
    );

  const forward = normalized(direction);
  // Use an alternate up vector only for a directly overhead/below camera.
  const right = normalized(
    cross(Math.abs(forward[1]) > 0.999999 ? [0, 0, 1] : [0, 1, 0], forward),
  );
  const up = cross(forward, right);
  const target: BuildingCameraPoint = [
    (min[0] + max[0]) / 2,
    (min[1] + max[1]) / 2,
    (min[2] + max[2]) / 2,
  ];
  const half: BuildingCameraPoint = [
    (max[0] - min[0]) / 2,
    (max[1] - min[1]) / 2,
    (max[2] - min[2]) / 2,
  ];
  const radius = Math.hypot(...half) || 1;
  const tanVertical = Math.tan((verticalFov * Math.PI) / 360);
  const tanHorizontal = tanVertical * aspect;
  let distance = radius;
  let closestOffset = -Infinity;
  let farthestOffset = Infinity;
  for (const x of [-half[0], half[0]]) {
    for (const y of [-half[1], half[1]]) {
      for (const z of [-half[2], half[2]]) {
        const corner: BuildingCameraPoint = [x, y, z];
        const depth = dot(corner, forward);
        distance = Math.max(
          distance,
          depth + (padding * Math.abs(dot(corner, right))) / tanHorizontal,
          depth + (padding * Math.abs(dot(corner, up))) / tanVertical,
          depth + radius * 0.05,
        );
        closestOffset = Math.max(closestOffset, depth);
        farthestOffset = Math.min(farthestOffset, depth);
      }
    }
  }
  const near = Math.max(Number.EPSILON, (distance - closestOffset) / 10);
  const far = Math.max(near * 100, distance - farthestOffset + radius * 4);
  return {
    target,
    position: [
      target[0] + forward[0] * distance,
      target[1] + forward[1] * distance,
      target[2] + forward[2] * distance,
    ],
    up,
    distance,
    near,
    far,
    minDistance: radius * 0.18,
    maxDistance: distance * 8,
  };
}
