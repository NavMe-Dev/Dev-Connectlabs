import type { MpSdk } from "@matterport/sdk";
import type {
  CameraSequencePoint,
  CameraSequencePlan,
} from "./guided-camera-sequence";

export const GUIDED_TOUR_WIDE_ZOOM = 0.85;

export function hasAuthoredTourFraming(
  point: CameraSequencePoint,
  plan?: CameraSequencePlan,
) {
  return Boolean(
    point.framing ||
    plan?.actions.some(
      (action) => action.type === "framing" && action.pointId === point.id,
    ),
  );
}

/** One bounded framing adjustment after arrival. Multiple SDK zoomTo calls
 * can each animate independently and create a second, stepped arrival zoom. */
export async function applyTourWideFraming(
  camera: Pick<MpSdk["Camera"], "zoomTo" | "zoom">,
  current: () => boolean,
  _reducedMotion = false,
): Promise<void> {
  if (!current() || !camera.zoomTo) return;
  let level = 1;
  let subscription: { cancel: () => void } | undefined;
  try {
    subscription = camera.zoom?.subscribe((value) => {
      level = value.level;
    });
    if (!Number.isFinite(level) || level <= GUIDED_TOUR_WIDE_ZOOM + 0.005)
      return;
    if (!current()) return;
    await camera.zoomTo(GUIDED_TOUR_WIDE_ZOOM);
  } catch {
    // Optional framing must never prevent navigation or narration on a model
    // which refuses zoom commands during a provider transition.
  } finally {
    subscription?.cancel();
  }
}
