import { describe, expect, it } from "vitest";
import { cameraPlan } from "./guided-tour-camera-preset";

describe("guided tour camera presets", () => {
  it("keeps the existing 110° two-point movement when Point B is reviewed", () => {
    expect(cameraPlan(undefined, true)).toMatchObject({
      preset: "two-point-cinematic",
      pointADegrees: 110,
      pointBDegrees: 110,
    });
  });

  it("keeps the existing one-point overview when Point B is unavailable", () => {
    expect(cameraPlan(undefined, false)).toMatchObject({
      preset: "full-space-overview",
      pointADegrees: 360,
    });
    expect(cameraPlan({ preset: "two-point-cinematic" }, false).preset).toBe(
      "single-point-reveal",
    );
  });

  it("clamps admin angles and duration without changing the selected direction", () => {
    expect(
      cameraPlan(
        {
          preset: "two-point-cinematic",
          pointADegrees: 250,
          pointBDegrees: -10,
          direction: -1,
          rotationDurationMs: 999_999,
        },
        true,
      ),
    ).toMatchObject({
      pointADegrees: 180,
      pointBDegrees: 0,
      direction: -1,
      rotationDurationMs: 120_000,
    });
  });
});
