import type { MpSdk } from "@matterport/sdk";
import { rotateDestination } from "./destination-look-around";

// Leave the opening side behind instead of returning to it or starting a loop.
export const guidedTourTurnDegrees = 300;

export async function runSingleViewTourRotation(
  sdk: { Camera?: Pick<MpSdk.Camera, "rotate"> },
  {
    durationMs,
    getProgress,
    onProgress,
    isCurrent,
    canRotate,
  }: {
    durationMs: number;
    getProgress: () => number;
    onProgress: (degrees: number) => void;
    isCurrent: () => boolean;
    canRotate: () => boolean;
  },
): Promise<boolean> {
  const startDegrees = getProgress();
  if (!Number.isFinite(startDegrees) || startDegrees < 0) return false;
  if (startDegrees >= guidedTourTurnDegrees) return isCurrent() && canRotate();
  const narrationMs =
    Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 30_000;
  return rotateDestination(sdk, {
    isCurrent,
    canRotate,
    startDegrees,
    endDegrees: guidedTourTurnDegrees,
    speedDegreesPerSecond: Math.max(
      3,
      Math.min(18, guidedTourTurnDegrees / (narrationMs / 1000)),
    ),
    direction: 1,
    onProgress,
  });
}
