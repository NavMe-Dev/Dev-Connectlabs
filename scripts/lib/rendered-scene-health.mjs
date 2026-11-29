// A broad blank-frame gate, not an image-fidelity or texture-completeness test.
// Inputs are sampled from a decoded, provider-rendered photograph, without app
// overlays. No screenshot is resized or substituted in the product.
export function classifyRenderedScene({ width, height, rgba } = {}) {
  const unknown = (reason) => ({ status: "unknown", reason });
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    !rgba ||
    rgba.length % 4 !== 0 ||
    rgba.length < 256 * 4
  )
    return unknown("invalid-or-insufficient-decoded-pixels");
  const luma = [],
    red = [],
    green = [],
    blue = [],
    chroma = [];
  let opaque = 0;
  for (let offset = 0; offset < rgba.length; offset += 4) {
    const [r, g, b, a] = Array.from(rgba.slice(offset, offset + 4));
    if (
      ![r, g, b, a].every(
        (value) => Number.isFinite(value) && value >= 0 && value <= 255,
      )
    )
      return unknown("invalid-pixel-components");
    if (a < 240) continue;
    opaque++;
    luma.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
    red.push(r);
    green.push(g);
    blue.push(b);
    chroma.push(Math.max(r, g, b) - Math.min(r, g, b));
  }
  const total = rgba.length / 4;
  if (opaque / total < 0.95)
    return {
      status: "blank",
      reason: "mostly-transparent",
      metrics: { samples: total, opaqueFraction: opaque / total },
    };
  for (const values of [luma, red, green, blue, chroma])
    values.sort((a, b) => a - b);
  const percentile = (values, fraction) =>
    values[Math.floor((values.length - 1) * fraction)];
  const mean = luma.reduce((sum, value) => sum + value, 0) / opaque;
  const deviation = Math.sqrt(
    luma.reduce((sum, value) => sum + (value - mean) ** 2, 0) / opaque,
  );
  const lumaRange = percentile(luma, 0.98) - percentile(luma, 0.02);
  const colorRange = Math.max(
    ...[red, green, blue].map(
      (values) => percentile(values, 0.98) - percentile(values, 0.02),
    ),
  );
  const metrics = {
    samples: total,
    opaqueFraction: opaque / total,
    meanLuma: mean,
    lumaDeviation: deviation,
    lumaP02: percentile(luma, 0.02),
    lumaP98: percentile(luma, 0.98),
    lumaRange,
    colorRange,
    chromaP95: percentile(chroma, 0.95),
    darkFraction: luma.filter((value) => value <= 40).length / opaque,
  };
  // A dark grayscale checker can have visible variation yet still contain no
  // photographic scene. Require broad darkness and very little color to catch
  // that placeholder without rejecting a dark photograph with bright detail.
  if (
    metrics.darkFraction >= 0.98 &&
    metrics.lumaP98 <= 40 &&
    metrics.chromaP95 <= 12
  )
    return {
      status: "blank",
      reason: "near-black-or-dark-placeholder",
      metrics,
    };
  if (lumaRange <= 3 && colorRange <= 4 && deviation <= 2)
    return { status: "blank", reason: "near-uniform-entire-scene", metrics };
  if (lumaRange < 10 && colorRange < 12)
    return {
      status: "unknown",
      reason: "insufficient-photographic-variation",
      metrics,
    };
  return {
    status: "rendered",
    reason: "decoded-scene-has-broad-visible-variation",
    metrics,
    qualification:
      "Rejects broad blank/placeholder frames only; does not certify image quality, texture completeness, or absence of local scan defects.",
  };
}

export function renderedSceneGate(checks) {
  return (
    Array.isArray(checks) &&
    checks.length > 0 &&
    checks.every((check) => check?.status === "rendered")
  );
}
