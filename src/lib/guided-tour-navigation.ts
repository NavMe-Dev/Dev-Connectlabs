import type { MpSdk } from "@matterport/sdk";
import type { Position } from "./matterport";
import type { Row } from "./types";

import {
  cinematicDistance as distance,
  cinematicFacing as facing,
  enabledCinematicSweep as enabled,
  editCinematicLegs,
  finiteCinematicPosition as finitePosition,
  planCinematicJourney,
  planCinematicLeg,
  shortestYawDelta,
  sweepAliases as aliases,
  type CinematicPurpose,
  type CinematicRotation as Rotation,
  type CinematicSweep as Sweep,
} from "./cinematic-camera";

export { planTourSweepRoute } from "./cinematic-camera";
export type TourNavigationProgress = {
  completed: number;
  total: number;
  connected: boolean;
  sweepId: string;
  phase: "moving" | "arrived";
};
export type TourNavigationOptions = {
  fromSweepId?: string;
  isCurrent: () => boolean;
  reducedMotion?: boolean;
  purpose?: CinematicPurpose;
  avoidMeshTravel?: boolean;
  directTransitionMs?: number;
  arrivalTransitionMs?: number;
  onProgress?: (progress: TourNavigationProgress) => void;
  focusAnchor?: Position;
  getCurrentSweep?: () => Sweep | null;
  getCameraPose?: () => MpSdk.Camera.Pose | null;
};

const angleDistance = (left: number, right: number) =>
  Math.abs(shortestYawDelta(left, right));

async function waitForArrival(
  point: Sweep,
  rotation: Rotation | undefined,
  options: TourNavigationOptions,
) {
  if (!options.getCurrentSweep && !options.getCameraPose)
    return options.isCurrent();
  const deadline = performance.now() + 8000;
  let stableSince: number | undefined;
  while (options.isCurrent()) {
    const current = options.getCurrentSweep?.();
    const pose = options.getCameraPose?.();
    const currentReady =
      !options.getCurrentSweep ||
      (!!current &&
        current.enabled !== false &&
        aliases(current).includes(point.id));
    const poseReady =
      !options.getCameraPose ||
      (!!pose &&
        pose.mode === "mode.inside" &&
        aliases(point).includes(pose.sweep) &&
        finitePosition(pose.position) &&
        distance(pose.position, point.position) <= 0.05 &&
        (!rotation ||
          (Number.isFinite(pose.rotation?.x) &&
            Number.isFinite(pose.rotation?.y) &&
            angleDistance(pose.rotation.x, rotation.x) <= 4 &&
            angleDistance(pose.rotation.y, rotation.y) <= 4)));
    if (currentReady && poseReady) {
      stableSince ??= performance.now();
      if (performance.now() - stableSince >= 120) return true;
    } else stableSince = undefined;
    if (performance.now() >= deadline) return false;
    await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 32));
  }
  return false;
}

function observedSource(
  sweeps: readonly Sweep[],
  options: TourNavigationOptions,
  fallback?: Sweep,
  fallbackRotation?: Rotation,
): { point?: Sweep; rotation?: Rotation } {
  const pose = options.getCameraPose?.();
  const current = options.getCurrentSweep?.();
  const point = options.getCurrentSweep
    ? current && enabled(current)
      ? sweeps.find(
          (sweep) =>
            enabled(sweep) &&
            aliases(sweep).some((id) => aliases(current).includes(id)),
        )
      : undefined
    : pose
      ? sweeps.find(
          (sweep) => enabled(sweep) && aliases(sweep).includes(pose.sweep),
        )
      : fallback;
  if (
    !point ||
    (options.getCameraPose &&
      (!pose ||
        pose.mode !== "mode.inside" ||
        !aliases(point).includes(pose.sweep) ||
        !finitePosition(pose.position) ||
        distance(pose.position, point.position) > 0.05))
  )
    return { rotation: pose?.rotation };
  return { point, rotation: pose?.rotation ?? fallbackRotation };
}

// Native SDK camera travel follows only real enabled neighbor destinations.
// Inspectable pacing and cuts are planned without issuing camera commands.
export async function navigateTourViewpoint(
  sdk: MpSdk,
  target: Row,
  sweeps: readonly Sweep[],
  options: TourNavigationOptions,
): Promise<boolean> {
  if (!options.isCurrent() || !sdk.Sweep?.moveTo) return false;
  const anchor = options.focusAnchor;
  if (anchor && !finitePosition(anchor)) return false;
  const authoredRotation = {
    x: Number(target.rotation_x),
    y: Number(target.rotation_y),
  };
  if (
    !anchor &&
    (typeof target.rotation_x !== "number" ||
      typeof target.rotation_y !== "number" ||
      !Number.isFinite(authoredRotation.x) ||
      !Number.isFinite(authoredRotation.y) ||
      Math.abs(authoredRotation.x) > 90 ||
      Math.abs(authoredRotation.y) > 360)
  )
    return false;
  const destination = sweeps.find(
    (sweep) =>
      enabled(sweep) && aliases(sweep).includes(String(target.sweep_id || "")),
  );
  if (!destination || (anchor && !sdk.Camera?.lookAt)) return false;
  const finalRotation = anchor
    ? facing(destination.position, anchor)
    : authoredRotation;
  let source = observedSource(
    sweeps,
    options,
    sweeps.find(
      (sweep) =>
        enabled(sweep) &&
        !!options.fromSweepId &&
        aliases(sweep).includes(options.fromSweepId),
    ),
  );
  if (
    options.directTransitionMs &&
    !anchor &&
    source.point?.id === destination.id &&
    source.rotation &&
    finalRotation &&
    angleDistance(source.rotation.x, finalRotation.x) <= 4
  ) {
    return waitForArrival(destination, undefined, options);
  }
  const journey = planCinematicJourney(
    sweeps,
    source.point?.id,
    destination.id,
    source.rotation,
    finalRotation,
    options,
  );
  if (!journey.legs.length) return false;
  const instant =
    sdk.Camera?.TransitionType?.INSTANT || sdk.Sweep.Transition?.INSTANT;
  const fade =
    sdk.Camera?.TransitionType?.FADEOUT ||
    sdk.Sweep.Transition?.FADEOUT ||
    instant;
  const fly = sdk.Camera?.TransitionType?.FLY || sdk.Sweep.Transition?.FLY;
  const legs = fly
    ? [...journey.legs]
    : [
        planCinematicLeg({
          from: source.point,
          point: destination,
          currentRotation: source.rotation,
          targetRotation: finalRotation,
          reducedMotion: options.reducedMotion,
          final: true,
          forceFade: "unsupported-flight",
        }),
      ];
  let durationMs = 0;
  try {
    for (let index = 0; index < legs.length; index++) {
      if (!options.isCurrent()) return false;
      source = observedSource(sweeps, options, source.point, source.rotation);
      let previous = source.point;
      let heading = source.rotation;
      const remaining = legs.slice(index).map((planned, offset) => {
        const next = planCinematicLeg({
          from: previous,
          point: planned.point,
          currentRotation: heading,
          targetRotation: planned.rotation,
          reducedMotion: options.reducedMotion,
          final: index + offset === legs.length - 1,
          forceFade:
            planned.reason === "budget" ||
            planned.reason === "unsupported-flight" ||
            planned.reason === "panorama-dissolve"
              ? planned.reason
              : undefined,
        });
        previous = next.point;
        heading = next.rotation ?? heading;
        return next;
      });
      legs.splice(
        index,
        legs.length - index,
        ...editCinematicLegs(
          remaining,
          source.point,
          source.rotation,
          journey.budgetMs - durationMs,
        ),
      );
      const leg = legs[index];
      const point = leg.point;
      if (!enabled(point)) return false;
      const transition =
        leg.transition === "instant"
          ? instant
          : leg.transition === "fly"
            ? fly
            : fade;
      if (!transition) return false;
      options.onProgress?.({
        completed: index,
        total: legs.length,
        connected: journey.connected,
        sweepId: point.id,
        phase: "moving",
      });
      if (!options.isCurrent()) return false;
      const transitionTimeMs =
        index === legs.length - 1 &&
        Number.isFinite(options.arrivalTransitionMs)
          ? Math.max(500, Math.min(8000, options.arrivalTransitionMs!))
          : legs.length === 1
            ? (options.directTransitionMs ?? leg.transitionTimeMs)
            : leg.transitionTimeMs;
      await sdk.Sweep.moveTo(point.id, {
        transition,
        ...(transition !== instant
          ? {
              transitionTime: transitionTimeMs,
            }
          : {}),
        ...(leg.rotation ? { rotation: leg.rotation } : {}),
      });
      if (
        !options.isCurrent() ||
        !(await waitForArrival(point, leg.rotation, options))
      )
        return false;
      durationMs += transition === instant ? 0 : transitionTimeMs;
      const last = index === legs.length - 1;
      if (last && anchor && leg.rotation) {
        if (!instant) return false;
        await sdk.Camera.lookAt(anchor, {
          moveToClosestSweep: false,
          transition: instant,
        });
        if (
          !options.isCurrent() ||
          !(await waitForArrival(point, leg.rotation, options))
        )
          return false;
      }
      if (!options.isCurrent()) return false;
      options.onProgress?.({
        completed: index + 1,
        total: legs.length,
        connected: journey.connected,
        sweepId: point.id,
        phase: last ? "arrived" : "moving",
      });
      source = { point, rotation: leg.rotation ?? source.rotation };
    }
    return options.isCurrent();
  } catch {
    return false;
  }
}
