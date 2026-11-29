import type { MpSdk } from "@matterport/sdk";

const degrees = 360;
const speed = 12;

export const destinationLookAround = {
  degrees,
  speed,
  durationMs: (degrees / speed) * 1000,
  segmentDegrees: 6,
  settleMs: 400,
  travelMs: 2400,
} as const;

const checkIntervalMs = 32;
const stopTimeoutMs = 8000;

const sleep = (milliseconds: number) =>
  new Promise<void>((resolve) => globalThis.setTimeout(resolve, milliseconds));

export async function stopNativeTour(
  sdk: {
    Tour?: Pick<MpSdk.Tour, "state" | "PlayState" | "stop">;
  },
  isCurrent: () => boolean,
): Promise<boolean> {
  const tour = sdk.Tour;
  if (!isCurrent() || !tour?.state?.subscribe || !tour.PlayState) return false;

  const { ACTIVE, INACTIVE, STOP_SCHEDULED } = tour.PlayState;
  if (!INACTIVE) return false;
  let current: MpSdk.Tour.PlayState | undefined;
  let stopRequested = false;
  let stopFailed = false;
  const deadline = performance.now() + stopTimeoutMs;
  let subscription: ReturnType<typeof tour.state.subscribe> | undefined;
  try {
    subscription = tour.state.subscribe((value) => {
      current = value.current;
    });
    while (isCurrent()) {
      // A scheduled stop can leave the camera in motion. Only the
      // documented inactive state confirms that the native tour is over.
      if (current === INACTIVE) return true;
      if (stopFailed || performance.now() >= deadline) return false;

      if (current === ACTIVE && !stopRequested) {
        stopRequested = true;
        void tour.stop().catch(() => {
          stopFailed = true;
        });
      } else if (
        current !== undefined &&
        current !== ACTIVE &&
        current !== STOP_SCHEDULED
      ) {
        return false;
      }

      await sleep(checkIntervalMs);
    }
    return false;
  } catch {
    return false;
  } finally {
    subscription?.cancel();
  }
}

type DestinationRotationOptions = {
  isCurrent: () => boolean;
  canRotate: () => boolean;
  startDegrees?: number;
  endDegrees?: number;
  speedDegreesPerSecond?: number;
  direction?: 1 | -1;
  onProgress?: (completedDegrees: number) => void;
};

export async function rotateDestination(
  sdk: { Camera?: Pick<MpSdk.Camera, "rotate"> },
  {
    isCurrent,
    canRotate,
    startDegrees = 0,
    endDegrees = degrees,
    speedDegreesPerSecond = speed,
    direction = 1,
    onProgress,
  }: DestinationRotationOptions,
): Promise<boolean> {
  const camera = sdk.Camera;
  if (
    !camera?.rotate ||
    !Number.isFinite(startDegrees) ||
    !Number.isFinite(endDegrees) ||
    endDegrees < startDegrees ||
    endDegrees > degrees ||
    !Number.isFinite(speedDegreesPerSecond) ||
    speedDegreesPerSecond <= 0
  )
    return false;

  const { segmentDegrees } = destinationLookAround;
  let completed = Math.min(degrees, Math.max(0, startDegrees));
  const active = () => isCurrent() && canRotate();

  while (completed < endDegrees && active()) {
    const segment = Math.min(segmentDegrees, endDegrees - completed);
    const segmentEndsAt =
      performance.now() + (segment / speedDegreesPerSecond) * 1000;
    try {
      await camera.rotate(segment * direction, 0, {
        speed: speedDegreesPerSecond,
      });
    } catch {
      return false;
    }
    completed += segment;
    onProgress?.(completed);

    // The SDK normally resolves after the animation, but an early completion
    // still leaves a minimum interval before the next segment starts.
    let remaining = segmentEndsAt - performance.now();
    while (remaining > 0 && active()) {
      await sleep(Math.ceil(Math.min(checkIntervalMs, remaining)));
      remaining = segmentEndsAt - performance.now();
    }
  }
  return completed === endDegrees && active();
}
