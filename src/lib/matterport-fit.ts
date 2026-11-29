import type { ViewportRect } from "./viewer-viewport";

export type WorldPoint = { x: number; y: number; z: number };
export type WorldBounds = { min: WorldPoint; max: WorldPoint };
const add = (a: WorldPoint, b: WorldPoint) => ({
  x: a.x + b.x,
  y: a.y + b.y,
  z: a.z + b.z,
});
const mul = (a: WorldPoint, n: number) => ({
  x: a.x * n,
  y: a.y * n,
  z: a.z * n,
});
const dot = (a: WorldPoint, b: WorldPoint) => a.x * b.x + a.y * b.y + a.z * b.z;
export const boundsCenter = (b: WorldBounds) => mul(add(b.min, b.max), 0.5);
export const boundsCorners = (b: WorldBounds) =>
  [b.min.x, b.max.x].flatMap((x) =>
    [b.min.y, b.max.y].flatMap((y) =>
      [b.min.z, b.max.z].map((z) => ({ x, y, z })),
    ),
  );
export const finiteWorldPoint = (p: WorldPoint | undefined): p is WorldPoint =>
  !!p && [p.x, p.y, p.z].every(Number.isFinite);

export function combineWorldBounds(
  bounds: readonly WorldBounds[],
): WorldBounds | null {
  const valid = bounds.filter(
    (b) => finiteWorldPoint(b.min) && finiteWorldPoint(b.max),
  );
  if (!valid.length) return null;
  const points = valid.flatMap((b) => [b.min, b.max]);
  return {
    min: {
      x: Math.min(...points.map((p) => p.x)),
      y: Math.min(...points.map((p) => p.y)),
      z: Math.min(...points.map((p) => p.z)),
    },
    max: {
      x: Math.max(...points.map((p) => p.x)),
      y: Math.max(...points.map((p) => p.y)),
      z: Math.max(...points.map((p) => p.z)),
    },
  };
}

export function validCameraProjection(
  projection: ArrayLike<number> | undefined,
) {
  return (
    !!projection &&
    projection.length === 16 &&
    Array.from(projection).every(Number.isFinite) &&
    Math.abs(projection[0]) > 1e-7 &&
    Math.abs(projection[5]) > 1e-7
  );
}

// Fit all eight bound corners in a subrectangle of the unchanged perspective
// viewport. Moving both the look-at target and camera by the same offset keeps
// the current pitch/yaw; the model is projected at the safe rectangle's center.
export function dollhouseViewportFit(
  bounds: WorldBounds,
  rotation: { x: number; y: number },
  projection: ArrayLike<number>,
  viewport: ViewportRect,
  safe: ViewportRect,
) {
  if (
    !validCameraProjection(projection) ||
    safe.width < 60 ||
    safe.height < 60 ||
    viewport.width <= 0 ||
    viewport.height <= 0
  )
    return null;
  const pitch = (rotation.x * Math.PI) / 180,
    yaw = (rotation.y * Math.PI) / 180;
  const right = { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
  const up = {
    x: Math.sin(yaw) * Math.sin(pitch),
    y: Math.cos(pitch),
    z: Math.cos(yaw) * Math.sin(pitch),
  };
  const forward = {
    x: -Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * Math.cos(pitch),
  };
  const tanX = 1 / Math.abs(projection[0]),
    tanY = 1 / Math.abs(projection[5]);
  const left = ((safe.x - viewport.x) / viewport.width) * 2 - 1;
  const rightEdge =
    ((safe.x + safe.width - viewport.x) / viewport.width) * 2 - 1;
  const top = 1 - ((safe.y - viewport.y) / viewport.height) * 2;
  const bottom =
    1 - ((safe.y + safe.height - viewport.y) / viewport.height) * 2;
  const cx = (left + rightEdge) / 2,
    cy = (top + bottom) / 2;
  const center = boundsCenter(bounds);
  let distance = 0.5;
  for (const point of boundsCorners(bounds)) {
    const delta = add(point, mul(center, -1));
    const x = dot(delta, right),
      y = dot(delta, up),
      depth = dot(delta, forward);
    distance = Math.max(
      distance,
      -depth + 0.5,
      (x / tanX - rightEdge * depth) / (rightEdge - cx),
      (left * depth - x / tanX) / (cx - left),
      (y / tanY - top * depth) / (top - cy),
      (bottom * depth - y / tanY) / (cy - bottom),
    );
  }
  distance *= 1.04;
  const target = add(
    center,
    add(mul(right, -cx * distance * tanX), mul(up, -cy * distance * tanY)),
  );
  const offset = mul(forward, -distance);
  return finiteWorldPoint(target) && finiteWorldPoint(offset)
    ? { target, offset, distance }
    : null;
}

// Floorplan zoom is an SDK mode option (Camera.zoomTo is Inside-only).
// Project through the SDK itself so floorplan rotation and screen axes are
// respected. The two horizontal derivatives map the safe screen-center offset
// back to the model's X/Z coordinates without changing its selected floor.
export function floorplanViewportFit(
  bounds: WorldBounds,
  viewport: ViewportRect,
  safe: ViewportRect,
  zoom: number,
  project: (point: WorldPoint) => { x: number; y: number },
) {
  if (
    safe.width < 60 ||
    safe.height < 60 ||
    !Number.isFinite(zoom) ||
    zoom <= 0
  )
    return null;
  const corners = boundsCorners(bounds).map(project);
  if (!corners.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)))
    return null;
  const width =
    Math.max(...corners.map((p) => p.x)) - Math.min(...corners.map((p) => p.x));
  const height =
    Math.max(...corners.map((p) => p.y)) - Math.min(...corners.map((p) => p.y));
  if (width < 0.01 || height < 0.01) return null;
  const scale = Math.min(safe.width / width, safe.height / height) / 1.04;
  const center = boundsCenter(bounds),
    origin = project(center);
  const xAxis = project(add(center, { x: 1, y: 0, z: 0 }));
  const zAxis = project(add(center, { x: 0, y: 0, z: 1 }));
  const a = xAxis.x - origin.x,
    b = zAxis.x - origin.x;
  const c = xAxis.y - origin.y,
    d = zAxis.y - origin.y;
  const determinant = a * d - b * c;
  if (Math.abs(determinant) < 1e-7) return null;
  const screenX =
    (viewport.width / 2 - (safe.x - viewport.x + safe.width / 2)) / scale;
  const screenY =
    (viewport.height / 2 - (safe.y - viewport.y + safe.height / 2)) / scale;
  const target = add(center, {
    x: (screenX * d - b * screenY) / determinant,
    y: 0,
    z: (a * screenY - screenX * c) / determinant,
  });
  const nextZoom = zoom / scale;
  return finiteWorldPoint(target) && Number.isFinite(nextZoom) && nextZoom > 0
    ? { target, zoom: nextZoom }
    : null;
}
