import type {
  NarrationCallbacks,
  NarrationDriver,
} from "./guided-tour-controller";
import type { TourLanguage, TourTrack } from "./narrated-tour";

export function createRecordedTourNarrator(
  resolveUrl: (storagePath: string) => Promise<string>,
  providedAudio?: HTMLAudioElement,
): NarrationDriver {
  let audio: HTMLAudioElement | undefined;
  let track: TourTrack | null = null;
  let callbacks: NarrationCallbacks | null = null;
  let cueIndex = 0;
  let cuePending: Promise<void> | null = null;
  let ended = false;
  let token = 0;
  let pending: Promise<void> | null = null;
  let resolvePending: (() => void) | null = null;
  let rejectPending: ((error: Error) => void) | null = null;

  function settle(error?: Error) {
    if (error) rejectPending?.(error);
    else resolvePending?.();
    resolvePending = null;
    rejectPending = null;
    pending = null;
  }
  function stop() {
    token++;
    audio?.pause();
    audio?.removeAttribute("src");
    audio?.load();
    cueIndex = 0;
    cuePending = null;
    ended = false;
    settle();
    callbacks?.onCaption("");
  }
  function drainCues() {
    if (!audio || !track || !callbacks || cuePending || !callbacks.isCurrent())
      return;
    const cue = track.cues[cueIndex];
    if (!cue || cue.atMs > audio.currentTime * 1000 + 25) {
      if (ended) {
        if (cue)
          settle(
            new Error("The narration ended before an approved camera cue."),
          );
        else settle();
      }
      return;
    }
    const currentToken = token;
    cuePending = callbacks
      .onCue(cue)
      .then((success) => {
        if (currentToken !== token) return;
        cuePending = null;
        if (!success) {
          audio?.pause();
          settle(new Error("Camera movement could not finish."));
          return;
        }
        cueIndex++;
        drainCues();
      })
      .catch(() => {
        if (currentToken !== token) return;
        cuePending = null;
        audio?.pause();
        settle(new Error("Camera movement could not finish."));
      });
  }
  const onTime = () => {
    if (!audio || !track || !callbacks?.isCurrent()) return;
    const currentMs = Math.max(0, audio.currentTime * 1000);
    callbacks.onProgress(currentMs);
    callbacks.onCaption(
      track.captions.find(
        (cue) => cue.startMs <= currentMs && currentMs < cue.endMs,
      )?.text || "",
    );
    drainCues();
  };
  const onEnded = () => {
    ended = true;
    onTime();
    drainCues();
  };
  const onError = () => {
    if (pending)
      settle(
        new Error("Narration could not be loaded. Retry or skip this stop."),
      );
  };
  function player() {
    if (!audio) {
      // React may retry a suspended initial render. Allocate browser resources
      // only when a visitor prepares playback, then reuse them for this session.
      audio = providedAudio || new Audio();
      audio.preload = "metadata";
      audio.addEventListener("timeupdate", onTime);
      audio.addEventListener("ended", onEnded);
      audio.addEventListener("error", onError);
    }
    return audio;
  }

  async function play() {
    if (!track || !callbacks) throw new Error("Narration is not ready.");
    const currentToken = token;
    if (!pending)
      pending = new Promise<void>((resolve, reject) => {
        resolvePending = resolve;
        rejectPending = reject;
      });
    const completion = pending;
    try {
      await player().play();
      if (currentToken !== token) return completion;
      drainCues();
    } catch (error) {
      const failure =
        error instanceof Error
          ? error
          : new Error("Narration playback was blocked.");
      // A language/voice switch can replace the pending recording while the
      // browser is still deciding whether to allow the previous play request.
      if (currentToken === token) settle();
      throw failure;
    }
    return completion;
  }
  return {
    async prepare(
      nextTrack: TourTrack,
      _language: TourLanguage,
      nextCallbacks,
    ) {
      stop();
      if (!nextTrack.storagePath)
        throw new Error("No approved audio is available for this stop.");
      const currentToken = token;
      const url = await resolveUrl(nextTrack.storagePath);
      if (currentToken !== token) return;
      track = nextTrack;
      callbacks = nextCallbacks;
      const element = player();
      element.src = url;
      element.currentTime = 0;
    },
    play,
    getDurationMs: () => track?.durationMs || null,
    pause: () => audio?.pause(),
    resume: play,
    stop,
    setMuted: (muted) => {
      player().muted = muted;
    },
    setVolume: (volume) => {
      player().volume = volume;
    },
    dispose: () => {
      stop();
      audio?.removeEventListener("timeupdate", onTime);
      audio?.removeEventListener("ended", onEnded);
      audio?.removeEventListener("error", onError);
    },
  };
}
