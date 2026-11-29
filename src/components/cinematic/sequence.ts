export const INTRO_DURATION_MS = 15_000;
export const SHARED_ROOM_START_MS = 15_500;
export const SHARED_INTRO_DURATION_MS = 27_500;
export const INTRO_SEEN_KEY = "connectlabs-arrival-v1";
// Center of OSM building way 1558943000 (905 Pearl Parkway), cross-checked
// against the City of Charlotte property listing. See docs/CINEMATIC_ARRIVAL.md.
export const PEARL_LOCATION = { lat: 35.21447125, lng: -80.84228721 };
export type ArrivalScene =
  | "globe"
  | "charlotte"
  | "city"
  | "building"
  | "floorplan"
  | "matterport"
  | "complete";
export function arrivalScene(elapsed: number): ArrivalScene {
  if (elapsed < 3000) return "globe";
  if (elapsed < 6000) return "charlotte";
  if (elapsed < 9000) return "city";
  if (elapsed < 10500) return "building";
  if (elapsed < 13200) return "floorplan";
  if (elapsed < INTRO_DURATION_MS) return "matterport";
  return "complete";
}
export function sharedArrivalScene(elapsed: number): ArrivalScene {
  if (elapsed < 10500) return arrivalScene(elapsed);
  if (elapsed < SHARED_ROOM_START_MS) return "floorplan";
  if (elapsed < SHARED_INTRO_DURATION_MS) return "matterport";
  return "complete";
}

export function destinationPlanView(
  bounds: { x: number; y: number; w: number; h: number },
  points: number[][],
  elapsed: number,
) {
  if (points.length < 3) return bounds;
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs);
  const minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const ratio = bounds.w / bounds.h;
  const w = Math.min(
    bounds.w,
    Math.max(600, (maxX - minX) * 2.5, (maxY - minY) * 2.5 * ratio),
  );
  const h = w / ratio;
  const x = Math.max(
    bounds.x,
    Math.min(bounds.x + bounds.w - w, (minX + maxX - w) / 2),
  );
  const y = Math.max(
    bounds.y,
    Math.min(bounds.y + bounds.h - h, (minY + maxY - h) / 2),
  );
  const progress = smooth((elapsed - 11200) / 2800);
  return {
    x: bounds.x + (x - bounds.x) * progress,
    y: bounds.y + (y - bounds.y) * progress,
    w: bounds.w + (w - bounds.w) * progress,
    h: bounds.h + (h - bounds.h) * progress,
  };
}
export function smooth(value: number) {
  const p = Math.min(1, Math.max(0, value));
  return p * p * (3 - 2 * p);
}
export function hasSeenArrival() {
  try {
    return localStorage.getItem(INTRO_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}
export function rememberArrival() {
  try {
    localStorage.setItem(INTRO_SEEN_KEY, "1");
  } catch {
    /* Private browsing still permits entry. */
  }
}

// Shared playback clock: oblique approach, orbit, then a closer floor handoff.
export function pearlApproachCamera(elapsed: number) {
  const approach = smooth((elapsed - 6000) / 3000);
  const orbit = smooth((elapsed - 9000) / 1500);
  const overhead = smooth((elapsed - 10500) / 1000);
  return {
    center: [PEARL_LOCATION.lng, PEARL_LOCATION.lat] as [number, number],
    zoom: 10 + 7.4 * approach + 1.3 * orbit,
    pitch: (58 * approach + 8 * orbit) * (1 - overhead),
    bearing: (-25 * approach + 100 * orbit) * (1 - overhead),
  };
}

export function floorplanReveal(elapsed: number) {
  const progress = smooth((elapsed - 10500) / 700);
  return {
    opacity: progress,
    scale: 0.94 + 0.06 * progress,
    tilt: 18 * (1 - progress),
  };
}
