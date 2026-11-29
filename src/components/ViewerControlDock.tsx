import { useTranslation } from "../i18n";
import { MobileViewerTools } from "./MobileViewerTools";
import { createPortal } from "react-dom";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

type ControlHint = {
  control: HTMLElement;
  label: string;
  left: number;
  top: number;
};

/** Keeps icon names available without adding another persistent viewer panel. */
export function ViewerControlDock({
  children,
  label,
  iconOnly,
  mobileRail,
  portalTarget,
}: {
  children: ReactNode;
  label: string;
  iconOnly: boolean;
  mobileRail: boolean;
  portalTarget?: HTMLElement | null;
}) {
  const { i18n } = useTranslation();
  const dock = useRef<HTMLDivElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const tooltipId = useId();
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const dismissedControl = useRef<HTMLElement | null>(null);
  const [hint, setHint] = useState<ControlHint | null>(null);

  useLayoutEffect(() => {
    const controlDock = dock.current;
    const frame = controlDock
      ?.closest(".viewer-workspace")
      ?.querySelector<HTMLElement>(".viewer-frame");
    if (!controlDock || !frame) return;
    let footer: HTMLElement | null = null;
    // Long labels, translations and optional actions can widen either dock.
    // Keep their established anchors, lifting the filter only when they share
    // horizontal space on a desktop viewport.
    const measure = () => {
      const currentFooter = frame.querySelector<HTMLElement>(
        ".connect-bottom-floating",
      );
      if (currentFooter !== footer) {
        if (footer) observer.unobserve(footer);
        footer = currentFooter;
        if (footer) observer.observe(footer);
      }
      const controls = controlDock.getBoundingClientRect();
      const filters = footer?.getBoundingClientRect();
      frame.dataset.controlFooterOverlap = String(
        window.matchMedia("(min-width: 901px)").matches &&
          !!filters &&
          controls.width > 0 &&
          filters.width > 0 &&
          controls.left < filters.right + 8 &&
          controls.right + 8 > filters.left,
      );
      frame.style.setProperty(
        "--viewer-control-dock-height",
        `${Math.ceil(controls.height)}px`,
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(controlDock);
    observer.observe(frame);
    const children = new MutationObserver(measure);
    children.observe(frame, { childList: true });
    window.addEventListener("resize", measure);
    measure();
    return () => {
      observer.disconnect();
      children.disconnect();
      window.removeEventListener("resize", measure);
      delete frame.dataset.controlFooterOverlap;
      frame.style.removeProperty("--viewer-control-dock-height");
    };
  }, [mobileRail, portalTarget]);

  function cancelClose() {
    clearTimeout(closeTimer.current);
  }

  function closeHint() {
    cancelClose();
    setHint(null);
  }

  function showHint(target: EventTarget | null) {
    if (!iconOnly || mobileRail || !(target instanceof Element)) return;
    const control = target.closest<HTMLElement>(
      "button[aria-label], select[aria-label]",
    );
    if (
      !control ||
      !dock.current?.contains(control) ||
      control === dismissedControl.current ||
      control.closest("[inert], [data-tour-focused='true']")
    )
      return;
    const label =
      control.dataset.controlHelp || control.getAttribute("aria-label");
    if (!label) return;
    cancelClose();
    const bounds = control.getBoundingClientRect();
    setHint({ control, label, left: bounds.left, top: bounds.top });
  }

  useLayoutEffect(() => {
    if (!hint || !tooltip.current || mobileRail) return;
    const control = hint.control.getBoundingClientRect();
    const bounds = tooltip.current.getBoundingClientRect();
    const gutter = 8;
    const left = Math.min(
      Math.max(gutter, control.left + (control.width - bounds.width) / 2),
      window.innerWidth - bounds.width - gutter,
    );
    const top = Math.min(
      Math.max(gutter, control.top - bounds.height - gutter),
      window.innerHeight - bounds.height - gutter,
    );
    tooltip.current.style.left = `${left}px`;
    tooltip.current.style.top = `${top}px`;
  }, [hint, mobileRail]);

  useEffect(() => {
    if (!hint) return;
    const { control } = hint;
    const describedBy = control.getAttribute("aria-describedby");
    control.setAttribute(
      "aria-describedby",
      [describedBy, tooltipId].filter(Boolean).join(" "),
    );
    const close = () => setHint(null);
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      dismissedControl.current = control;
      clearTimeout(closeTimer.current);
      close();
      event.stopPropagation();
    };
    // Moving/hidden controls must never leave a floating, stale label behind.
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", dismiss, true);
    const observer = new MutationObserver(() => {
      if (
        control.closest("[inert], [data-tour-focused='true']") ||
        getComputedStyle(control).visibility === "hidden"
      )
        close();
    });
    const experience = dock.current?.closest(".experience, .admin-experience");
    if (experience)
      observer.observe(experience, {
        attributes: true,
        subtree: true,
        attributeFilter: ["data-tour-focused", "inert", "data-spaces-open"],
      });
    return () => {
      if (describedBy === null) control.removeAttribute("aria-describedby");
      else control.setAttribute("aria-describedby", describedBy);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", dismiss, true);
      observer.disconnect();
    };
  }, [hint, tooltipId]);

  // Labels live in the controls; clear a visible hint when their locale changes.
  useEffect(() => setHint(null), [i18n.language]);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const controls = (
    <div
      ref={dock}
      className="viewer-control-dock"
      aria-label={label}
      data-icon-controls={iconOnly}
      data-mobile-rail={mobileRail}
      onPointerOver={(event) => {
        if (
          event.pointerType !== "touch" &&
          window.matchMedia("(hover: hover) and (pointer: fine)").matches
        )
          showHint(event.target);
      }}
      onPointerLeave={() => {
        dismissedControl.current = null;
        closeTimer.current = setTimeout(() => setHint(null), 120);
      }}
      onFocusCapture={(event) => {
        dismissedControl.current = null;
        if (event.target.matches(":focus-visible")) showHint(event.target);
      }}
      onBlurCapture={closeHint}
      onClickCapture={closeHint}
    >
      {children}
      {hint && !mobileRail && (
        <div
          ref={tooltip}
          id={tooltipId}
          role="tooltip"
          className="viewer-control-tooltip"
          style={{ left: hint.left, top: hint.top }}
          onPointerEnter={cancelClose}
          onPointerLeave={closeHint}
        >
          {hint.label}
        </div>
      )}
    </div>
  );
  const result = mobileRail ? (
    <MobileViewerTools>{controls}</MobileViewerTools>
  ) : (
    controls
  );
  return portalTarget ? createPortal(result, portalTarget) : result;
}
