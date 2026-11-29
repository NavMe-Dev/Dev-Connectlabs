import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Crosshair } from "lucide-react";
import type { MpSdk } from "@matterport/sdk";
import type { Row } from "../lib/types";
import { hasEquipmentPosition } from "../lib/equipment";
import { t, useTranslation } from "../i18n";
import "./EquipmentTourIndicator.css";

type Rect = { x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };
type Projection = Point & {
  key: string;
  sdk: MpSdk;
  label: Rect | null;
  leader: Point | null;
};

const overlaySelector = [
  ".tour-preview-player",
  ".tour-preview-details",
  ".experience-header",
  ".viewer-identity",
  ".experience-view-controls",
  ".viewer-control-dock",
  ".viewer-contact-dock",
  ".viewer-platform-brand",
  ".equipment-info-card",
  ".tour-equipment-label",
].join(",");
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(value, Math.max(min, max)));
const overlaps = (a: Rect, b: Rect, gap = 0) =>
  a.x < b.x + b.width + gap &&
  a.x + a.width > b.x - gap &&
  a.y < b.y + b.height + gap &&
  a.y + a.height > b.y - gap;
const visible = (element: Element) => {
  if (element.closest("[hidden], [aria-hidden='true']")) return false;
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    style.opacity !== "0" &&
    rect.width > 0 &&
    rect.height > 0
  );
};

/** A read-only indication at the current equipment's saved model anchor. */
export function EquipmentTourIndicator({
  sdk,
  host,
  item,
  priority = 0,
  chapter = false,
}: {
  sdk: MpSdk | null;
  host: RefObject<HTMLDivElement | null>;
  item: Row;
  priority?: number;
  chapter?: boolean;
}) {
  useTranslation();
  const key = JSON.stringify([
    item.id,
    item.position_x,
    item.position_y,
    item.position_z,
  ]);
  const latest = useRef({ item, key });
  latest.current = { item, key };
  const [point, setPoint] = useState<Projection | null>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const labelHeight = useRef(60);
  const projectRef = useRef(() => {});

  useEffect(() => {
    projectRef.current();
  }, [key]);
  useLayoutEffect(() => {
    const label = labelRef.current;
    if (!label) return;
    const measure = () => {
      const height = label.getBoundingClientRect().height;
      if (height > 0 && Math.abs(height - labelHeight.current) > 0.5) {
        labelHeight.current = height;
        projectRef.current();
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(label);
    measure();
    return () => observer.disconnect();
  }, [point?.key, Boolean(point?.label)]);

  useEffect(() => {
    if (!sdk?.Camera?.pose || !sdk.Conversion?.worldToScreen) {
      setPoint(null);
      return;
    }
    const root = host.current?.closest(".experience") || host.current;
    if (!root) return;
    let pose: MpSdk.Camera.Pose | null = null;
    let frame = 0;
    const watched = new Set<Element>();
    const observer = new ResizeObserver(schedule);
    function schedule() {
      if (!frame) frame = requestAnimationFrame(project);
    }
    function project() {
      frame = 0;
      const container = host.current;
      const current = latest.current;
      if (!container || !pose || !hasEquipmentPosition(current.item)) {
        setPoint(null);
        return;
      }
      const bounds = container.getBoundingClientRect();
      const overlays = [...root!.querySelectorAll(overlaySelector)];
      for (const element of [container, ...overlays]) {
        if (!watched.has(element)) {
          watched.add(element);
          observer.observe(element);
        }
      }
      for (const element of watched) {
        if (element !== container && !overlays.includes(element)) {
          observer.unobserve(element);
          watched.delete(element);
        }
      }
      const obstacles = overlays
        .filter(
          (element) =>
            (element.matches(".tour-equipment-label")
              ? element.getBoundingClientRect().width > 0 &&
                getComputedStyle(element).visibility !== "hidden"
              : visible(element)) &&
            (!element.matches(".tour-equipment-label") ||
              Number(
                element.closest<HTMLElement>(".tour-equipment-indicator")
                  ?.dataset.labelPriority ?? Infinity,
              ) < priority),
        )
        .map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            x: rect.left - bounds.left,
            y: rect.top - bounds.top,
            width: rect.width,
            height: rect.height,
          };
        });
      const player = root!.querySelector(".tour-preview-player");
      const css = player ? getComputedStyle(player) : null;
      const inset = (value: string | undefined) =>
        Math.max(0, Number.parseFloat(value || "") || 0);
      const margin = 8;
      const footerHeight = container.classList.contains(
        "viewer-frame-custom-footer",
      )
        ? container
            .querySelector(".viewer-footer-surface")
            ?.getBoundingClientRect().height || 0
        : 0;
      const viewport: Rect = {
        x: inset(css?.scrollPaddingLeft) + margin,
        y: inset(css?.scrollPaddingTop) + margin,
        width: Math.max(
          0,
          bounds.width -
            inset(css?.scrollPaddingLeft) -
            inset(css?.scrollPaddingRight) -
            margin * 2,
        ),
        height: Math.max(
          0,
          bounds.height -
            inset(css?.scrollPaddingTop) -
            Math.max(inset(css?.scrollPaddingBottom), footerHeight) -
            margin * 2,
        ),
      };
      try {
        // The navigation camera looks at this exact saved XYZ. Native stem
        // vectors and screen-center fallbacks must never move the indication.
        const p = sdk!.Conversion.worldToScreen(
          {
            x: Number(current.item.position_x),
            y: Number(current.item.position_y),
            z: Number(current.item.position_z),
          },
          pose,
          { w: bounds.width, h: bounds.height },
        );
        const radius = 18;
        const anchor = {
          x: p.x - radius,
          y: p.y - radius,
          width: radius * 2,
          height: radius * 2,
        };
        if (
          ![p.x, p.y, p.z].every(Number.isFinite) ||
          p.z < 0 ||
          p.z > 1 ||
          anchor.x < viewport.x ||
          anchor.y < viewport.y ||
          anchor.x + anchor.width > viewport.x + viewport.width ||
          anchor.y + anchor.height > viewport.y + viewport.height ||
          obstacles.some((rect) => overlaps(anchor, rect, 4))
        ) {
          setPoint(null);
          return;
        }
        const width = Math.min(
          Math.min(bounds.width, bounds.height) < 600 ? 180 : 220,
          viewport.width,
        );
        const height = labelHeight.current;
        const gap = radius + 12;
        const candidates = [
          { x: p.x - width / 2, y: p.y - gap - height },
          { x: p.x - width / 2, y: p.y + gap },
          { x: p.x - gap - width, y: p.y - height / 2 },
          { x: p.x + gap, y: p.y - height / 2 },
        ].map(({ x, y }) => ({
          x: clamp(x, viewport.x, viewport.x + viewport.width - width),
          y: clamp(y, viewport.y, viewport.y + viewport.height - height),
          width,
          height,
        }));
        const label =
          candidates.find(
            (rect) =>
              rect.height <= viewport.height &&
              !overlaps(rect, anchor, 6) &&
              !obstacles.some((obstacle) => overlaps(rect, obstacle, 6)),
          ) || null;
        const leader = label
          ? {
              x: clamp(p.x, label.x, label.x + label.width),
              y: clamp(p.y, label.y, label.y + label.height),
            }
          : null;
        setPoint({
          x: p.x,
          y: p.y,
          key: current.key,
          sdk: sdk!,
          label,
          leader,
        });
      } catch {
        setPoint(null);
      }
    }
    projectRef.current = schedule;
    const subscription = sdk.Camera.pose.subscribe((value) => {
      pose = value;
      schedule();
    });
    const mutation = new MutationObserver((records) => {
      const changed = records.some((record) => {
        if (record.type === "attributes")
          return (
            record.target instanceof Element &&
            (record.target === root || record.target.matches(overlaySelector))
          );
        return [...record.addedNodes, ...record.removedNodes].some(
          (node) =>
            node instanceof Element &&
            (node.matches(overlaySelector) ||
              Boolean(node.querySelector(overlaySelector))),
        );
      });
      if (changed) schedule();
    });
    mutation.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["hidden", "class", "data-tour-focused"],
    });
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    return () => {
      subscription.cancel();
      observer.disconnect();
      mutation.disconnect();
      cancelAnimationFrame(frame);
      projectRef.current = () => {};
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  }, [sdk, host, priority]);

  if (!sdk || point?.sdk !== sdk || point.key !== key) return null;
  const name = t(String(item.name || "Equipment"));
  return (
    <div
      className="tour-equipment-indicator"
      role="img"
      aria-label={`${t(chapter ? "Equipment" : "Selected Equipment")}: ${name}`}
      data-equipment-id={String(item.id)}
      data-label-priority={priority}
      data-chapter={chapter}
    >
      {point.label && point.leader && (
        <svg className="tour-equipment-leader" aria-hidden="true">
          <line
            x1={point.x}
            y1={point.y}
            x2={point.leader.x}
            y2={point.leader.y}
          />
        </svg>
      )}
      <span
        className="tour-equipment-anchor"
        style={{ left: point.x, top: point.y }}
        aria-hidden="true"
      >
        <Crosshair size={22} strokeWidth={2.25} />
      </span>
      {point.label && (
        <div
          ref={labelRef}
          className="tour-equipment-label"
          style={{
            left: point.label.x,
            top: point.label.y,
            width: point.label.width,
          }}
          aria-hidden="true"
        >
          <span>{t(chapter ? "Equipment" : "Selected Equipment")}</span>
          <strong>{name}</strong>
        </div>
      )}
    </div>
  );
}
