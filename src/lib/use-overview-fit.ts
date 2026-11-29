import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { MpSdk } from "@matterport/sdk";
import { unobstructedViewport, type ViewportRect } from "./viewer-viewport";
import {
  combineWorldBounds,
  dollhouseViewportFit,
  finiteWorldPoint,
  validCameraProjection,
  type WorldBounds,
} from "./matterport-fit";

const noOcclusions: readonly ViewportRect[] = [];
const rectOf = (rect: DOMRect): ViewportRect => ({
  x: rect.x,
  y: rect.y,
  width: rect.width,
  height: rect.height,
});

export function useOverviewFit({
  sdk,
  mode,
  hostRef,
  viewportOcclusions = noOcclusions,
  active,
  locked,
  floorplanZoom,
  requestVersion = 0,
  refitOnOcclusionChange = true,
}: {
  sdk: MpSdk | null;
  mode: string;
  hostRef: RefObject<HTMLDivElement | null>;
  viewportOcclusions?: readonly ViewportRect[];
  active: boolean;
  locked: boolean;
  floorplanZoom: RefObject<number>;
  requestVersion?: number;
  refitOnOcclusionChange?: boolean;
}) {
  const [safe, setSafe] = useState<ViewportRect | null>(null);
  const [geometryVersion, setGeometryVersion] = useState(0);
  const [projectionReady, setProjectionReady] = useState(false);
  const rooms = useRef<MpSdk.Room.RoomData[]>([]);
  const sweeps = useRef<MpSdk.Sweep.ObservableSweepData[]>([]);
  const floor = useRef<MpSdk.Floor.ObservableFloorData | null>(null);
  const pose = useRef<MpSdk.Camera.Pose | null>(null);
  const fitting = useRef(false);
  const lastMotion = useRef(0);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const projectionReference = useRef<number | null>(null);
  const lastFit = useRef("");

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !active) return;
    let timer = 0;
    const measure = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const next = unobstructedViewport(rectOf(rect), viewportOcclusions, 16);
      setSafe((previous) =>
        previous &&
        ["x", "y", "width", "height"].every(
          (key) =>
            Math.abs(
              previous[key as keyof ViewportRect] -
                next[key as keyof ViewportRect],
            ) < 1,
        )
          ? previous
          : next,
      );
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 120);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(host);
    window.addEventListener("resize", schedule);
    document.addEventListener("fullscreenchange", schedule);
    schedule();
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      document.removeEventListener("fullscreenchange", schedule);
    };
  }, [hostRef, viewportOcclusions, active]);

  useLayoutEffect(() => {
    rooms.current = [];
    sweeps.current = [];
    floor.current = null;
    pose.current = null;
    projectionReference.current = null;
    lastFit.current = "";
    setProjectionReady(false);
    if (!sdk) return;
    const subscriptions: { cancel: () => void }[] = [];
    let roomGeometry = "",
      sweepGeometry = "",
      selectedFloor = "";
    if (sdk.Room?.data)
      subscriptions.push(
        sdk.Room.data.subscribe({
          onCollectionUpdated: (collection) => {
            rooms.current = Object.values(collection);
            const next = JSON.stringify(
              rooms.current.map((room) => [
                room.id,
                room.bounds,
                room.floorInfo,
              ]),
            );
            if (next !== roomGeometry) {
              roomGeometry = next;
              setGeometryVersion((v) => v + 1);
            }
          },
        }),
      );
    if (sdk.Sweep?.data)
      subscriptions.push(
        sdk.Sweep.data.subscribe({
          onCollectionUpdated: (collection) => {
            sweeps.current = Object.values(collection);
            const next = JSON.stringify(
              sweeps.current.map((sweep) => [
                sweep.id,
                sweep.enabled,
                sweep.position,
                sweep.floorInfo,
              ]),
            );
            if (next !== sweepGeometry) {
              sweepGeometry = next;
              setGeometryVersion((v) => v + 1);
            }
          },
        }),
      );
    if (sdk.Floor?.current)
      subscriptions.push(
        sdk.Floor.current.subscribe((value) => {
          floor.current = value;
          const next = `${value.id}:${value.sequence}`;
          if (value.sequence !== undefined && next !== selectedFloor) {
            selectedFloor = next;
            setGeometryVersion((v) => v + 1);
          }
        }),
      );
    if (sdk.Camera?.pose)
      subscriptions.push(
        sdk.Camera.pose.subscribe((value) => {
          const previous = pose.current;
          const valid = validCameraProjection(value.projection);
          if (
            previous &&
            !fitting.current &&
            (previous.mode !== value.mode ||
              ["x", "y", "z"].some(
                (key) =>
                  previous.position[key as keyof typeof previous.position] !==
                  value.position[key as keyof typeof value.position],
              ) ||
              previous.rotation.x !== value.rotation.x ||
              previous.rotation.y !== value.rotation.y ||
              previous.projection?.[0] !== value.projection?.[0] ||
              previous.projection?.[5] !== value.projection?.[5])
          )
            lastMotion.current = performance.now();
          if (value.mode === sdk.Mode?.Mode.FLOORPLAN && valid) {
            const p5 = Math.abs(value.projection[5]);
            if (
              !fitting.current &&
              projectionReference.current &&
              previous?.mode === value.mode
            )
              floorplanZoom.current *= projectionReference.current / p5;
            projectionReference.current = p5;
          } else projectionReference.current = null;
          // SDK implementations can reuse the pose object; keep an independent copy.
          pose.current = {
            ...value,
            position: { ...value.position },
            rotation: { ...value.rotation },
            projection: value.projection && new Float32Array(value.projection),
          };
          setProjectionReady(valid);
        }),
      );
    return () => {
      // Release SDK subscriptions before the viewer's passive disconnect.
      for (const subscription of subscriptions) {
        try {
          subscription.cancel();
        } catch {
          // The embedded player may already have closed the connection.
        }
      }
    };
  }, [sdk, floorplanZoom]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const interacted = () => {
      lastMotion.current = performance.now() + 120;
    };
    const iframeFocus = () => {
      if (host.contains(document.activeElement))
        lastMotion.current = performance.now() + 500;
    };
    host.addEventListener("pointerdown", interacted, true);
    host.addEventListener("wheel", interacted, {
      passive: true,
      capture: true,
    });
    window.addEventListener("blur", iframeFocus);
    return () => {
      host.removeEventListener("pointerdown", interacted, true);
      host.removeEventListener("wheel", interacted, true);
      window.removeEventListener("blur", iframeFocus);
    };
  }, [hostRef]);

  useEffect(() => {
    if (!active || (sdk && mode === sdk.Mode.Mode.INSIDE)) lastFit.current = "";
    if (
      !sdk ||
      !active ||
      !safe ||
      !projectionReady ||
      ![sdk.Mode.Mode.DOLLHOUSE].some((value) => value === mode)
    )
      return;
    let cancelled = false,
      timer = 0;
    // A cold Showcase load can expose Floorplan mode before its room/sweep
    // geometry and camera projection are ready. Keep the requested fit alive
    // through the viewer's normal connection window so the first activation
    // frames the model without requiring a 2D/3D round trip.
    const retryUntil = performance.now() + 45000;
    const retry = () => {
      if (cancelled || performance.now() >= retryUntil) return;
      timer = window.setTimeout(() => void attempt(), 120);
    };
    const attempt = async () => {
      if (cancelled || modeRef.current !== mode) return;
      if (
        lockedRef.current ||
        fitting.current ||
        performance.now() - lastMotion.current < 240
      ) {
        retry();
        return;
      }
      const currentPose = pose.current;
      const frame = hostRef.current?.getBoundingClientRect();
      if (
        !currentPose ||
        currentPose.mode !== mode ||
        !frame ||
        frame.width < 1 ||
        !validCameraProjection(currentPose.projection)
      ) {
        retry();
        return;
      }
      const selectedFloor = floor.current;
      if (selectedFloor && selectedFloor.sequence === undefined) {
        retry();
        return;
      }
      const currentRooms = rooms.current.filter(
        (room) =>
          !selectedFloor ||
          selectedFloor.sequence === -1 ||
          room.floorInfo?.id === selectedFloor.id ||
          room.floorInfo?.sequence === selectedFloor.sequence,
      );
      let bounds = combineWorldBounds(
        currentRooms.map((room) => room.bounds).filter(Boolean),
      );
      if (!bounds) {
        // Embed SDKs without room bounds can only estimate the whole model from
        // enabled scan positions. Never substitute room markers as model bounds.
        const positions = sweeps.current.filter(
          (s) =>
            s.enabled &&
            finiteWorldPoint(s.position) &&
            (!selectedFloor ||
              selectedFloor.sequence === -1 ||
              s.floorInfo?.id === selectedFloor.id ||
              s.floorInfo?.sequence === selectedFloor.sequence),
        );
        const sweepBounds: WorldBounds[] = positions.map((s) => ({
          min: {
            x: s.position.x - 2,
            y: s.position.y - 2,
            z: s.position.z - 2,
          },
          max: {
            x: s.position.x + 2,
            y: s.position.y + 2,
            z: s.position.z + 2,
          },
        }));
        bounds = combineWorldBounds(sweepBounds);
      }
      if (!bounds) {
        retry();
        return;
      }
      const viewport = rectOf(frame);
      const signature = JSON.stringify([
        mode,
        requestVersion,
        geometryVersion,
        ...(refitOnOcclusionChange
          ? [
              Math.round(safe.x - viewport.x),
              Math.round(safe.y - viewport.y),
              Math.round(safe.width),
              Math.round(safe.height),
            ]
          : []),
        Math.round(viewport.width),
        Math.round(viewport.height),
      ]);
      // Floorplan camera moves may emit a temporary null Mode.current value.
      // Do not interpret our own transition back to the same mode as a new fit.
      if (signature === lastFit.current) return;
      fitting.current = true;
      try {
        if (mode === sdk.Mode.Mode.DOLLHOUSE && sdk.Camera?.lookAt) {
          const fit = dollhouseViewportFit(
            bounds,
            currentPose.rotation,
            currentPose.projection,
            viewport,
            safe,
          );
          if (fit) {
            await sdk.Camera.lookAt(fit.target, {
              offset: fit.offset,
              transition: sdk.Camera.TransitionType.FLY,
              transitionTime: matchMedia("(prefers-reduced-motion: reduce)")
                .matches
                ? 1
                : 240,
            });
            lastFit.current = signature;
          } else retry();
        }
      } catch (error) {
        retry();
        console.debug(
          "3D overview auto-fit unavailable for this viewer",
          error,
        );
      } finally {
        fitting.current = false;
      }
    };
    timer = window.setTimeout(() => void attempt(), 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    sdk,
    mode,
    active,
    projectionReady,
    geometryVersion,
    safe,
    hostRef,
    floorplanZoom,
    requestVersion,
    refitOnOcclusionChange,
  ]);
  return safe;
}
