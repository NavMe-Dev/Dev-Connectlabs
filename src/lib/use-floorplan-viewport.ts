import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { unobstructedViewport, type ViewportRect } from "./viewer-viewport";
import {
  fitFloorplanViewport,
  revealFloorplanPoint,
  type FloorplanViewBox,
} from "./floorplan-viewport";

export function useFloorplanViewport({
  svg,
  bounds,
  view,
  setView,
  occlusions = [],
  active = true,
  refitOnOcclusionChange = true,
}: {
  svg: RefObject<SVGSVGElement | null>;
  bounds: FloorplanViewBox;
  view: FloorplanViewBox;
  setView: Dispatch<SetStateAction<FloorplanViewBox>>;
  occlusions?: readonly ViewportRect[];
  active?: boolean;
  refitOnOcclusionChange?: boolean;
}) {
  const [visible, setVisible] = useState<ViewportRect>();
  const settings = useRef({ bounds, view, setView, occlusions, active });
  settings.current = { bounds, view, setView, occlusions, active };
  const timer = useRef<number | undefined>(undefined);
  const animation = useRef<number | undefined>(undefined);
  const manualTimer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const wheelUntil = useRef(0);
  const pending = useRef(false);
  const lastFit = useRef("");
  const fittedWidth = useRef(bounds.w);
  const hasFitted = useRef(false);
  const read = useCallback(() => {
    const element = svg.current;
    if (!element || !settings.current.active) return;
    const box = element.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return;
    const canvas = { x: box.x, y: box.y, width: box.width, height: box.height };
    const visible = unobstructedViewport(
      canvas,
      settings.current.occlusions,
      16,
    );
    setVisible((old) =>
      old &&
      old.x === visible.x &&
      old.y === visible.y &&
      old.width === visible.width &&
      old.height === visible.height
        ? old
        : visible,
    );
    if (visible.width <= 0 || visible.height <= 0) return;
    return { canvas, visible };
  }, [svg]);
  const cancelAnimation = useCallback(() => {
    if (animation.current !== undefined)
      cancelAnimationFrame(animation.current);
    animation.current = undefined;
  }, []);
  const changeView = useCallback(
    (next: FloorplanViewBox, smooth: boolean) => {
      cancelAnimation();
      const from = settings.current.view;
      if (
        !smooth ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        settings.current.setView(next);
        return;
      }
      const started = performance.now();
      const frame = (now: number) => {
        if (held.current || !settings.current.active) return;
        const progress = Math.min(1, (now - started) / 180);
        const eased = 1 - Math.pow(1 - progress, 3);
        settings.current.setView({
          x: from.x + (next.x - from.x) * eased,
          y: from.y + (next.y - from.y) * eased,
          w: from.w + (next.w - from.w) * eased,
          h: from.h + (next.h - from.h) * eased,
        });
        if (progress < 1) animation.current = requestAnimationFrame(frame);
        else animation.current = undefined;
      };
      animation.current = requestAnimationFrame(frame);
    },
    [cancelAnimation],
  );
  const fitPlan = useCallback(
    (force = true) => {
      const area = read();
      if (!area) return;
      const signature = JSON.stringify([area, settings.current.bounds]);
      if (!force && signature === lastFit.current) return;
      lastFit.current = signature;
      const next = fitFloorplanViewport(
        settings.current.bounds,
        area.canvas,
        area.visible,
      );
      fittedWidth.current = next.w;
      changeView(next, hasFitted.current);
      hasFitted.current = true;
    },
    [changeView, read],
  );
  const queueFit = useCallback(() => {
    pending.current = true;
    window.clearTimeout(timer.current);
    const run = () => {
      if (!settings.current.active) return;
      if (held.current || Date.now() < wheelUntil.current) {
        timer.current = window.setTimeout(run, 120);
        return;
      }
      pending.current = false;
      fitPlan(false);
    };
    timer.current = window.setTimeout(run, 100);
  }, [fitPlan]);
  // Depend on measured geometry, never search input, category, filter or data.
  const geometryKey = (refitOnOcclusionChange ? occlusions : [])
    .map((r) => `${r.x},${r.y},${r.width},${r.height}`)
    .join(";");
  useEffect(() => {
    if (!active) {
      window.clearTimeout(timer.current);
      cancelAnimation();
      lastFit.current = "";
      return;
    }
    queueFit();
    const element = svg.current;
    const observer = new ResizeObserver(queueFit);
    if (element) observer.observe(element);
    window.addEventListener("resize", queueFit);
    window.addEventListener("orientationchange", queueFit);
    document.addEventListener("fullscreenchange", queueFit);
    window.visualViewport?.addEventListener("resize", queueFit);
    window.visualViewport?.addEventListener("scroll", queueFit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", queueFit);
      window.removeEventListener("orientationchange", queueFit);
      document.removeEventListener("fullscreenchange", queueFit);
      window.visualViewport?.removeEventListener("resize", queueFit);
      window.visualViewport?.removeEventListener("scroll", queueFit);
      window.clearTimeout(timer.current);
      cancelAnimation();
    };
  }, [
    active,
    geometryKey,
    bounds.x,
    bounds.y,
    bounds.w,
    bounds.h,
    svg,
    queueFit,
    cancelAnimation,
  ]);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      window.clearTimeout(manualTimer.current);
      cancelAnimation();
    },
    [cancelAnimation],
  );
  const beginInteraction = useCallback(() => {
    held.current = true;
    window.clearTimeout(timer.current);
    cancelAnimation();
    const area = read();
    if (area) lastFit.current = JSON.stringify([area, settings.current.bounds]);
  }, [cancelAnimation, read]);
  const endInteraction = useCallback(() => {
    held.current = false;
    if (pending.current) queueFit();
  }, [queueFit]);
  const wheelInteraction = useCallback(() => {
    wheelUntil.current = Date.now() + 240;
    window.clearTimeout(timer.current);
    window.clearTimeout(manualTimer.current);
    cancelAnimation();
    const area = read();
    if (area) lastFit.current = JSON.stringify([area, settings.current.bounds]);
    manualTimer.current = window.setTimeout(() => {
      if (pending.current) queueFit();
    }, 260);
  }, [cancelAnimation, queueFit, read]);
  const revealPoint = useCallback(
    (point: readonly [number, number]) => {
      if (held.current || Date.now() < wheelUntil.current) return;
      const area = read();
      if (!area) return;
      const current = settings.current.view;
      const next = revealFloorplanPoint(
        current,
        area.canvas,
        area.visible,
        point,
      );
      if (next !== current) changeView(next, true);
    },
    [changeView, read],
  );
  return {
    visible,
    fitPlan,
    fittedWidth,
    beginInteraction,
    endInteraction,
    wheelInteraction,
    revealPoint,
  };
}
