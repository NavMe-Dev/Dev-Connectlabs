import { OccupancyLegend } from "./OccupancyLegend";
import { t, useTranslation } from "../i18n";
import {
  useEffect,
  useRef,
  useState,
  useImperativeHandle,
  type Ref,
  type ReactNode,
} from "react";
import type { PlanNavigation } from "./ViewerNavigationControls";
import type { Row } from "../lib/types";
import {
  publishedOccupancyStatus,
  publishedOccupancyColors,
} from "../lib/occupancy";
import { pearlPlanBounds } from "../lib/pearl-plan-bounds";
import type { ViewportRect } from "../lib/viewer-viewport";
import { useFloorplanViewport } from "../lib/use-floorplan-viewport";
import "./PublicFloorplan.css";

type ViewBox = { x: number; y: number; w: number; h: number };

function validPoints(value: unknown): number[][] {
  return Array.isArray(value)
    ? value.filter(
        (point): point is number[] =>
          Array.isArray(point) &&
          point.length === 2 &&
          point.every((coordinate) => Number.isFinite(Number(coordinate))),
      )
    : [];
}

export default function PublicFloorplan({
  plan,
  polygons,
  spaces,
  visibleSpaceIds,
  selectedSpaceId,
  onSelectSpace,
  onNavigate3D,
  viewControls,
  viewportOcclusions,
  autoFitActive = true,
  imageSource,
  footerControls,
  navigationRef,
}: {
  plan: Row;
  polygons: Row[];
  spaces: Row[];
  visibleSpaceIds: string[];
  selectedSpaceId?: string;
  onSelectSpace: (room: Row) => void;
  onNavigate3D?: (room: Row) => void;
  viewControls?: ReactNode;
  viewportOcclusions?: readonly ViewportRect[];
  autoFitActive?: boolean;
  imageSource?: string;
  footerControls?: ReactNode;
  navigationRef?: Ref<PlanNavigation>;
}) {
  useTranslation();
  const width = Number(plan.width) || 3024;
  const height = Number(plan.height) || 2160;
  const isPearlPlan = String(plan.asset_path || "").includes("pearl-l7.webp");
  const fitted: ViewBox =
    isPearlPlan && width === 3024 && height === 2160
      ? pearlPlanBounds
      : { x: 0, y: 0, w: width, h: height };
  const [view, setView] = useState(fitted);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; view: ViewBox } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const moved = useRef(false);
  const pendingSelection = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const cancelSelection = () => {
    clearTimeout(pendingSelection.current);
    pendingSelection.current = undefined;
  };
  useEffect(() => cancelSelection, [plan.id, autoFitActive]);
  const viewport = useFloorplanViewport({
    svg,
    bounds: fitted,
    view,
    setView,
    occlusions: viewportOcclusions,
    active: autoFitActive,
  });
  useEffect(() => {
    let width = window.innerWidth;
    let height = window.innerHeight;
    const resetGesture = () => {
      for (const pointerId of pointers.current.keys())
        if (svg.current?.hasPointerCapture(pointerId))
          svg.current.releasePointerCapture(pointerId);
      pointers.current.clear();
      pinch.current = null;
      drag.current = null;
      moved.current = true;
      viewport.endInteraction();
    };
    const resize = () => {
      if (window.innerWidth === width && window.innerHeight === height) return;
      width = window.innerWidth;
      height = window.innerHeight;
      resetGesture();
    };
    window.addEventListener("resize", resize);
    window.addEventListener("orientationchange", resetGesture);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("orientationchange", resetGesture);
    };
  }, [viewport.endInteraction]);
  function zoom(factor: number) {
    viewport.wheelInteraction();
    if (factor > 1 && view.w * factor >= viewport.fittedWidth.current - 0.01) {
      viewport.fitPlan();
      return;
    }
    setView((current) => {
      const nextWidth = Math.max(
        250,
        Math.min(
          Math.max(width * 1.5, viewport.fittedWidth.current * 1.5),
          current.w * factor,
        ),
      );
      const nextHeight = (nextWidth * current.h) / current.w;
      return {
        x: current.x + (current.w - nextWidth) / 2,
        y: current.y + (current.h - nextHeight) / 2,
        w: nextWidth,
        h: nextHeight,
      };
    });
  }
  useImperativeHandle(navigationRef, () => ({
    zoom,
    fit: () => viewport.fitPlan(),
    pan(direction) {
      viewport.wheelInteraction();
      setView((current) => ({
        ...current,
        x:
          current.x +
          (direction === "left" ? -1 : direction === "right" ? 1 : 0) *
            current.w *
            0.15,
        y:
          current.y +
          (direction === "forward" ? -1 : direction === "back" ? 1 : 0) *
            current.h *
            0.15,
      }));
    },
  }));
  const mapped = polygons
    .map((polygon) => ({
      polygon,
      room: spaces.find((space) => space.id === polygon.space_id),
      points: validPoints(polygon.points),
    }))
    .filter((item): item is { polygon: Row; room: Row; points: number[][] } =>
      Boolean(
        item.room &&
        item.points.length >= 3 &&
        visibleSpaceIds.includes(item.room.id),
      ),
    )
    // Paint the selected room last so adjacent outlines cannot obscure it.
    .sort(
      (a, b) =>
        Number(a.room.id === selectedSpaceId) -
        Number(b.room.id === selectedSpaceId),
    );
  return (
    <section
      className="public-floorplan"
      aria-label={t("Published 2D FloorPlan")}
    >
      <div className="blueprint-tools public-floorplan-tools">
        <strong>{t("2D FloorPlan")}</strong>
        {viewControls}
      </div>
      <svg
        ref={svg}
        className="public-floorplan-canvas"
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        data-fit-viewport={
          viewport.visible &&
          `${viewport.visible.x},${viewport.visible.y},${viewport.visible.width},${viewport.visible.height}`
        }
        role="group"
        aria-label={t("Published spaces on the 2D FloorPlan")}
        onWheel={(event) => {
          event.preventDefault();
          zoom(event.deltaY > 0 ? 1.1 : 0.9);
        }}
        onPointerDown={(event) => {
          viewport.beginInteraction();
          pointers.current.set(event.pointerId, {
            x: event.clientX,
            y: event.clientY,
          });
          if (pointers.current.size === 2) {
            const [first, second] = [...pointers.current.values()];
            pinch.current = Math.hypot(first.x - second.x, first.y - second.y);
            drag.current = null;
          } else {
            drag.current = {
              x: event.clientX,
              y: event.clientY,
              view,
            };
          }
          moved.current = false;
        }}
        onPointerMove={(event) => {
          if (!pointers.current.has(event.pointerId)) return;
          pointers.current.set(event.pointerId, {
            x: event.clientX,
            y: event.clientY,
          });
          if (pointers.current.size === 2) {
            const [first, second] = [...pointers.current.values()];
            const distance = Math.hypot(first.x - second.x, first.y - second.y);
            if (pinch.current) zoom(pinch.current / distance);
            pinch.current = distance;
            moved.current = true;
            return;
          }
          const start = drag.current;
          if (!start) return;
          if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4)
            moved.current = true;
          if (!moved.current) return;
          if (!event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.setPointerCapture(event.pointerId);
          const scale = svg.current?.getScreenCTM()?.a || 1;
          setView({
            ...start.view,
            x: start.view.x - (event.clientX - start.x) / scale,
            y: start.view.y - (event.clientY - start.y) / scale,
          });
        }}
        onPointerUp={(event) => {
          pointers.current.delete(event.pointerId);
          pinch.current = null;
          drag.current = null;
          if (!pointers.current.size) viewport.endInteraction();
        }}
        onPointerCancel={(event) => {
          pointers.current.delete(event.pointerId);
          pinch.current = null;
          drag.current = null;
          if (!pointers.current.size) viewport.endInteraction();
        }}
      >
        {isPearlPlan && (
          <defs>
            <clipPath
              id="public-pearl-plan-crop"
              clipPathUnits="userSpaceOnUse"
            >
              <rect
                x={pearlPlanBounds.x}
                y={pearlPlanBounds.y}
                width={pearlPlanBounds.w}
                height={pearlPlanBounds.h}
              />
            </clipPath>
          </defs>
        )}
        <image
          href={imageSource || String(plan.asset_path)}
          width={width}
          height={height}
          clipPath={isPearlPlan ? "url(#public-pearl-plan-crop)" : undefined}
        />
        {mapped.map(({ polygon, room, points }) => {
          const status = publishedOccupancyStatus(room.published_status);
          const center = points.reduce(
            (total, point) => [total[0] + point[0], total[1] + point[1]],
            [0, 0],
          );
          center[0] /= points.length;
          center[1] /= points.length;
          return (
            <g
              key={polygon.id}
              className={`blueprint-room${selectedSpaceId === room.id ? " selected" : ""}`}
              style={{ color: publishedOccupancyColors[status] }}
              role="button"
              aria-pressed={selectedSpaceId === room.id}
              tabIndex={0}
              aria-label={t("Space {{value0}} · {{value1}}", {
                value0: room.office_number,
                value1: t(status),
              })}
              onClick={(event) => {
                if (moved.current || event.detail > 1) return;
                cancelSelection();
                // Keep the first click from refitting the map underneath the
                // second click. Single-click still opens the same details.
                pendingSelection.current = setTimeout(() => {
                  pendingSelection.current = undefined;
                  onSelectSpace(room);
                }, 260);
              }}
              onDoubleClick={(event) => {
                cancelSelection();
                if (moved.current) return;
                event.preventDefault();
                onSelectSpace(room);
                onNavigate3D?.(room);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  cancelSelection();
                  onSelectSpace(room);
                }
              }}
            >
              <polygon
                points={points.map((point) => point.join(",")).join(" ")}
                fill={publishedOccupancyColors[status]}
                fillOpacity="0.28"
                stroke={publishedOccupancyColors[status]}
                strokeWidth="2"
                vectorEffect={
                  selectedSpaceId === room.id ? "non-scaling-stroke" : undefined
                }
              />
              <text
                x={center[0]}
                y={center[1]}
                textAnchor="middle"
                className="blueprint-room-label"
              >
                <tspan x={center[0]} dy="-7">
                  {String(room.office_number)}
                </tspan>
                <tspan
                  className="blueprint-room-status"
                  x={center[0]}
                  dy="17"
                >{` · ${t(status)}`}</tspan>
              </text>
            </g>
          );
        })}
      </svg>
      <div className="public-floorplan-footer">
        {footerControls}
        <div className="sr-only" aria-label={t("2D FloorPlan legend")}>
          <OccupancyLegend />
        </div>
      </div>
    </section>
  );
}
