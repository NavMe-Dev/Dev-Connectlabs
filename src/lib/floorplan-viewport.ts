import type { ViewportRect } from "./viewer-viewport";

export type FloorplanViewBox = { x: number; y: number; w: number; h: number };

// Only the SVG camera changes. Image coordinates, polygons and hit testing stay
// in their original plan coordinate system.
export function fitFloorplanViewport(
  bounds: FloorplanViewBox,
  canvas: ViewportRect,
  visible: ViewportRect,
): FloorplanViewBox {
  const scale = Math.min(visible.width / bounds.w, visible.height / bounds.h);
  if (
    !Number.isFinite(scale) ||
    scale <= 0 ||
    canvas.width <= 0 ||
    canvas.height <= 0
  )
    return bounds;
  const w = canvas.width / scale;
  const h = canvas.height / scale;
  return {
    x:
      bounds.x +
      bounds.w / 2 -
      (visible.x + visible.width / 2 - canvas.x) / scale,
    y:
      bounds.y +
      bounds.h / 2 -
      (visible.y + visible.height / 2 - canvas.y) / scale,
    w,
    h,
  };
}

export function revealFloorplanPoint(
  view: FloorplanViewBox,
  canvas: ViewportRect,
  visible: ViewportRect,
  point: readonly [number, number],
): FloorplanViewBox {
  const scale = Math.min(canvas.width / view.w, canvas.height / view.h);
  if (!Number.isFinite(scale) || scale <= 0) return view;
  const x =
    canvas.x + canvas.width / 2 + (point[0] - view.x - view.w / 2) * scale;
  const y =
    canvas.y + canvas.height / 2 + (point[1] - view.y - view.h / 2) * scale;
  if (
    x >= visible.x &&
    x <= visible.x + visible.width &&
    y >= visible.y &&
    y <= visible.y + visible.height
  )
    return view;
  return {
    ...view,
    x: view.x + (x - visible.x - visible.width / 2) / scale,
    y: view.y + (y - visible.y - visible.height / 2) / scale,
  };
}
