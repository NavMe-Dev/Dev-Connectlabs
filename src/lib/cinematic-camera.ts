import type { MpSdk } from "@matterport/sdk";
import type { Position } from "./matterport";

export type CinematicSweep = MpSdk.Sweep.ObservableSweepData;
export type CinematicRotation = { x: number; y: number };
export type CinematicPurpose = "poi" | "tour";
export type CinematicReason =
  | "connected"
  | "unknown-source"
  | "disconnected"
  | "floor-change"
  | "unaligned"
  | "long-gap"
  | "sharp-turn"
  | "budget"
  | "panorama-dissolve"
  | "unsupported-flight"
  | "reduced-motion";
export type CinematicLeg = {
  point: CinematicSweep;
  rotation?: CinematicRotation;
  transition: "fly" | "fade" | "instant";
  transitionTimeMs: number;
  reason: CinematicReason;
};
export type CinematicJourneyOptions = {
  reducedMotion?: boolean;
  purpose?: CinematicPurpose;
  avoidMeshTravel?: boolean;
};
export type CinematicJourney = {
  legs: CinematicLeg[];
  connected: boolean;
  totalDurationMs: number;
  budgetMs: number;
};

export const finiteCinematicPosition = (
  position: Position | undefined,
): position is Position =>
  !!position && [position.x, position.y, position.z].every(Number.isFinite);
export const enabledCinematicSweep = (sweep: CinematicSweep) =>
  sweep.enabled === true &&
  typeof sweep.id === "string" &&
  !!sweep.id.trim() &&
  finiteCinematicPosition(sweep.position);
export const sweepAliases = (sweep: CinematicSweep) =>
  [sweep.id, sweep.sid, sweep.uuid].filter(
    (id): id is string => typeof id === "string" && !!id.trim(),
  );
export const cinematicDistance = (a: Position, b: Position) =>
  Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const validRotation = (
  rotation: CinematicRotation | undefined,
): rotation is CinematicRotation =>
  !!rotation &&
  Number.isFinite(rotation.x) &&
  Number.isFinite(rotation.y) &&
  Math.abs(rotation.x) <= 90 &&
  Math.abs(rotation.y) <= 360;

export const shortestYawDelta = (from: number, to: number) =>
  ((((to - from + 180) % 360) + 360) % 360) - 180;

// Keep the same authored direction while avoiding a numeric wrap around ±180.
// Sweep.moveTo supports yaw values in [-360, 360].
export function nearestCinematicRotation(
  target: CinematicRotation | undefined,
  current: CinematicRotation | undefined,
): CinematicRotation | undefined {
  if (!validRotation(target)) return undefined;
  if (!validRotation(current)) return { ...target };
  const candidates = [-2, -1, 0, 1, 2]
    .map((turn) => target.y + turn * 360)
    .filter((yaw) => Math.abs(yaw) <= 360);
  const yaw = candidates.reduce(
    (nearest, candidate) =>
      Math.abs(candidate - current.y) < Math.abs(nearest - current.y)
        ? candidate
        : nearest,
    target.y,
  );
  return { x: target.x, y: yaw };
}

export function cinematicFacing(
  from: Position,
  target: Position,
): CinematicRotation | undefined {
  const x = target.x - from.x,
    y = target.y - from.y,
    z = target.z - from.z;
  if (Math.hypot(x, y, z) < 0.05) return undefined;
  return {
    x: (Math.atan2(y, Math.hypot(x, z)) * 180) / Math.PI,
    y: (Math.atan2(-x, -z) * 180) / Math.PI,
  };
}

// Enabled, directed SDK neighbors are virtual camera routes, not verified
// physical walking routes. Never add a connection or a synthetic destination.
export function planTourSweepRoute(
  sweeps: readonly CinematicSweep[],
  fromId: string | undefined,
  targetId: string,
  maxPoints = 18,
): { points: CinematicSweep[]; connected: boolean } {
  const points = new Map<string, CinematicSweep>();
  const lookup = new Map<string, CinematicSweep>();
  for (const sweep of sweeps) {
    if (!enabledCinematicSweep(sweep) || points.has(sweep.id)) continue;
    points.set(sweep.id, sweep);
    for (const id of sweepAliases(sweep))
      if (!lookup.has(id)) lookup.set(id, sweep);
  }
  const target = lookup.get(targetId);
  if (!target) return { points: [], connected: false };
  const fallback = { points: [target], connected: false };
  const start = fromId ? lookup.get(fromId) : undefined;
  if (!start) return fallback;
  if (start.id === target.id) return { points: [target], connected: true };
  const costs = new Map<string, number>([[start.id, 0]]);
  const previous = new Map<string, string>();
  const pending = new Set([start.id]);
  const visited = new Set<string>();
  while (pending.size && visited.size < 3000) {
    const id = [...pending].sort(
      (left, right) =>
        costs.get(left)! - costs.get(right)! || left.localeCompare(right),
    )[0];
    pending.delete(id);
    if (id === target.id) {
      const route: CinematicSweep[] = [];
      let cursor = target.id;
      while (cursor !== start.id) {
        const point = points.get(cursor);
        const parent = previous.get(cursor);
        if (!point || !parent || route.length >= maxPoints) return fallback;
        route.unshift(point);
        cursor = parent;
      }
      return { points: route, connected: true };
    }
    visited.add(id);
    const current = points.get(id)!;
    const neighbors = Array.isArray(current.neighbors) ? current.neighbors : [];
    for (const neighborId of neighbors) {
      const neighbor = lookup.get(neighborId);
      if (!neighbor || visited.has(neighbor.id)) continue;
      const cost =
        costs.get(id)! + cinematicDistance(current.position, neighbor.position);
      if (cost < (costs.get(neighbor.id) ?? Infinity)) {
        costs.set(neighbor.id, cost);
        previous.set(neighbor.id, id);
        pending.add(neighbor.id);
      }
    }
  }
  return fallback;
}

export function planCinematicLeg({
  from,
  point,
  currentRotation,
  targetRotation,
  reducedMotion = false,
  final = false,
  forceFade,
}: {
  from?: CinematicSweep;
  point: CinematicSweep;
  currentRotation?: CinematicRotation;
  targetRotation?: CinematicRotation;
  reducedMotion?: boolean;
  final?: boolean;
  forceFade?: CinematicReason;
}): CinematicLeg {
  const rotation = nearestCinematicRotation(targetRotation, currentRotation);
  const result = (
    transition: CinematicLeg["transition"],
    transitionTimeMs: number,
    reason: CinematicReason,
  ): CinematicLeg => ({
    point,
    ...(rotation ? { rotation } : {}),
    transition,
    transitionTimeMs,
    reason,
  });
  if (reducedMotion) return result("instant", 0, "reduced-motion");
  if (forceFade) return result("fade", 650, forceFade);
  if (!from || !enabledCinematicSweep(from))
    return result("fade", 650, "unknown-source");
  const connected =
    from.id === point.id ||
    (Array.isArray(from.neighbors) &&
      from.neighbors.some((id) => sweepAliases(point).includes(id)));
  if (!connected) return result("fade", 650, "disconnected");
  const fromFloor = from.floorInfo;
  const toFloor = point.floorInfo;
  if (
    (fromFloor?.id && toFloor?.id && fromFloor.id !== toFloor.id) ||
    (Number.isFinite(fromFloor?.sequence) &&
      Number.isFinite(toFloor?.sequence) &&
      fromFloor?.sequence !== toFloor?.sequence)
  )
    return result("fade", 650, "floor-change");
  if (from.alignmentType === "unaligned" || point.alignmentType === "unaligned")
    return result("fade", 650, "unaligned");
  const distance = cinematicDistance(from.position, point.position);
  if (distance > 4.5) return result("fade", 650, "long-gap");
  const yaw =
    validRotation(currentRotation) && rotation
      ? Math.abs(shortestYawDelta(currentRotation.y, rotation.y))
      : 0;
  if (yaw > 110) return result("fade", 650, "sharp-turn");
  const duration = Math.max((distance / 1.8) * 1000, (yaw / 55) * 1000);
  return result(
    "fly",
    Math.round(Math.min(2400, Math.max(1100, duration) * (final ? 1.15 : 1))),
    "connected",
  );
}

// Keep one editorial cut, then a continuous safe final approach. A sparse scan
// graph should not produce a chain of dissolves through unrelated viewpoints.
export function editCinematicLegs(
  legs: readonly CinematicLeg[],
  from: CinematicSweep | undefined,
  currentRotation: CinematicRotation | undefined,
  budgetMs: number,
): CinematicLeg[] {
  if (!legs.length || legs[0].transition === "instant") return [...legs];
  let lastUnsafe = -1;
  for (const [index, leg] of legs.entries())
    if (leg.transition === "fade") lastUnsafe = index;
  const duration = legs.reduce((sum, leg) => sum + leg.transitionTimeMs, 0);
  if (lastUnsafe < 0 && duration <= budgetMs) return [...legs];
  for (let index = Math.max(0, lastUnsafe); index < legs.length; index++) {
    const suffix = legs.slice(index + 1);
    const durationMs =
      650 + suffix.reduce((sum, leg) => sum + leg.transitionTimeMs, 0);
    if (durationMs > budgetMs) continue;
    const opening = planCinematicLeg({
      from,
      point: legs[index].point,
      currentRotation,
      targetRotation: legs[index].rotation,
      final: !suffix.length,
      forceFade: index === lastUnsafe ? legs[index].reason : "budget",
    });
    return [opening, ...suffix];
  }
  // Callers reserve at least the 650ms provider cut for a remaining destination.
  const final = legs[legs.length - 1];
  return [
    planCinematicLeg({
      from,
      point: final.point,
      currentRotation,
      targetRotation: final.rotation,
      final: true,
      forceFade: "budget",
    }),
  ];
}

// Public SDK timings are milliseconds. These bounds are editorial pacing
// choices, not a guarantee of reconstructed mesh or panorama texture coverage.
// https://developers.matterport.com/reference/sweep/#movetooptions
export function planCinematicJourney(
  sweeps: readonly CinematicSweep[],
  fromId: string | undefined,
  targetId: string,
  currentRotation: CinematicRotation | undefined,
  targetRotation: CinematicRotation | undefined,
  options: CinematicJourneyOptions = {},
): CinematicJourney {
  const budgetMs = options.purpose === "poi" ? 10_000 : 18_000;
  const route = planTourSweepRoute(sweeps, fromId, targetId);
  if (
    !route.points.length ||
    (targetRotation && !validRotation(targetRotation))
  )
    return { legs: [], connected: false, totalDurationMs: 0, budgetMs };
  const source = sweeps.find(
    (sweep) =>
      enabledCinematicSweep(sweep) &&
      !!fromId &&
      sweepAliases(sweep).includes(fromId),
  );
  const target = route.points[route.points.length - 1];
  const direct = (forceFade?: CinematicReason) => [
    planCinematicLeg({
      from: source,
      point: target,
      currentRotation,
      targetRotation,
      reducedMotion: options.reducedMotion,
      final: true,
      forceFade,
    }),
  ];
  let legs: CinematicLeg[];
  if (options.reducedMotion) legs = direct();
  else if (options.avoidMeshTravel && source?.id !== target.id)
    legs = direct("panorama-dissolve");
  else if (!route.connected)
    legs = direct(source ? "disconnected" : "unknown-source");
  else {
    let from = source;
    let heading = currentRotation;
    legs = route.points.map((point, index) => {
      const final = index === route.points.length - 1;
      const rotation = final
        ? targetRotation
        : cinematicFacing(point.position, route.points[index + 1].position);
      const leg = planCinematicLeg({
        from,
        point,
        currentRotation: heading,
        targetRotation: rotation,
        final,
      });
      from = point;
      heading = leg.rotation ?? heading;
      return leg;
    });
    legs = editCinematicLegs(legs, source, currentRotation, budgetMs);
  }
  return {
    legs,
    connected: route.connected,
    totalDurationMs: legs.reduce(
      (total, leg) => total + leg.transitionTimeMs,
      0,
    ),
    budgetMs,
  };
}
