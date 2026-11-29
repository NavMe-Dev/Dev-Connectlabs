import { useLayoutEffect, useState, type RefObject } from "react";
import type { ViewportRect } from "./viewer-viewport";

const layoutSelectors = [
  ".spaces-navigator[data-open='true']",
  ".spaces-navigator-toggle",
  ".experience-spaces:not([hidden])",
  ".experience-header",
  ".viewer-identity",
  ".cinematic-arrival[data-scene='complete'] .arrival-panel",
  ".connect-header",
  ".experience-view-controls",
  ".viewer-toolbar",
  ".viewer-control-dock",
  ".viewer-navigation-controls",
  ".connect-bottom-floating",
  ".connect-bottom-floorplan",
  ".viewer-platform-brand",
  ".viewer-contact-dock",
  ".admin-room-details-launcher",
  ".experience-mobile-space-details",
  ".viewer-footer-surface",
  ".public-floorplan-tools",
  ".blueprint-tools",
  ".blueprint-legend",
  ".public-floorplan-footer",
];
const bottomDockSelectors =
  ".viewer-control-dock, .connect-bottom-floating, .connect-bottom-floorplan, .viewer-platform-brand, .viewer-contact-dock, .blueprint-legend";

function isVisible(element: Element) {
  if (element.closest("[hidden], [aria-hidden='true'], [data-inactive='true']"))
    return false;
  const fullscreen = document.fullscreenElement;
  if (fullscreen && !fullscreen.contains(element)) return false;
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

function rectOf(element: Element): ViewportRect {
  const bounds = element.getBoundingClientRect();
  // Stable half-pixel measurements avoid refits from subpixel compositing.
  const round = (value: number) => Math.round(value * 2) / 2;
  return {
    x: round(bounds.left),
    y: round(bounds.top),
    width: round(bounds.width),
    height: round(bounds.height),
  };
}

/** Measure overlays in client coordinates without resizing either viewer. */
export function useViewerLayout({
  rootRef,
  layoutKey,
  panelOpen,
  sheetBreakpoint = 640,
}: {
  rootRef: RefObject<HTMLElement | null>;
  layoutKey: string;
  panelOpen: boolean;
  sheetBreakpoint?: number;
}): readonly ViewportRect[] {
  const [occlusions, setOcclusions] = useState<readonly ViewportRect[]>([]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let timer = 0;
    let disposed = false;
    let searchEnvelope: ViewportRect | undefined;
    let searchViewport = "";
    const watched = new Set<Element>();
    const observer = new ResizeObserver(() => schedule());
    const measure = () => {
      if (disposed) return;
      const elements = [...root.querySelectorAll(layoutSelectors.join(","))];
      const iframes = [...root.querySelectorAll(".viewer-frame iframe")];
      const header = root.querySelector(".experience-header, .connect-header");
      // Enlarged text changes these docks' heights. Stack them using their
      // measured sizes so the viewing controls cannot cover Ask Craig.
      for (const [selector, property] of [
        [".viewer-contact-dock", "--a11y-contact-dock-height"],
        [".viewer-control-dock", "--a11y-control-dock-height"],
      ]) {
        const dock = root.querySelector(selector);
        if (!dock || !isVisible(dock)) continue;
        const next = `${Math.ceil(dock.getBoundingClientRect().height)}px`;
        if (root.style.getPropertyValue(property) !== next)
          root.style.setProperty(property, next);
      }
      if (header && isVisible(header)) {
        const bottom = Math.ceil(
          header.getBoundingClientRect().bottom -
            root.getBoundingClientRect().top,
        );
        const next = `${bottom}px`;
        const property = header.matches(".connect-header")
          ? "--admin-header-bottom"
          : "--experience-header-bottom";
        if (root.style.getPropertyValue(property) !== next)
          root.style.setProperty(property, next);
      }
      for (const [selector, property] of [
        [".public-floorplan-tools", "--public-plan-tools-bottom"],
        [".blueprint-tools", "--admin-plan-tools-bottom"],
      ]) {
        const planTools = root.querySelector(selector);
        if (!planTools || !isVisible(planTools)) continue;
        const next = `${Math.ceil(planTools.getBoundingClientRect().bottom - root.getBoundingClientRect().top)}px`;
        if (root.style.getPropertyValue(property) !== next)
          root.style.setProperty(property, next);
      }
      const planFooter = root.querySelector(".public-floorplan-footer");
      if (planFooter && isVisible(planFooter)) {
        const clearance = `${Math.ceil(root.getBoundingClientRect().bottom - planFooter.getBoundingClientRect().top + 8)}px`;
        if (
          root.style.getPropertyValue("--plan-footer-clearance") !== clearance
        )
          root.style.setProperty("--plan-footer-clearance", clearance);
      }
      for (const element of [root, ...elements, ...iframes]) {
        if (!watched.has(element)) {
          watched.add(element);
          observer.observe(element);
        }
      }

      // Reserve footer docks beneath search overlays and mobile sheets, including
      // safe-area padding and any increase from larger accessibility text.
      const publicPanel = root.querySelector(".experience-spaces");
      const searchPanel =
        publicPanel ||
        root.querySelector(
          '.workspace-stage > .spaces-navigator[data-open="true"]',
        );
      const planFilters = root.querySelector(".connect-bottom-floorplan");
      if (
        searchPanel ||
        (planFilters && isVisible(planFilters)) ||
        window.matchMedia(`(max-width: ${sheetBreakpoint}px)`).matches
      ) {
        const rootBounds = root.getBoundingClientRect();
        const panelBounds = searchPanel?.getBoundingClientRect();
        const sidePlanControls =
          root.dataset.floorView === "2d" &&
          window.matchMedia("(max-height: 500px) and (orientation: landscape)")
            .matches;
        const bottoms = [...root.querySelectorAll(bottomDockSelectors)]
          .filter(isVisible)
          // Short landscape keeps the public plan controls in a side rail.
          .filter(
            (element) =>
              !sidePlanControls || !element.closest(".public-floorplan-footer"),
          )
          .map((element) => ({
            element,
            bounds: element.getBoundingClientRect(),
          }))
          .filter(
            ({ element, bounds }) =>
              element === planFilters ||
              !panelBounds ||
              (bounds.left < panelBounds.right &&
                bounds.right > panelBounds.left),
          )
          .filter(
            ({ element, bounds }) =>
              element === planFilters ||
              bounds.top > rootBounds.top + rootBounds.height / 2,
          )
          .map(({ bounds }) => bounds.top);
        const reserve = Math.ceil(
          Math.max(72, ...bottoms.map((top) => rootBounds.bottom - top + 12)),
        );
        const next = `${reserve}px`;
        if (root.style.getPropertyValue("--search-panel-bottom") !== next)
          root.style.setProperty("--search-panel-bottom", next);
      }

      const rootBounds = root.getBoundingClientRect();
      const viewportKey = `${rootBounds.x},${rootBounds.y},${rootBounds.width},${rootBounds.height}`;
      if (viewportKey !== searchViewport) {
        searchViewport = viewportKey;
        searchEnvelope = undefined;
      }
      if (!panelOpen || !publicPanel || !isVisible(publicPanel))
        searchEnvelope = undefined;
      const next = elements.filter(isVisible).map((element) => {
        const rect = rectOf(element);
        if (!panelOpen || element !== publicPanel) return rect;
        // Filtering can shrink the content-sized search panel. Keep its largest
        // footprint for this opening so typing never recenters or zooms the plan.
        // A growing panel still reserves its actual area; resize/close resets it.
        if (!searchEnvelope) searchEnvelope = rect;
        else {
          const x = Math.min(searchEnvelope.x, rect.x);
          const y = Math.min(searchEnvelope.y, rect.y);
          searchEnvelope = {
            x,
            y,
            width:
              Math.max(
                searchEnvelope.x + searchEnvelope.width,
                rect.x + rect.width,
              ) - x,
            height:
              Math.max(
                searchEnvelope.y + searchEnvelope.height,
                rect.y + rect.height,
              ) - y,
          };
        }
        return searchEnvelope;
      });
      for (const iframe of iframes.filter(isVisible)) {
        const bounds = rectOf(iframe);
        // Native controls live inside the cross-origin frame. Reserve their
        // supported corner areas; do not modify or cover the embedded controls.
        const height = Math.min(64, bounds.height);
        next.push(
          {
            x: bounds.x,
            y: bounds.y + bounds.height - height,
            width: Math.min(230, bounds.width),
            height,
          },
          {
            x: bounds.x + Math.max(0, bounds.width - 110),
            y: bounds.y + bounds.height - height,
            width: Math.min(110, bounds.width),
            height,
          },
        );
      }
      setOcclusions((previous) =>
        JSON.stringify(previous) === JSON.stringify(next) ? previous : next,
      );
    };
    function schedule() {
      clearTimeout(timer);
      timer = window.setTimeout(measure, 120);
    }
    const mutations = new MutationObserver(schedule);
    mutations.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: [
        "hidden",
        "aria-hidden",
        "data-open",
        "data-inactive",
        "data-scene",
        "data-arrival",
        "class",
        "style",
      ],
    });
    measure();
    // Measure settled transitions too, without sampling or chasing animation.
    root.addEventListener("transitionend", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    document.addEventListener("fullscreenchange", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    return () => {
      disposed = true;
      clearTimeout(timer);
      observer.disconnect();
      mutations.disconnect();
      root.removeEventListener("transitionend", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      document.removeEventListener("fullscreenchange", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  }, [rootRef, layoutKey, panelOpen, sheetBreakpoint]);

  return occlusions;
}
