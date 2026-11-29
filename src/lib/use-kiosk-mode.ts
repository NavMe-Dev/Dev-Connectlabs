import { useEffect, useRef, type RefObject } from "react";
import { useLocation } from "react-router-dom";
import {
  createKioskIdleController,
  isKioskMode,
  KIOSK_RESET_EVENT,
  VIEWER_ACTIVITY_EVENT,
} from "./kiosk-mode";

export function useKioskMode({
  rootRef,
  onReset,
  idleManagedExternally = false,
}: {
  rootRef: RefObject<HTMLElement | null>;
  onReset: () => void;
  idleManagedExternally?: boolean;
}) {
  const { search } = useLocation();
  const enabled = isKioskMode(search);
  const reset = useRef(onReset);
  reset.current = onReset;

  useEffect(() => {
    if (!enabled) return;
    const idle = idleManagedExternally
      ? null
      : createKioskIdleController({
          onIdle: () => {
            reset.current();
            window.dispatchEvent(new Event(KIOSK_RESET_EVENT));
          },
        });
    const inside = (event: Event) =>
      event.target instanceof Node &&
      Boolean(rootRef.current?.contains(event.target));
    const activity = () => {
      if (!document.hidden) idle?.activity();
    };
    const rootActivity = (event: Event) => {
      if (inside(event)) activity();
    };
    const blockContextMenu = (event: Event) => {
      if (inside(event)) event.preventDefault();
    };
    const blockExternalLink = (event: Event) => {
      if (!inside(event) || !(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link) return;
      try {
        if (new URL(link.href, location.href).origin !== location.origin)
          event.preventDefault();
      } catch {
        /* Ignore a non-navigable link. */
      }
    };
    const visibility = () => {
      if (document.hidden) idle?.pause();
      else idle?.resume();
    };
    const iframeFocus = () => {
      const focused = document.activeElement;
      if (
        focused instanceof HTMLIFrameElement &&
        rootRef.current?.contains(focused)
      )
        activity();
    };
    const events = [
      "pointerdown",
      "pointermove",
      "keydown",
      "wheel",
      "input",
      "focusin",
    ];
    if (!idleManagedExternally)
      for (const event of events)
        document.addEventListener(event, rootActivity, {
          capture: true,
          passive: true,
        });
    document.addEventListener("contextmenu", blockContextMenu, true);
    document.addEventListener("click", blockExternalLink, true);
    if (!idleManagedExternally) {
      document.addEventListener("visibilitychange", visibility);
      window.addEventListener(VIEWER_ACTIVITY_EVENT, activity);
      window.addEventListener("blur", iframeFocus);
      visibility();
    }
    return () => {
      idle?.dispose();
      for (const event of events)
        document.removeEventListener(event, rootActivity, true);
      document.removeEventListener("contextmenu", blockContextMenu, true);
      document.removeEventListener("click", blockExternalLink, true);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener(VIEWER_ACTIVITY_EVENT, activity);
      window.removeEventListener("blur", iframeFocus);
    };
  }, [enabled, rootRef, idleManagedExternally]);
  return enabled;
}
