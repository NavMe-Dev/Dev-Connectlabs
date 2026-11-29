import { destinationLookAround } from "./destination-look-around";

export type TourPlaybackPhase =
  "ready" | "traveling" | "exploring" | "paused" | "complete" | "error";

export type TourTravelProgress = { point: number; total: number };
export type TourNavigationContext = {
  isCurrent: () => boolean;
  onProgress: (progress: TourTravelProgress) => void;
};
export type TourLookAroundContext = {
  isCurrent: () => boolean;
  degrees: number;
  onProgress: (degrees: number) => void;
};
export type TourPlaybackOptions = {
  stopIds: string[];
  resetKey: string;
  navigate: (id: string, context: TourNavigationContext) => Promise<boolean>;
  durationFor: (id: string) => number;
  lookAround?: (id: string, context: TourLookAroundContext) => Promise<boolean>;
  reducedMotion: boolean;
};
export type TourPlaybackSnapshot = {
  index: number;
  phase: TourPlaybackPhase;
  remainingMs: number;
  elapsedMs: number;
  totalMs: number;
  stopDurationMs: number;
  travelProgress: TourTravelProgress;
  lookingAround: boolean;
};

type PlaybackClock = {
  now: () => number;
  schedule: (callback: () => void, delay: number) => unknown;
  cancel: (timer: unknown) => void;
};

const defaultClock: PlaybackClock = {
  now: () => performance.now(),
  schedule: (callback, delay) => setTimeout(callback, delay),
  cancel: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

function stopDuration(value: number) {
  return Number.isFinite(value)
    ? Math.max(1000, Math.min(180000, value))
    : 15000;
}

// This clock counts time at destinations only. Travel has its own point
// progress, since actual SDK movement cannot be estimated reliably in seconds.
export function createTourPlayback(
  options: TourPlaybackOptions,
  clock: PlaybackClock = defaultClock,
) {
  let ids = [...new Set(options.stopIds)];
  let resetKey = options.resetKey;
  let reducedMotion = options.reducedMotion;
  const lookAroundMs =
    destinationLookAround.durationMs + destinationLookAround.settleMs;
  const durationFor = (id: string) =>
    Math.max(
      stopDuration(options.durationFor(id)),
      options.lookAround && !reducedMotion ? lookAroundMs : 0,
    );
  let durations = ids.map(durationFor);
  let generation = 0;
  let timer: unknown;
  let dwellStartedAt = 0;
  let dwellRemainingAtStart = 0;
  let awaitingArrival = false;
  let automatic = false;
  const emptyRotation = () => ({
    degrees: 0,
    complete: !options.lookAround,
    pending: undefined as Promise<void> | undefined,
  });
  let rotation = emptyRotation();
  const listeners = new Set<() => void>();
  const total = () => durations.reduce((sum, duration) => sum + duration, 0);
  let snapshot: TourPlaybackSnapshot = {
    index: -1,
    phase: "ready",
    remainingMs: durations[0] || 0,
    elapsedMs: 0,
    totalMs: total(),
    stopDurationMs: durations[0] || 0,
    travelProgress: { point: 0, total: 0 },
    lookingAround: false,
  };
  const publish = (next: Partial<TourPlaybackSnapshot>) => {
    snapshot = { ...snapshot, ...next };
    for (const listener of listeners) listener();
  };
  const clearTimer = () => {
    if (timer !== undefined) clock.cancel(timer);
    timer = undefined;
  };
  const invalidate = () => {
    generation++;
    clearTimer();
  };
  const elapsedBefore = (index: number) =>
    durations
      .slice(0, Math.max(0, index))
      .reduce((sum, value) => sum + value, 0);
  const remainingOnClock = () =>
    Math.max(0, dwellRemainingAtStart - (clock.now() - dwellStartedAt));
  const additionalViewingMs = () =>
    Math.max(0, snapshot.stopDurationMs - lookAroundMs);
  const remainingNow = () => {
    const rotationRemaining =
      rotation.complete || reducedMotion
        ? 0
        : Math.max(
            100,
            ((destinationLookAround.degrees - rotation.degrees) /
              destinationLookAround.degrees) *
              destinationLookAround.durationMs,
          ) + additionalViewingMs();
    return Math.max(rotationRemaining, remainingOnClock());
  };

  const tick = () => {
    if (snapshot.phase !== "exploring") return;
    const remainingMs = remainingNow();
    publish({
      remainingMs,
      elapsedMs:
        elapsedBefore(snapshot.index) + snapshot.stopDurationMs - remainingMs,
    });
    if (remainingMs <= 0) {
      clearTimer();
      if (snapshot.index + 1 < ids.length) void move(snapshot.index + 1, true);
      else {
        automatic = false;
        publish({ phase: "complete", remainingMs: 0, elapsedMs: total() });
      }
      return;
    }
    const token = generation;
    timer = clock.schedule(
      () => {
        timer = undefined;
        if (generation === token) tick();
      },
      Math.min(100, remainingMs),
    );
  };
  function startLookAround() {
    const lookAround = options.lookAround;
    if (!lookAround || rotation.complete || reducedMotion) return;
    const state = rotation;
    const token = generation;
    const id = ids[snapshot.index];
    const previous = state.pending;
    const isCurrent = () => generation === token && rotation === state;
    // A cancelled SDK segment may still finish. Wait for it to report its
    // progress before resuming so that segment is not repeated.
    state.pending = (async () => {
      if (previous) await previous;
      if (!isCurrent()) return;
      let complete = state.degrees >= destinationLookAround.degrees;
      if (!complete) {
        try {
          complete = await lookAround(id, {
            isCurrent,
            degrees: state.degrees,
            onProgress: (degrees) => {
              if (rotation !== state || !Number.isFinite(degrees)) return;
              state.degrees = Math.min(
                destinationLookAround.degrees,
                Math.max(state.degrees, degrees),
              );
            },
          });
        } catch {
          complete = false;
        }
      }
      if (!isCurrent()) return;
      clearTimer();
      if (!complete) {
        automatic = false;
        publish({ phase: "error", lookingAround: false });
        return;
      }
      state.complete = true;
      dwellRemainingAtStart = Math.max(
        remainingOnClock(),
        additionalViewingMs(),
      );
      dwellStartedAt = clock.now();
      publish({ lookingAround: false });
      tick();
    })();
  }
  const beginDwell = () => {
    clearTimer();
    dwellStartedAt = clock.now();
    dwellRemainingAtStart = snapshot.remainingMs;
    publish({ phase: "exploring", lookingAround: !rotation.complete });
    startLookAround();
    tick();
  };

  async function move(
    index: number,
    autoplay: boolean,
    resumeRemainingMs?: number,
  ) {
    if (!Number.isInteger(index) || !ids[index]) return;
    invalidate();
    if (resumeRemainingMs === undefined) rotation = emptyRotation();
    automatic = autoplay && !reducedMotion;
    awaitingArrival = true;
    const token = generation;
    const id = ids[index];
    const remainingMs =
      resumeRemainingMs === undefined
        ? durations[index]
        : Math.max(0, Math.min(durations[index], resumeRemainingMs));
    publish({
      index,
      phase: "traveling",
      remainingMs,
      stopDurationMs: durations[index],
      elapsedMs: elapsedBefore(index) + durations[index] - remainingMs,
      travelProgress: { point: 0, total: 0 },
      lookingAround: false,
    });
    const isCurrent = () => token === generation;
    let success = false;
    try {
      success = await options.navigate(id, {
        isCurrent,
        onProgress: (progress) => {
          if (
            !isCurrent() ||
            !Number.isFinite(progress.point) ||
            !Number.isFinite(progress.total)
          )
            return;
          const count = Math.max(0, Math.floor(progress.total));
          publish({
            travelProgress: {
              point: Math.min(count, Math.max(0, Math.floor(progress.point))),
              total: count,
            },
          });
        },
      });
    } catch {
      success = false;
    }
    if (!isCurrent()) return;
    if (!success) {
      automatic = false;
      publish({ phase: "error" });
      return;
    }
    awaitingArrival = false;
    if (automatic) beginDwell();
    else publish({ phase: "paused" });
  }

  function pause(requireArrival = false) {
    if (requireArrival && snapshot.phase === "paused" && snapshot.index >= 0) {
      invalidate();
      awaitingArrival = true;
      return;
    }
    if (snapshot.phase !== "exploring" && snapshot.phase !== "traveling")
      return;
    const remainingMs =
      snapshot.phase === "exploring" ? remainingNow() : snapshot.remainingMs;
    invalidate();
    if (requireArrival) awaitingArrival = true;
    automatic = false;
    publish({
      phase: "paused",
      lookingAround: false,
      remainingMs,
      elapsedMs:
        elapsedBefore(snapshot.index) + snapshot.stopDurationMs - remainingMs,
    });
  }

  function stop() {
    invalidate();
    awaitingArrival = false;
    automatic = false;
    rotation = emptyRotation();
    publish({
      index: -1,
      phase: "ready",
      remainingMs: durations[0] || 0,
      elapsedMs: 0,
      stopDurationMs: durations[0] || 0,
      travelProgress: { point: 0, total: 0 },
      lookingAround: false,
    });
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    configure: (
      next: Pick<TourPlaybackOptions, "stopIds" | "resetKey" | "reducedMotion">,
    ) => {
      const nextIds = [...new Set(next.stopIds)];
      const changed =
        resetKey !== next.resetKey ||
        ids.length !== nextIds.length ||
        ids.some((id, index) => id !== nextIds[index]);
      const motionChanged = reducedMotion !== next.reducedMotion;
      if (motionChanged && next.reducedMotion) pause();
      reducedMotion = next.reducedMotion;
      if (changed) {
        resetKey = next.resetKey;
        ids = nextIds;
        durations = ids.map(durationFor);
        stop();
        publish({ totalMs: total() });
      } else if (motionChanged && options.lookAround) {
        durations = ids.map(durationFor);
        const stopDurationMs = durations[Math.max(0, snapshot.index)] || 0;
        const spent = Math.min(
          stopDurationMs,
          snapshot.stopDurationMs - snapshot.remainingMs,
        );
        publish({
          stopDurationMs,
          remainingMs: stopDurationMs - spent,
          elapsedMs: elapsedBefore(snapshot.index) + spent,
          totalMs: total(),
        });
      }
    },
    start: () => move(0, true),
    pause,
    resume: () => {
      if (snapshot.phase !== "paused" || snapshot.index < 0 || reducedMotion)
        return;
      automatic = true;
      if (awaitingArrival)
        return move(snapshot.index, true, snapshot.remainingMs);
      beginDwell();
    },
    next: () => move(snapshot.index + 1, true),
    previous: () => move(snapshot.index - 1, true),
    goTo: (index: number) => move(index, true),
    stop,
    retry: () => {
      if (snapshot.phase === "error") return move(snapshot.index, true);
    },
    dispose: () => {
      invalidate();
      listeners.clear();
    },
  };
}
