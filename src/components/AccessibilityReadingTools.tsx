import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "../i18n";
import type { AccessibilityPreferences } from "../lib/accessibility";

export function AccessibilityReadingTools({
  cursor,
  tooltips,
}: Pick<AccessibilityPreferences, "cursor" | "tooltips">) {
  const { i18n } = useTranslation();
  const reading = useRef<HTMLDivElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{
    text: string;
    target: HTMLElement;
    x: number;
  } | null>(null);
  useLayoutEffect(() => {
    const element = tooltip.current;
    if (!tip || !element) return;
    const viewport = window.visualViewport;
    const boundary =
      tip.target.closest<HTMLElement>("[data-tooltip-boundary]") || tip.target;
    const place = () => {
      if (!tip.target.isConnected) {
        setTip(null);
        return;
      }
      const margin = 8;
      const gap = 8;
      const left = (viewport?.offsetLeft || 0) + margin;
      const top = (viewport?.offsetTop || 0) + margin;
      const right = left + (viewport?.width || innerWidth) - margin * 2;
      const bottom = top + (viewport?.height || innerHeight) - margin * 2;
      element.style.maxWidth = `${Math.max(0, Math.min(240, right - left))}px`;
      const box = element.getBoundingClientRect();
      const target = boundary.getBoundingClientRect();
      const clamp = (value: number, min: number, max: number) =>
        Math.max(min, Math.min(value, Math.max(min, max)));
      let x = clamp(tip.x, left, right - box.width);
      let y = target.bottom + gap;
      if (y + box.height > bottom) {
        if (target.top - gap - box.height >= top) {
          y = target.top - gap - box.height;
        } else if (target.right + gap + box.width <= right) {
          x = target.right + gap;
          y = clamp(target.top, top, bottom - box.height);
        } else if (target.left - gap - box.width >= left) {
          x = target.left - gap - box.width;
          y = clamp(target.top, top, bottom - box.height);
        } else {
          // Very small viewports may have no free side. Keep the measured
          // tooltip in view rather than assuming a fixed tooltip height.
          y = clamp(target.top - gap - box.height, top, bottom - box.height);
        }
      }
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    observer.observe(tip.target);
    if (boundary !== tip.target) observer.observe(boundary);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [tip]);
  useEffect(() => {
    setTip(null);
    if (cursor !== "guide" && cursor !== "mask" && !tooltips) return;
    const showTip = (element: Element | null, x: number, y: number) => {
      if (reading.current) reading.current.style.top = `${y}px`;
      const target = element?.closest<HTMLElement>(
        "[title], [aria-label], button, a, summary",
      );
      const text =
        target?.getAttribute("title") ||
        target?.getAttribute("aria-label") ||
        target?.innerText;
      if (tooltips && target && text?.trim())
        setTip({ text: text.trim().slice(0, 180), target, x });
      else setTip(null);
    };
    const pointer = (event: PointerEvent) =>
      showTip(
        event.target instanceof Element ? event.target : null,
        event.clientX,
        event.clientY,
      );
    const focus = (event: FocusEvent) => {
      if (!(event.target instanceof Element)) return;
      const rect = event.target.getBoundingClientRect();
      showTip(event.target, rect.left, rect.bottom);
    };
    const clear = () => setTip(null);
    document.addEventListener("pointermove", pointer);
    document.addEventListener("focusin", focus);
    document.addEventListener("pointerleave", clear);
    document.addEventListener("focusout", clear);
    return () => {
      document.removeEventListener("pointermove", pointer);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("pointerleave", clear);
      document.removeEventListener("focusout", clear);
    };
  }, [cursor, tooltips, i18n.language]);
  return createPortal(
    <>
      {(cursor === "guide" || cursor === "mask") && (
        <div
          ref={reading}
          className={`a11y-reading-${cursor}`}
          aria-hidden="true"
        />
      )}
      {tooltips && tip && (
        <div
          ref={tooltip}
          className="a11y-tooltip"
          role="tooltip"
          style={{ left: 0, top: 0, width: "max-content" }}
        >
          {tip.text}
        </div>
      )}
    </>,
    document.body,
  );
}
