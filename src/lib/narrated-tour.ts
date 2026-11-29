import { validTourCameraCue } from "./tour-camera-cue";
import type { TourCameraPlan } from "./guided-tour-camera-preset";
import type { CameraSequencePlan } from "./guided-camera-sequence";

export const TOUR_LANGUAGES = [
  "en-US",
  "es-US",
  "fr-FR",
  "ar",
  "zh-CN",
  "ja-JP",
  "pt-BR",
] as const;

export type TourLanguage = (typeof TOUR_LANGUAGES)[number];
export type NarratedTourMode = "quick" | "complete";
export type TourCaption = {
  startMs: number;
  endMs: number;
  text: string;
};
export type TourCameraCue = {
  atMs: number;
  segmentIndex?: number;
  horizontalDegrees: number;
  verticalDegrees: number;
  speedDegreesPerSecond: number;
  zoom?: {
    level: number;
    inMs: number;
    holdMs: number;
    outMs: number;
  };
};
export type TourTrack = {
  storagePath: string;
  durationMs: number;
  title: string;
  description: string;
  narration: string;
  audioDescription: string;
  captions: TourCaption[];
  cues: TourCameraCue[];
};
export type NarratedTourStop = {
  cameraSequence?: CameraSequencePlan;
  cameraSequenceError?: string;
  id: string;
  sequence: number;
  buildingId: string;
  scanId: string;
  floorId: string;
  modelId: string;
  sweepId: string;
  rotationX: number;
  rotationY: number;
  roomId?: string;
  oppositeViewpoint?: {
    sweepId: string;
    rotationX: number;
    rotationY: number;
  };
  equipmentId?: string;
  locationStatus?: "verified" | "pending";
  locationPendingReason?: string;
  camera?: {
    transitionDurationMs: number;
    pauseMs: number;
  } & TourCameraPlan;
  tracks: Partial<Record<TourLanguage, TourTrack>>;
};
export type NarratedTour = {
  id: string;
  versionId: string;
  mode: NarratedTourMode;
  modelId: string;
  scanId: string;
  stops: NarratedTourStop[];
};
export type NarratedTourPhase =
  | "idle"
  | "navigating"
  | "pending-location"
  | "content-pending"
  | "loading-audio"
  | "narrating"
  | "paused"
  | "awaiting-play"
  | "silent"
  | "completed"
  | "error"
  | "exited";
export type NarratedTourSnapshot = {
  phase: NarratedTourPhase;
  index: number;
  language: TourLanguage;
  currentMs: number;
  durationMs: number | null;
  caption: string;
  error: string | null;
  muted: boolean;
  volume: number;
  captionsVisible: boolean;
};

export function tourLocale(language: string): TourLanguage {
  const base = language.toLowerCase().split("-")[0];
  if (base === "es") return "es-US";
  if (base === "fr") return "fr-FR";
  if (base === "ar") return "ar";
  if (base === "zh") return "zh-CN";
  if (base === "ja") return "ja-JP";
  if (base === "pt") return "pt-BR";
  return "en-US";
}

export function knownTourDuration(
  tour: NarratedTour,
  language: TourLanguage,
): number | null {
  const durations = tour.stops.map((stop) => stop.tracks[language]?.durationMs);
  return durations.length > 0 &&
    durations.every((duration) => Number.isFinite(duration) && duration! > 0)
    ? durations.reduce<number>((sum, duration) => sum + (duration || 0), 0)
    : null;
}

export function hasVerifiedNarratedLocation(stop: NarratedTourStop): boolean {
  return (
    stop.locationStatus !== "pending" &&
    Boolean(stop.sweepId.trim()) &&
    Boolean(stop.floorId) &&
    Number.isFinite(stop.rotationX) &&
    Number.isFinite(stop.rotationY) &&
    Math.abs(stop.rotationX) <= 90 &&
    Math.abs(stop.rotationY) <= 360
  );
}

export function validateNarratedTour(
  tour: NarratedTour,
  scanId: string,
  modelId: string,
  language: TourLanguage,
): string[] {
  const errors: string[] = [];
  if (tour.scanId !== scanId || tour.modelId !== modelId)
    errors.push("The tour does not belong to the active Matterport scan.");
  if (!tour.stops.length) errors.push("No published stops are available.");
  for (const [index, stop] of tour.stops.entries()) {
    if (
      stop.sequence !== index + 1 ||
      stop.scanId !== scanId ||
      stop.modelId !== modelId ||
      !hasVerifiedNarratedLocation(stop)
    )
      errors.push(`Stop ${index + 1} has no verified location.`);
    const track = stop.tracks[language];
    if (
      !track?.storagePath ||
      !Number.isFinite(track.durationMs) ||
      track.durationMs <= 0
    )
      errors.push(`Stop ${index + 1} has no approved ${language} audio.`);
    else if (
      !track.captions.length ||
      track.captions.some(
        (cue) =>
          !cue.text.trim() ||
          cue.startMs < 0 ||
          cue.endMs <= cue.startMs ||
          cue.endMs > track.durationMs,
      ) ||
      track.cues.some(
        (cue) => cue.atMs > track.durationMs || !validTourCameraCue(cue),
      )
    )
      errors.push(`Stop ${index + 1} has invalid captions or camera cues.`);
  }
  return errors;
}
