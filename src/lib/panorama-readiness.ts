import type { MpSdk } from "@matterport/sdk";

type Sweep = MpSdk.Sweep.ObservableSweepData;
export type PanoramaObservation = {
  pose: MpSdk.Camera.Pose | null;
  current: Sweep | null;
  sweeps: readonly Sweep[];
};

// PLAYING alone can precede the end of the overview-to-panorama transition.
// Reveal only a camera located at a real enabled photographic capture point.
export function panoramaReady(
  { pose, current, sweeps }: PanoramaObservation,
  targetId?: string,
) {
  if (!pose || pose.mode !== "mode.inside" || !current?.id) return false;
  const sweep = sweeps.find(
    (point) => point.id === current.id && point.enabled === true,
  );
  if (!sweep || current.enabled === false) return false;
  const ids = [sweep.id, sweep.sid, sweep.uuid].filter(Boolean);
  if (!ids.includes(pose.sweep) || (targetId && !ids.includes(targetId)))
    return false;
  if (
    ![
      pose.position?.x,
      pose.position?.y,
      pose.position?.z,
      sweep.position?.x,
      sweep.position?.y,
      sweep.position?.z,
      pose.rotation?.x,
      pose.rotation?.y,
    ].every(Number.isFinite)
  )
    return false;
  return (
    Math.hypot(
      pose.position.x - sweep.position.x,
      pose.position.y - sweep.position.y,
      pose.position.z - sweep.position.z,
    ) <= 0.05
  );
}

export async function waitForPanorama(
  observe: () => PanoramaObservation,
  isCurrent: () => boolean,
  targetId?: string,
  timeoutMs = 15_000,
  minimumStableMs = 120,
) {
  const deadline = performance.now() + timeoutMs;
  const stableDuration = Number.isFinite(minimumStableMs)
    ? Math.max(0, minimumStableMs)
    : 120;
  let stableSince: number | undefined;
  let previousSweep = "";
  while (isCurrent()) {
    const observation = observe();
    const now = performance.now();
    if (panoramaReady(observation, targetId)) {
      const sweep = observation.current!.id;
      if (sweep !== previousSweep) stableSince = undefined;
      stableSince ??= now;
      previousSweep = sweep;
      if (now - stableSince >= stableDuration) return true;
    } else {
      stableSince = undefined;
      previousSweep = "";
    }
    if (now >= deadline) return false;
    await new Promise<void>((resolve) => setTimeout(resolve, 32));
  }
  return false;
}
