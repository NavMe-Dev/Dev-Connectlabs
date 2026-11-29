import type { Data } from "./data";
import type { Row } from "./types";
import type {
  CapturedTourViewpoint,
  GuidedTourDraft,
} from "./guided-tour-draft";
import {
  buildDraftNarratedTour,
  orderedDraftTourStops,
} from "./draft-tour-content";
import { isDraftCameraSequence } from "./guided-camera-sequence";
import type { DraftCameraSequence } from "./guided-camera-sequence";
import {
  resolveTourLocation,
  type PresentationType,
  type TourLocationReference,
} from "./guided-tour-locations";
import { roomViewpoint } from "./room-navigation";
import { type NarratedTourStop, type TourLanguage } from "./narrated-tour";
import {
  ENGLISH_FEMALE_GUIDED_TOUR_VARIANTS,
  FULL_GUIDED_TOUR_VARIANTS,
  guidedTourAssetBlockers,
  guidedTourScriptHash,
  type GuidedTourMediaAsset,
  type GuidedTourVariant,
} from "./guided-tour-media";

export type GuidedTourResolvedStop = NarratedTourStop & {
  stableId: string;
  source:
    TourLocationReference | { type: "custom_poi"; id: string; tourOnly: true };
  locationReviewed: boolean;
  sequenceReviewed: boolean;
  sequenceReview?: DraftCameraSequence;
  viewpoint?: CapturedTourViewpoint;
  presentationType?: PresentationType;
  media: Partial<
    Record<TourLanguage, Partial<Record<"female" | "male", string>>>
  >;
};
export type GuidedTourServerDocument = {
  format: "connectlabs-guided-tour-server-draft";
  version: 1;
  draft: GuidedTourDraft;
  resolved_stops: GuidedTourResolvedStop[];
};
export type GuidedTourReadinessBlocker = {
  code: string;
  message: string;
  stopId?: string;
  language?: TourLanguage;
  voice?: "female" | "male";
};
export type GuidedTourStopReadiness = {
  id: string;
  title: string;
  captured: boolean;
  viewpointReviewed: boolean;
  cameraSequenceValid: boolean;
  locationReady: boolean;
  sweepVerified: boolean;
  scriptsAvailable: boolean;
  scriptsApproved: boolean;
  audioReady: boolean;
  previewReady: boolean;
  publishReady: boolean;
  blockers: GuidedTourReadinessBlocker[];
  variants: {
    language: TourLanguage;
    voice: "female" | "male";
    scriptAvailable: boolean;
    asset?: GuidedTourMediaAsset;
    ready: boolean;
    blockers: string[];
  }[];
};

/** Lossless editor document plus frozen active content. No draft or bin is rewritten. */
export function materializeGuidedTourDraft(
  data: Data,
  scan: Row,
  draft: GuidedTourDraft,
  assets: GuidedTourMediaAsset[] = [],
): GuidedTourServerDocument {
  const { tour } = buildDraftNarratedTour(data, scan, "complete", draft);
  const resolved_stops = tour.stops.map((stop) => {
    const id = stop.id.replace(/^draft:/, "");
    const edit = draft.stops[id];
    const source = edit?.locationSource
      ? resolveTourLocation(
          data,
          scan,
          edit.locationSource,
          draft.pointsOfInterest,
        )
      : undefined;
    const point = stop.cameraSequence?.points.find(
      (point) =>
        point.id ===
        stop.cameraSequence?.actions.find(
          (action) => action.type === "navigate",
        )?.pointId,
    );
    const room = edit?.roomId && roomViewpoint(data, scan, edit.roomId);
    const viewpoint =
      point?.viewpoint ||
      edit?.viewpoint ||
      source?.choice?.viewpoint ||
      (room
        ? {
            buildingId: String(scan.building_id),
            scanId: String(scan.id),
            modelId: String(scan.model_id),
            floorId: String(stop.floorId),
            sweepId: String(room.sweep_id),
            rotationX: Number(room.rotation_x),
            rotationY: Number(room.rotation_y),
            ...([room.position_x, room.position_y, room.position_z].every(
              (value) => typeof value === "number" && Number.isFinite(value),
            )
              ? {
                  positionX: Number(room.position_x),
                  positionY: Number(room.position_y),
                  positionZ: Number(room.position_z),
                }
              : {}),
          }
        : undefined);
    const media: GuidedTourResolvedStop["media"] = {};
    const tracks = Object.fromEntries(
      Object.entries(stop.tracks).map(([language, track]) => [
        language,
        { ...track, scriptHash: guidedTourScriptHash(track!.narration) },
      ]),
    );
    for (const asset of assets)
      if (
        asset.stop_id === id &&
        asset.script_hash ===
          guidedTourScriptHash(stop.tracks[asset.language]?.narration || "") &&
        !guidedTourAssetBlockers(
          asset,
          stop.tracks[asset.language]?.narration || "",
          stop.tracks[asset.language],
        ).length
      ) {
        media[asset.language] ||= {};
        media[asset.language]![asset.voice] ||= asset.id;
      }
    return {
      ...stop,
      id,
      stableId: id,
      tracks,
      source:
        edit?.locationSource ||
        (edit?.roomId
          ? { type: "existing_space", id: edit.roomId }
          : { type: "custom_poi", id: `tour-only:${id}`, tourOnly: true }),
      locationReviewed: stop.locationStatus === "verified",
      sequenceReviewed: !edit?.cameraSequence || Boolean(stop.cameraSequence),
      sequenceReview: edit?.cameraSequence,
      viewpoint,
      presentationType: edit?.presentationType,
      media,
    } as GuidedTourResolvedStop;
  });
  return {
    format: "connectlabs-guided-tour-server-draft",
    version: 1,
    draft: structuredClone(draft),
    resolved_stops,
  };
}

/** All editor surfaces use the complete, unchanged draft and these same results. */
export function evaluateGuidedTourReadiness({
  data,
  scan,
  draft,
  assets = [],
  requirements = draft.playbackMode === "browser-speech" ? ENGLISH_FEMALE_GUIDED_TOUR_VARIANTS : FULL_GUIDED_TOUR_VARIANTS,
  knownSweepIds,
  serverConfigured = false,
}: {
  data: Data;
  scan: Row;
  draft: GuidedTourDraft;
  assets?: GuidedTourMediaAsset[];
  requirements?: GuidedTourVariant[];
  knownSweepIds?: ReadonlySet<string>;
  serverConfigured?: boolean;
}) {
  const built = buildDraftNarratedTour(data, scan, "complete", draft);
  const ordered = orderedDraftTourStops(draft);
  const stops: GuidedTourStopReadiness[] = built.tour.stops.map(
    (stop, index) => {
      const id = stop.id.replace(/^draft:/, "");
      const edit = draft.stops[id];
      const title = stop.tracks["en-US"]?.title || ordered[index]?.title || id;
      const sequence = edit?.cameraSequence;
      const points = isDraftCameraSequence(sequence) ? sequence.points : [];
      const source = edit?.locationSource
        ? resolveTourLocation(
            data,
            scan,
            edit.locationSource,
            draft.pointsOfInterest,
          )
        : undefined;
      const captured = Boolean(
        edit?.viewpoint ||
        source?.choice?.viewpoint ||
        points.length ||
        (edit?.roomId && roomViewpoint(data, scan, edit.roomId)),
      );
      const viewpointReviewed = Boolean(
        edit?.locationReviewed ||
        (stop.cameraSequence && points.every((point) => point.reviewed)),
      );
      const cameraSequenceValid = !sequence || Boolean(stop.cameraSequence);
      const locationReady = stop.locationStatus === "verified";
      const referencedSweeps = [
        stop.sweepId,
        ...(stop.cameraSequence?.points.map(
          (point) => point.viewpoint.sweepId,
        ) || []),
      ].filter(Boolean);
      const sweepVerified = Boolean(
        knownSweepIds &&
        referencedSweeps.length &&
        referencedSweeps.every((id) => knownSweepIds.has(id)),
      );
      const blockers: GuidedTourReadinessBlocker[] = [];
      const add = (code: string, message: string) =>
        blockers.push({ code, message, stopId: id });
      if (!locationReady)
        add(
          "location",
          stop.locationPendingReason ||
            "Capture and review this stop’s location.",
        );
      if (!cameraSequenceValid)
        add(
          "camera_sequence",
          stop.cameraSequenceError || "Review the camera sequence.",
        );
      if (!sweepVerified)
        add(
          "sweep_verification",
          knownSweepIds
            ? "A saved panorama is missing or disabled in the verified model catalogue."
            : "Verify saved panoramas against the active Matterport model before publishing.",
        );
      const variants = requirements.map(({ language, voice }) => {
        const script = stop.tracks[language]?.narration || "";
        const scriptAvailable = Boolean(script.trim());
        const candidates = assets.filter(
          (asset) =>
            asset.stop_id === id &&
            asset.language === language &&
            asset.voice === voice,
        );
        const asset =
          candidates.find(
            (asset) =>
              !guidedTourAssetBlockers(asset, script, stop.tracks[language])
                .length,
          ) ||
          candidates.find(
            (asset) => asset.script_hash === guidedTourScriptHash(script),
          ) ||
          candidates[0];
        const problems = scriptAvailable
          ? draft.playbackMode === "browser-speech"
            ? []
            : guidedTourAssetBlockers(asset, script, stop.tracks[language])
          : ["Add and review the translation for this language."];
        if (
          draft.playbackMode !== "browser-speech" &&
          stop.cameraSequence &&
          asset
        )
          for (const action of stop.cameraSequence.actions) {
            if (
              action.sync !== "timestamp" &&
              action.type !== "wait-cue" &&
              action.cueTimings === undefined
            )
              continue;
            const timing = action.cueTimings?.[language]?.[voice];
            if (
              !timing?.reviewed ||
              timing.assetId !== asset.id ||
              timing.assetChecksum !== asset.checksum ||
              timing.scriptHash !== asset.script_hash ||
              timing.atMs > asset.duration_ms
            ) {
              problems.push(
                "Review every narration-timed camera cue against this exact recording and script revision.",
              );
              break;
            }
          }
        problems.forEach((message) =>
          blockers.push({
            code: scriptAvailable ? "narration" : "translation",
            message,
            stopId: id,
            language,
            voice,
          }),
        );
        return {
          language,
          voice,
          scriptAvailable,
          asset,
          ready: !problems.length,
          blockers: problems,
        };
      });
      const scriptsAvailable = Boolean(stop.tracks["en-US"]?.narration.trim());
      const audioReady =
        variants.length > 0 && variants.every((variant) => variant.ready);
      return {
        id,
        title,
        captured,
        viewpointReviewed,
        cameraSequenceValid,
        locationReady,
        sweepVerified,
        scriptsAvailable,
        scriptsApproved: draft.playbackMode !== "browser-speech" && audioReady,
        audioReady: draft.playbackMode !== "browser-speech" && audioReady,
        previewReady:
          locationReady && Boolean(stop.tracks["en-US"]?.narration.trim()),
        publishReady:
          locationReady && cameraSequenceValid && sweepVerified && audioReady,
        blockers,
        variants,
      };
    },
  );
  const blockers = stops.flatMap((stop) => stop.blockers);
  if (!stops.length)
    blockers.push({
      code: "empty",
      message: "Add an active tour stop before publishing.",
    });
  if (!serverConfigured)
    blockers.push({
      code: "server",
      message:
        "Save a shared draft and configure secure publishing before publication.",
    });
  const count = (field: keyof GuidedTourStopReadiness) =>
    stops.filter((stop) => stop[field] === true).length;
  return {
    tour: built.tour,
    missing: stops
      .filter((stop) => !stop.previewReady)
      .map((stop) => stop.title),
    stops,
    byId: new Map(stops.map((stop) => [stop.id, stop])),
    blockers,
    publishReady: stops.length > 0 && !blockers.length,
    counts: {
      active: stops.length,
      captured: count("captured"),
      viewpointReviewed: count("viewpointReviewed"),
      cameraSequenceValid: count("cameraSequenceValid"),
      locationReady: count("locationReady"),
      sweepVerified: count("sweepVerified"),
      scriptsAvailable: count("scriptsAvailable"),
      scriptsApproved: count("scriptsApproved"),
      audioReady: count("audioReady"),
      previewReady: count("previewReady"),
      publishReady: count("publishReady"),
    },
  };
}
