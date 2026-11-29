import { describe, expect, it } from "vitest";
import { DRAFT_TOUR_STOPS, orderedDraftTourStops } from "./draft-tour-content";
import {
  createDraftTour,
  permanentlyDeleteDraftStop,
  permanentlyDeleteDraftTour,
  restoreDraftStop,
  restoreDraftTour,
  trashDraftStop,
  trashDraftTour,
} from "./guided-tour-bin";
import type { DraftStopEdit, GuidedTourDraft } from "./guided-tour-draft";
import { TOUR_LANGUAGES } from "./narrated-tour";

const baseDraft = (): GuidedTourDraft => ({
  order: [],
  stops: {},
  updatedAt: "saved",
});
const ids = (draft: GuidedTourDraft) =>
  orderedDraftTourStops(draft).map((stop) => stop.id);
const edit: DraftStopEdit = {
  titles: { "en-US": "Reviewed cafe", "fr-FR": "Café vérifié" },
  scripts: { "en-US": "Saved narration", "fr-FR": "Texte enregistré" },
  roomId: "room-1",
  locationReviewed: true,
  viewpoint: {
    buildingId: "building-1",
    scanId: "scan-1",
    modelId: "model-1",
    floorId: "floor-1",
    sweepId: "sweep-1",
    rotationX: 2,
    rotationY: 3,
    positionX: 4,
    positionY: 5,
    positionZ: 6,
  },
  audio: {
    "en-US": { storagePath: "recording.wav", durationMs: 1200, approved: true },
  },
  camera: { rotationY: 22, pauseMs: 800 },
};

describe("guided tour Deleted bin", () => {
  it("removes a default stop from playback and restores its full saved content after reload", () => {
    const original = { ...baseDraft(), stops: { "welcome-cafe": edit } };
    const deleted = trashDraftStop(original, "welcome-cafe");
    expect(ids(deleted)).not.toContain("welcome-cafe");
    expect(deleted.stops["welcome-cafe"]).toBeUndefined();
    expect(deleted.deletedStops?.["welcome-cafe"]).toMatchObject({
      stop: DRAFT_TOUR_STOPS[0],
      edit,
      index: 0,
    });
    expect(deleted.deletedStops?.["welcome-cafe"].deletedAt).toBeTruthy();
    const restored = restoreDraftStop(
      JSON.parse(JSON.stringify(deleted)),
      "welcome-cafe",
    );
    expect(ids(restored)).toEqual(DRAFT_TOUR_STOPS.map((stop) => stop.id));
    expect(restored.stops["welcome-cafe"]).toEqual(edit);
    expect(restored.deletedStops).toEqual({});
    expect(original.stops["welcome-cafe"]).toBe(edit);
    expect(original).not.toHaveProperty("deletedStops");
  });

  it("restores adjacent custom stops in their saved order regardless of restore order", () => {
    const firstId = "custom:first";
    const secondId = "custom:second";
    const customStops = Object.fromEntries(
      [firstId, secondId].map((id) => [
        id,
        {
          id,
          title: id,
          scripts: Object.fromEntries(
            TOUR_LANGUAGES.map((language) => [
              language,
              `${language} narration`,
            ]),
          ),
        },
      ]),
    ) as NonNullable<GuidedTourDraft["customStops"]>;
    const original: GuidedTourDraft = {
      ...baseDraft(),
      itinerary: "custom",
      order: [firstId, secondId],
      customStops,
      stops: { [firstId]: edit },
      removedStopIds: DRAFT_TOUR_STOPS.map((stop) => stop.id),
    };
    const deleted = trashDraftStop(trashDraftStop(original, firstId), secondId);
    expect(ids(deleted)).toEqual([]);
    for (const restoreOrder of [
      [firstId, secondId],
      [secondId, firstId],
    ]) {
      const restored = restoreOrder.reduce(restoreDraftStop, deleted);
      expect(ids(restored)).toEqual([firstId, secondId]);
      expect(restored.customStops).toEqual(customStops);
      expect(restored.stops[firstId]).toEqual(edit);
    }
  });

  it("permanently removes bin content while keeping default stops excluded in either itinerary", () => {
    const deleted = trashDraftStop(
      { ...baseDraft(), stops: { mural: edit } },
      "mural",
    );
    const removed = permanentlyDeleteDraftStop(deleted, "mural");
    expect(removed.deletedStops).toEqual({});
    expect(removed.stops.mural).toBeUndefined();
    expect(ids(removed)).not.toContain("mural");
    expect(ids({ ...removed, itinerary: "custom" })).not.toContain("mural");
    expect(restoreDraftStop(removed, "mural")).toBe(removed);
  });

  it("restores a whole tour with its settings and already deleted stop bin intact", () => {
    const original = trashDraftStop(
      { ...baseDraft(), stops: { closing: edit } },
      "mural",
    );
    const deleted = trashDraftTour(original);
    expect(ids(deleted)).toEqual([]);
    expect(deleted.tourState).toBe("deleted");
    expect(deleted.tourDeletedAt).toBeTruthy();
    expect(restoreDraftStop(deleted, "mural")).toBe(deleted);
    expect(restoreDraftTour(JSON.parse(JSON.stringify(deleted)))).toEqual(
      original,
    );
  });

  it("keeps a permanently removed tour empty across reloads and creates a separate empty custom tour", () => {
    const original = { ...baseDraft(), stops: { closing: edit } };
    const removed = permanentlyDeleteDraftTour(trashDraftTour(original));
    expect(removed).toEqual({
      order: [],
      stops: {},
      tourState: "removed",
      updatedAt: "saved",
    });
    const reloaded: GuidedTourDraft = JSON.parse(JSON.stringify(removed));
    expect(ids(reloaded)).toEqual([]);
    expect(restoreDraftTour(reloaded)).toBe(reloaded);
    const created = createDraftTour(reloaded);
    expect(created.itinerary).toBe("custom");
    expect(created.tourState).toBeUndefined();
    expect(created.deletedStops).toBeUndefined();
    expect(ids(created)).toEqual([]);
    expect(createDraftTour(original)).toBe(original);
  });

  it("does not delete a live tour permanently or change an unknown stop", () => {
    const draft = baseDraft();
    expect(permanentlyDeleteDraftTour(draft)).toBe(draft);
    expect(trashDraftStop(draft, "unknown")).toBe(draft);
    expect(permanentlyDeleteDraftStop(draft, "welcome-cafe")).toBe(draft);
    expect(trashDraftTour(trashDraftTour(draft)).tourState).toBe("deleted");
  });
});
