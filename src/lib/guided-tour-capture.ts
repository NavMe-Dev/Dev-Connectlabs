import { orderedDraftTourStops } from "./draft-tour-content";
import type {
  CapturedTourViewpoint,
  GuidedTourDraft,
} from "./guided-tour-draft";
import { presentationCameraSequence } from "./guided-tour-locations";
import {
  hasAdvancedCameraSequence,
  invalidateCameraPointCueTimings,
} from "./guided-camera-sequence";

export function withCapturedDraftTourViewpoint(
  draft: GuidedTourDraft,
  id: string,
  viewpoint: CapturedTourViewpoint,
  target?: "opposite",
  quick = false,
): GuidedTourDraft {
  if (target === "opposite")
    throw new Error(
      "Tour stops use one saved camera position. Capture the stop view instead.",
    );
  if (!orderedDraftTourStops(draft).some((stop) => stop.id === id))
    throw new Error(
      "This tour stop is no longer active. Open Guided tours to continue.",
    );
  const stop = draft.stops[id] || {};
  if (hasAdvancedCameraSequence(stop.cameraSequence))
    throw new Error(
      "Custom camera sequence configured. Edit or confirm its existing storytelling points in Camera Sequence; single-view capture cannot replace them.",
    );
  let cameraSequence = stop.cameraSequence;
  if (stop.presentationType) {
    const first = cameraSequence?.points[0];
    const point = {
      ...(first
        ? invalidateCameraPointCueTimings(first)
        : {
            id: "primary",
            name: stop.titles?.["en-US"] || "Main view",
            holdMs: 0,
            transition: "smooth" as const,
          }),
      viewpoint,
      reviewed: quick,
    };
    if (cameraSequence?.points.length) {
      const points = [point, ...cameraSequence.points.slice(1)];
      cameraSequence = {
        ...cameraSequence,
        points,
        reviewed: quick && points.every((item) => item.reviewed),
      };
    } else
      cameraSequence = presentationCameraSequence(
        stop.presentationType,
        [point],
        quick,
      );
  }
  return {
    ...draft,
    stops: {
      ...draft.stops,
      [id]: {
        ...stop,
        roomId: undefined,
        viewpoint,
        locationReviewed: quick,
        ...(cameraSequence ? { cameraSequence } : {}),
        // Keep old draft fields available for exports and bin restoration;
        // playback ignores them and uses this single captured pose.
        oppositeViewpointReviewed: false,
      },
    },
  };
}
