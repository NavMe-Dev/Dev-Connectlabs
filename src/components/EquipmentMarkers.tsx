import { useEffect, useRef, useState, type RefObject } from "react";
import { Check, Crosshair } from "lucide-react";
import type { MpSdk } from "@matterport/sdk";
import type { Row } from "../lib/types";
import { hasEquipmentPosition } from "../lib/equipment";
import { t, useTranslation } from "../i18n";
import "./EquipmentMarkers.css";

function markerColor(item: Row) {
  const media = item.media as
    { connectlabs?: { markerColor?: string } } | undefined;
  const value = media?.connectlabs?.markerColor;
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value : "#2196D2";
}

// Application-created markers and a temporary selected-native-tag indicator.
// Native tags retain their original rendering/identity; no SDK tag is mutated.
export function EquipmentMarkers({
  sdk,
  host,
  items,
  selected,
  onSelect,
}: {
  sdk: MpSdk | null;
  host: RefObject<HTMLDivElement | null>;
  items: Row[];
  selected?: string;
  onSelect?: (item: Row) => void;
}) {
  useTranslation();
  const [points, setPoints] = useState<
    {
      item: Row;
      x: number;
      y: number;
      cardBelow: boolean;
      labelLeft: number;
      labelWidth: number;
      connector: number;
    }[]
  >([]);
  const latest = useRef(items);
  latest.current = items;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const projectRef = useRef(() => {});
  useEffect(() => projectRef.current(), [items, selected]);
  useEffect(() => {
    if (!sdk?.Camera?.pose || !sdk.Conversion?.worldToScreen) return;
    let pose: MpSdk.Camera.Pose | null = null;
    let frame = 0;
    const project = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!host.current || !pose) return;
        const bounds = host.current.getBoundingClientRect();
        const { width, height } = bounds;
        const details = host.current
          .querySelector(".equipment-info-card")
          ?.getBoundingClientRect();
        const next: typeof points = [];
        for (const item of latest.current) {
          if (!hasEquipmentPosition(item)) continue;
          try {
            const native = !String(item.matterport_tag_id).startsWith(
              "connectlabs:",
            );
            const stem = (axis: string) =>
              native && Number.isFinite(Number(item[`stem_vector_${axis}`]))
                ? Number(item[`stem_vector_${axis}`])
                : 0;
            const p = sdk.Conversion.worldToScreen(
              {
                x: Number(item.position_x) + stem("x"),
                y: Number(item.position_y) + stem("y"),
                z: Number(item.position_z) + stem("z"),
              },
              pose,
              { w: width, h: height },
            );
            if (
              [p.x, p.y, p.z].every(Number.isFinite) &&
              p.z >= 0 &&
              p.z <= 1 &&
              p.x > 22 &&
              p.x < width - 22 &&
              p.y > 36 &&
              p.y < height - 80
            ) {
              const selected = selectedRef.current === item.matterport_tag_id;
              const covered =
                selected &&
                details &&
                p.x + 18 > details.left - bounds.left &&
                p.x - 18 < details.right - bounds.left &&
                p.y + 18 > details.top - bounds.top &&
                p.y - 18 < details.bottom - bounds.top;
              const y = covered
                ? Math.min(p.y, details.top - bounds.top - 30)
                : p.y;
              next.push({
                item,
                x: p.x,
                y,
                connector: Math.max(0, p.y - y - 18),
                cardBelow: y < 180,
                labelWidth: Math.min(220, width - 32),
                labelLeft:
                  Math.max(
                    16,
                    Math.min(
                      p.x - Math.min(220, width - 32) / 2,
                      width - 16 - Math.min(220, width - 32),
                    ),
                  ) -
                  p.x +
                  18,
              });
            }
          } catch {
            /* A transient camera projection does not affect the viewer. */
          }
        }
        setPoints(next);
      });
    };
    projectRef.current = project;
    const sub = sdk.Camera.pose.subscribe((value) => {
      pose = value;
      project();
    });
    const observer = new ResizeObserver(project);
    if (host.current) observer.observe(host.current);
    return () => {
      sub.cancel();
      observer.disconnect();
      cancelAnimationFrame(frame);
      projectRef.current = () => {};
    };
  }, [sdk, host]);
  return (
    <div className="equipment-marker-layer" aria-label={t("Equipment markers")}>
      {points.map(
        ({ item, x, y, cardBelow, labelLeft, labelWidth, connector }) => {
          const applicationCreated = String(item.matterport_tag_id).startsWith(
            "connectlabs:",
          );
          const isSelected = selected === item.matterport_tag_id;
          return (
            <div
              key={item.id}
              className="equipment-marker-anchor"
              style={{ left: x, top: y }}
            >
              {isSelected && connector > 0 && (
                <span
                  className="equipment-selection-connector"
                  style={{ height: connector }}
                  aria-hidden="true"
                />
              )}
              <button
                type="button"
                className={`equipment-map-marker ${applicationCreated ? "equipment-map-marker-connectlabs" : "equipment-location-indicator"}`}
                aria-label={`${t("Equipment")}: ${t(String(item.name))}`}
                aria-pressed={isSelected}
                title={t(String(item.name))}
                style={{
                  backgroundColor: isSelected ? "#f2c765" : markerColor(item),
                }}
                onClick={() => onSelect?.(item)}
              >
                {isSelected ? (
                  <Check size={22} strokeWidth={3} aria-hidden="true" />
                ) : applicationCreated ? (
                  <span
                    className="equipment-map-marker-point"
                    aria-hidden="true"
                  />
                ) : (
                  <Crosshair size={22} aria-hidden="true" />
                )}
              </button>
              {isSelected && (
                <div
                  className={`equipment-selection-label${cardBelow ? " equipment-selection-label-below" : ""}`}
                  style={{ left: labelLeft, width: labelWidth }}
                  role="status"
                >
                  <span>{t("Selected Equipment")}</span>
                  <strong>{t(String(item.name || "Equipment"))}</strong>
                </div>
              )}
            </div>
          );
        },
      )}
    </div>
  );
}
