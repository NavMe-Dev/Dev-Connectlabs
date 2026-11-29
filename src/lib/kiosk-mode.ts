export const KIOSK_IDLE_MS = 180_000;
export const VIEWER_ACTIVITY_EVENT = "connectlabs:viewer-activity";
export const KIOSK_RESET_EVENT = "connectlabs:kiosk-reset";

export function isKioskMode(
  search = typeof window === "undefined" ? "" : window.location.search,
) {
  return new URLSearchParams(search).get("kiosk") === "1";
}

export function kioskRestartUrl(
  search = typeof window === "undefined" ? "" : window.location.search,
) {
  const previous = new URLSearchParams(search);
  const clean = new URLSearchParams();
  if (previous.get("kiosk") === "1") clean.set("kiosk", "1");
  if (previous.get("tourPreview") === "1") clean.set("tourPreview", "1");
  const version = previous.get("v");
  if (version) clean.set("v", version);
  const query = clean.toString();
  return `/experience${query ? `?${query}` : ""}`;
}

/** One inactivity deadline. Backgrounding defers work, never the deadline. */
export function createKioskIdleController({
  onIdle,
  now = () => performance.now(),
  schedule = (callback, delay) => globalThis.setTimeout(callback, delay),
  cancel = (timer) => globalThis.clearTimeout(timer),
  timeoutMs = KIOSK_IDLE_MS,
}: {
  onIdle: () => void;
  now?: () => number;
  schedule?: (
    callback: () => void,
    delay: number,
  ) => ReturnType<typeof setTimeout>;
  cancel?: (timer: ReturnType<typeof setTimeout>) => void;
  timeoutMs?: number;
}) {
  let deadline = now() + timeoutMs;
  let paused = false;
  let armed = true;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function clear() {
    if (timer !== undefined) cancel(timer);
    timer = undefined;
  }
  function check() {
    timer = undefined;
    if (disposed || paused || !armed) return;
    const left = deadline - now();
    if (left > 0) timer = schedule(check, left);
    else {
      armed = false;
      onIdle();
    }
  }
  timer = schedule(check, timeoutMs);

  return {
    activity() {
      if (disposed || paused || !armed) return;
      // A throttled browser timer must not let the next person's first touch
      // extend an expired session and reveal the previous visitor's details.
      if (now() >= deadline) {
        clear();
        armed = false;
        onIdle();
        return;
      }
      deadline = now() + timeoutMs;
      // Keep one timer. Its callback checks the latest deadline, so pointer
      // movement does not repeatedly clear and create timers.
      if (timer === undefined) timer = schedule(check, timeoutMs);
    },
    pause() {
      if (disposed || paused) return;
      paused = true;
      clear();
    },
    resume() {
      if (disposed || !paused) return;
      paused = false;
      if (armed) check();
    },
    dispose() {
      disposed = true;
      clear();
    },
  };
}

type ActivityPose = {
  position?: { x: number; y: number; z: number };
  rotation?: { x: number; y: number };
  mode?: string;
};

function angleDifference(a: number, b: number) {
  return Math.abs(((((a - b) % 360) + 540) % 360) - 180);
}

/** Treat observed movement inside the cross-origin scan as kiosk activity. */
export function createKioskViewerActivityObserver({
  enabled = isKioskMode(),
  now = () => performance.now(),
  onActivity = () => window.dispatchEvent(new Event(VIEWER_ACTIVITY_EVENT)),
}: {
  enabled?: boolean;
  now?: () => number;
  onActivity?: () => void;
} = {}) {
  let baseline: ActivityPose | undefined;
  let lastActivity = -Infinity;
  return (pose: ActivityPose) => {
    if (!enabled) return;
    const next: ActivityPose = {
      position: pose.position && { ...pose.position },
      rotation: pose.rotation && { ...pose.rotation },
      mode: pose.mode,
    };
    if (!baseline) {
      baseline = next;
      return;
    }
    const positionChange =
      next.position && baseline.position
        ? Math.hypot(
            next.position.x - baseline.position.x,
            next.position.y - baseline.position.y,
            next.position.z - baseline.position.z,
          )
        : 0;
    const rotationChange =
      next.rotation && baseline.rotation
        ? Math.max(
            angleDifference(next.rotation.x, baseline.rotation.x),
            angleDifference(next.rotation.y, baseline.rotation.y),
          )
        : 0;
    if (
      (positionChange >= 0.02 ||
        rotationChange >= 0.5 ||
        next.mode !== baseline.mode) &&
      now() - lastActivity >= 1_000
    ) {
      baseline = next;
      lastActivity = now();
      onActivity();
    }
  };
}
