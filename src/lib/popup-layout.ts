export type Rect = { left: number; top: number; width: number; height: number };
export type Anchor = { x: number; y: number };

export function overlaps(a: Rect, b: Rect) {
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height &&
    a.top + a.height > b.top
  );
}

function contains(rect: Rect, point: Anchor) {
  return (
    point.x >= rect.left &&
    point.x <= rect.left + rect.width &&
    point.y >= rect.top &&
    point.y <= rect.top + rect.height
  );
}

export function placePopup(
  view: { width: number; height: number },
  size: { width: number; height: number },
  anchor: Anchor,
  obstacles: Rect[] = [],
  mobile = false,
) {
  const margin = 12;
  const topInset = 64;
  const bottomInset = 88;
  const bounds = {
    left: margin,
    top: Math.min(topInset, view.height / 2),
    width: Math.max(0, view.width - margin * 2),
    height: Math.max(
      0,
      view.height - Math.min(topInset, view.height / 2) - bottomInset,
    ),
  };
  if (
    bounds.width <= 0 ||
    bounds.height <= 0 ||
    anchor.x < 0 ||
    anchor.x > view.width ||
    anchor.y < 0 ||
    anchor.y > view.height ||
    obstacles.some((obstacle) => contains(obstacle, anchor))
  )
    return null;

  const width = Math.min(size.width, bounds.width);
  const height = Math.min(size.height, bounds.height);
  const gap = 12;
  const fits = (rect: Rect) =>
    rect.left >= bounds.left &&
    rect.top >= bounds.top &&
    rect.left + rect.width <= bounds.left + bounds.width &&
    rect.top + rect.height <= bounds.top + bounds.height &&
    !obstacles.some((obstacle) => overlaps(rect, obstacle)) &&
    !contains(rect, anchor);
  const clampX = (left: number) =>
    Math.max(bounds.left, Math.min(left, bounds.left + bounds.width - width));
  const clampY = (top: number) =>
    Math.max(bounds.top, Math.min(top, bounds.top + bounds.height - height));
  const centerX = clampX(anchor.x - width / 2);
  const positions = new Set<number>([centerX, bounds.left, clampX(anchor.x)]);
  for (const obstacle of obstacles) {
    positions.add(clampX(obstacle.left - width - gap));
    positions.add(clampX(obstacle.left + obstacle.width + gap));
  }
  const horizontalPositions = [...positions].sort(
    (a, b) => Math.abs(a - centerX) - Math.abs(b - centerX),
  );
  const maximumTop = bounds.top + bounds.height - height;
  const above = anchor.y - height - gap;
  const below = Math.max(anchor.y + gap, bounds.top);
  const verticalPlacements = [
    ...(above >= bounds.top
      ? [{ top: Math.min(above, maximumTop), side: "above" }]
      : []),
    { top: below, side: "below" },
  ];
  for (const { top, side } of verticalPlacements) {
    for (const left of horizontalPositions) {
      const rect = { left, top, width, height };
      if (fits(rect)) return { ...rect, side, sheet: false };
    }
  }

  for (const side of ["left", "right"] as const) {
    const left = side === "left" ? anchor.x - width - gap : anchor.x + gap;
    const top = clampY(anchor.y - height / 2);
    const rect = { left, top, width, height };
    if (fits(rect)) return { ...rect, side, sheet: false };
  }

  if (mobile) {
    const sheet = {
      left: bounds.left,
      top: bounds.top + bounds.height - height,
      width: bounds.width,
      height,
    };
    if (fits(sheet)) return { ...sheet, side: "sheet", sheet: true };
  }
  return null;
}
