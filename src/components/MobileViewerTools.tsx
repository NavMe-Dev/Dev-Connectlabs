import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ChevronLeft } from "lucide-react";
import { t, useTranslation } from "../i18n";

type Side = "left" | "right";
type Drag = {
  id: number;
  x: number;
  y: number;
  left: number;
  top: number;
  moved: boolean;
};

const dragThreshold = 8;

export function MobileViewerTools({ children }: { children: ReactNode }) {
  useTranslation();
  const toolsId = useId();
  const lane = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const drag = useRef<Drag | null>(null);
  const ignoreClick = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const [side, setSide] = useState<Side>("right");
  const [offset, setOffset] = useState(12);
  const [horizontalShift, setHorizontalShift] = useState(0);

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const measure = () =>
      element.style.setProperty(
        "--viewer-tools-height",
        `${element.offsetHeight}px`,
      );
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [expanded]);

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || !panel.current) return;
    ignoreClick.current = false;
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: panel.current.offsetLeft,
      top: panel.current.offsetTop,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const start = drag.current;
    const bounds = lane.current;
    const element = panel.current;
    if (!start || start.id !== event.pointerId || !bounds || !element) return;
    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    if (!start.moved && Math.hypot(x, y) < dragThreshold) return;
    start.moved = true;
    ignoreClick.current = true;
    setOffset(Math.max(0, start.top + y));
    setHorizontalShift(
      Math.max(
        -start.left,
        Math.min(x, bounds.clientWidth - start.left - element.offsetWidth),
      ),
    );
  }

  function finishDrag(event: PointerEvent<HTMLButtonElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    drag.current = null;
    setHorizontalShift(0);
    const bounds = lane.current?.getBoundingClientRect();
    if (!start.moved || event.type !== "pointerup" || !bounds) return;
    const delta = event.clientX - start.x;
    if (Math.abs(delta) < dragThreshold) return;
    const next =
      event.clientX < bounds.left + bounds.width / 2 ? "left" : "right";
    const nearEdge =
      next === "left"
        ? event.clientX <= bounds.left + 20
        : event.clientX >= bounds.right - 20;
    if (next === side && nearEdge && Math.abs(delta) >= 16) setExpanded(false);
    setSide(next);
  }

  return (
    <div className="mobile-viewer-tools" ref={lane}>
      <div
        className="mobile-viewer-tools-panel"
        ref={panel}
        data-side={side}
        data-expanded={expanded}
        style={
          {
            "--viewer-tools-offset": `${offset}px`,
            "--viewer-tools-shift": `${horizontalShift}px`,
          } as CSSProperties
        }
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !expanded) return;
          event.preventDefault();
          event.stopPropagation();
          setExpanded(false);
          handle.current?.focus();
        }}
      >
        <button
          ref={handle}
          type="button"
          className="mobile-viewer-tools-handle"
          aria-label={t(expanded ? "Close viewer tools" : "Open viewer tools")}
          aria-controls={toolsId}
          aria-expanded={expanded}
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onLostPointerCapture={finishDrag}
          onClick={(event) => {
            if (event.detail !== 0 && ignoreClick.current) {
              ignoreClick.current = false;
              return;
            }
            if (expanded) handle.current?.focus({ preventScroll: true });
            setExpanded((open) => !open);
          }}
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </button>
        <div
          className="mobile-viewer-tools-content"
          id={toolsId}
          hidden={!expanded}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
