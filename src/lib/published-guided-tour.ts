import { visitorClient } from "./client";
import {
  guidedTourScriptHash,
  type GuidedTourVariant,
} from "./guided-tour-media";
import type { CapturedTourViewpoint } from "./guided-tour-draft";
import type { TourLocationReference } from "./guided-tour-locations";
import {
  TOUR_LANGUAGES,
  hasVerifiedNarratedLocation,
  validateNarratedTour,
  type NarratedTour,
  type NarratedTourStop,
  type TourLanguage,
  type TourTrack,
} from "./narrated-tour";
import type { TourVoiceProfile } from "./tour-voice-catalog";

export type PublishedGuidedTourTrack = TourTrack & {
  assetId: string;
  scriptHash: string;
  checksum?: string;
};
export type PublishedGuidedTourStop = Omit<NarratedTourStop, "tracks"> & {
  variants: Partial<
    Record<
      TourLanguage,
      Partial<Record<TourVoiceProfile, PublishedGuidedTourTrack>>
    >
  >;
  source?:
    TourLocationReference | { type: "custom_poi"; id: string; tourOnly: true };
  viewpoint?: CapturedTourViewpoint;
  locationReviewed?: boolean;
};
export type PublishedGuidedTourManifest = {
  playbackMode?: "browser-speech" | "recorded";
  tourId: string;
  versionId: string;
  versionNumber: number;
  scanId: string;
  modelId: string;
  mode: "quick" | "complete";
  publishedAt: string;
  variants: GuidedTourVariant[];
  stops: PublishedGuidedTourStop[];
};
export type PublishedGuidedTourOption = {
  tourId: string;
  title: string;
  description: string;
  versionId: string;
  stopCount: number;
};
export function publishedNarrationLabel(variant: GuidedTourVariant): string {
  const names: Record<TourLanguage, string> = {
    "en-US": "English",
    "es-US": "Spanish",
    "fr-FR": "French",
    ar: "Arabic",
    "zh-CN": "Chinese",
    "ja-JP": "Japanese",
    "pt-BR": "Portuguese",
  };
  return `${names[variant.language]} · ${variant.voice === "female" ? "Female" : "Male"}`;
}

/** A different available language must be disclosed before the visitor starts. */
export function initialPublishedNarration(
  manifest: PublishedGuidedTourManifest,
  requestedLanguage: TourLanguage,
) {
  const requested = manifest.variants.find(
    (variant) => variant.language === requestedLanguage,
  );
  return {
    variant: requested || manifest.variants[0],
    requestedLanguageAvailable: Boolean(requested),
  };
}
const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

/** Public data is accepted only as a complete, immutable server publication. */
export function parsePublishedGuidedTour(
  value: unknown,
  scanId: string,
  modelId: string,
): PublishedGuidedTourManifest {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("The published tour manifest is invalid.");
  const manifest = value as PublishedGuidedTourManifest;
  if (
    (manifest.playbackMode !== undefined &&
      !["browser-speech", "recorded"].includes(manifest.playbackMode)) ||
    !uuid.test(manifest.tourId) ||
    !uuid.test(manifest.versionId) ||
    !Number.isInteger(manifest.versionNumber) ||
    manifest.versionNumber < 1 ||
    manifest.scanId !== scanId ||
    manifest.modelId !== modelId ||
    !["quick", "complete"].includes(manifest.mode) ||
    !Number.isFinite(Date.parse(manifest.publishedAt)) ||
    !Array.isArray(manifest.variants) ||
    !manifest.variants.length ||
    !Array.isArray(manifest.stops) ||
    !manifest.stops.length
  )
    throw new Error(
      "The published tour belongs to another model or is incomplete.",
    );
  const selected = new Set<string>();
  for (const variant of manifest.variants) {
    if (
      !variant ||
      !TOUR_LANGUAGES.includes(variant.language) ||
      !["female", "male"].includes(variant.voice) ||
      selected.has(`${variant.language}:${variant.voice}`)
    )
      throw new Error("The published narration variants are invalid.");
    selected.add(`${variant.language}:${variant.voice}`);
  }
  const ids = new Set<string>();
  for (const [index, stop] of manifest.stops.entries()) {
    if (
      !stop ||
      typeof stop.id !== "string" ||
      !stop.id ||
      ids.has(stop.id) ||
      stop.sequence !== index + 1 ||
      stop.scanId !== scanId ||
      stop.modelId !== modelId ||
      stop.locationStatus !== "verified" ||
      !hasVerifiedNarratedLocation({ ...stop, tracks: {} })
    )
      throw new Error("A published stop has no approved location.");
    ids.add(stop.id);
    for (const { language, voice } of manifest.variants) {
      const track = stop.variants?.[language]?.[voice];
      if (
        !track ||
        (manifest.playbackMode !== "browser-speech" &&
          !uuid.test(track.assetId)) ||
        typeof track.narration !== "string" ||
        !track.narration.trim() ||
        track.scriptHash !== guidedTourScriptHash(track.narration)
      )
        throw new Error(
          "A published narration is missing or belongs to another script revision.",
        );
      const tour = {
        id: manifest.tourId,
        versionId: manifest.versionId,
        scanId,
        modelId,
        mode: manifest.mode,
        stops: [
          {
            ...stop,
            sequence: 1,
            tracks: { [language]: { ...track, storagePath: track.assetId } },
          },
        ],
      } as NarratedTour;
      if (
        manifest.playbackMode !== "browser-speech" &&
        validateNarratedTour(tour, scanId, modelId, language).length
      )
        throw new Error(
          "A published narration or caption timeline is invalid.",
        );
    }
  }
  return structuredClone(manifest);
}

export async function loadPublishedGuidedTour(
  scanId: string,
  modelId: string,
  versionId?: string,
  tourId?: string,
): Promise<PublishedGuidedTourManifest | null> {
  const { data, error } = await visitorClient().rpc("guided_tour_published", {
    p_scan_id: scanId,
    p_model_id: modelId,
    ...(versionId ? { p_version_id: versionId } : {}),
    ...(tourId ? { p_tour_id: tourId } : {}),
  });
  if (error)
    throw new Error("The published guided tour is temporarily unavailable.");
  return data === null ? null : parsePublishedGuidedTour(data, scanId, modelId);
}

/** Current playable publications for this model, with no draft data. */
export async function listPublishedGuidedTours(
  scanId: string,
  modelId: string,
): Promise<PublishedGuidedTourOption[]> {
  const { data, error } = await visitorClient().rpc("guided_tour_public_list", {
    p_scan_id: scanId,
    p_model_id: modelId,
  });
  if (error || !Array.isArray(data))
    throw new Error("Published guided tours could not be loaded.");
  return data.filter(
    (option): option is PublishedGuidedTourOption =>
      !!option &&
      uuid.test(option.tourId) &&
      uuid.test(option.versionId) &&
      typeof option.title === "string" &&
      typeof option.description === "string" &&
      Number.isInteger(option.stopCount) &&
      option.stopCount > 0,
  );
}

/** Lightweight revocation metadata; never reload the pinned tour payload. */
export async function publishedGuidedTourAvailable(
  versionId: string,
): Promise<boolean> {
  const { data, error } = await visitorClient().rpc(
    "guided_tour_public_status",
    { p_version_id: versionId },
  );
  if (error || !data || typeof data.available !== "boolean")
    throw new Error("Tour availability could not be checked.");
  return data.available;
}

/** Project one approved voice without consulting local drafts or device TTS. */
export function selectPublishedGuidedTour(
  manifest: PublishedGuidedTourManifest,
  voice: TourVoiceProfile,
): NarratedTour {
  return {
    id: manifest.tourId,
    versionId: manifest.versionId,
    scanId: manifest.scanId,
    modelId: manifest.modelId,
    mode: manifest.mode,
    stops: manifest.stops.map((stop) => ({
      ...stop,
      tracks: Object.fromEntries(
        manifest.variants
          .filter((variant) => variant.voice === voice)
          .flatMap(({ language }) => {
            const track = stop.variants[language]?.[voice];
            return track
              ? [[language, { ...track, storagePath: track.assetId }]]
              : [];
          }),
      ),
    })),
  };
}

export function publishedGuidedTourAudioUrl(
  versionId: string,
  assetId: string,
): string {
  if (!uuid.test(versionId) || !uuid.test(assetId))
    throw new Error("A valid published recording is required.");
  const projectUrl = import.meta.env.VITE_SUPABASE_URL;
  if (!projectUrl)
    throw new Error("Published narration playback is not configured.");
  const url = new URL(
    "functions/v1/guided-tour-media",
    `${projectUrl.replace(/\/$/, "")}/`,
  );
  url.searchParams.set("version", versionId);
  url.searchParams.set("asset", assetId);
  return url.toString();
}
