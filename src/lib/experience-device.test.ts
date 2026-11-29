import { describe, expect, it } from "vitest";
import {
  experienceDeviceProfile,
  responsiveImageSource,
  receptionImages,
  type ExperienceDeviceInput,
} from "./experience-device";

describe("preview viewport profiles", () => {
  it.each([
    [{ width: 390, height: 844 }, "phone", "portrait"],
    [{ width: 844, height: 390, coarsePointer: true }, "phone", "landscape"],
    [{ width: 768, height: 1024, coarsePointer: true }, "tablet", "portrait"],
    [{ width: 1366, height: 1024, coarsePointer: true }, "tablet", "landscape"],
    [{ width: 1366, height: 768 }, "laptop", "landscape"],
    [{ width: 1440, height: 900 }, "laptop", "landscape"],
    [{ width: 1920, height: 1080 }, "kiosk", "landscape"],
    [{ width: 1080, height: 1920, coarsePointer: true }, "kiosk", "portrait"],
    [{ width: 3840, height: 720 }, "kiosk", "landscape"],
  ] as const)(
    "classifies the available viewport rather than a user agent: %j",
    (input, layout, orientation) => {
      const result = experienceDeviceProfile(input);
      expect(result.layout).toBe(layout);
      expect(result.orientation).toBe(orientation);
      expect(result.aspectRatio).toBeCloseTo(input.width / input.height);
    },
  );

  it("uses safe defaults when resize or embedded viewport data is invalid", () => {
    const result = experienceDeviceProfile({
      width: NaN,
      height: 0,
      dpr: Infinity,
    });
    expect(result).toMatchObject({
      width: 1280,
      height: 800,
      layout: "laptop",
      pixelRatio: 1,
    });
  });
});

describe("adaptive image quality", () => {
  const desktop: ExperienceDeviceInput = { width: 1440, height: 900, dpr: 3 };
  it.each([
    { saveData: true },
    { effectiveType: "slow-2g" },
    { effectiveType: "2g" },
  ])(
    "defers constrained connections without reducing final fidelity %j",
    (input) => {
      expect(experienceDeviceProfile({ ...desktop, ...input })).toMatchObject({
        quality: "high",
        pixelRatio: 3,
        constrainedConnection: true,
      });
    },
  );
  it.each([{ effectiveType: "3g" }, { deviceMemory: 2 }, { deviceMemory: 4 }])(
    "does not infer a permanent quality reduction from device hints %j",
    (input) => {
      expect(experienceDeviceProfile({ ...desktop, ...input })).toMatchObject({
        quality: "high",
        pixelRatio: 3,
      });
    },
  );
  it("uses the actual display density on phones, tablets and large displays", () => {
    expect(
      experienceDeviceProfile({ width: 390, height: 844, dpr: 3 }),
    ).toMatchObject({ quality: "high", pixelRatio: 3 });
    expect(
      experienceDeviceProfile({ width: 768, height: 1024, dpr: 4 }),
    ).toMatchObject({ quality: "high", pixelRatio: 4 });
    expect(experienceDeviceProfile(desktop)).toMatchObject({
      quality: "high",
      pixelRatio: 3,
    });
  });
  it("honors a deliberate quality override without changing device layout", () => {
    expect(
      experienceDeviceProfile({ ...desktop, saveData: true }, "high"),
    ).toMatchObject({
      layout: "laptop",
      quality: "high",
      constrainedConnection: true,
    });
  });
  it("never chooses a reception variant above the selected quality budget", () => {
    const profile = experienceDeviceProfile(desktop, "economy");
    expect(responsiveImageSource(receptionImages, profile)?.width).toBe(960);
    const balanced = experienceDeviceProfile(desktop, "balanced");
    expect(responsiveImageSource(receptionImages, balanced)?.width).toBe(1440);
  });
  it("uses display size and capped density when choosing small logos", () => {
    const variants = [48, 96, 192].map((width) => ({
      src: `/${width}.webp`,
      width,
    }));
    const economy = experienceDeviceProfile(desktop, "economy");
    const high = experienceDeviceProfile(desktop, "high");
    expect(responsiveImageSource(variants, economy, 48)?.width).toBe(48);
    expect(responsiveImageSource(variants, high, 48)?.width).toBe(192);
  });
  it("accounts for portrait cover scaling rather than the narrow viewport width", () => {
    const phone = experienceDeviceProfile({ width: 390, height: 844, dpr: 1 });
    expect(responsiveImageSource(receptionImages, phone)?.width).toBe(480);
    expect(
      responsiveImageSource(receptionImages, phone, phone.width, {
        height: phone.height,
        fit: "cover",
      })?.width,
    ).toBe(1672);
  });
  it("uses the native source limit when a high-density display needs more pixels", () => {
    const phone = experienceDeviceProfile({ width: 390, height: 844, dpr: 3 });
    expect(
      responsiveImageSource(receptionImages, phone, phone.width, {
        height: phone.height,
        fit: "cover",
      }),
    ).toEqual(receptionImages.at(-1));
    const large = experienceDeviceProfile({
      width: 3840,
      height: 2160,
      dpr: 3,
    });
    expect(responsiveImageSource(receptionImages, large)).toEqual(
      receptionImages.at(-1),
    );
  });
  it("sorts candidates without changing them and handles unavailable sets", () => {
    const variants = [
      { src: "/large", width: 1600 },
      { src: "/small", width: 480 },
    ];
    const before = structuredClone(variants);
    const profile = experienceDeviceProfile({
      width: 390,
      height: 844,
      dpr: 1,
    });
    expect(responsiveImageSource(variants, profile)?.src).toBe("/small");
    expect(variants).toEqual(before);
    expect(responsiveImageSource([], profile)).toBeUndefined();
  });
});
