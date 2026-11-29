import { describe, expect, it } from "vitest";
import { withCapturedDraftTourViewpoint } from "./guided-tour-capture";
import { presentationCameraSequence } from "./guided-tour-locations";
import type {
  CapturedTourViewpoint,
  GuidedTourDraft,
} from "./guided-tour-draft";

const viewpoint: CapturedTourViewpoint = {
  buildingId: "building",
  scanId: "scan",
  modelId: "model",
  floorId: "floor",
  sweepId: "sweep",
  positionX: 1,
  positionY: 2,
  positionZ: 3,
  rotationX: 4,
  rotationY: 5,
};
const draft = (): GuidedTourDraft => ({
  order: [],
  stops: {},
  updatedAt: "",
});

describe("guided tour viewpoint capture", () => {
  it("creates the chosen POI presentation from its first real capture and keeps its source reference", () => {
    const original = draft();
    original.stops["welcome-cafe"] = {
      presentationType: "panoramic_reveal",
      locationSource: {
        type: "custom_poi",
        id: "reception",
        fingerprint: "source",
      },
      cameraSequence: presentationCameraSequence("panoramic_reveal", [], false),
    };
    const next = withCapturedDraftTourViewpoint(
      original,
      "welcome-cafe",
      viewpoint,
      undefined,
      true,
    );
    expect(next.stops["welcome-cafe"].locationSource).toEqual(
      original.stops["welcome-cafe"].locationSource,
    );
    expect(next.stops["welcome-cafe"].cameraSequence).toMatchObject({
      reviewed: true,
      movementType: "panorama",
      points: [
        { viewpoint, reviewed: true, rotation: { enabled: true, angle: 110 } },
      ],
    });
    expect(original.stops["welcome-cafe"].cameraSequence?.points).toHaveLength(
      0,
    );
  });
  it("allows the first capture for an empty showcase", () => {
    const original = draft();
    original.stops["welcome-cafe"] = {
      cameraSequence: {
        version: 1,
        movementType: "showcase",
        maxPoints: 8,
        reviewed: false,
        points: [],
        actions: [],
      },
    };
    expect(() =>
      withCapturedDraftTourViewpoint(
        original,
        "welcome-cafe",
        viewpoint,
        undefined,
        true,
      ),
    ).not.toThrow();
  });
  it("refuses single-view capture over an existing multi-point sequence", () => {
    const original = draft();
    const sequence = presentationCameraSequence(
      "room_360",
      [
        {
          id: "primary",
          name: "Room",
          viewpoint,
          reviewed: true,
          holdMs: 500,
          transition: "smooth",
        },
        {
          id: "subject",
          name: "Detail",
          viewpoint: { ...viewpoint, rotationY: 90 },
          reviewed: true,
          holdMs: 1000,
          transition: "direct",
        },
      ],
      true,
      { direction: -1, rotationSpeed: 4 },
    );
    original.stops["welcome-cafe"] = {
      presentationType: "room_360",
      cameraSequence: sequence,
      locationReviewed: true,
    };
    const before = structuredClone(original);
    for (const quick of [false, true])
      expect(() =>
        withCapturedDraftTourViewpoint(
          original,
          "welcome-cafe",
          { ...viewpoint, sweepId: "replacement" },
          undefined,
          quick,
        ),
      ).toThrow("Custom camera sequence configured");
    expect(original).toEqual(before);
  });

  it("quick capture confirms the chosen pose without creating camera settings", () => {
    const original = draft();
    const captured = withCapturedDraftTourViewpoint(
      original,
      "welcome-cafe",
      viewpoint,
      undefined,
      true,
    );
    expect(captured.stops["welcome-cafe"]).toMatchObject({
      viewpoint,
      locationReviewed: true,
    });
    expect(captured.stops["welcome-cafe"].camera).toBeUndefined();
    expect(original.stops).toEqual({});
  });

  it("keeps legacy settings available in the saved payload while replacing the single view", () => {
    const original = draft();
    original.stops["welcome-cafe"] = {
      scripts: { "en-US": "Authored narration" },
      locationReviewNote: "Reception desk",
      oppositeViewpoint: { ...viewpoint, sweepId: "opposite" },
      oppositeViewpointReviewed: true,
      camera: {
        preset: "two-point-cinematic",
        rotationX: 50,
        rotationY: 75,
        pauseMs: 1000,
        transitionDurationMs: 3000,
      },
    };
    const captured = withCapturedDraftTourViewpoint(
      original,
      "welcome-cafe",
      viewpoint,
      undefined,
      true,
    );
    expect(captured.stops["welcome-cafe"]).toMatchObject({
      scripts: original.stops["welcome-cafe"].scripts,
      locationReviewNote: "Reception desk",
      oppositeViewpoint: original.stops["welcome-cafe"].oppositeViewpoint,
      oppositeViewpointReviewed: false,
      camera: {
        preset: "two-point-cinematic",
        rotationX: 50,
        rotationY: 75,
        pauseMs: 1000,
        transitionDurationMs: 3000,
      },
    });
    expect(captured.stops["welcome-cafe"].viewpoint).toEqual(viewpoint);
    expect(captured.stops["welcome-cafe"].camera).toEqual(
      original.stops["welcome-cafe"].camera,
    );
  });

  it("manual captures continue to require separate placement review", () => {
    const original = draft();
    original.stops["welcome-cafe"] = {
      locationReviewed: true,
      oppositeViewpointReviewed: true,
    };
    const captured = withCapturedDraftTourViewpoint(
      original,
      "welcome-cafe",
      viewpoint,
    );
    expect(captured.stops["welcome-cafe"].locationReviewed).toBe(false);
    expect(captured.stops["welcome-cafe"].oppositeViewpointReviewed).toBe(
      false,
    );
  });

  it("rejects old second-camera capture requests", () => {
    expect(() =>
      withCapturedDraftTourViewpoint(
        draft(),
        "welcome-cafe",
        viewpoint,
        "opposite",
        true,
      ),
    ).toThrow("one saved camera position");
  });

  it("never recreates a stop deleted while capture was open", () => {
    const removed = { ...draft(), removedStopIds: ["welcome-cafe"] };
    expect(() =>
      withCapturedDraftTourViewpoint(
        removed,
        "welcome-cafe",
        viewpoint,
        undefined,
        true,
      ),
    ).toThrow("no longer active");
    expect(() =>
      withCapturedDraftTourViewpoint(
        { ...draft(), tourState: "deleted" },
        "welcome-cafe",
        viewpoint,
        undefined,
        true,
      ),
    ).toThrow("no longer active");
  });
});
