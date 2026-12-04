import type { NarrationDriver } from "./guided-tour-controller";

/** Timed, silent playback for tours awaiting approved prerecorded audio. */
export function createTextTourNarrator(): NarrationDriver {
  let duration = 6000;
  let remaining = duration;
  let started = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let resolveCurrent: (() => void) | null = null;

  function pause() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
      remaining = Math.max(0, remaining - (Date.now() - started));
    }
    resolveCurrent?.();
    resolveCurrent = null;
  }
  function stop() {
    pause();
    remaining = duration;
  }
  function play() {
    pause();
    if (remaining <= 0) return Promise.resolve();
    started = Date.now();
    return new Promise<void>((resolve) => {
      resolveCurrent = resolve;
      timer = setTimeout(() => {
        timer = null;
        remaining = 0;
        resolveCurrent = null;
        resolve();
      }, remaining);
    });
  }
  return {
    async prepare(track, _language, callbacks) {
      stop();
      const words = (track.description || track.narration || "")
        .trim()
        .split(/\s+/u)
        .filter(Boolean).length;
      duration = Math.max(
        4000,
        Math.min(30000, track.durationMs || words * 350),
      );
      remaining = duration;
      callbacks.onCaption("");
    },
    play,
    getTimingSource: () => "text",
    getDurationMs: () => duration,
    pause,
    resume: play,
    stop,
    setMuted() {},
    setVolume() {},
    dispose: stop,
  };
}
