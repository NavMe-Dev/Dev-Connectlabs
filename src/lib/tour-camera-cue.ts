import type { MpSdk } from "@matterport/sdk";
import type { TourCameraCue } from "./narrated-tour";

export function validTourCameraCue(cue: TourCameraCue): boolean {
  const zoom = cue.zoom;
  return (
    Number.isFinite(cue.atMs) &&
    cue.atMs >= 0 &&
    Number.isFinite(cue.horizontalDegrees) &&
    Math.abs(cue.horizontalDegrees) <= 45 &&
    Number.isFinite(cue.verticalDegrees) &&
    Math.abs(cue.verticalDegrees) <= 20 &&
    Number.isFinite(cue.speedDegreesPerSecond) &&
    cue.speedDegreesPerSecond >= 1 &&
    cue.speedDegreesPerSecond <= 10 &&
    (!zoom ||
      (Number.isFinite(zoom.level) &&
        zoom.level >= 1.1 &&
        zoom.level <= 1.8 &&
        Number.isFinite(zoom.inMs) &&
        zoom.inMs >= 400 &&
        zoom.inMs <= 5000 &&
        Number.isFinite(zoom.holdMs) &&
        zoom.holdMs >= 0 &&
        zoom.holdMs <= 10000 &&
        Number.isFinite(zoom.outMs) &&
        zoom.outMs >= 400 &&
        zoom.outMs <= 5000))
  );
}

const wait = (ms: number) =>
  new Promise<void>((resolve) => globalThis.setTimeout(resolve, ms));

async function glideZoom(
  camera: MpSdk["Camera"],
  from: number,
  to: number,
  durationMs: number,
  isCurrent: () => boolean,
): Promise<boolean> {
  const steps = Math.max(5, Math.min(18, Math.round(durationMs / 80)));
  for (let index = 1; index <= steps; index++) {
    if (!isCurrent()) return false;
    const progress = index / steps;
    const eased = progress * progress * (3 - 2 * progress);
    await camera.zoomTo(from + (to - from) * eased);
    if (index < steps) await wait(durationMs / steps);
  }
  return isCurrent();
}

/** Run one reviewed panorama cue; never move the camera off its saved sweep. */
export async function runTourCameraCue(
  sdk: Pick<MpSdk, "Camera">,
  cue: TourCameraCue,
  isCurrent: () => boolean,
): Promise<boolean> {
  if (!validTourCameraCue(cue) || !isCurrent()) return false;
  const camera = sdk.Camera;
  if (!camera?.rotate || (cue.zoom && !camera.zoomTo)) return false;
  let zoomTouched = false;
  try {
    if (cue.horizontalDegrees || cue.verticalDegrees) {
      // The Matterport SDK takes horizontal (yaw) before vertical (tilt).
      await camera.rotate(cue.horizontalDegrees, cue.verticalDegrees, {
        speed: cue.speedDegreesPerSecond,
      });
    }
    if (!isCurrent()) return false;
    if (!cue.zoom) return true;
    const { level, inMs, holdMs, outMs } = cue.zoom;
    zoomTouched = true;
    if (!(await glideZoom(camera, 1, level, inMs, isCurrent))) return false;
    const holdUntil = performance.now() + holdMs;
    while (isCurrent() && performance.now() < holdUntil)
      await wait(Math.min(32, holdUntil - performance.now()));
    if (!isCurrent()) return false;
    return await glideZoom(camera, level, 1, outMs, isCurrent);
  } catch {
    return false;
  } finally {
    if (zoomTouched && camera.zoomReset) {
      try {
        await camera.zoomReset();
      } catch {
        // The provider may be disconnecting; the next tour stop resets zoom.
      }
    }
  }
}

/** A restrained focus pass anchored to the stop's verified saved viewpoint. */
export async function runDefaultTourFocus(
  sdk: Pick<MpSdk, "Camera">,
  getStep: () => number,
  onStep: (step: number) => void,
  isCurrent: () => boolean,
): Promise<boolean> {
  const camera = sdk.Camera;
  if (!camera?.rotate) return false;
  const rotate = async (horizontal: number, vertical: number) => {
    if (!isCurrent()) return false;
    try {
      await camera.rotate(horizontal, vertical, { speed: 6 });
      return true;
    } catch {
      return false;
    }
  };
  // Small side-to-side movements return to the saved heading and tilt before
  // the full orbit begins. Progress survives a pause between SDK calls.
  if (getStep() < 1) {
    if (!(await rotate(6, 2))) return false;
    onStep(1);
  }
  if (!isCurrent()) return false;
  if (getStep() < 2) {
    if (typeof camera.zoomTo === "function") {
      const zoomed = await runTourCameraCue(
        sdk,
        {
          atMs: 0,
          horizontalDegrees: 0,
          verticalDegrees: 0,
          speedDegreesPerSecond: 4,
          zoom: { level: 1.18, inMs: 700, holdMs: 350, outMs: 700 },
        },
        isCurrent,
      );
      if (!zoomed) return false;
    }
    onStep(2);
  }
  if (!isCurrent()) return false;
  if (getStep() < 3) {
    if (!(await rotate(-12, -2))) return false;
    onStep(3);
  }
  if (!isCurrent()) return false;
  if (getStep() < 4) {
    if (!(await rotate(6, 0))) return false;
    onStep(4);
  }
  return isCurrent();
}
