import { listTourLocationChoices } from "./guided-tour-locations";
import {
  materializeGuidedTourDraft,
  evaluateGuidedTourReadiness,
} from "./guided-tour-readiness";
import { describe, expect, it } from "vitest";
import { emptyData } from "./data";
import {
  DRAFT_TOUR_STOPS,
  buildDraftNarratedTour,
  orderedDraftTourStops,
} from "./draft-tour-content";
import { TOUR_LANGUAGES, knownTourDuration } from "./narrated-tour";
import type { GuidedTourDraft } from "./guided-tour-draft";
import type { Row } from "./types";
import {
  createCameraSequence,
  quickSetupDraft,
} from "./guided-camera-sequence";

const scan: Row = {
  id: "scan",
  building_id: "building",
  model_id: "model123456",
};
const data = {
  ...emptyData,
  floors: [{ id: "floor", building_id: "building", public_published: true }],
  scan_floors: [
    {
      id: "scan-floor",
      scan_id: "scan",
      floor_id: "floor",
      building_id: "building",
    },
  ],
  spaces: [
    {
      id: "cafe",
      building_id: "building",
      floor_id: "floor",
      office_number: "C-3",
      public_published: false,
    },
    {
      id: "lab",
      building_id: "building",
      floor_id: "floor",
      office_number: "L-3",
      public_published: true,
    },
  ],
  room_viewpoints: ["cafe", "lab"].map((id) => ({
    id: `view-${id}`,
    building_id: "building",
    scan_id: "scan",
    model_id: "model123456",
    space_id: id,
    sweep_id: `sweep-${id}`,
    position_x: 1,
    position_y: 2,
    position_z: 3,
    rotation_x: 0,
    rotation_y: 0,
  })),
};

describe("draft narrated tour safety", () => {
  it("uses the approved visitor description as text-only playback content", () => {
    const base: GuidedTourDraft = {
      order: ["wet-laboratories"],
      updatedAt: "",
      removedStopIds: [],
      deletedStops: {},
      stops: {
        "wet-laboratories": {
          scripts: { "en-US": "Old spoken script" },
          descriptions: { "en-US": "The approved short description." },
        },
      },
    };
    const textStop = buildDraftNarratedTour(data, scan, "complete", {
      ...base,
      playbackMode: "browser-speech",
    }).tour.stops.find((stop) => stop.id === "draft:wet-laboratories")!;
    expect(textStop.tracks["en-US"]?.narration).toBe(
      "The approved short description.",
    );
    const recordedStop = buildDraftNarratedTour(data, scan, "complete", {
      ...base,
      playbackMode: "recorded",
    }).tour.stops.find((stop) => stop.id === "draft:wet-laboratories")!;
    expect(recordedStop.tracks["en-US"]?.narration).toBe("Old spoken script");
  });
  it("projects a reviewed multi-point entry without changing old mappings, order or Deleted bin", () => {
    const viewpoint = {
      buildingId: "building",
      scanId: "scan",
      modelId: "model123456",
      floorId: "floor",
      sweepId: "sequence-entry",
      rotationX: 10,
      rotationY: 178,
      positionX: 1,
      positionY: 2,
      positionZ: 3,
    };
    const cameraSequence = createCameraSequence(viewpoint, true);
    cameraSequence.movementType = "cinematic";
    cameraSequence.reviewed = true;
    cameraSequence.points.push({
      ...cameraSequence.points[0],
      id: "second",
      name: "Second area",
      viewpoint: { ...viewpoint, sweepId: "sequence-second" },
      rotation: undefined,
    });
    const draft: GuidedTourDraft = {
      order: ["wet-laboratories"],
      updatedAt: "",
      removedStopIds: ["mural"],
      deletedStops: {},
      stops: {
        "wet-laboratories": {
          roomId: "lab",
          locationReviewed: true,
          cameraSequence,
        },
      },
    };
    const original = JSON.stringify(draft);
    const built = buildDraftNarratedTour(data, scan, "complete", draft);
    const stop = built.tour.stops.find(
      (item) => item.id === "draft:wet-laboratories",
    )!;
    expect(stop).toMatchObject({
      sweepId: "sequence-entry",
      rotationX: 10,
      rotationY: 178,
      locationStatus: "verified",
      roomId: undefined,
    });
    expect(stop.cameraSequence?.points).toHaveLength(2);
    expect(built.tour.stops).toHaveLength(15);
    expect(JSON.stringify(draft)).toBe(original);
    cameraSequence.reviewed = false;
    const pending = buildDraftNarratedTour(
      data,
      scan,
      "complete",
      draft,
    ).tour.stops.find((item) => item.id === stop.id)!;
    expect(pending.locationStatus).toBe("pending");
    expect(pending.cameraSequenceError).toContain(
      "Review this camera sequence",
    );
    expect(pending.sweepId).toBe("");
    const beforeProjection = JSON.stringify(draft);
    const quick = quickSetupDraft(draft);
    const quickStop = buildDraftNarratedTour(
      data,
      scan,
      "complete",
      quick,
    ).tour.stops.find((item) => item.id === stop.id)!;
    expect(quickStop).toMatchObject({ locationStatus: "pending", sweepId: "" });
    expect(quick.stops["wet-laboratories"].cameraSequence).toBe(cameraSequence);
    expect(quick.deletedStops).toBe(draft.deletedStops);
    expect(quick.order).toBe(draft.order);
    expect(quick.removedStopIds).toBe(draft.removedStopIds);
    expect(JSON.stringify(draft)).toBe(beforeProjection);
  });
  it("keeps the exact sixteen-stop itinerary with seven draft scripts per stop", () => {
    expect(DRAFT_TOUR_STOPS.map((stop) => stop.title)).toEqual([
      "Welcome to Connect Labs",
      "Connect Labs Cafe",
      "Innovation Mural",
      "Art & Creativity",
      "Food & Shared Amenities",
      "Private Offices",
      "Wet Laboratories",
      "Dedicated Desks & Shared Workspaces",
      "Phone Booths & Wellness Room",
      "Economic Development Partners",
      "Investors & Advisors",
      "Company Ecosystem",
      "Medical Device Innovation – IRCAD",
      "Shared Equipment & Rent-by-Bench",
      "Huddle & Conference Rooms",
      "Closing – The Connect Labs Experience",
    ]);
    for (const stop of DRAFT_TOUR_STOPS)
      for (const language of TOUR_LANGUAGES)
        expect(stop.scripts[language].length).toBeGreaterThan(35);
    const { tour, missing } = buildDraftNarratedTour(data, scan, "quick");
    expect(tour.mode).toBe("complete");
    expect(tour.stops).toHaveLength(16);
    expect(tour.stops.map((stop) => stop.sequence)).toEqual(
      Array.from({ length: 16 }, (_, index) => index + 1),
    );
    expect(missing).toHaveLength(16);
    expect(tour.stops.every((stop) => stop.locationStatus === "pending")).toBe(
      true,
    );
    expect(knownTourDuration(tour, "en-US")).toBeNull();
  });

  it("does not infer a tour location from a matching room code or a private viewpoint", () => {
    const draft: GuidedTourDraft = {
      order: [],
      updatedAt: "",
      stops: {
        "welcome-cafe": { roomId: "cafe", locationReviewed: true },
        "wet-laboratories": { roomId: "lab" },
      },
    };
    const { tour } = buildDraftNarratedTour(data, scan, "complete", draft);
    for (const id of ["welcome-cafe", "wet-laboratories"])
      expect(
        tour.stops.find((stop) => stop.id === `draft:${id}`),
      ).toMatchObject({
        locationStatus: "pending",
        sweepId: "",
        floorId: "",
      });
    draft.stops["wet-laboratories"].locationReviewed = true;
    expect(
      buildDraftNarratedTour(data, scan, "complete", draft).tour.stops[6],
    ).toMatchObject({
      locationStatus: "verified",
      roomId: "lab",
      sweepId: "sweep-lab",
      floorId: "floor",
    });
  });

  it("requires an explicit panorama review and rejects stale model or floor captures", () => {
    const draft: GuidedTourDraft = {
      order: [],
      updatedAt: "",
      stops: {
        mural: {
          viewpoint: {
            buildingId: "building",
            scanId: "scan",
            modelId: "model123456",
            floorId: "floor",
            sweepId: "new-sweep",
            rotationX: 4,
            rotationY: 40,
            positionX: 1,
            positionY: 2,
            positionZ: 3,
          },
        },
      },
    };
    const result = () =>
      buildDraftNarratedTour(data, scan, "complete", draft).tour.stops[2];
    expect(result().locationStatus).toBe("pending");
    draft.stops.mural.locationReviewed = true;
    expect(result()).toMatchObject({
      locationStatus: "verified",
      sweepId: "new-sweep",
      roomId: undefined,
      floorId: "floor",
      modelId: "model123456",
    });
    draft.stops.mural.viewpoint!.modelId = "other-model";
    expect(result().locationStatus).toBe("pending");
    draft.stops.mural.viewpoint!.modelId = "model123456";
    draft.stops.mural.viewpoint!.floorId = "other-floor";
    expect(result().locationStatus).toBe("pending");
  });

  it("uses only the primary saved room view even when an old opposite view is approved", () => {
    const oppositeViewpoint = {
      buildingId: "building",
      scanId: "scan",
      modelId: "model123456",
      floorId: "floor",
      sweepId: "sweep-opposite",
      rotationX: 2,
      rotationY: 180,
      positionX: 5,
      positionY: 2,
      positionZ: 3,
    };
    const draft: GuidedTourDraft = {
      order: [],
      updatedAt: "",
      stops: {
        "wet-laboratories": {
          roomId: "lab",
          locationReviewed: true,
          oppositeViewpoint,
          oppositeViewpointReviewed: true,
        },
      },
    };
    const original = JSON.stringify(draft);
    const stop = buildDraftNarratedTour(data, scan, "complete", draft).tour
      .stops[6];
    expect(stop).toMatchObject({
      sweepId: "sweep-lab",
      rotationX: 0,
      rotationY: 0,
      locationStatus: "verified",
    });
    expect(stop.oppositeViewpoint).toBeUndefined();
    expect(JSON.stringify(draft)).toBe(original);
  });

  it("preserves the required sequence while keeping old custom edits available separately", () => {
    const draft: GuidedTourDraft = {
      order: ["closing", "welcome-cafe"],
      updatedAt: "",
      deletedStopIds: ["mural"],
      stops: {},
    };
    expect(orderedDraftTourStops(draft).map((stop) => stop.id)).toEqual(
      DRAFT_TOUR_STOPS.map((stop) => stop.id),
    );
    draft.itinerary = "custom";
    expect(orderedDraftTourStops(draft)[0].id).toBe("closing");
    expect(
      orderedDraftTourStops(draft).some((stop) => stop.id === "mural"),
    ).toBe(false);
  });

  it("keeps custom CRUD and marks untranslated or empty scripts pending without English fallback", () => {
    const customId = "custom:research-stop";
    const draft: GuidedTourDraft = {
      itinerary: "custom",
      order: [customId],
      updatedAt: "",
      customStops: {
        [customId]: {
          id: customId,
          title: "New stop",
          scripts: Object.fromEntries(
            TOUR_LANGUAGES.map((code) => [code, ""]),
          ) as Record<(typeof TOUR_LANGUAGES)[number], string>,
        },
      },
      deletedStopIds: DRAFT_TOUR_STOPS.map((stop) => stop.id),
      stops: {
        [customId]: {
          roomId: "lab",
          locationReviewed: true,
          includeInQuick: true,
          titles: { "en-US": "Research stop" },
          scripts: { "en-US": "This is a new narrated research stop." },
        },
      },
    };
    const { tour } = buildDraftNarratedTour(data, scan, "complete", draft);
    expect(tour.stops.map((stop) => stop.id)).toEqual([`draft:${customId}`]);
    expect(tour.stops[0].tracks["en-US"]?.title).toBe("Research stop");
    expect(tour.stops[0].tracks["es-US"]).toBeUndefined();
    draft.stops[customId].scripts = { "en-US": "" };
    const empty = buildDraftNarratedTour(data, scan, "complete", draft);
    expect(empty.tour.stops).toHaveLength(1);
    expect(empty.tour.stops[0].tracks["en-US"]).toBeUndefined();
    expect(empty.missing).toHaveLength(1);
  });

  it("uses the captured framing and fixed pacing while ignoring legacy camera controls", () => {
    const draft: GuidedTourDraft = {
      order: [],
      updatedAt: "",
      stops: {
        "wet-laboratories": {
          roomId: "lab",
          locationReviewed: true,
          viewpoint: {
            buildingId: "building",
            scanId: "scan",
            modelId: "model123456",
            floorId: "floor",
            sweepId: "captured-sweep",
            positionX: 1,
            positionY: 2,
            positionZ: 3,
            rotationX: 4,
            rotationY: 40,
          },
          camera: {
            preset: "two-point-cinematic",
            rotationX: 999,
            rotationY: -70,
            pointADegrees: 110,
            pointBDegrees: 110,
            direction: -1,
            rotationDurationMs: 120000,
            finalHoldMs: 10000,
            transitionDurationMs: 100000,
            pauseMs: -100,
            cue: {
              atMs: 0,
              segmentIndex: 0,
              horizontalDegrees: 15,
              verticalDegrees: 0,
              speedDegreesPerSecond: 5,
              zoom: { level: 1.4, inMs: 1200, holdMs: 1500, outMs: 1200 },
            },
          },
        },
      },
    };
    const original = JSON.stringify(draft);
    const stop = buildDraftNarratedTour(data, scan, "complete", draft).tour
      .stops[6];
    expect(stop).toMatchObject({
      sweepId: "captured-sweep",
      rotationX: 4,
      rotationY: 40,
      locationStatus: "verified",
      camera: {
        preset: "full-space-overview",
        pointADegrees: 300,
        pointBDegrees: 0,
        direction: 1,
        rotationDurationMs: 0,
        finalHoldMs: 0,
        transitionDurationMs: 2200,
        pauseMs: 500,
      },
    });
    expect(stop.oppositeViewpoint).toBeUndefined();
    for (const track of Object.values(stop.tracks))
      expect(track?.cues).toEqual([]);
    expect(JSON.stringify(draft)).toBe(original);
  });
});

it("uses confirmed advanced points for a sourced stop even when single-view review is false", () => {
  const sourceData = {
    ...data,
    buildings: [{ id: "building", public_published: true }],
    scans: [scan],
  };
  const choice = listTourLocationChoices(sourceData, scan).find(
    (item) => item.id === "lab",
  )!;
  const view = {
    buildingId: "building",
    scanId: "scan",
    modelId: "model123456",
    floorId: "floor",
    sweepId: "advanced-a",
    rotationX: 5,
    rotationY: 90,
    positionX: 1,
    positionY: 2,
    positionZ: 3,
  };
  const seq = createCameraSequence(view, true);
  seq.movementType = "showcase";
  seq.reviewed = true;
  seq.points.push({
    ...seq.points[0],
    id: "second",
    viewpoint: { ...view, sweepId: "advanced-b" },
  });
  const draft: GuidedTourDraft = {
    order: [],
    stops: {
      "wet-laboratories": {
        cameraSequence: seq,
        locationReviewed: false,
        locationSource: {
          type: "existing_space",
          id: "lab",
          fingerprint: choice.fingerprint,
        },
      },
    },
    updatedAt: "",
  };
  const before = JSON.stringify(draft);
  const readiness = evaluateGuidedTourReadiness({
    data: sourceData,
    scan,
    draft,
  });
  expect(readiness.byId.get("wet-laboratories")?.locationReady).toBe(true);
  const saved = materializeGuidedTourDraft(
    sourceData,
    scan,
    draft,
  ).resolved_stops.find((stop) => stop.id === "wet-laboratories")!;
  expect(saved).toMatchObject({
    locationReviewed: true,
    locationStatus: "verified",
    floorId: "floor",
    sweepId: "advanced-a",
  });
  expect(saved.cameraSequence?.points).toHaveLength(2);
  expect(JSON.stringify(draft)).toBe(before);
  seq.points[1].reviewed = false;
  expect(
    evaluateGuidedTourReadiness({ data: sourceData, scan, draft }).byId.get(
      "wet-laboratories",
    )?.locationReady,
  ).toBe(false);
});
