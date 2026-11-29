import type { TourCameraCue, TourLanguage } from "./narrated-tour";
import type { TourCameraPlan } from "./guided-tour-camera-preset";
import {
  isDraftCameraSequence,
  type DraftCameraSequence,
} from "./guided-camera-sequence";
import {
  syncDraftPointOfInterest,
  tourPoiLibraryStorageKey,
  writeTourPoiLibrary,
  tourLocationMetadataError,
  isTourPointOfInterest,
  type TourLocationReference,
  type PresentationType,
  type TourPointOfInterest,
} from "./guided-tour-locations";

export type CapturedTourViewpoint = {
  buildingId: string;
  scanId: string;
  modelId: string;
  floorId: string;
  sweepId: string;
  rotationX: number;
  rotationY: number;
  positionX?: number;
  positionY?: number;
  positionZ?: number;
  // Equipment stores an approved sweep/orientation without camera XYZ. Its
  // marker anchor must never be substituted for an actual camera position.
  positionSource?: "approved-equipment";
  sourceEquipmentId?: string;
  thumbnailDataUrl?: string;
  capturedAt?: string;
};

export type DraftStopEdit = {
  locationSource?: TourLocationReference;
  presentationType?: PresentationType;
  cameraSequence?: DraftCameraSequence;
  roomId?: string;
  viewpoint?: CapturedTourViewpoint;
  oppositeViewpoint?: CapturedTourViewpoint;
  oppositeViewpointReviewed?: boolean;
  // Room availability and a valid camera pose do not establish that a view
  // depicts this particular tour stop. An editor must check that separately.
  locationReviewed?: boolean;
  locationReviewNote?: string;
  cameraCueReviewRequired?: boolean;
  camera?: {
    rotationX?: number;
    rotationY?: number;
    transitionDurationMs?: number;
    pauseMs?: number;
    cue?: TourCameraCue;
  } & Partial<TourCameraPlan>;
  includeInQuick?: boolean;
  scripts?: Partial<Record<TourLanguage, string>>;
  generationVoice?: "female" | "male" | "both";
  titles?: Partial<Record<TourLanguage, string>>;
  descriptions?: Partial<Record<TourLanguage, string>>;
  audioDescriptions?: Partial<Record<TourLanguage, string>>;
  audio?: Partial<
    Record<
      TourLanguage,
      { storagePath: string; durationMs: number; approved: boolean }
    >
  >;
};

export type DraftCustomStop = {
  id: string;
  title: string;
  scripts: Record<TourLanguage, string>;
};
export type FrozenDraftStop = DraftCustomStop & { roomCode?: string };

export type DeletedDraftStop = {
  stop: DraftCustomStop;
  edit?: DraftStopEdit;
  index: number;
  deletedAt: string;
};

export type GuidedTourDraft = {
  playbackMode?: "browser-speech" | "recorded";
  itinerary?: "connect-labs-16" | "custom";
  order: string[];
  stops: Record<string, DraftStopEdit>;
  customStops?: Record<string, DraftCustomStop>;
  // Server snapshots freeze membership and content independently of packaged
  // reference updates. These fields belong to the editable projection; the
  // original imported draft remains unchanged in its immutable source export.
  frozenStopIds?: string[];
  serverStopDefaults?: Record<string, FrozenDraftStop>;
  // User-added location stops extend either itinerary without restoring any
  // packaged or previously removed stop.
  locationStopIds?: string[];
  pointsOfInterest?: Record<string, TourPointOfInterest>;
  deletedStopIds?: string[];
  // Explicit removals also apply to the packaged itinerary. Legacy deleted IDs
  // remain scoped to the custom itinerary so existing browser drafts keep working.
  removedStopIds?: string[];
  deletedStops?: Record<string, DeletedDraftStop>;
  tourState?: "deleted" | "removed";
  tourDeletedAt?: string;
  updatedAt: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

function validDraft(value: unknown): value is GuidedTourDraft {
  if (!isRecord(value) || !isStringArray(value.order) || !isRecord(value.stops))
    return false;
  if (
    (value.tourState !== undefined &&
      value.tourState !== "deleted" &&
      value.tourState !== "removed") ||
    (value.tourDeletedAt !== undefined &&
      typeof value.tourDeletedAt !== "string") ||
    (value.removedStopIds !== undefined &&
      !isStringArray(value.removedStopIds)) ||
    (value.deletedStopIds !== undefined && !isStringArray(value.deletedStopIds))
  )
    return false;
  if (value.deletedStops !== undefined) {
    if (!isRecord(value.deletedStops)) return false;
    for (const [id, entry] of Object.entries(value.deletedStops)) {
      if (
        !isRecord(entry) ||
        !isRecord(entry.stop) ||
        entry.stop.id !== id ||
        typeof entry.stop.title !== "string" ||
        !isRecord(entry.stop.scripts) ||
        !Object.values(entry.stop.scripts).every(
          (script) => typeof script === "string",
        ) ||
        !Number.isInteger(entry.index) ||
        Number(entry.index) < 0 ||
        typeof entry.deletedAt !== "string" ||
        (entry.edit !== undefined && !isRecord(entry.edit))
      )
        return false;
    }
  }
  return true;
}

const draftKey = (userId: string, scanId: string, modelId: string) =>
  `connectlabs:narrated-tour-draft:${userId}:${scanId}:${modelId}`;
const studioBackupKey = (userId: string, scanId: string, modelId: string) =>
  `${draftKey(userId, scanId, modelId)}:pre-studio-v2-backup`;

/** Save the exact existing payload before any advanced-editor mutation. */
export function backupGuidedTourDraft(
  userId: string,
  scanId: string,
  modelId: string,
): string | null {
  const existing = localStorage.getItem(draftKey(userId, scanId, modelId));
  if (!existing) return null;
  const key = `${draftKey(userId, scanId, modelId)}:pre-camera-sequence-v1-backup`;
  if (!localStorage.getItem(key)) localStorage.setItem(key, existing);
  return key;
}

export type GuidedTourDraftExport = {
  format: "connectlabs-guided-tour-draft";
  version: 1;
  scanId: string;
  modelId: string;
  exportedAt: string;
  draft: GuidedTourDraft;
};

export function exportGuidedTourDraft(
  userId: string,
  scanId: string,
  modelId: string,
): GuidedTourDraftExport {
  return {
    format: "connectlabs-guided-tour-draft",
    version: 1,
    scanId,
    modelId,
    exportedAt: new Date().toISOString(),
    draft: readGuidedTourDraft(userId, scanId, modelId),
  };
}

export function parseGuidedTourDraftExport(
  text: string,
  scanId: string,
  modelId: string,
): GuidedTourDraft {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object")
    throw new Error("This is not a guided tour draft export.");
  const envelope = value as Partial<GuidedTourDraftExport>;
  if (
    envelope.format !== "connectlabs-guided-tour-draft" ||
    envelope.version !== 1 ||
    envelope.scanId !== scanId ||
    envelope.modelId !== modelId
  )
    throw new Error("This draft belongs to a different tour or scan.");
  const draft = envelope.draft;
  if (!validDraft(draft))
    throw new Error("The draft file is incomplete or damaged.");
  const edits = [
    ...Object.values(draft.stops),
    ...Object.values(draft.deletedStops ?? {}).map((entry) => entry.edit),
  ];
  if (
    edits.some(
      (edit) =>
        edit?.cameraSequence !== undefined &&
        !isDraftCameraSequence(edit.cameraSequence),
    )
  )
    throw new Error(
      "The draft file has an incomplete or damaged camera sequence. Its existing draft has not been replaced.",
    );
  if (edits.some((edit) => edit && tourLocationMetadataError(edit)))
    throw new Error(
      "The draft file has an incomplete or damaged location source or presentation. Its existing draft has not been replaced.",
    );
  if (
    draft.locationStopIds !== undefined &&
    !isStringArray(draft.locationStopIds)
  )
    throw new Error("The draft file has an incomplete location stop list.");
  if (
    draft.frozenStopIds !== undefined &&
    (!isStringArray(draft.frozenStopIds) ||
      new Set(draft.frozenStopIds).size !== draft.frozenStopIds.length)
  )
    throw new Error("The draft file has a damaged frozen stop list.");
  if (
    draft.serverStopDefaults !== undefined &&
    (!isRecord(draft.serverStopDefaults) ||
      Object.entries(draft.serverStopDefaults).some(
        ([id, stop]) =>
          !isRecord(stop) ||
          stop.id !== id ||
          typeof stop.title !== "string" ||
          !isRecord(stop.scripts) ||
          !Object.values(stop.scripts).every(
            (script) => typeof script === "string",
          ) ||
          (stop.roomCode !== undefined && typeof stop.roomCode !== "string"),
      ))
  )
    throw new Error("The draft file has damaged frozen stop content.");
  if (
    draft.pointsOfInterest !== undefined &&
    (!isRecord(draft.pointsOfInterest) ||
      Object.entries(draft.pointsOfInterest).some(
        ([id, poi]) => !isTourPointOfInterest(poi) || poi.id !== id,
      ))
  )
    throw new Error(
      "The draft file has an incomplete or damaged Point of Interest library.",
    );
  if (
    Object.values(draft.pointsOfInterest || {}).some(
      (poi) => poi.scanId !== scanId || poi.modelId !== modelId,
    )
  )
    throw new Error(
      "A Point of Interest in this draft belongs to a different scan or model.",
    );
  return draft;
}

export function readGuidedTourDraft(
  userId: string,
  scanId: string,
  modelId: string,
): GuidedTourDraft {
  try {
    const value = JSON.parse(
      localStorage.getItem(draftKey(userId, scanId, modelId)) || "null",
    );
    if (validDraft(value)) return value;
  } catch {
    /* A damaged local draft falls back to the packaged copy. */
  }
  return { order: [], stops: {}, updatedAt: "" };
}

export function writeGuidedTourDraft(
  userId: string,
  scanId: string,
  modelId: string,
  draft: GuidedTourDraft,
) {
  let next = { ...draft, updatedAt: new Date().toISOString() };
  for (const id of Object.keys(next.stops))
    next = syncDraftPointOfInterest(next, id);
  const key = draftKey(userId, scanId, modelId);
  const existing = localStorage.getItem(key);
  const locationsBackupKey = `${key}:pre-location-sources-v1-backup`;
  if (
    next.tourState !== "removed" &&
    existing &&
    (next.locationStopIds !== undefined ||
      next.pointsOfInterest !== undefined ||
      Object.values(next.stops).some(
        (edit) => edit.locationSource !== undefined,
      )) &&
    !localStorage.getItem(locationsBackupKey)
  )
    localStorage.setItem(locationsBackupKey, existing);
  if (next.tourState !== "removed")
    backupGuidedTourDraft(userId, scanId, modelId);
  const backupKey = studioBackupKey(userId, scanId, modelId);
  if (
    next.tourState !== "removed" &&
    existing &&
    !localStorage.getItem(backupKey)
  )
    localStorage.setItem(backupKey, existing);
  const libraryKeys = [
    ...new Set(
      Object.values(next.pointsOfInterest || {})
        .filter(
          (poi) =>
            isTourPointOfInterest(poi) &&
            poi.scanId === scanId &&
            poi.modelId === modelId,
        )
        .map((poi) =>
          tourPoiLibraryStorageKey(userId, poi.buildingId, poi.modelId),
        ),
    ),
  ];
  const priorLibraries = new Map(
    libraryKeys.map((libraryKey) => [
      libraryKey,
      localStorage.getItem(libraryKey),
    ]),
  );
  try {
    // Write shared POIs before the draft, then roll back shared writes if the
    // draft fails. The editor reports success only after both are durable.
    for (const libraryKey of libraryKeys) {
      const poi = Object.values(next.pointsOfInterest || {}).find(
        (item) =>
          tourPoiLibraryStorageKey(userId, item.buildingId, item.modelId) ===
          libraryKey,
      )!;
      writeTourPoiLibrary(
        userId,
        poi.buildingId,
        poi.modelId,
        Object.fromEntries(
          Object.entries(next.pointsOfInterest || {}).filter(
            ([, item]) =>
              item.buildingId === poi.buildingId &&
              item.modelId === modelId &&
              item.scanId === scanId,
          ),
        ),
      );
    }
    localStorage.setItem(key, JSON.stringify(next));
  } catch (error) {
    for (const [libraryKey, previous] of priorLibraries) {
      try {
        if (previous === null) localStorage.removeItem(libraryKey);
        else localStorage.setItem(libraryKey, previous);
      } catch {
        /* Preserve the original save failure. */
      }
    }
    throw error;
  }
  // Keep recovery data until the permanent-deletion tombstone is safely saved.
  if (next.tourState === "removed") {
    localStorage.removeItem(backupKey);
    localStorage.removeItem(`${key}:pre-camera-sequence-v1-backup`);
    localStorage.removeItem(locationsBackupKey);
  }
  window.dispatchEvent(
    new CustomEvent("connectlabs:guided-tour-draft-changed", {
      detail: { userId, scanId, modelId },
    }),
  );
  return next;
}
