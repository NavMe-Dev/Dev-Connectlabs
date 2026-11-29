export type ViewportRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export function intersectViewport(
  a: ViewportRect,
  b: ViewportRect,
): ViewportRect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}

// Find the largest axis-aligned area not covered by any measured overlay.
// Coordinates remain in client space, including inside a fullscreen element.
export function unobstructedViewport(
  viewport: ViewportRect,
  occlusions: readonly ViewportRect[],
  margin = 16,
): ViewportRect {
  const padding = Math.max(
    0,
    Math.min(margin, viewport.width / 4, viewport.height / 4),
  );
  const inner = {
    x: viewport.x + padding,
    y: viewport.y + padding,
    width: Math.max(0, viewport.width - padding * 2),
    height: Math.max(0, viewport.height - padding * 2),
  };
  const blocks = occlusions
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) =>
      intersectViewport(inner, {
        x: r.x - padding,
        y: r.y - padding,
        width: r.width + padding * 2,
        height: r.height + padding * 2,
      }),
    )
    .filter((r) => r.width > 0 && r.height > 0);
  if (!blocks.length) return inner;
  const xs = [
    ...new Set([
      inner.x,
      inner.x + inner.width,
      ...blocks.flatMap((r) => [r.x, r.x + r.width]),
    ]),
  ].sort((a, b) => a - b);
  let best: ViewportRect = { ...inner, width: 0, height: 0 };
  let bestArea = 0;
  const centerDistance = (r: ViewportRect) =>
    Math.hypot(
      r.x + r.width / 2 - viewport.x - viewport.width / 2,
      r.y + r.height / 2 - viewport.y - viewport.height / 2,
    );
  for (let left = 0; left < xs.length - 1; left++) {
    for (let right = left + 1; right < xs.length; right++) {
      const intervals = blocks
        .filter((r) => r.x < xs[right] - 0.5 && r.x + r.width > xs[left] + 0.5)
        .map((r) => [r.y, r.y + r.height])
        .sort((a, b) => a[0] - b[0]);
      let top = inner.y;
      const consider = (bottom: number) => {
        const rect = {
          x: xs[left],
          y: top,
          width: xs[right] - xs[left],
          height: Math.max(0, bottom - top),
        };
        const area = rect.width * rect.height;
        if (
          area > bestArea + 1 ||
          (Math.abs(area - bestArea) <= 1 &&
            centerDistance(rect) < centerDistance(best))
        ) {
          best = rect;
          bestArea = area;
        }
      };
      for (const [start, end] of intervals) {
        consider(start);
        top = Math.max(top, end);
      }
      consider(inner.y + inner.height);
    }
  }
  return bestArea > 0 ? best : { ...inner, width: 0, height: 0 };
}
