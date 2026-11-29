import { expect, it } from "vitest";
import { accessibilityDefaults, parseAccessibility } from "./accessibility";
import { accessibleDescription } from "./accessibility-content";
import { accessibilityTypography } from "../../scripts/lib/accessibility-css";

it("ignores corrupt settings and constrains locally stored values", () => {
  expect(parseAccessibility(null)).toEqual(accessibilityDefaults);
  expect(
    parseAccessibility({
      scale: 50,
      speechRate: -1,
      contrast: "false",
      voiceURI: 32,
    }),
  ).toEqual(accessibilityDefaults);
  expect(
    parseAccessibility({ scale: 2, motion: "reduce", occupancyLabels: false }),
  ).toMatchObject({ scale: 2, motion: "reduce", occupancyLabels: false });
});
it("restores legacy contrast and validates the video menu preferences", () => {
  expect(parseAccessibility({ contrast: true })).toMatchObject({
    contrast: true,
    contrastMode: "dark",
  });
  expect(
    parseAccessibility({ contrast: true, contrastMode: "invert" }),
  ).toMatchObject({ contrast: false, contrastMode: "invert" });
  expect(
    parseAccessibility({
      textSpacing: 99,
      cursor: "invalid",
      saturation: {},
      lineHeight: -1,
      tooltips: "yes",
      oversized: 1,
    }),
  ).toEqual(accessibilityDefaults);
  expect(
    parseAccessibility({
      textSpacing: 3,
      cursor: "mask",
      saturation: "grayscale",
      dyslexia: "friendly",
      textAlign: "center",
      lineHeight: 2,
      hideImages: true,
      tooltips: true,
      oversized: true,
    }),
  ).toMatchObject({
    textSpacing: 3,
    cursor: "mask",
    saturation: "grayscale",
    dyslexia: "friendly",
    textAlign: "center",
    lineHeight: 2,
    hideImages: true,
    tooltips: true,
    oversized: true,
  });
});
it("keeps identifiers and original descriptions intact while using only explicit translations", () => {
  const room = {
    id: "room",
    office_number: "L-12",
    name: "Research Co",
    description: "Original text",
    description_translations: { es: "Texto traducido" },
  };
  expect(accessibleDescription(room, "es")).toEqual({
    text: "Texto traducido",
    translated: true,
  });
  expect(accessibleDescription(room, "fr")).toEqual({
    text: "Original text",
    translated: false,
  });
  expect(room.name).toBe("Research Co");
});
it("scales declared pixel typography exactly once without zooming the iframe or layout dimensions", () => {
  const source = ".x{font-size:14px;width:100px} .y{font-size:1rem}";
  const scaled = accessibilityTypography(source);
  expect(scaled).toBe(
    ".x{font-size:calc(14px * var(--a11y-text-scale, 1));width:100px} .y{font-size:1rem}",
  );
  expect(accessibilityTypography(scaled)).toBe(scaled);
});
