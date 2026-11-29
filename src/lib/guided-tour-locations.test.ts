import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyData, type Data } from "./data";
import type { Row } from "./types";
import type { GuidedTourDraft } from "./guided-tour-draft";
import {
  readGuidedTourDraft,
  writeGuidedTourDraft,
  parseGuidedTourDraftExport,
} from "./guided-tour-draft";
import {
  buildDraftNarratedTour,
  DRAFT_TOUR_STOPS,
  orderedDraftTourStops,
} from "./draft-tour-content";
import {
  cameraSequenceActions,
  compileCameraSequence,
  isCapturedSequenceViewpoint,
} from "./guided-camera-sequence";
import {
  trashDraftStop,
  restoreDraftStop,
  permanentlyDeleteDraftStop,
} from "./guided-tour-bin";
import {
  createLocationStopDraft,
  listTourLocationChoices,
  presentationCameraSequence,
  presentationForCameraSequence,
  isTourLocationReference,
  readTourPoiLibrary,
  recommendTourPresentation,
  resolveTourLocation,
  syncDraftPointOfInterest,
  tourPoiLibraryStorageKey,
  type TourPointOfInterest,
} from "./guided-tour-locations";

const scan: Row = {
  id: "scan",
  building_id: "building",
  model_id: "model123456",
};
const fixture = (): Data => ({
  ...structuredClone(emptyData),
  buildings: [{ id: "building", name: "Connect Labs", public_published: true }],
  scans: [scan],
  floors: [
    {
      id: "floor",
      building_id: "building",
      name: "Level 7",
      public_published: true,
    },
  ],
  scan_floors: [
    { id: "link", building_id: "building", floor_id: "floor", scan_id: "scan" },
  ],
  spaces: [
    {
      id: "lab",
      building_id: "building",
      floor_id: "floor",
      office_number: "L-3",
      name: "PRIVATE COMPANY LABEL",
      type: "Wet laboratory",
      category: "Lab",
      description: "An approved lab description.",
      public_description: true,
      public_occupancy: true,
      status: "Available",
      public_published: true,
    },
    {
      id: "office",
      building_id: "building",
      floor_id: "floor",
      office_number: "O-1",
      name: "Secret tenant",
      type: "Private office",
      category: "Office",
      description: "PRIVATE DESCRIPTION",
      public_description: false,
      public_published: true,
    },
    {
      id: "private",
      building_id: "building",
      floor_id: "floor",
      office_number: "P-1",
      public_published: false,
    },
  ],
  room_viewpoints: [
    {
      id: "lab-view",
      building_id: "building",
      scan_id: "scan",
      model_id: "model123456",
      space_id: "lab",
      sweep_id: "lab-sweep",
      position_x: 1,
      position_y: 2,
      position_z: 3,
      rotation_x: 0,
      rotation_y: 15,
    },
  ],
  equipment: [
    {
      id: "microscope",
      building_id: "building",
      floor_id: "floor",
      scan_id: "scan",
      model_id: "model123456",
      space_id: "lab",
      name: "Microscope",
      description: "Approved microscope description.",
      review_status: "Approved",
      visible: true,
      public_published: true,
      viewpoint_model_id: "model123456",
      viewpoint_sweep_id: "equipment-sweep",
      viewpoint_rotation_x: 5,
      viewpoint_rotation_y: 75,
      position_x: 900,
      position_y: 901,
      position_z: 902,
    },
    {
      id: "centrifuge",
      building_id: "building",
      floor_id: "floor",
      scan_id: "scan",
      model_id: "model123456",
      space_id: "lab",
      name: "Centrifuge",
      description: "Approved centrifuge description.",
      review_status: "Approved",
      visible: true,
      public_published: true,
      viewpoint_model_id: "model123456",
      viewpoint_sweep_id: "lab-sweep",
      viewpoint_rotation_x: 2,
      viewpoint_rotation_y: 30,
    },
    {
      id: "marker-only",
      building_id: "building",
      floor_id: "floor",
      scan_id: "scan",
      model_id: "model123456",
      space_id: "lab",
      name: "Marker only",
      review_status: "Approved",
      visible: true,
      public_published: true,
      position_x: 5,
      position_y: 6,
      position_z: 7,
    },
  ],
});
const base = (): GuidedTourDraft => ({
  order: [],
  stops: {},
  updatedAt: "saved",
});
const custom = (): GuidedTourDraft => ({
  ...base(),
  itinerary: "custom",
  removedStopIds: DRAFT_TOUR_STOPS.map((stop) => stop.id),
});
const choices = (data = fixture()) => listTourLocationChoices(data, scan);
const choice = (id: string, data = fixture()) =>
  choices(data).find((item) => item.id === id)!;
const added = (id = "lab", data = fixture(), reviewed = true) =>
  createLocationStopDraft(custom(), data, scan, {
    choice: choice(id, data),
    presentation: id === "lab" ? "room_360" : "equipment_showcase",
    reviewed,
  });
afterEach(() => vi.unstubAllGlobals());

describe("tour location inventory references", () => {
  it("uses published current-model sources and approved public text without leaking private labels", () => {
    const data = fixture();
    data.spaces.push({
      ...data.spaces[0],
      id: "wrong-floor",
      floor_id: "private-floor",
    });
    data.equipment.push(
      { ...data.equipment[0], id: "pending", review_status: "Pending" },
      { ...data.equipment[0], id: "other-model", model_id: "another-model" },
    );
    const before = structuredClone(data);
    const catalog = choices(data);
    expect(catalog.map((item) => item.id)).toEqual(
      expect.arrayContaining([
        "lab",
        "office",
        "microscope",
        "centrifuge",
        "marker-only",
      ]),
    );
    expect(catalog.map((item) => item.id)).not.toEqual(
      expect.arrayContaining([
        "private",
        "wrong-floor",
        "pending",
        "other-model",
      ]),
    );
    expect(JSON.stringify(catalog)).not.toContain("PRIVATE");
    expect(JSON.stringify(catalog)).not.toContain("Secret tenant");
    expect(choice("lab", data)).toMatchObject({
      title: "L-3",
      roomNumber: "L-3",
      roomType: "Wet laboratory",
      occupancy: "Available",
      equipmentIds: ["microscope", "centrifuge", "marker-only"],
    });
    expect(choice("office", data).description).toBe("");
    expect(data).toEqual(before);
    data.buildings[0].public_published = false;
    expect(choices(data)).toEqual([]);
  });

  it("adds a laboratory using its real saved pose and performs one slow 360-degree turn", () => {
    const data = fixture();
    const before = structuredClone(data);
    const result = added("lab", data);
    const stop = buildDraftNarratedTour(data, scan, "complete", result.draft)
      .tour.stops[0];
    expect(stop).toMatchObject({
      roomId: "lab",
      sweepId: "lab-sweep",
      rotationY: 15,
      locationStatus: "verified",
    });
    const actions = stop.cameraSequence!.actions;
    expect(actions.filter((action) => action.type === "rotate")).toEqual([
      expect.objectContaining({ angle: 360, direction: 1, speed: 6 }),
    ]);
    expect(actions.filter((action) => action.type === "navigate")).toHaveLength(
      1,
    );
    expect(data).toEqual(before);
    expect(result.draft.stops[result.stopId].viewpoint).toBeUndefined();
  });

  it("requires suitability review even when the saved room viewpoint is numerically valid", () => {
    const data = fixture();
    const result = added("lab", data, false);
    expect(
      buildDraftNarratedTour(data, scan, "complete", result.draft).tour.stops[0]
        .locationStatus,
    ).toBe("pending");
    expect(choice("lab").warning).toContain("doorway");
  });

  it("reuses an approved equipment sweep/orientation without inventing XYZ from its marker", () => {
    const data = fixture();
    const candidate = choice("microscope", data);
    expect(candidate.viewpoint).toMatchObject({
      sweepId: "equipment-sweep",
      rotationX: 5,
      rotationY: 75,
      positionSource: "approved-equipment",
      sourceEquipmentId: "microscope",
    });
    expect(candidate.viewpoint?.positionX).toBeUndefined();
    expect(isCapturedSequenceViewpoint(candidate.viewpoint)).toBe(true);
    const result = added("microscope", data);
    expect(
      buildDraftNarratedTour(data, scan, "complete", result.draft).tour
        .stops[0],
    ).toMatchObject({ sweepId: "equipment-sweep", locationStatus: "verified" });
    expect(
      result.draft.stops[result.stopId].cameraSequence?.points[0].viewpoint
        .positionX,
    ).not.toBe(900);
    expect(data.equipment).toHaveLength(3);
    expect(choice("marker-only", data).viewpoint).toBeUndefined();
    expect(choice("marker-only", data).warning).toContain("not a camera view");
  });

  it("blocks forged approved-equipment orientations and unpublished references even with a reviewed sequence", () => {
    const data = fixture();
    const result = added("microscope", data);
    result.draft.stops[
      result.stopId
    ].cameraSequence!.points[0].viewpoint.rotationY = -99;
    expect(
      buildDraftNarratedTour(data, scan, "complete", result.draft).tour
        .stops[0],
    ).toMatchObject({
      locationStatus: "pending",
      cameraSequenceError: expect.stringContaining(
        "equipment viewpoint changed",
      ),
    });
    const valid = added("lab", data);
    data.spaces[0].public_published = false;
    expect(
      buildDraftNarratedTour(data, scan, "complete", valid.draft).tour.stops[0],
    ).toMatchObject({
      locationStatus: "pending",
      sweepId: "",
      locationPendingReason: expect.stringContaining("unpublished"),
    });
  });

  it("flags changed source views while keeping a tour-specific override separate from inventory", () => {
    const data = fixture();
    const result = added("lab", data);
    const edit = result.draft.stops[result.stopId];
    edit.viewpoint = {
      ...choice("lab", data).viewpoint!,
      sweepId: "interior-override",
      rotationY: 100,
    };
    edit.cameraSequence!.points[0].viewpoint = edit.viewpoint;
    expect(
      buildDraftNarratedTour(data, scan, "complete", result.draft).tour.stops[0]
        .sweepId,
    ).toBe("interior-override");
    expect(data.room_viewpoints[0].sweep_id).toBe("lab-sweep");
    data.room_viewpoints[0].rotation_y = 70;
    expect(
      buildDraftNarratedTour(data, scan, "complete", result.draft).tour.stops[0]
        .locationPendingReason,
    ).toContain("changed");
    expect(edit.viewpoint.sweepId).toBe("interior-override");
  });

  it("bulk insertion is explicit and idempotent, retaining 3 active and 13 deleted references", () => {
    let draft = base();
    for (const stop of DRAFT_TOUR_STOPS.slice(3))
      draft = trashDraftStop(draft, stop.id);
    const before = structuredClone(draft);
    let firstId = "";
    for (const id of ["lab", "office", "lab"]) {
      const result = createLocationStopDraft(draft, fixture(), scan, {
        choice: choice(id),
        presentation: "room_360",
        reviewed: false,
      });
      draft = result.draft;
      if (id === "lab") firstId = result.stopId;
    }
    expect(orderedDraftTourStops(draft).map((stop) => stop.id)).toEqual([
      ...DRAFT_TOUR_STOPS.slice(0, 3).map((stop) => stop.id),
      firstId,
      expect.stringMatching(/^custom:/),
    ]);
    expect(draft.deletedStops).toEqual(before.deletedStops);
    expect(draft.removedStopIds).toEqual(before.removedStopIds);
    expect(draft.itinerary).toBeUndefined();
    const deleted = trashDraftStop(draft, firstId);
    expect(
      orderedDraftTourStops(deleted).some((stop) => stop.id === firstId),
    ).toBe(false);
    const restored = restoreDraftStop(deleted, firstId);
    expect(orderedDraftTourStops(restored).map((stop) => stop.id)).toEqual(
      orderedDraftTourStops(draft).map((stop) => stop.id),
    );
    expect(restored.stops[firstId].locationSource).toEqual(
      draft.stops[firstId].locationSource,
    );
    expect(
      permanentlyDeleteDraftStop(deleted, firstId).locationStopIds,
    ).not.toContain(firstId);
  });

  it("equipment collections include every selected item and require per-subject narration cues", () => {
    const data = fixture();
    const items = [choice("microscope", data), choice("centrifuge", data)];
    const result = createLocationStopDraft(custom(), data, scan, {
      choice: items[0],
      equipmentChoices: items,
      presentation: "equipment_showcase",
      reviewed: true,
    });
    const edit = result.draft.stops[result.stopId];
    expect(edit.locationSource?.equipmentIds).toEqual([
      "microscope",
      "centrifuge",
    ]);
    expect(edit.scripts?.["en-US"]).toBe(
      "Microscope\nApproved microscope description.\n\nCentrifuge\nApproved centrifuge description.",
    );
    expect(edit.cameraSequence!.points.map((point) => point.id)).toEqual([
      "equipment:microscope",
      "equipment:centrifuge",
    ]);
    expect(
      cameraSequenceActions(edit.cameraSequence!).some(
        (action) =>
          action.type === "wait-cue" &&
          action.pointId === "equipment:centrifuge",
      ),
    ).toBe(true);
    edit.cameraSequence!.points.pop();
    expect(
      buildDraftNarratedTour(data, scan, "complete", result.draft).tour.stops[0]
        .locationPendingReason,
    ).toContain("every selected equipment");
  });

  it("an absent optional source fails this stop without resetting active or deleted records", () => {
    const data = fixture();
    const result = added("lab", data);
    (result.draft.stops[result.stopId] as any).locationSource = {
      type: "unknown",
    };
    const raw = JSON.stringify(result.draft);
    vi.stubGlobal("localStorage", { getItem: () => raw });
    const restored = readGuidedTourDraft("user", "scan", "model123456");
    expect(restored).toEqual(result.draft);
    expect(
      buildDraftNarratedTour(data, scan, "complete", restored).tour.stops[0]
        .locationPendingReason,
    ).toContain("damaged");
    expect(resolveTourLocation(data, scan, null).error).toContain("damaged");
  });
});

describe("presentation defaults and custom storytelling", () => {
  it("keeps the displayed presentation aligned with advanced camera changes", () => {
    const point = {
      id: "primary",
      name: "Room",
      viewpoint: choice("lab").viewpoint!,
      reviewed: true,
      holdMs: 0,
      transition: "smooth" as const,
    };
    const room = presentationCameraSequence("room_360", [point], true);
    expect(presentationForCameraSequence(room, "room_360")).toBe("room_360");
    room.movementType = "static";
    expect(presentationForCameraSequence(room, "room_360")).toBe(
      "static_focus",
    );
    const equipment = presentationCameraSequence(
      "equipment_showcase",
      [point],
      true,
    );
    expect(presentationForCameraSequence(equipment, "equipment_showcase")).toBe(
      "equipment_showcase",
    );
    equipment.points[0].rotation = {
      enabled: true,
      angle: 90,
      direction: 1,
      durationMs: 9000,
      speed: 10,
    };
    expect(presentationForCameraSequence(equipment, "equipment_showcase")).toBe(
      "cinematic_combination",
    );
    const paintings = presentationCameraSequence(
      "multi_point_storytelling",
      [
        point,
        {
          ...point,
          id: "second",
          viewpoint: { ...point.viewpoint, rotationY: 150 },
        },
      ],
      true,
    );
    expect(
      presentationForCameraSequence(paintings, "multi_point_storytelling"),
    ).toBe("multi_point_storytelling");
  });
  it.each([
    ["Private office", "room_360"],
    ["Wet laboratory", "room_360"],
    ["Large laboratory", "cinematic_combination"],
    ["Reception", "panoramic_reveal"],
    ["Entrance", "sequential_walkthrough"],
    ["Painting", "static_focus"],
    ["Mural", "multi_point_storytelling"],
    ["Artwork collection", "multi_point_storytelling"],
    ["Corridor", "sequential_walkthrough"],
    ["Equipment", "equipment_showcase"],
    ["Cafe", "cinematic_combination"],
    ["Conference room", "room_360"],
  ])("recommends %s without forcing it", (category, expected) =>
    expect(recommendTourPresentation(category)).toBe(expected),
  );
  it("defaults a selected existing space to a continuous 360-degree room view", () => {
    expect(
      recommendTourPresentation({
        ...choice("lab"),
        category: "Cafe",
        roomType: "Shared cafe",
      }),
    ).toBe("room_360");
  });

  it("allows paintings at the same sweep with distinct camera orientations and no automatic rotation", () => {
    const point = {
      id: "painting-1",
      name: "Painting One",
      viewpoint: choice("lab").viewpoint!,
      reviewed: true,
      holdMs: 1000,
      transition: "smooth" as const,
    };
    const sequence = presentationCameraSequence(
      "multi_point_storytelling",
      [
        point,
        {
          ...point,
          id: "painting-2",
          name: "Painting Two",
          viewpoint: { ...point.viewpoint, rotationY: 140 },
        },
      ],
      true,
    );
    const compiled = compileCameraSequence(sequence, {
      buildingId: "building",
      scanId: "scan",
      modelId: "model123456",
      publishedFloorIds: ["floor"],
    });
    expect(compiled.error).toBeUndefined();
    expect(compiled.plan!.points[0].viewpoint.sweepId).toBe(
      compiled.plan!.points[1].viewpoint.sweepId,
    );
    expect(
      compiled.plan!.actions.some((action) => action.type === "rotate"),
    ).toBe(false);
    expect(sequence.subjectCueTimingsRequired).toBe(true);
    expect(sequence.points[1].cueTimings).toEqual({});
  });

  it("editing narration invalidates only changed-language audio and timing approvals", () => {
    const data = fixture();
    const result = added("lab", data);
    const edit = result.draft.stops[result.stopId];
    edit.scripts = { "en-US": "Old", "fr-FR": "Texte" };
    edit.audio = {
      "en-US": { storagePath: "old-en.wav", durationMs: 5000, approved: true },
      "fr-FR": { storagePath: "fr.wav", durationMs: 6000, approved: true },
    };
    edit.cameraSequence!.points[0].cueTimings = {
      "en-US": { female: { atMs: 1000, reviewed: true } },
      "fr-FR": { female: { atMs: 2000, reviewed: true } },
    };
    const next = createLocationStopDraft(result.draft, data, scan, {
      id: result.stopId,
      choice: choice("lab", data),
      presentation: "room_360",
      reviewed: true,
      scripts: { "en-US": "New" },
    });
    expect(next.draft.stops[result.stopId].audio).toEqual({
      "fr-FR": edit.audio["fr-FR"],
    });
    expect(
      next.draft.stops[result.stopId].cameraSequence?.points[0].cueTimings,
    ).toEqual({
      "en-US": { female: { atMs: 1000, reviewed: false } },
      "fr-FR": { female: { atMs: 2000, reviewed: true } },
    });
    expect(edit.audio["en-US"]?.approved).toBe(true);
  });
});

describe("portable POIs and draft-safe local persistence", () => {
  function storage(
    initial: Map<string, string>,
    failure?: (key: string) => boolean,
  ) {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => initial.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (failure?.(key)) throw new Error("Storage full");
        initial.set(key, value);
      },
      removeItem: (key: string) => initial.delete(key),
    });
    vi.stubGlobal("window", { dispatchEvent: vi.fn() });
    vi.stubGlobal(
      "CustomEvent",
      class {
        constructor(public type: string) {}
      },
    );
    return initial;
  }
  function poiStop() {
    return createLocationStopDraft(custom(), fixture(), scan, {
      poi: {
        title: "Reception",
        category: "Reception",
        description: "A custom introduction.",
        floorId: "floor",
      },
      presentation: "panoramic_reveal",
      reviewed: false,
    });
  }
  it("keeps custom POIs outside inventory, captures real views, and reuses them across drafts", () => {
    const data = fixture();
    const before = structuredClone(data);
    const values = storage(new Map());
    const result = poiStop();
    const edit = result.draft.stops[result.stopId];
    edit.viewpoint = {
      ...choice("lab").viewpoint!,
      sweepId: "reception-sweep",
    };
    edit.locationReviewed = true;
    edit.scripts = {
      "en-US": "Custom reception narration.",
      "fr-FR": "Bienvenue à la réception.",
    };
    edit.cameraSequence = presentationCameraSequence(
      "panoramic_reveal",
      [
        {
          id: "primary",
          name: "Reception",
          viewpoint: edit.viewpoint,
          reviewed: true,
          holdMs: 0,
          transition: "smooth",
        },
      ],
      true,
    );
    const saved = writeGuidedTourDraft(
      "user",
      "scan",
      "model123456",
      result.draft,
    );
    const library = readTourPoiLibrary("user", "building", "model123456");
    expect(Object.values(library)[0].viewpoints[0].viewpoint.sweepId).toBe(
      "reception-sweep",
    );
    expect(
      Object.values(saved.pointsOfInterest!)[0].viewpoints[0].viewpoint.sweepId,
    ).toBe("reception-sweep");
    const reusedChoice = listTourLocationChoices(data, scan, library).find(
      (item) => item.type === "custom_poi",
    )!;
    const reused = createLocationStopDraft(custom(), data, scan, {
      choice: reusedChoice,
      presentation: "static_focus",
      reviewed: true,
    });
    expect(
      buildDraftNarratedTour(data, scan, "complete", reused.draft).tour.stops[0]
        .sweepId,
    ).toBe("reception-sweep");
    expect(reused.draft.stops[reused.stopId].scripts).toMatchObject(
      edit.scripts,
    );
    expect(
      readTourPoiLibrary("different-user", "building", "model123456"),
    ).toEqual({});
    expect(readTourPoiLibrary("user", "building", "other-model")).toEqual({});
    expect(values.size).toBeGreaterThan(1);
    expect(data).toEqual(before);
  });

  it("backs up the exact original draft and round-trips source references, POIs and the bin", () => {
    const key = "connectlabs:narrated-tour-draft:user:scan:model123456";
    let initial = base();
    for (const stop of DRAFT_TOUR_STOPS.slice(3))
      initial = trashDraftStop(initial, stop.id);
    const raw = JSON.stringify(initial, null, 2);
    const values = storage(new Map([[key, raw]]));
    const result = createLocationStopDraft(initial, fixture(), scan, {
      choice: choice("lab"),
      presentation: "room_360",
      reviewed: true,
    });
    const saved = writeGuidedTourDraft(
      "user",
      "scan",
      "model123456",
      result.draft,
    );
    expect(values.get(`${key}:pre-location-sources-v1-backup`)).toBe(raw);
    const imported = parseGuidedTourDraftExport(
      JSON.stringify({
        format: "connectlabs-guided-tour-draft",
        version: 1,
        scanId: "scan",
        modelId: "model123456",
        draft: saved,
      }),
      "scan",
      "model123456",
    );
    expect(imported).toEqual(saved);
    expect(Object.keys(imported.deletedStops!)).toHaveLength(13);
    expect(orderedDraftTourStops(imported)).toHaveLength(4);
  });

  it("rolls back shared library changes when a draft save fails", () => {
    const key = "connectlabs:narrated-tour-draft:user:scan:model123456";
    const raw = JSON.stringify(base());
    const libraryKey = tourPoiLibraryStorageKey(
      "user",
      "building",
      "model123456",
    );
    const oldLibrary = JSON.stringify({});
    const values = storage(
      new Map([
        [key, raw],
        [libraryKey, oldLibrary],
      ]),
      (item) => item === key,
    );
    expect(() =>
      writeGuidedTourDraft("user", "scan", "model123456", poiStop().draft),
    ).toThrow("Storage full");
    expect(values.get(key)).toBe(raw);
    expect(values.get(libraryKey)).toBe(oldLibrary);
    expect(window.dispatchEvent as any).not.toHaveBeenCalled();
  });

  it("keeps a multi-view POI fingerprint bounded independently of optional thumbnails", () => {
    const poi: TourPointOfInterest = {
      id: "poi:art",
      title: "Artwork",
      category: "Artwork collection",
      description: "Three artworks",
      buildingId: "building",
      scanId: "scan",
      modelId: "model123456",
      floorId: "floor",
      viewpoints: [0, 1, 2].map((index) => ({
        id: `painting-${index}`,
        name: `Painting ${index + 1}`,
        viewpoint: {
          ...choice("lab").viewpoint!,
          rotationY: index * 90,
          thumbnailDataUrl: `data:image/webp;base64,${"A".repeat(69000)}`,
          capturedAt: "2026-11-27T01:00:00Z",
        },
        reviewed: true,
        holdMs: 1000,
        transition: "smooth",
      })),
    };
    const candidate = listTourLocationChoices(fixture(), scan, {
      [poi.id]: poi,
    }).find((item) => item.id === poi.id)!;
    const result = createLocationStopDraft(custom(), fixture(), scan, {
      choice: candidate,
      presentation: "cinematic_combination",
      reviewed: true,
    });
    const reference = result.draft.stops[result.stopId].locationSource!;
    expect(reference.fingerprint.length).toBeLessThan(100000);
    expect(reference.fingerprint).not.toContain("data:image");
    expect(isTourLocationReference(reference)).toBe(true);
    expect(
      result.draft.stops[result.stopId].cameraSequence?.points[0].viewpoint
        .thumbnailDataUrl,
    ).toBe(poi.viewpoints[0].viewpoint.thumbnailDataUrl);
    expect(
      buildDraftNarratedTour(fixture(), scan, "complete", result.draft).tour
        .stops[0].locationStatus,
    ).toBe("verified");
  });

  it("rejects cross-scan imports and never writes a legacy foreign POI into another model's library", () => {
    const poi: TourPointOfInterest = {
      id: "poi:foreign",
      title: "Foreign",
      category: "Reception",
      description: "",
      buildingId: "building",
      scanId: "another-scan",
      modelId: "another-model",
      floorId: "another-floor",
      viewpoints: [],
    };
    const draft = { ...base(), pointsOfInterest: { [poi.id]: poi } };
    expect(() =>
      parseGuidedTourDraftExport(
        JSON.stringify({
          format: "connectlabs-guided-tour-draft",
          version: 1,
          scanId: "scan",
          modelId: "model123456",
          draft,
        }),
        "scan",
        "model123456",
      ),
    ).toThrow("different scan or model");
    const foreignKey = tourPoiLibraryStorageKey(
      "user",
      "building",
      "another-model",
    );
    const rawLibrary = JSON.stringify({ prior: "untouched" });
    const values = storage(new Map([[foreignKey, rawLibrary]]));
    writeGuidedTourDraft("user", "scan", "model123456", draft);
    expect(values.get(foreignKey)).toBe(rawLibrary);
    expect(
      readGuidedTourDraft("user", "scan", "model123456").pointsOfInterest,
    ).toEqual(draft.pointsOfInterest);
  });
});
