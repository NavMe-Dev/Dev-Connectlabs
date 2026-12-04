import {
  createCameraSequenceProgress,
  skipCameraSequenceAction,
  type CameraSequenceProgress,
  type CameraNarrationTimeline,
} from "./guided-camera-sequence";
export type CameraSequencePlayback = {
  progress: CameraSequenceProgress;
  isCurrent: () => boolean;
  getNarrationMs: () => number;
  isNarrationComplete: () => boolean;
  getNarrationDurationMs: () => number;
  withoutVoice: () => boolean;
  narrationTimeline?: CameraNarrationTimeline;
  onAction: () => void;
};
import {
  hasVerifiedNarratedLocation,
  knownTourDuration,
  type NarratedTour,
  type NarratedTourPhase,
  type NarratedTourSnapshot,
  type NarratedTourStop,
  type TourCameraCue,
  type TourLanguage,
  type TourTrack,
} from "./narrated-tour";

export type NarrationCallbacks = {
  isCurrent: () => boolean;
  onCaption: (caption: string) => void;
  onProgress: (currentMs: number) => void;
  onCue: (cue: TourCameraCue) => Promise<boolean>;
  /** Keep a timed subject's prepared voice stable for the whole storytelling stop. */
  lockVoiceProfile?: boolean;
};

// The controller owns one narration driver. A browser voice preview and an
// approved recorded track implement the same contract; neither starts a
// second Matterport viewer or chooses a location on its own.
export type NarrationDriver = {
  prepare: (
    track: TourTrack,
    language: TourLanguage,
    callbacks: NarrationCallbacks,
  ) => Promise<void>;
  play: () => Promise<void>;
  /** Measured for audio files; estimated for device speech. */
  getDurationMs?: () => number | null;
  getVoiceProfile?: () => CameraNarrationTimeline["profile"] | null;
  getTimingSource?: () => "browser-speech" | "recorded" | "text";
  pause: () => void;
  resume: () => Promise<void>;
  stop: () => void;
  setMuted: (muted: boolean) => void;
  setVolume: (volume: number) => void;
  dispose: () => void;
};

type TourEvent =
  | "guided_tour_started"
  | "guided_tour_language_selected"
  | "guided_tour_stop_arrived"
  | "guided_tour_narration_started"
  | "guided_tour_narration_completed"
  | "guided_tour_stop_completed"
  | "guided_tour_stop_skipped"
  | "guided_tour_paused"
  | "guided_tour_resumed"
  | "guided_tour_completed"
  | "guided_tour_exited"
  | "guided_tour_error";

export function createGuidedTourController({
  tour,
  language,
  narrator,
  navigate,
  cameraCue,
  cameraOrbit,
  cameraSequence,
  onEvent,
}: {
  tour: NarratedTour;
  language: TourLanguage;
  narrator: NarrationDriver;
  navigate: (
    stop: NarratedTourStop,
    isCurrent: () => boolean,
  ) => Promise<boolean>;
  cameraCue: (cue: TourCameraCue, isCurrent: () => boolean) => Promise<boolean>;
  cameraOrbit?: (
    stop: NarratedTourStop,
    durationMs: number,
    getProgress: () => number,
    onProgress: (degrees: number) => void,
    isCurrent: () => boolean,
    cue?: TourCameraCue,
    getNarrationMs?: () => number,
  ) => Promise<boolean>;
  cameraSequence?: (
    stop: NarratedTourStop,
    playback: CameraSequencePlayback,
  ) => Promise<"complete" | "interrupted" | "error">;
  onEvent?: (event: TourEvent, stop?: NarratedTourStop) => void;
}) {
  let generation = 0;
  let playbackRun = 0;
  let arrived = false;
  let prepared = false;
  let voiceDisabled = false;
  let disposed = false;
  let orbitDegrees = 0;
  let orbitStopGeneration = 0;
  let voiceCompleted = false;
  let sequenceProgress = createCameraSequenceProgress();
  let cameraFailed = false;
  let cancelOrbitWait: (() => void) | null = null;
  const listeners = new Set<() => void>();
  let snapshot: NarratedTourSnapshot = {
    phase: "idle",
    index: -1,
    language,
    currentMs: 0,
    durationMs: knownTourDuration(tour, language),
    caption: "",
    error: null,
    muted: false,
    volume: 1,
    captionsVisible: true,
  };
  const publish = (update: Partial<NarratedTourSnapshot>) => {
    snapshot = { ...snapshot, ...update };
    listeners.forEach((listener) => listener());
  };
  const current = () => tour.stops[snapshot.index];
  const isCurrent = (token: number) =>
    !disposed && generation === token && snapshot.phase !== "exited";
  const invalidate = () => {
    generation++;
    playbackRun++;
    cancelOrbitWait?.();
    cancelOrbitWait = null;
    prepared = false;
    narrator.stop();
  };
  const fail = (message: string) => {
    narrator.stop();
    onEvent?.("guided_tour_error", current());
    publish({ phase: "error", error: message, caption: "" });
  };

  async function narrate(token: number, stayPaused = false) {
    const stop = current();
    const track = stop?.tracks[snapshot.language];
    if (
      !stop ||
      !track ||
      (!track.narration.trim() &&
        !track.storagePath &&
        !(narrator.getTimingSource?.() === "text" && track.description.trim()))
    ) {
      narrator.stop();
      publish({
        phase: "content-pending",
        currentMs: 0,
        caption: "",
        error: null,
      });
      return;
    }
    publish({ phase: "loading-audio", currentMs: 0, caption: "", error: null });
    const callbacks: NarrationCallbacks = {
      ...(stop.cameraSequence?.actions.some(
        (action) => action.cueTimings !== undefined,
      )
        ? { lockVoiceProfile: true }
        : {}),
      isCurrent: () => isCurrent(token),
      onCaption: (caption) => {
        if (isCurrent(token)) publish({ caption });
      },
      onProgress: (currentMs) => {
        if (isCurrent(token)) publish({ currentMs });
      },
      onCue: (cue) => cameraCue(cue, () => isCurrent(token)),
    };
    try {
      await narrator.prepare(track, snapshot.language, callbacks);
      if (!isCurrent(token)) return;
      prepared = true;
      if (stayPaused || snapshot.phase === "paused") {
        publish({ phase: "paused" });
        return;
      }
      await playPrepared(token);
    } catch (error) {
      if (isCurrent(token))
        fail(
          error instanceof Error
            ? error.message
            : "Narration could not be loaded.",
        );
    }
  }

  async function playPrepared(token: number, resume = false) {
    const run = ++playbackRun;
    const stop = current();
    if (!stop) return;
    const progress = sequenceProgress;
    cameraFailed = false;
    publish({ phase: "awaiting-play", error: null });
    const active = () =>
      isCurrent(token) && run === playbackRun && snapshot.phase === "narrating";
    try {
      const voice =
        voiceDisabled || voiceCompleted
          ? Promise.resolve()
          : resume
            ? narrator.resume()
            : narrator.play();
      await Promise.resolve();
      if (!isCurrent(token) || run !== playbackRun) return;
      publish({ phase: "narrating", error: null });
      onEvent?.(
        resume ? "guided_tour_resumed" : "guided_tour_narration_started",
        stop,
      );
      const orbitStop = orbitStopGeneration;
      const orbitDurationMs =
        narrator.getDurationMs?.() ||
        stop.tracks[snapshot.language]?.durationMs ||
        30_000;
      const preparedProfile = narrator.getVoiceProfile?.();
      const camera =
        stop.cameraSequence && cameraSequence
          ? cameraSequence(stop, {
              progress,
              isCurrent: active,
              getNarrationMs: () => snapshot.currentMs,
              isNarrationComplete: () => voiceDisabled || voiceCompleted,
              getNarrationDurationMs: () =>
                narrator.getDurationMs?.() ||
                stop.tracks[snapshot.language]?.durationMs ||
                30_000,
              withoutVoice: () => voiceDisabled,
              narrationTimeline:
                narrator.getTimingSource?.() === "browser-speech"
                  ? {
                      source: "browser-speech",
                      language: snapshot.language,
                      profile: preparedProfile || "female",
                    }
                  : preparedProfile
                    ? { language: snapshot.language, profile: preparedProfile }
                    : undefined,
              onAction: () => {
                if (sequenceProgress === progress && active())
                  publish({ error: null });
              },
            }).then((result) => result === "complete")
          : cameraOrbit
            ? cameraOrbit(
                stop,
                orbitDurationMs,
                () => orbitDegrees,
                (degrees) => {
                  if (orbitStop === orbitStopGeneration)
                    orbitDegrees = Math.max(orbitDegrees, degrees);
                },
                active,
                stop.tracks[snapshot.language]?.cues[0],
                () => snapshot.currentMs,
              )
            : Promise.resolve(true);
      const cameraDone = camera.then((done) => {
        if (!done && active()) {
          cameraFailed = true;
          narrator.pause();
          throw new Error(
            progress.error ||
              "The camera action could not finish. Retry or skip this action.",
          );
        }
      });
      const narrationDone = voice.then(() => {
        if (isCurrent(token) && run === playbackRun) voiceCompleted = true;
      });
      const cancelled = new Promise<void>((resolve) => {
        cancelOrbitWait = resolve;
      });
      await Promise.race([Promise.all([narrationDone, cameraDone]), cancelled]);
      if (
        !isCurrent(token) ||
        run !== playbackRun ||
        snapshot.phase !== "narrating"
      )
        return;
      cancelOrbitWait = null;
      onEvent?.("guided_tour_narration_completed", stop);
      onEvent?.("guided_tour_stop_completed", stop);
      if (snapshot.index + 1 < tour.stops.length)
        await move(snapshot.index + 1, "automatic");
      else {
        onEvent?.("guided_tour_completed", stop);
        publish({
          phase: "completed",
          caption: "",
          currentMs: trackDuration(),
        });
      }
    } catch (error) {
      if (!isCurrent(token) || run !== playbackRun) return;
      cancelOrbitWait = null;
      if (error instanceof DOMException && error.name === "NotAllowedError")
        publish({
          phase: "awaiting-play",
          error: "Tap Play Voice to start narration.",
        });
      else if (cameraFailed) {
        onEvent?.("guided_tour_error", current());
        publish({
          phase: "error",
          error:
            error instanceof Error ? error.message : "Camera sequence failed.",
          caption: "",
        });
      } else
        fail(
          error instanceof Error ? error.message : "Narration playback failed.",
        );
    }
  }
  const trackDuration = () =>
    current()?.tracks[snapshot.language]?.durationMs || 0;

  async function move(index: number, reason: "start" | "manual" | "automatic") {
    const stop = tour.stops[index];
    if (!stop || disposed) return;
    const previous = current();
    const previousPhase = snapshot.phase;
    invalidate();
    arrived = false;
    orbitStopGeneration++;
    orbitDegrees = 0;
    sequenceProgress = createCameraSequenceProgress();
    cameraFailed = false;
    voiceCompleted = false;
    const token = generation;
    publish({
      phase: "navigating",
      index,
      currentMs: 0,
      caption: "",
      error: null,
    });
    if (reason === "start") onEvent?.("guided_tour_started", stop);
    if (
      reason === "manual" &&
      previous &&
      previous.id !== stop.id &&
      !["idle", "completed", "exited"].includes(previousPhase)
    )
      onEvent?.("guided_tour_stop_skipped", previous);
    if (!hasVerifiedNarratedLocation(stop)) {
      publish({ phase: "pending-location" });
      return;
    }
    try {
      const reached = await navigate(stop, () => isCurrent(token));
      if (!isCurrent(token)) return;
      if (!reached) {
        fail("The saved Matterport location could not be reached.");
        return;
      }
      arrived = true;
      onEvent?.("guided_tour_stop_arrived", stop);
      if (voiceDisabled && stop.cameraSequence) await playPrepared(token);
      else if (voiceDisabled) publish({ phase: "silent", caption: "" });
      else await narrate(token);
    } catch (error) {
      if (isCurrent(token))
        fail(
          error instanceof Error
            ? error.message
            : "The saved Matterport location could not be reached.",
        );
    }
  }

  function pause() {
    if (!["navigating", "narrating", "loading-audio"].includes(snapshot.phase))
      return;
    playbackRun++;
    cancelOrbitWait?.();
    cancelOrbitWait = null;
    narrator.pause();
    if (snapshot.phase === "navigating" || snapshot.phase === "loading-audio") {
      invalidate();
      if (snapshot.phase === "navigating") arrived = false;
    }
    publish({ phase: "paused" });
    onEvent?.("guided_tour_paused", current());
  }
  async function resume() {
    if (snapshot.phase !== "paused" && snapshot.phase !== "awaiting-play")
      return;
    if (!arrived) {
      await move(snapshot.index, "automatic");
      return;
    }
    if (voiceDisabled && current()?.cameraSequence) {
      await playPrepared(generation, true);
      return;
    }
    if (!prepared) {
      await narrate(generation);
      return;
    }
    await playPrepared(generation, snapshot.phase === "paused");
  }
  async function changeLanguage(next: TourLanguage) {
    if (disposed || snapshot.phase === "exited" || next === snapshot.language)
      return;
    const previousPhase = snapshot.phase;
    // Navigation has no narration to cancel. Let the in-flight arrival finish
    // and prepare the newly selected language there, without a second move.
    if (!arrived && previousPhase === "navigating") {
      publish({
        language: next,
        durationMs: knownTourDuration(tour, next),
        caption: "",
        currentMs: 0,
        error: null,
      });
      onEvent?.("guided_tour_language_selected", current());
      return;
    }
    // A paused arrival stays paused until the visitor resumes it.
    if (!arrived && previousPhase === "paused") {
      publish({
        language: next,
        durationMs: knownTourDuration(tour, next),
        caption: "",
        currentMs: 0,
        error: null,
      });
      onEvent?.("guided_tour_language_selected", current());
      return;
    }
    invalidate();
    voiceCompleted = false;
    publish({
      language: next,
      durationMs: knownTourDuration(tour, next),
      caption: "",
      currentMs: 0,
      error: null,
    });
    onEvent?.("guided_tour_language_selected", current());
    if (snapshot.index < 0 || snapshot.phase === "completed") return;
    if (!arrived) await move(snapshot.index, "automatic");
    else if (voiceDisabled && current()?.cameraSequence) {
      if (previousPhase === "paused") publish({ phase: "paused" });
      else await playPrepared(generation);
    } else if (voiceDisabled) publish({ phase: "silent" });
    else await narrate(generation, previousPhase === "paused");
  }
  function exit() {
    if (disposed || snapshot.phase === "exited") return;
    invalidate();
    onEvent?.("guided_tour_exited", current());
    publish({ phase: "exited", caption: "", error: null });
  }
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start: () => move(0, "start"),
    startWithoutVoice: () => {
      voiceDisabled = true;
      return move(0, "start");
    },
    next: () => move(snapshot.index + 1, "manual"),
    previous: () => move(snapshot.index - 1, "manual"),
    goTo: (index: number) => move(index, "manual"),
    replay: () => move(Math.max(0, snapshot.index), "manual"),
    pause,
    resume,
    playVoice: resume,
    retry: async () => {
      if (!arrived) return move(Math.max(0, snapshot.index), "automatic");
      if (cameraFailed && (prepared || voiceDisabled))
        return playPrepared(generation, true);
      invalidate();
      voiceCompleted = false;
      return narrate(generation);
    },
    skipAction: async () => {
      if (!arrived || !current()?.cameraSequence) return;
      playbackRun++;
      cancelOrbitWait?.();
      cancelOrbitWait = null;
      narrator.pause();
      skipCameraSequenceAction(sequenceProgress);
      return playPrepared(generation, true);
    },
    canSkipAction: () => arrived && Boolean(current()?.cameraSequence),
    skipStop: () => {
      if (tour.stops[snapshot.index + 1])
        return move(snapshot.index + 1, "manual");
      if (
        current() &&
        !["idle", "completed", "exited"].includes(snapshot.phase)
      )
        onEvent?.("guided_tour_stop_skipped", current());
      invalidate();
      publish({ phase: "completed", caption: "", error: null });
    },
    changeLanguage,
    continueWithoutVoice: () => {
      voiceDisabled = true;
      playbackRun++;
      cancelOrbitWait?.();
      cancelOrbitWait = null;
      narrator.stop();
      voiceCompleted = true;
      if (arrived && current()?.cameraSequence) {
        void playPrepared(generation);
        return;
      }
      publish({
        phase: arrived ? "silent" : "pending-location",
        caption: "",
        error: null,
      });
    },
    setMuted: (muted: boolean) => {
      narrator.setMuted(muted);
      publish({ muted });
    },
    setVolume: (volume: number) => {
      const safe = Math.max(0, Math.min(1, volume));
      narrator.setVolume(safe);
      publish({ volume: safe });
    },
    setCaptionsVisible: (captionsVisible: boolean) =>
      publish({ captionsVisible }),
    exit,
    dispose: () => {
      exit();
      disposed = true;
      narrator.dispose();
      listeners.clear();
    },
  };
}
