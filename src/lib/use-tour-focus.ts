import { useLayoutEffect, type RefObject } from "react";

// These are application controls over the scan. The iframe and its scene stay
// mounted and interactive throughout a tour.
const chromeSelector = [
  ".experience-header",
  ".connect-header",
  ".experience-view-controls",
  ".experience-spaces",
  ".spaces-navigator",
  ".admin-room-details-launcher",
  ".mobile-viewer-tools-panel",
  ".viewer-control-dock",
  ".viewer-contact-dock",
  ".viewer-platform-brand",
  ".connect-bottom-floating",
  ".viewer-toolbar",
  ".viewer-footer-surface",
  ".room-label-layer",
  ".equipment-marker-layer",
  ".equipment-info-card",
  ".marker-popup",
  ".popup-connector",
  ".occupancy-filter-empty",
].join(",");
const frameSelector = ".viewer-frame > iframe";
const observedSelector = `${chromeSelector},${frameSelector}`;

/** Temporarily clear tour chrome without changing the existing shell layout. */
export function useTourFocus(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
) {
  useLayoutEffect(() => {
    const player = ref.current;
    const root = player?.closest<HTMLElement>(".experience, .admin-experience");
    if (!player || !root) return;
    if (!active) {
      root.setAttribute("data-tour-focused", "false");
      return;
    }

    const previousFocused = root.getAttribute("data-tour-focused");
    const originalInert = new Map<HTMLElement, string | null>();
    const originalTabIndex = new Map<HTMLIFrameElement, string | null>();
    const focused = document.activeElement;
    let maskedFocus = false;

    function maskChrome() {
      for (const element of root!.querySelectorAll<HTMLElement>(
        chromeSelector,
      )) {
        if (element.contains(player) || originalInert.has(element)) continue;
        originalInert.set(element, element.getAttribute("inert"));
        if (focused instanceof Node && element.contains(focused))
          maskedFocus = true;
        element.inert = true;
      }
      // The scan stays pointer-interactive. Sequential keyboard navigation
      // stays with the guide instead of entering masked cross-origin controls.
      for (const frame of root!.querySelectorAll<HTMLIFrameElement>(
        frameSelector,
      )) {
        if (originalTabIndex.has(frame)) continue;
        originalTabIndex.set(frame, frame.getAttribute("tabindex"));
        if (focused === frame) maskedFocus = true;
        frame.setAttribute("tabindex", "-1");
      }
    }

    // Masking preserves every element's dimensions, so ending the tour restores
    // the exact existing alignment, language, theme and scroll state.
    root.setAttribute("data-tour-focused", "true");
    maskChrome();
    if (maskedFocus) {
      const target = player.querySelector<HTMLElement>(
        "button:not(:disabled), [tabindex='-1']",
      );
      target?.focus({ preventScroll: true });
    }

    // A tour can reveal a marker or refresh published data. Newly mounted
    // overlays must inherit the same keyboard restrictions as existing ones.
    const observer = new MutationObserver((records) => {
      const addedChrome = records.some(
        (record) =>
          !player.contains(record.target) &&
          [...record.addedNodes].some(
            (node) =>
              node instanceof Element &&
              (node.matches(observedSelector) ||
                Boolean(node.querySelector(observedSelector))),
          ),
      );
      if (addedChrome) maskChrome();
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const [element, value] of originalInert) {
        if (value === null) element.removeAttribute("inert");
        else element.setAttribute("inert", value);
      }
      for (const [frame, value] of originalTabIndex) {
        if (value === null) frame.removeAttribute("tabindex");
        else frame.setAttribute("tabindex", value);
      }
      if (root.getAttribute("data-tour-focused") === "true") {
        root.setAttribute("data-tour-focused", previousFocused ?? "false");
      }
    };
  }, [ref, active]);
}
