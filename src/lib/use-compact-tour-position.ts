import {
  useLayoutEffect,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { placeCompactTour } from "./compact-tour-layout";
import type { ExperienceLayout } from "./experience-device";
import { intersectViewport, type ViewportRect } from "./viewer-viewport";

const obstacleSelector = [
  ".experience-header",
  ".connect-header",
  ".experience-view-controls",
  ".viewer-control-dock",
  ".viewer-contact-dock",
  ".viewer-platform-brand",
  ".connect-bottom-floating",
  ".experience-spaces:not([hidden])",
  ".spaces-navigator[data-open='true']",
  ".admin-room-details-launcher",
  ".viewer-toolbar",
].join(",");

const rounded = (value: number) => Math.round(value * 2) / 2;
function rectOf(element: Element): ViewportRect {
  const rect = element.getBoundingClientRect();
  return {
    x: rounded(rect.left),
    y: rounded(rect.top),
    width: rounded(rect.width),
    height: rounded(rect.height),
  };
}

function isVisible(element: Element) {
  if (element.closest("[hidden], [aria-hidden='true'], [data-inactive='true']"))
    return false;
  if (
    document.fullscreenElement &&
    !document.fullscreenElement.contains(element)
  )
    return false;
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    style.opacity !== "0" &&
    rect.width > 0 &&
    rect.height > 0
  );
}

/** Position just the guide; production headers, docks and branding stay put. */
export function useCompactTourPosition(
  ref: RefObject<HTMLElement | null>,
  layout: ExperienceLayout,
  focused = false,
): CSSProperties {
  const [position, setPosition] = useState<CSSProperties>({
    position: "fixed",
    left: 12,
    top: 12,
    width: "min(420px, calc(100vw - 24px))",
    maxHeight: "calc(100dvh - 24px)",
    visibility: "hidden",
  });

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;
    const root =
      panel.closest<HTMLElement>(".experience, .admin-experience") ||
      panel.closest<HTMLElement>(".viewer-workspace") ||
      panel.parentElement;
    if (!root) return;
    let frame = 0;
    let disposed = false;
    let requestedHeight = 0;
    let constrainedHeight: number | undefined;
    const watched = new Set<Element>();
    const observer = new ResizeObserver(schedule);

    function schedule() {
      if (!disposed && !frame) frame = requestAnimationFrame(measure);
    }
    function measure() {
      frame = 0;
      if (disposed) return;
      const visual = window.visualViewport;
      const visibleViewport = {
        x: visual?.offsetLeft || 0,
        y: visual?.offsetTop || 0,
        width: visual?.width || window.innerWidth,
        height: visual?.height || window.innerHeight,
      };
      const rootBounds = rectOf(root!);
      const visibleBounds =
        rootBounds.width > 0 && rootBounds.height > 0
          ? intersectViewport(visibleViewport, rootBounds)
          : visibleViewport;
      // Computed scroll padding resolves env(safe-area-inset-*) to pixels,
      // keeping duration and exit clear of home indicators and display notches.
      const css = getComputedStyle(panel!);
      const safe = (value: string) =>
        Math.max(0, Number.parseFloat(value) || 0);
      const top = safe(css.scrollPaddingTop);
      const right = safe(css.scrollPaddingRight);
      const bottom = safe(css.scrollPaddingBottom);
      const left = safe(css.scrollPaddingLeft);
      const viewport = {
        x: visibleBounds.x + left,
        y: visibleBounds.y + top,
        width: Math.max(0, visibleBounds.width - left - right),
        height: Math.max(0, visibleBounds.height - top - bottom),
      };
      const elements = [...root!.querySelectorAll(obstacleSelector)].filter(
        (element) => !panel!.contains(element),
      );
      const nextWatched = new Set<Element>([root!, panel!, ...elements]);
      for (const element of watched) {
        if (!nextWatched.has(element)) {
          observer.unobserve(element);
          watched.delete(element);
        }
      }
      for (const element of nextWatched) {
        if (!watched.has(element)) {
          observer.observe(element);
          watched.add(element);
        }
      }
      const portrait = viewport.height >= viewport.width;
      const desiredWidth = focused
        ? Math.min(
            layout === "phone" && !portrait ? 640 : 560,
            viewport.width - 24,
          )
        : layout === "phone"
          ? portrait
            ? viewport.width - 24
            : Math.min(540, viewport.width - 24)
          : layout === "kiosk"
            ? 460
            : 420;
      const measuredHeight = panel!.getBoundingClientRect().height;
      // Retain the last unconstrained measurement while maxHeight is applied;
      // measuring that clipped height as the next request would alternate
      // between expanding and clipping on every ResizeObserver callback.
      if (
        constrainedHeight === undefined ||
        Math.abs(measuredHeight - constrainedHeight) > 0.5
      )
        requestedHeight = measuredHeight;
      const obstacles = elements.filter(isVisible).map(rectOf);
      const placed = placeCompactTour(
        viewport,
        { width: desiredWidth, height: requestedHeight },
        obstacles,
        focused || (layout === "kiosk" && portrait) ? "center" : "left",
      );
      constrainedHeight =
        placed.height < requestedHeight - 0.5 ? placed.height : undefined;
      const details = placeCompactTour(
        viewport,
        {
          width:
            layout === "phone"
              ? portrait
                ? Math.min(366, viewport.width - 24)
                : 320
              : 420,
          height: 240,
        },
        [...obstacles, placed],
      );
      const next: CSSProperties & Record<`--tour-details-${string}`, string> = {
        position: "fixed",
        left: rounded(placed.x),
        top: rounded(placed.y),
        width: rounded(placed.width),
        maxHeight: rounded(
          constrainedHeight ?? Math.max(0, viewport.height - 24),
        ),
        visibility:
          placed.width > 0 && placed.height > 0 ? "visible" : "hidden",
        "--tour-details-left": `${rounded(details.x)}px`,
        "--tour-details-top": `${rounded(details.y)}px`,
        "--tour-details-width": `${rounded(details.width)}px`,
        "--tour-details-max-height": `${rounded(details.height)}px`,
      };
      setPosition((previous) =>
        Object.keys(next).every(
          (key) =>
            previous[key as keyof CSSProperties] ===
            next[key as keyof CSSProperties],
        )
          ? previous
          : next,
      );
    }

    const mutations = new MutationObserver((records) => {
      const relevant = records.some((record) => {
        // Playback changes text and progress styles each second. They do not
        // alter any external dock, so they must not trigger layout sampling.
        if (panel.contains(record.target)) return false;
        if (record.type === "attributes") {
          const element = record.target as Element;
          return (
            element === root ||
            element.matches(obstacleSelector) ||
            [...watched].some(
              (candidate) => candidate !== panel && element.contains(candidate),
            )
          );
        }
        return [...record.addedNodes, ...record.removedNodes].some(
          (node) =>
            node instanceof Element &&
            (node.matches(obstacleSelector) ||
              Boolean(node.querySelector(obstacleSelector))),
        );
      });
      if (relevant) schedule();
    });
    mutations.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        "class",
        "style",
        "hidden",
        "aria-hidden",
        "data-open",
        "data-inactive",
        "data-tour-focused",
      ],
    });
    const settled = (event: Event) => {
      if (event.target instanceof Node && !panel.contains(event.target))
        schedule();
    };
    root.addEventListener("transitionend", settled);
    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    window.addEventListener("scroll", schedule, true);
    document.addEventListener("fullscreenchange", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    measure();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
      root.removeEventListener("transitionend", settled);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      window.removeEventListener("scroll", schedule, true);
      document.removeEventListener("fullscreenchange", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [ref, layout, focused]);

  return position;
}
