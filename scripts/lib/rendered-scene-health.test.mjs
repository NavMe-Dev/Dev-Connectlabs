import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyRenderedScene,
  renderedSceneGate,
} from "./rendered-scene-health.mjs";

function pixels(sample) {
  const rgba = [];
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) rgba.push(...sample(x, y));
  return { width: 390, height: 844, rgba };
}

test("rejects black, transparent, uniform white and dark checker scenes", () => {
  for (const sample of [
    () => [0, 0, 0, 255],
    () => [0, 0, 0, 0],
    () => [255, 255, 255, 255],
    (x, y) => {
      const value = (x + y) % 2 ? 13 : 27;
      return [value, value, value, 255];
    },
  ])
    assert.equal(classifyRenderedScene(pixels(sample)).status, "blank");
});

test("passes broad photo-like detail, including a dark scene with bright photographic detail", () => {
  const bright = pixels((x, y) => [
    40 + x * 3,
    30 + y * 3,
    80 + ((x + y) % 140),
    255,
  ]);
  const dark = pixels((x, y) =>
    x < 16
      ? [80 + x * 6, 55 + y, 35 + y, 255]
      : [12 + (x % 13), 10 + (y % 11), 8, 255],
  );
  assert.equal(classifyRenderedScene(bright).status, "rendered");
  assert.equal(classifyRenderedScene(dark).status, "rendered");
});

test("a small bright overlay cannot turn a dark checker into a rendered scene", () => {
  const scene = pixels((x, y) =>
    x === 0 && y < 8
      ? [255, 150, 50, 255]
      : [(x + y) % 2 ? 16 : 25, 18, 18, 255],
  );
  assert.equal(classifyRenderedScene(scene).status, "blank");
});

test("returns unknown for weak evidence and malformed pixels rather than passing", () => {
  assert.equal(
    classifyRenderedScene(
      pixels((x) => [120 + (x % 7), 120 + (x % 7), 120 + (x % 7), 255]),
    ).status,
    "unknown",
  );
  for (const input of [
    undefined,
    {},
    { width: 390, height: 844, rgba: [0, 0, 0, 255] },
    { width: 0, height: 844, rgba: new Array(2048).fill(100) },
    pixels(() => [NaN, 0, 0, 255]),
  ])
    assert.equal(classifyRenderedScene(input).status, "unknown");
});

test("render gate requires every settled endpoint to have actual positive evidence", () => {
  assert.equal(
    renderedSceneGate([{ status: "rendered" }, { status: "rendered" }]),
    true,
  );
  for (const checks of [
    [],
    undefined,
    [{ status: "blank" }],
    [{ status: "rendered" }, { status: "unknown" }],
    [{ status: "rendered" }, {}],
  ])
    assert.equal(renderedSceneGate(checks), false);
});
