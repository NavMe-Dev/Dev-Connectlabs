import {
  intersectViewport,
  unobstructedViewport,
  type ViewportRect,
} from "./viewer-viewport";

export type CompactTourSize = { width: number; height: number };

const finite = (value: number, fallback = 0) =>
  Number.isFinite(value) ? value : fallback;
const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));
const overlaps = (a: ViewportRect, b: ViewportRect) =>
  a.x < b.x + b.width - 0.01 &&
  a.x + a.width > b.x + 0.01 &&
  a.y < b.y + b.height - 0.01 &&
  a.y + a.height > b.y + 0.01;

/** Place the compact guide without moving any of the existing viewer controls. */
export function placeCompactTour(
  viewport: ViewportRect,
  panel: CompactTourSize,
  obstacles: readonly ViewportRect[],
  preferred: "left" | "center" = "left",
): ViewportRect {
  const bounds = {
    x: finite(viewport.x),
    y: finite(viewport.y),
    width: Math.max(0, finite(viewport.width)),
    height: Math.max(0, finite(viewport.height)),
  };
  const margin = Math.min(12, bounds.width / 2, bounds.height / 2);
  const inner = {
    x: bounds.x + margin,
    y: bounds.y + margin,
    width: Math.max(0, bounds.width - margin * 2),
    height: Math.max(0, bounds.height - margin * 2),
  };
  const width = clamp(finite(panel.width), 0, inner.width);
  const height = clamp(finite(panel.height), 0, inner.height);
  const left = inner.x;
  const right = inner.x + inner.width - width;
  const top = inner.y;
  const bottom = inner.y + inner.height - height;
  const anchorX = preferred === "center" ? (left + right) / 2 : left;
  const gap = Math.min(12, inner.width / 2, inner.height / 2);
  const blocks = obstacles
    .filter(
      (rect) =>
        Object.values(rect).every(Number.isFinite) &&
        rect.width > 0 &&
        rect.height > 0,
    )
    .map((rect) => intersectViewport(bounds, rect))
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map((rect) =>
      intersectViewport(inner, {
        x: rect.x - gap,
        y: rect.y - gap,
        width: rect.width + gap * 2,
        height: rect.height + gap * 2,
      }),
    )
    .filter((rect) => rect.width > 0 && rect.height > 0);
  const anchorY = clamp(
    Math.min(
      bottom,
      ...blocks
        .filter(
          (rect) =>
            rect.y >= inner.y + inner.height / 2 &&
            rect.x < anchorX + width &&
            rect.x + rect.width > anchorX,
        )
        .map((rect) => rect.y - height),
    ),
    top,
    bottom,
  );

  const xs = [
    ...new Set([
      anchorX,
      left,
      right,
      ...blocks.flatMap((rect) => [
        clamp(rect.x - width, left, right),
        clamp(rect.x + rect.width, left, right),
      ]),
    ]),
  ];
  const ys = [
    ...new Set([
      anchorY,
      bottom,
      top,
      ...blocks.flatMap((rect) => [
        clamp(rect.y - height, top, bottom),
        clamp(rect.y + rect.height, top, bottom),
      ]),
    ]),
  ];
  let best: ViewportRect | undefined;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const x of xs) {
    for (const y of ys) {
      const candidate = { x, y, width, height };
      if (blocks.some((rect) => overlaps(candidate, rect))) continue;
      // Staying aligned with the original left controls takes precedence over
      // moving sideways to the very bottom of a wide screen.
      const score = Math.abs(x - anchorX) * 2.5 + Math.abs(y - anchorY);
      if (score < bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
  }
  if (best) return best;

  // Enlarged text or an open search panel can leave less room than requested.
  // Use the remaining space rather than covering an existing control.
  const free = unobstructedViewport(inner, blocks, 0);
  const fitWidth = Math.min(width, free.width);
  const fitHeight = Math.min(height, free.height);
  return {
    x: clamp(anchorX, free.x, free.x + free.width - fitWidth),
    y: free.y + free.height - fitHeight,
    width: fitWidth,
    height: fitHeight,
  };
}
