import { t, useTranslation } from "../i18n";
import "./BlueprintViewport.css";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { X } from "lucide-react";
import {
  pearlPlan,
  blueprintRoomCoverage,
  loadBlueprint,
  savePolygon,
  polygonError,
  type PlanRoom,
  type Point,
} from "../lib/blueprint";
import { pearlPlanBounds } from "../lib/pearl-plan-bounds";
import { message } from "../lib/client";
import {
  resolveOccupancy,
  occupancyColors,
  occupancyStatusLabel,
  type OccupancyStatus,
} from "../lib/occupancy";
import type { Data } from "../lib/data";
import type { Row } from "../lib/types";
import type { ViewportRect } from "../lib/viewer-viewport";
import { useFloorplanViewport } from "../lib/use-floorplan-viewport";
import type { PlanNavigation } from "./ViewerNavigationControls";

const initial = pearlPlanBounds;
export function BlueprintViewer({
  scan,
  data,
  spaces,
  visibleSpaceIds,
  showUnregistered = true,
  query,
  filter,
  blocked,
  compactDetails = false,
  onDetails,
  selectedSpaceId,
  onSelectSpace,
  onNavigate3D,
  onRegister,
  onSetViewpoint,
  toolbarEnd,
  viewControls,
  filterControls,
  viewportOcclusions,
  autoFitActive = true,
  navigationRef,
}: {
  scan: Row;
  data: Data;
  spaces: Row[];
  visibleSpaceIds: string[];
  showUnregistered?: boolean;
  query: string;
  filter: string;
  blocked: boolean;
  compactDetails?: boolean;
  onDetails: (r: Row) => void;
  selectedSpaceId?: string;
  onSelectSpace?: (r: Row) => void;
  onNavigate3D: (r: Row) => void;
  onRegister: (room: PlanRoom) => void;
  onSetViewpoint: (room: Row) => void;
  toolbarEnd?: ReactNode;
  viewControls?: ReactNode;
  filterControls?: ReactNode;
  viewportOcclusions?: readonly ViewportRect[];
  autoFitActive?: boolean;
  navigationRef?: Ref<PlanNavigation>;
}) {
  useTranslation();
  const [polygons, setPolygons] = useState<Row[]>([]),
    [error, setError] = useState("");
  const [loading, setLoading] = useState(true),
    [review, setReview] = useState(false);
  const [selected, setSelected] = useState<PlanRoom | null>(null),
    [points, setPoints] = useState<Point[]>([]);
  const [spaceId, setSpaceId] = useState(""),
    [rentable, setRentable] = useState(false),
    [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false),
    [drawing, setDrawing] = useState(false),
    [saved, setSaved] = useState("");
  const [view, setView] = useState(initial),
    [sourceQuery, setSourceQuery] = useState("");
  const svg = useRef<SVGSVGElement>(null),
    drag = useRef<{
      index?: number;
      x: number;
      y: number;
      view: typeof initial;
    } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>()),
    pinch = useRef<number | null>(null),
    moved = useRef(false),
    downRoom = useRef("");
  const pendingRoomClick = useRef<{
    key: string;
    timer: number;
  } | null>(null);
  const viewport = useFloorplanViewport({
    svg,
    bounds: initial,
    view,
    setView,
    occlusions: viewportOcclusions,
    active: autoFitActive && !drawing,
  });
  const lastSelection = useRef(selectedSpaceId);
  useEffect(() => {
    if (!autoFitActive || lastSelection.current === selectedSpaceId) return;
    const record = polygons.find((item) => item.space_id === selectedSpaceId);
    const room = pearlPlan.rooms.find(
      (item) => item.key === record?.source_room_key,
    );
    const geometry = (record?.points as Point[] | undefined) || room?.points;
    if (!geometry?.length) return;
    lastSelection.current = selectedSpaceId;
    viewport.revealPoint([
      geometry.reduce((sum, point) => sum + point[0], 0) / geometry.length,
      geometry.reduce((sum, point) => sum + point[1], 0) / geometry.length,
    ]);
  }, [selectedSpaceId, autoFitActive, polygons, viewport.revealPoint]);
  const existing = polygons.find((p) => p.source_room_key === selected?.key);
  async function refresh() {
    setLoading(true);
    try {
      setPolygons((await loadBlueprint(scan.id)).polygons);
      setError("");
    } catch (e) {
      setError(message(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    let active = true;
    setLoading(true);
    setPolygons([]);
    void loadBlueprint(scan.id)
      .then(
        (r) => {
          if (active) {
            setPolygons(r.polygons);
            setError("");
          }
        },
        (e) => {
          if (active) setError(message(e));
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [scan.id]);
  useLayoutEffect(
    () => () => {
      const pending = pendingRoomClick.current;
      if (!pending) return;
      window.clearTimeout(pending.timer);
      pendingRoomClick.current = null;
    },
    [autoFitActive, blocked, review],
  );
  function choose(room: PlanRoom) {
    if (blocked || moved.current) return;
    const record = polygons.find((p) => p.source_room_key === room.key);
    const linked = spaces.find((s) => s.id === record?.space_id);
    if (linked) onSelectSpace?.(linked);
    if (
      !review &&
      record?.approved &&
      !polygonError(record.points as Point[]) &&
      linked &&
      String(linked.office_number).trim().toLowerCase() ===
        room.room_number.toLowerCase()
    ) {
      setSelected(null);
      if (!compactDetails) onDetails(linked);
      return;
    }
    setSelected(room);
    setPoints((record?.points as Point[] | undefined) || room.points);
    setSpaceId(
      String(
        record?.space_id ||
          spaces.find(
            (s) =>
              String(s.office_number).trim().toLowerCase() ===
              room.room_number.toLowerCase(),
          )?.id ||
          "",
      ),
    );
    setRentable(record ? !!record.rentable : room.rentable);
    setApproved(false);
    setDrawing(false);
    setSaved("");
    setError("");
  }
  function activate(room: PlanRoom) {
    const record = polygons.find((p) => p.source_room_key === room.key);
    const linked = spaces.find((space) => space.id === record?.space_id);
    const navigable =
      !review &&
      !!record?.approved &&
      !polygonError(record.points as Point[]) &&
      !!linked &&
      String(linked.office_number).trim().toLowerCase() ===
        room.room_number.toLowerCase();
    if (!navigable) {
      choose(room);
      return;
    }
    const pending = pendingRoomClick.current;
    if (pending?.key === room.key) {
      window.clearTimeout(pending.timer);
      pendingRoomClick.current = null;
      onSelectSpace?.(linked);
      onNavigate3D(linked);
      return;
    }
    if (pending) window.clearTimeout(pending.timer);
    pendingRoomClick.current = {
      key: room.key,
      timer: window.setTimeout(() => {
        pendingRoomClick.current = null;
        choose(room);
      }, 260),
    };
  }
  function pos(x: number, y: number): Point {
    const matrix = svg.current?.getScreenCTM();
    if (!matrix) return [0, 0];
    const p = new DOMPoint(x, y).matrixTransform(matrix.inverse());
    return [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100];
  }
  function zoom(factor: number) {
    if (blocked || drawing) return;
    viewport.wheelInteraction();
    setView((v) => {
      const w = Math.max(
          250,
          Math.min(
            Math.max(4500, viewport.fittedWidth.current * 1.5),
            v.w * factor,
          ),
        ),
        h = (w * v.h) / v.w;
      return { x: v.x + (v.w - w) / 2, y: v.y + (v.h - h) / 2, w, h };
    });
  }
  useImperativeHandle(navigationRef, () => ({
    zoom,
    pan(direction) {
      if (blocked || drawing) return;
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
  async function persist() {
    if (!selected || busy) return;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const record = await savePolygon(
        scan,
        selected,
        points,
        spaceId,
        rentable,
        approved,
        existing,
      );
      setPolygons((old) => [...old.filter((p) => p.id !== record.id), record]);
      setSaved(
        approved
          ? "Boundary and mapping approved and saved."
          : "Draft saved. Review and approve before occupancy coloring.",
      );
    } catch (e) {
      setError(
        message(e) +
          "\nNo success has been assumed. Reload mappings before retrying a conflict.",
      );
    } finally {
      setBusy(false);
    }
  }
  const sourceRooms = pearlPlan.rooms.filter((r) =>
    `${r.room_number} ${r.room_type}`
      .toLowerCase()
      .includes(sourceQuery.toLowerCase()),
  );
  const selectedCoverage =
    filter === "All"
      ? null
      : blueprintRoomCoverage(
          data,
          spaces.filter((space) => visibleSpaceIds.includes(space.id)),
          polygons,
          filter as OccupancyStatus,
        );
  const mappingMessage =
    selectedCoverage && selectedCoverage.registered.length
      ? t("floorCoverage", {
          count: selectedCoverage.registered.length,
          status: t(occupancyStatusLabel(filter)),
          mapped: selectedCoverage.mapped.length,
        })
      : selectedCoverage
        ? t("emptyFloorCoverage", { status: t(occupancyStatusLabel(filter)) })
        : "";
  return (
    <section
      className="blueprint-workspace"
      aria-label={t("ConnectLabs occupancy blueprint")}
    >
      <div className="blueprint-tools">
        {viewControls}
        <strong className="blueprint-title">{t("2D FloorPlan")}</strong>
        <button
          className="button secondary small"
          onClick={() => zoom(0.7)}
          aria-label={t("Zoom blueprint in")}
        >
          +
        </button>
        <button
          className="button secondary small"
          onClick={() => zoom(1.4)}
          aria-label={t("Zoom blueprint out")}
        >
          −
        </button>
        <button
          className="text-button"
          aria-label={t("Fit plan")}
          onClick={() => viewport.fitPlan()}
        >
          {t("Fit Plan")}
        </button>
        <button
          className="button secondary small"
          disabled={blocked}
          aria-pressed={review}
          onClick={() => {
            setReview(!review);
            setSelected(null);
            setDrawing(false);
          }}
        >
          {t("Review polygons")}
        </button>
        {toolbarEnd}
      </div>
      {selectedCoverage && (
        <section
          className={`blueprint-coverage ${selectedCoverage.unmapped.length ? "needs-review" : "complete"}`}
          role="status"
          aria-label={t("{{value0}} FloorPlan coverage", {
            value0: occupancyStatusLabel(filter),
          })}
        >
          <strong>{t(mappingMessage)}</strong>
          {selectedCoverage.unmapped.length > 0 && (
            <>
              <span>
                {t(
                  "Room mappings for {{value0}} must be approved before occupancy colors can appear.",
                  {
                    value0: selectedCoverage.unmapped
                      .map((space) => String(space.office_number))
                      .join(", "),
                  },
                )}
              </span>
              <button
                className="button secondary small"
                disabled={blocked}
                onClick={() => {
                  setReview(true);
                  setSelected(null);
                  setDrawing(false);
                  setSourceQuery(
                    selectedCoverage.unmapped.length === 1
                      ? String(selectedCoverage.unmapped[0].office_number)
                      : "",
                  );
                }}
              >
                {t("Review polygons")}
              </button>
            </>
          )}
        </section>
      )}
      {loading && (
        <p className="blueprint-message" role="status">
          {t("Loading authorized blueprint mappings…")}
        </p>
      )}
      {error && (
        <div className="blueprint-message error" role="alert">
          {t(error)}
          <button className="text-button" onClick={() => void refresh()}>
            {t("Reload mappings")}
          </button>
        </div>
      )}
      <svg
        ref={svg}
        className={`blueprint-canvas ${drawing ? "drawing" : ""}`}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        data-fit-viewport={
          viewport.visible &&
          `${viewport.visible.x},${viewport.visible.y},${viewport.visible.width},${viewport.visible.height}`
        }
        aria-label={t("ConnectLabs architectural plan with room regions")}
        role="group"
        onWheel={(e) => {
          if (!blocked) {
            viewport.wheelInteraction();
            zoom(e.deltaY > 0 ? 1.1 : 0.9);
          }
        }}
        onPointerDown={(e) => {
          if (blocked) return;
          viewport.beginInteraction();
          downRoom.current =
            (e.target as Element)
              .closest("[data-room-key]")
              ?.getAttribute("data-room-key") || "";
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
            drag.current = null;
          } else if (!drawing) {
            const i = (e.target as Element).getAttribute("data-vertex");
            drag.current = {
              index: i === null ? undefined : Number(i),
              x: e.clientX,
              y: e.clientY,
              view,
            };
          }
          moved.current = false;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (blocked || !pointers.current.has(e.pointerId)) return;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            const distance = Math.hypot(a.x - b.x, a.y - b.y);
            if (pinch.current) zoom(pinch.current / distance);
            pinch.current = distance;
            moved.current = true;
            return;
          }
          const d = drag.current;
          if (!d) return;
          if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4)
            moved.current = true;
          if (d.index !== undefined) {
            const p = pos(e.clientX, e.clientY);
            setPoints((old) => old.map((q, i) => (i === d.index ? p : q)));
            setApproved(false);
            setSaved("");
          } else if (moved.current) {
            const scale = svg.current?.getScreenCTM()?.a || 1;
            setView({
              ...d.view,
              x: d.view.x - (e.clientX - d.x) / scale,
              y: d.view.y - (e.clientY - d.y) / scale,
            });
          }
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
          drag.current = null;
          if (!pointers.current.size) viewport.endInteraction();
          if (drawing && !blocked && !moved.current) {
            setPoints((old) => [...old, pos(e.clientX, e.clientY)]);
            setApproved(false);
          } else if (!moved.current && !blocked) {
            const key = downRoom.current;
            const room = pearlPlan.rooms.find((r) => r.key === key);
            if (room) activate(room);
          }
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
          drag.current = null;
          if (!pointers.current.size) viewport.endInteraction();
        }}
      >
        <defs>
          <clipPath id="admin-pearl-plan-crop" clipPathUnits="userSpaceOnUse">
            <rect
              x={pearlPlanBounds.x}
              y={pearlPlanBounds.y}
              width={pearlPlanBounds.w}
              height={pearlPlanBounds.h}
            />
          </clipPath>
        </defs>
        <image
          href={pearlPlan.asset}
          x="0"
          y="0"
          width={pearlPlan.width}
          height={pearlPlan.height}
          clipPath="url(#admin-pearl-plan-crop)"
        />
        {pearlPlan.rooms.map((room) => {
          const record = polygons.find((p) => p.source_room_key === room.key),
            linked = spaces.find((s) => s.id === record?.space_id);
          const ready =
              !!record?.approved &&
              (!linked ||
                String(linked.office_number).trim().toLowerCase() ===
                  room.room_number.toLowerCase()),
            colored = ready && !!record?.rentable && !!linked;
          const state = linked
            ? resolveOccupancy(linked, data.occupancies, data.companies)
            : null;
          const match = linked
            ? visibleSpaceIds.includes(linked.id)
            : showUnregistered &&
              filter === "All" &&
              room.room_number.toLowerCase().includes(query.toLowerCase());
          const geometry =
            selected?.key === room.key
              ? points
              : (record?.points as Point[] | undefined) || room.points;
          const roomState = colored
            ? t(occupancyStatusLabel(state!.status))
            : ready && !record?.rentable
              ? t("Shared / excluded")
              : linked
                ? t("Mapping needs approval")
                : t("Unregistered");
          const label = `Room ${room.room_number} · ${roomState}${state?.company?.name ? ` · ${state.company.name}` : ""}`;
          return (
            <g
              key={room.key}
              data-room-key={room.key}
              style={{ color: colored ? state!.color : "#183cc6" }}
              opacity={match ? 1 : 0.16}
              className={`blueprint-room ${selected?.key === room.key || linked?.id === selectedSpaceId ? "selected" : ""} ${colored ? "registered" : "unregistered"} ${match ? "filter-match" : "filter-muted"}`}
              role="button"
              tabIndex={blocked ? -1 : 0}
              aria-label={t(label)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  moved.current = false;
                  choose(room);
                }
              }}
            >
              {geometry.length >= 3 ? (
                <polygon
                  points={geometry.map((p) => p.join(",")).join(" ")}
                  fill={colored ? state!.color : "#e9eff6"}
                  fillOpacity={colored ? (filter === "All" ? 0.3 : 0.42) : 0.1}
                  stroke={colored ? state!.color : "#50637a"}
                  strokeWidth="2"
                  strokeDasharray={colored ? undefined : "6 5"}
                  vectorEffect="non-scaling-stroke"
                  data-testid={`polygon-${room.room_number}`}
                  data-status={colored ? state!.status : "Unregistered"}
                  data-mapped={colored ? "true" : "false"}
                />
              ) : (
                <circle
                  cx={room.label[0]}
                  cy={room.label[1]}
                  r="15"
                  fill="#fff"
                  fillOpacity=".55"
                  stroke="#50637a"
                  strokeDasharray="3 3"
                />
              )}
              <title>
                {label} · {t(room.room_type)}
                {room.area_sf
                  ? t(" · {{value0}} SF", { value0: room.area_sf })
                  : ""}
                {!geometry.length ? t(" · Boundary requires tracing") : ""}
                {colored
                  ? t(
                      " · Click for details; double-click to open in the 3D Viewer",
                    )
                  : ""}
              </title>
              <text
                x={room.label[0]}
                y={room.label[1] - 13}
                textAnchor="middle"
                className="blueprint-room-label"
              >
                {room.room_number}
                {colored
                  ? t(" · {{value0}}", {
                      value0: occupancyStatusLabel(state!.status),
                    })
                  : t(" · {{value0}}", { value0: roomState })}
              </text>
            </g>
          );
        })}
        {!blocked && selected && (
          <g className="blueprint-handles">
            {points.map((p, i) => (
              <circle
                key={i}
                data-vertex={i}
                cx={p[0]}
                cy={p[1]}
                r={Math.max(3, view.w / 220)}
                fill="#fff"
                stroke="#2345c6"
                strokeWidth="2"
              />
            ))}
          </g>
        )}
      </svg>
      {!blocked && review && !selected && (
        <aside
          className="blueprint-review-list"
          aria-label={t("Source room inventory")}
        >
          <header className="blueprint-review-header">
            <strong>{t("Review source boundaries")}</strong>
            <button
              className="icon-button"
              aria-label={t("Close polygon review")}
              onClick={() => {
                setReview(false);
                setSelected(null);
                setDrawing(false);
                setSourceQuery("");
              }}
            >
              <X size={17} />
            </button>
          </header>
          <p>
            {t(
              "49 wall traces are drafts. 25 shared/service regions require tracing. No mapping is approved automatically.",
            )}
          </p>
          <input
            aria-label={t("Find source room")}
            value={sourceQuery}
            onChange={(e) => setSourceQuery(e.target.value)}
            placeholder={t("Room number or type…")}
          />
          <div>
            {sourceRooms.map((r) => (
              <button
                className="text-button"
                key={r.key}
                onClick={() => {
                  moved.current = false;
                  choose(r);
                  setView({
                    x: r.label[0] - 350,
                    y: r.label[1] - 220,
                    w: 700,
                    h: 440,
                  });
                }}
              >
                {r.room_number} · {r.room_type} ·{" "}
                {r.points.length ? t("Review trace") : t("Trace needed")}
              </button>
            ))}
          </div>
        </aside>
      )}
      {!blocked && selected && (
        <aside
          className="blueprint-inspector"
          aria-label={t("Review {{value0}}", { value0: selected.room_number })}
        >
          {spaces.find(
            (s) =>
              String(s.office_number).trim().toLowerCase() ===
              selected.room_number.toLowerCase(),
          ) && (
            <button
              className="button secondary small"
              onClick={() => {
                const room = spaces.find(
                  (s) =>
                    String(s.office_number).trim().toLowerCase() ===
                    selected.room_number.toLowerCase(),
                );
                if (room) onSetViewpoint(room);
              }}
            >
              {t("Set Room Viewpoint")}
            </button>
          )}
          <div className="actions">
            <strong>
              {selected.room_number} · {selected.room_type}
            </strong>
            <button
              aria-label={t("Close polygon review")}
              className="text-button"
              onClick={() => {
                setSelected(null);
                setDrawing(false);
              }}
            >
              {t("Close")}
            </button>
          </div>
          <p>
            {selected.area_sf
              ? t("{{value0}} SF · ", { value0: selected.area_sf })
              : ""}
            {selected.review_note}
          </p>
          <p>
            {t(
              "Drag vertex handles to adjust. Draw traces along source walls, closing doorway openings along their wall plane. PDF points never become 3D coordinates.",
            )}
          </p>
          <div className="actions">
            <button
              className="button secondary small"
              onClick={() => {
                setPoints([]);
                setDrawing(true);
                setApproved(false);
              }}
            >
              {t("Draw boundary")}
            </button>
            <button
              className="button secondary small"
              disabled={!drawing}
              onClick={() => setDrawing(false)}
            >
              {t("Finish drawing")}
            </button>
            <button
              className="text-button"
              disabled={!points.length}
              onClick={() => {
                setPoints((p) => p.slice(0, -1));
                setApproved(false);
              }}
            >
              {t("Undo vertex")}
            </button>
            <button
              className="text-button"
              onClick={() => {
                setPoints(selected.points);
                setDrawing(false);
                setApproved(false);
              }}
            >
              {t("Reset source trace")}
            </button>
          </div>
          {drawing && (
            <p role="status">
              {t("Tap each wall corner on the plan, then Finish drawing.")}
            </p>
          )}
          <label>
            {t("Link existing room")}
            <select
              aria-label={t("Link existing room")}
              value={spaceId}
              onChange={(e) => {
                setSpaceId(e.target.value);
                setApproved(false);
              }}
            >
              <option value="">
                {t("Unregistered / no confirmed mapping")}
              </option>
              {spaces
                .filter(
                  (s) =>
                    String(s.office_number).trim().toLowerCase() ===
                    selected.room_number.toLowerCase(),
                )
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {String(s.office_number)}
                    {s.name ? t(" · {{value0}}", { value0: s.name }) : ""}
                  </option>
                ))}
            </select>
          </label>
          {!spaceId && (
            <button
              className="text-button"
              onClick={() => {
                const r = selected;
                setSelected(null);
                setDrawing(false);
                onRegister(r);
              }}
            >
              {t("Register this room in owner editor")}
            </button>
          )}
          <label className="checkbox">
            <input
              type="checkbox"
              checked={rentable}
              onChange={(e) => {
                setRentable(e.target.checked);
                setApproved(false);
              }}
            />
            {t("Include this room in rentable occupancy coloring")}
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={approved}
              onChange={(e) => setApproved(e.target.checked)}
            />
            {t("I reviewed the source boundary and confirm this mapping")}
          </label>
          {polygonError(points) && <p role="status">{polygonError(points)}</p>}
          <div className="actions">
            <button
              className="button primary small"
              disabled={busy || loading || drawing || !!polygonError(points)}
              onClick={() => void persist()}
            >
              {busy
                ? t("Saving…")
                : approved
                  ? t("Approve and save mapping")
                  : t("Save draft")}
            </button>
            {spaceId && (
              <button
                className="text-button"
                onClick={() => {
                  const s = spaces.find((r) => r.id === spaceId);
                  if (s) {
                    setSelected(null);
                    setDrawing(false);
                    onDetails(s);
                  }
                }}
              >
                {t("Edit room details")}
              </button>
            )}
          </div>
          {saved && <p role="status">{t(saved)}</p>}
        </aside>
      )}
      {filterControls}
      <div
        className="blueprint-legend"
        aria-label={t("Occupancy color legend")}
      >
        <strong>{t("FloorPlan key")}</strong>
        {Object.entries(occupancyColors).map(([s, c]) => (
          <span key={s}>
            <i style={{ background: c }} />
            {t(occupancyStatusLabel(s))}
          </span>
        ))}
        <small>{t("Double-click a room to open it in the 3D Viewer.")}</small>
      </div>
    </section>
  );
}
