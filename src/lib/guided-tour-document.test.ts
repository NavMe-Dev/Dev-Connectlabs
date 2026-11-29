import { afterEach, describe, expect, it } from "vitest";
import { DRAFT_TOUR_STOPS, orderedDraftTourStops } from "./draft-tour-content";
import { hydrateGuidedTourDocument } from "./guided-tour-document";
import type { GuidedTourDraft } from "./guided-tour-draft";
import type { GuidedTourServerDocument } from "./guided-tour-readiness";
import {
  permanentlyDeleteDraftStop,
  permanentlyDeleteDraftTour,
  restoreDraftStop,
  restoreDraftTour,
  trashDraftStop,
  trashDraftTour,
} from "./guided-tour-bin";
import { TOUR_LANGUAGES } from "./narrated-tour";
import { createCameraSequence } from "./guided-camera-sequence";

const originalReference = structuredClone(DRAFT_TOUR_STOPS);
afterEach(() => {
  DRAFT_TOUR_STOPS.splice(
    0,
    DRAFT_TOUR_STOPS.length,
    ...structuredClone(originalReference),
  );
});
const ids = (draft: GuidedTourDraft) =>
  orderedDraftTourStops(draft).map((stop) => stop.id);
function serverDocument(raw?: GuidedTourDraft): GuidedTourServerDocument {
  let draft = raw || {
    order: [],
    stops: {},
    updatedAt: "2026-11-27T00:00:00Z",
  };
  if (!raw)
    for (const stop of DRAFT_TOUR_STOPS.slice(-2))
      draft = trashDraftStop(draft, stop.id);
  const active = orderedDraftTourStops(draft);
  return {
    format: "connectlabs-guided-tour-server-draft",
    version: 1,
    draft,
    resolved_stops: active.map((stop, index) => ({
      id: stop.id,
      sequence: index + 1,
      scanId: "scan",
      modelId: "model123456",
      tracks: Object.fromEntries(
        TOUR_LANGUAGES.map((language) => [
          language,
          {
            title: `Frozen ${stop.title} (${language})`,
            narration: `Frozen ${language}: ${stop.scripts[language]}`,
            description: `Saved description ${language}`,
            audioDescription: `Saved audio description ${language}`,
          },
        ]),
      ),
    })) as GuidedTourServerDocument["resolved_stops"],
  };
}

describe("immutable server draft working projection", () => {
  it("retains a stop's saved generation voice independently of provider configuration", () => {
    const document = serverDocument();
    const id = document.resolved_stops[0].id;
    document.draft.stops[id] = {
      ...document.draft.stops[id],
      generationVoice: "male",
    };
    const restored = hydrateGuidedTourDocument(document);
    expect(restored.stops[id].generationVoice).toBe("male");
    expect(document.draft.stops[id].generationVoice).toBe("male");
  });
  it("keeps exactly the saved 14 active / 2 deleted when the packaged reference later changes", () => {
    const document = serverDocument();
    const source = structuredClone(document.draft);
    const frozen = hydrateGuidedTourDocument(document);
    DRAFT_TOUR_STOPS.push({
      ...structuredClone(DRAFT_TOUR_STOPS[0]),
      id: "new-reference-stop",
    });
    DRAFT_TOUR_STOPS[0].title = "Future replacement title";
    DRAFT_TOUR_STOPS[0].scripts["en-US"] = "Future replacement script";
    expect(ids(frozen)).toEqual(document.resolved_stops.map((stop) => stop.id));
    expect(ids(frozen)).toHaveLength(14);
    expect(Object.keys(frozen.deletedStops || {})).toHaveLength(2);
    expect(orderedDraftTourStops(frozen)[0].scripts["en-US"]).toBe(
      document.resolved_stops[0].tracks["en-US"]!.narration,
    );
    expect(document.draft).toEqual(source);
    expect(document.draft).not.toHaveProperty("frozenStopIds");
  });

  it("retains a saved stop that no longer exists in the current app template", () => {
    const document = serverDocument();
    const savedId = document.resolved_stops[0].id;
    DRAFT_TOUR_STOPS.splice(
      DRAFT_TOUR_STOPS.findIndex((stop) => stop.id === savedId),
      1,
    );
    const frozen = hydrateGuidedTourDocument(document);
    expect(ids(frozen)).toContain(savedId);
    expect(orderedDraftTourStops(frozen)[0].title).toBe(
      document.resolved_stops[0].tracks["en-US"]!.title,
    );
  });

  it("renders an explicitly empty new server tour without resurrecting 16 reference stops", () => {
    const document: GuidedTourServerDocument = {
      format: "connectlabs-guided-tour-server-draft",
      version: 1,
      draft: {
        itinerary: "custom",
        order: [],
        stops: {},
        customStops: {},
        updatedAt: "saved",
      },
      resolved_stops: [],
    };
    expect(ids(hydrateGuidedTourDocument(document))).toEqual([]);
  });

  it("freezes seven-language content while preserving explicit edits and all captured camera metadata", () => {
    const document = serverDocument();
    const id = document.resolved_stops[0].id;
    const viewpoint = {
      buildingId: "building",
      scanId: "scan",
      modelId: "model123456",
      floorId: "floor",
      sweepId: "sweep",
      rotationX: 6,
      rotationY: 80,
      positionX: 4,
      positionY: 5,
      positionZ: 6,
    };
    const sequence = createCameraSequence(viewpoint, true);
    document.draft.stops[id] = {
      scripts: { "en-US": "Explicit source override", "fr-FR": "" },
      viewpoint,
      cameraSequence: sequence,
      presentationType: "static_focus",
      audio: {
        "en-US": {
          storagePath: "preserved/reference.wav",
          approved: false,
          durationMs: 4_000,
        },
      },
    };
    const raw = structuredClone(document.draft);
    const frozen = hydrateGuidedTourDocument(document);
    expect(frozen.stops[id]).toMatchObject({
      viewpoint,
      cameraSequence: sequence,
      presentationType: "static_focus",
      audio: raw.stops[id].audio,
    });
    expect(frozen.stops[id].scripts?.["en-US"]).toBe(
      "Explicit source override",
    );
    expect(frozen.stops[id].scripts?.["fr-FR"]).toBe("");
    expect(frozen.stops[id].scripts?.["ja-JP"]).toBe(
      document.resolved_stops[0].tracks["ja-JP"]!.narration,
    );
    expect(frozen.stops[id].descriptions?.["pt-BR"]).toBe(
      "Saved description pt-BR",
    );
    expect(document.draft).toEqual(raw);
  });

  it("restores adjacent legacy reference bin entries in either order without adding new template stops", () => {
    let raw: GuidedTourDraft = { order: [], stops: {}, updatedAt: "saved" };
    const removed = DRAFT_TOUR_STOPS.slice(0, 2).map((stop) => stop.id);
    for (const id of removed) raw = trashDraftStop(raw, id);
    const document = serverDocument(raw);
    const frozen = hydrateGuidedTourDocument(document);
    DRAFT_TOUR_STOPS.push({
      ...structuredClone(DRAFT_TOUR_STOPS[0]),
      id: "future-template-stop",
    });
    for (const order of [removed, [...removed].reverse()]) {
      const restored = order.reduce(restoreDraftStop, frozen);
      expect(ids(restored)).toEqual(originalReference.map((stop) => stop.id));
    }
  });

  it("restores a stop after saving and reopening the deleted-bin revision", () => {
    const document = serverDocument();
    const original = hydrateGuidedTourDocument(document);
    const id = ids(original)[0];
    const deleted = trashDraftStop(original, id);
    const reopened = hydrateGuidedTourDocument({
      ...document,
      draft: deleted,
      resolved_stops: document.resolved_stops.filter((stop) => stop.id !== id),
    });
    expect(ids(reopened)).not.toContain(id);
    expect(ids(restoreDraftStop(reopened, id))).toEqual(ids(original));
    const removed = permanentlyDeleteDraftStop(reopened, id);
    expect(ids(restoreDraftStop(removed, id))).not.toContain(id);
    expect(removed.serverStopDefaults?.[id]).toBeUndefined();
  });

  it("preserves whole-tour restore membership when the deleted revision has no active resolved stops", () => {
    const document = serverDocument();
    const original = hydrateGuidedTourDocument(document);
    const deleted = trashDraftTour(original);
    const reopened = hydrateGuidedTourDocument({
      ...document,
      draft: deleted,
      resolved_stops: [],
    });
    expect(ids(reopened)).toEqual([]);
    expect(ids(restoreDraftTour(reopened))).toEqual(ids(original));
    expect(Object.keys(reopened.deletedStops || {})).toHaveLength(2);
    const removed = permanentlyDeleteDraftTour(reopened);
    const removedReopened = hydrateGuidedTourDocument({
      ...document,
      draft: removed,
      resolved_stops: [],
    });
    expect(ids(restoreDraftTour(removedReopened))).toEqual([]);
  });

  it("adds only an explicitly created location stop to frozen membership", () => {
    const frozen = hydrateGuidedTourDocument(serverDocument());
    const id = "custom:new-explicit-stop";
    const added: GuidedTourDraft = {
      ...frozen,
      order: [...frozen.order, id],
      locationStopIds: [...(frozen.locationStopIds || []), id],
      customStops: {
        ...frozen.customStops,
        [id]: {
          id,
          title: "New location",
          scripts: structuredClone(originalReference[0].scripts),
        },
      },
    };
    expect(ids(added)).toHaveLength(15);
    expect(ids(added).at(-1)).toBe(id);
  });
});
