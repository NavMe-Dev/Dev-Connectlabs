import { t, useTranslation } from "../i18n";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import type { MpSdk } from "@matterport/sdk";
import type { Data } from "../lib/data";
import { occupancyStatusLabel, resolveOccupancy } from "../lib/occupancy";
import type { Row } from "../lib/types";

// These are projected controls at registered marker anchors, never PDF coordinates.
export function RoomLabels({
  sdk,
  host,
  data,
  scanId,
  visibleSpaceIds,
  selected,
  onSelect,
}: {
  sdk: MpSdk | null;
  host: RefObject<HTMLDivElement | null>;
  data: Data;
  scanId: string;
  visibleSpaceIds?: string[];
  selected?: string;
  onSelect: (room: Row) => void;
}) {
  useTranslation();
  const [labels, setLabels] = useState<
    { room: Row; x: number; y: number; pinned?: boolean }[]
  >([]);
  const latest = useRef({ data, visibleSpaceIds, selected });
  latest.current = { data, visibleSpaceIds, selected };
  const project = useRef<() => void>(() => {});
  useEffect(() => {
    project.current();
  }, [data, visibleSpaceIds, selected]);
  useEffect(() => {
    if (!sdk?.Camera?.pose || !sdk.Conversion?.worldToScreen) return;
    let pose: MpSdk.Camera.Pose | null = null;
    let frame = 0;
    const render = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const { data, visibleSpaceIds, selected } = latest.current;
        if (!pose || !host.current) return;
        if (!selected) {
          setLabels([]);
          return;
        }
        const bounds = host.current.getBoundingClientRect();
        const { width, height } = bounds;
        const root = host.current.closest(
          ".experience-immersive, .admin-experience",
        );
        const obstacles = Array.from(
          root?.querySelectorAll<HTMLElement>(
            ".experience-spaces:not([hidden]), .spaces-navigator[data-open='true'], .experience-header, .connect-header, .experience-view-controls, .viewer-toolbar, .viewer-control-dock, .room-view-controls",
          ) || [],
        ).map((element) => element.getBoundingClientRect());
        const next: { room: Row; x: number; y: number; pinned?: boolean }[] =
          [];
        const markers = data.markers.filter(
          (m) =>
            m.scan_id === scanId &&
            m.visible &&
            m.space_id === selected &&
            (!visibleSpaceIds || visibleSpaceIds.includes(String(m.space_id))),
        );
        for (const marker of markers) {
          const room = data.spaces.find((s) => s.id === marker.space_id);
          if (!room?.office_number) continue;
          const point = sdk.Conversion.worldToScreen(
            {
              x: Number(marker.position_x),
              y: Number(marker.position_y) + 0.3,
              z: Number(marker.position_z),
            },
            pose,
            { w: width, h: height },
          );
          if (
            ![point.x, point.y, point.z].every(Number.isFinite) ||
            point.z < 0 ||
            point.z > 1 ||
            point.x < 72 ||
            point.x > width - 72 ||
            point.y < 65 ||
            point.y > height - 140
          )
            continue;
          const x = bounds.left + point.x;
          const y = bounds.top + point.y;
          if (
            obstacles.some(
              (rect) =>
                rect.width > 0 &&
                rect.height > 0 &&
                x + 75 > rect.left &&
                x - 75 < rect.right &&
                y + 24 > rect.top &&
                y - 24 < rect.bottom,
            )
          )
            continue;
          next.push({ room, x: point.x, y: point.y });
          break;
        }
        // Keep the selected room available when its anchor leaves the camera.
        const selectedRoom = data.spaces.find((room) => room.id === selected);
        if (
          selectedRoom &&
          (!visibleSpaceIds || visibleSpaceIds.includes(selectedRoom.id)) &&
          next.length === 0
        ) {
          const header = root
            ?.querySelector(".experience-header, .connect-header")
            ?.getBoundingClientRect();
          const top = Math.max(
            110,
            (header?.bottom ?? bounds.top) - bounds.top + 32,
          );
          const positions = [
            { x: width / 2, y: top },
            { x: width - 110, y: top },
            { x: 110, y: top },
          ];
          const position = positions.find(
            ({ x, y }) =>
              x >= 75 &&
              x <= width - 75 &&
              y < height - 140 &&
              !obstacles.some(
                (rect) =>
                  rect.width > 0 &&
                  rect.height > 0 &&
                  bounds.left + x + 75 > rect.left &&
                  bounds.left + x - 75 < rect.right &&
                  bounds.top + y + 24 > rect.top &&
                  bounds.top + y - 24 < rect.bottom,
              ),
          );
          if (position)
            next.unshift({ room: selectedRoom, ...position, pinned: true });
        }
        setLabels(next);
      });
    };
    project.current = render;
    const sub = sdk.Camera.pose.subscribe((p) => {
      pose = p;
      render();
    });
    const observer = new ResizeObserver(render);
    if (host.current) observer.observe(host.current);
    const panel = host.current
      ?.closest(".experience-immersive, .admin-experience")
      ?.querySelector(".experience-spaces, .spaces-navigator");
    const panelObserver = new MutationObserver(render);
    if (panel) {
      observer.observe(panel);
      panelObserver.observe(panel, {
        attributes: true,
        attributeFilter: ["hidden", "data-walkthrough-details", "data-open"],
      });
    }
    return () => {
      sub.cancel();
      observer.disconnect();
      panelObserver.disconnect();
      cancelAnimationFrame(frame);
      project.current = () => {};
    };
  }, [sdk, scanId, host]);
  return (
    <div className="room-label-layer" aria-label={t("Room navigation labels")}>
      {labels.map(({ room, x, y, pinned }) => {
        const state = resolveOccupancy(room, data.occupancies, data.companies);
        return (
          <button
            key={room.id}
            className={`room-navigation-label${pinned ? " room-navigation-label-pinned" : ""}`}
            aria-pressed={selected === room.id}
            data-location={pinned ? "selection" : "registered-anchor"}
            style={
              {
                left: x,
                top: y,
                borderColor: state.color,
                "--room-status-color": state.color,
              } as CSSProperties
            }
            aria-label={`${t("published_status" in room ? "Select room" : "Go to room")} ${room.office_number} · ${t(occupancyStatusLabel(state.status))}`}
            onClick={() => onSelect(room)}
          >
            <span style={{ background: state.color }} />
            {pinned && <small>{t("Selected:")}</small>}
            {String(room.office_number)}{" "}
            <small>
              {"published_status" in room
                ? t(occupancyStatusLabel(String(room.published_status || "")))
                : t(occupancyStatusLabel(state.status))}
            </small>
          </button>
        );
      })}
    </div>
  );
}
