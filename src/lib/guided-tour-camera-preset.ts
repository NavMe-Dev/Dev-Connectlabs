export const TOUR_CAMERA_PRESETS = [
  "static-focus",
  "single-point-reveal",
  "two-point-cinematic",
  "full-space-overview",
  "storytelling-focus",
  "reduced-motion",
] as const;

export type TourCameraPreset = (typeof TOUR_CAMERA_PRESETS)[number];

export type TourCameraPlan = {
  preset: TourCameraPreset;
  pointADegrees: number;
  pointBDegrees: number;
  direction: 1 | -1;
  rotationDurationMs: number;
  finalHoldMs: number;
};

export function cameraPlan(
  camera: Partial<TourCameraPlan> | undefined,
  hasOpposite: boolean,
): TourCameraPlan {
  const requested = camera?.preset;
  const preset =
    requested && TOUR_CAMERA_PRESETS.includes(requested)
      ? requested === "two-point-cinematic" && !hasOpposite
        ? "single-point-reveal"
        : requested
      : hasOpposite
        ? "two-point-cinematic"
        : "full-space-overview";
  const angle = (value: number | undefined, fallback: number, max = 180) =>
    Number.isFinite(value)
      ? Math.max(0, Math.min(max, Number(value)))
      : fallback;
  return {
    preset,
    pointADegrees: angle(
      camera?.pointADegrees,
      preset === "full-space-overview" ? 360 : 110,
      preset === "full-space-overview" ? 360 : 180,
    ),
    pointBDegrees: angle(camera?.pointBDegrees, 110),
    direction: camera?.direction === -1 ? -1 : 1,
    rotationDurationMs: Number.isFinite(camera?.rotationDurationMs)
      ? Math.max(0, Math.min(120_000, Number(camera?.rotationDurationMs)))
      : 0,
    finalHoldMs: Number.isFinite(camera?.finalHoldMs)
      ? Math.max(0, Math.min(10_000, Number(camera?.finalHoldMs)))
      : 0,
  };
}
