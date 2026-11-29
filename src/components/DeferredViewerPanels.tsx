import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from "react";
import { t, useTranslation } from "../i18n";
import type { AccessibilityCenter as AccessibilityPanel } from "./AccessibilityCenter";
import type { GuidedTours as GuidedPanel } from "./GuidedTours";
import type { TourPreviewPlayer as PreviewPanel } from "./TourPreviewPlayer";
import type { DraftGuidedTourPlayer as DraftPanel } from "./DraftGuidedTourPlayer";
import type { PublishedGuidedTourPlayer as PublishedPanel } from "./PublishedGuidedTourPlayer";

export type {
  TourPreviewLookAroundContext,
  TourPreviewNavigationContext,
} from "./TourPreviewPlayer";

type AccessibilityProps = ComponentProps<typeof AccessibilityPanel>;
type GuidedProps = ComponentProps<typeof GuidedPanel>;
type PreviewProps = ComponentProps<typeof PreviewPanel>;
type DraftProps = ComponentProps<typeof DraftPanel>;
type PublishedProps = ComponentProps<typeof PublishedPanel>;
type PanelLoader<Props> = () => Promise<{ default: ComponentType<Props> }>;

function cachedLoader<Props>(
  load: PanelLoader<Props>,
  retry: PanelLoader<Props>,
): PanelLoader<Props> {
  let pending: ReturnType<PanelLoader<Props>> | undefined;
  let failed = false;
  return () =>
    (pending ??= (failed ? retry : load)().catch((error: unknown) => {
      pending = undefined;
      failed = true;
      throw error;
    }));
}

// Browsers can cache a failed module fetch. Vite builds these alternate module
// entries so Retry can request a fresh, supported URL without reloading the app.
// They are downloaded only after failure, never during ordinary panel loading.
const retryAccessibility = import.meta.glob<
  typeof import("./AccessibilityCenter")
>("./AccessibilityCenter.tsx", { query: "?panel-retry" });
const retryGuided = import.meta.glob<typeof import("./GuidedTours")>(
  "./GuidedTours.tsx",
  { query: "?panel-retry" },
);
const retryPreview = import.meta.glob<typeof import("./TourPreviewPlayer")>(
  "./TourPreviewPlayer.tsx",
  { query: "?panel-retry" },
);
const retryDraft = import.meta.glob<typeof import("./DraftGuidedTourPlayer")>(
  "./DraftGuidedTourPlayer.tsx",
  { query: "?panel-retry" },
);
const retryPublished = import.meta.glob<
  typeof import("./PublishedGuidedTourPlayer")
>("./PublishedGuidedTourPlayer.tsx", { query: "?panel-retry" });
const loadAccessibility = cachedLoader<AccessibilityProps>(
  () =>
    import("./AccessibilityCenter").then(({ AccessibilityCenter }) => ({
      default: AccessibilityCenter,
    })),
  () =>
    retryAccessibility["./AccessibilityCenter.tsx"]().then(
      ({ AccessibilityCenter }) => ({ default: AccessibilityCenter }),
    ),
);
const loadGuided = cachedLoader<GuidedProps>(
  () =>
    import("./GuidedTours").then(({ GuidedTours }) => ({
      default: GuidedTours,
    })),
  () =>
    retryGuided["./GuidedTours.tsx"]().then(({ GuidedTours }) => ({
      default: GuidedTours,
    })),
);
const loadPreview = cachedLoader<PreviewProps>(
  () =>
    import("./TourPreviewPlayer").then(({ TourPreviewPlayer }) => ({
      default: TourPreviewPlayer,
    })),
  () =>
    retryPreview["./TourPreviewPlayer.tsx"]().then(({ TourPreviewPlayer }) => ({
      default: TourPreviewPlayer,
    })),
);
const loadDraft = cachedLoader<DraftProps>(
  () =>
    import("./DraftGuidedTourPlayer").then(({ DraftGuidedTourPlayer }) => ({
      default: DraftGuidedTourPlayer,
    })),
  () =>
    retryDraft["./DraftGuidedTourPlayer.tsx"]().then(
      ({ DraftGuidedTourPlayer }) => ({ default: DraftGuidedTourPlayer }),
    ),
);
const loadPublished = cachedLoader<PublishedProps>(
  () =>
    import("./PublishedGuidedTourPlayer").then(
      ({ PublishedGuidedTourPlayer }) => ({
        default: PublishedGuidedTourPlayer,
      }),
    ),
  () =>
    retryPublished["./PublishedGuidedTourPlayer.tsx"]().then(
      ({ PublishedGuidedTourPlayer }) => ({
        default: PublishedGuidedTourPlayer,
      }),
    ),
);

export function preloadAccessibilityPanel() {
  void loadAccessibility().catch(() => {});
}

export function preloadGuidedPanel(preview: boolean) {
  void (preview ? loadPreview() : loadGuided()).catch(() => {});
}

export function preloadDraftGuidedTourPanel() {
  void loadDraft().catch(() => {});
}
export function preloadPublishedGuidedTourPanel() {
  void loadPublished().catch(() => {});
}

class PanelBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function PanelFallback({
  title,
  onClose,
  onRetry,
}: {
  title: string;
  onClose: () => void;
  onRetry?: () => void;
}) {
  useTranslation();
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [onClose]);
  return (
    <aside
      className="viewer-load-error deferred-viewer-panel"
      aria-label={t(title)}
      aria-busy={!onRetry}
      data-panel-state={onRetry ? "unavailable" : "loading"}
    >
      <strong>{t(title)}</strong>
      <p role={onRetry ? "alert" : "status"}>
        {t(onRetry ? "Try again" : "Loading…")}
      </p>
      {onRetry && (
        <button type="button" className="button secondary" onClick={onRetry}>
          {t("Retry")}
        </button>
      )}{" "}
      <button type="button" className="button secondary" onClick={onClose}>
        {t("Close")}
      </button>
    </aside>
  );
}

// Each boundary owns only its panel. The live iframe stays outside Suspense,
// and a retry gets a fresh React.lazy instance rather than its cached rejection.
function DeferredPanel<Props extends { onClose: () => void }>({
  load,
  title,
  panelProps,
}: {
  load: PanelLoader<Props>;
  title: string;
  panelProps: Props;
}) {
  const [attempt, setAttempt] = useState(0);
  const Panel = useMemo(() => lazy(load), [load, attempt]);
  const opener = useRef(document.activeElement);
  useEffect(
    () => () => {
      // Let child panels finish their own synchronous and deferred restoration.
      // A subsequently opened panel owns focus and must never be interrupted.
      queueMicrotask(() =>
        window.setTimeout(() => {
          if (
            !document.querySelector(
              '[role="dialog"], .deferred-viewer-panel',
            ) &&
            opener.current instanceof HTMLElement &&
            opener.current.isConnected &&
            !opener.current.closest("[inert]")
          )
            opener.current.focus({ preventScroll: true });
        }, 0),
      );
    },
    [],
  );
  return (
    <PanelBoundary
      key={attempt}
      fallback={
        <PanelFallback
          title={title}
          onClose={panelProps.onClose}
          onRetry={() => setAttempt((value) => value + 1)}
        />
      }
    >
      <Suspense
        fallback={<PanelFallback title={title} onClose={panelProps.onClose} />}
      >
        <Panel {...panelProps} />
      </Suspense>
    </PanelBoundary>
  );
}

export function AccessibilityCenter(props: AccessibilityProps) {
  return (
    <DeferredPanel
      load={loadAccessibility}
      title="Accessibility Center"
      panelProps={props}
    />
  );
}

export function GuidedTours(props: GuidedProps) {
  return (
    <DeferredPanel load={loadGuided} title="Guided tours" panelProps={props} />
  );
}

export function TourPreviewPlayer(props: PreviewProps) {
  return (
    <DeferredPanel load={loadPreview} title="Guided tours" panelProps={props} />
  );
}

export function DraftGuidedTourPlayer(props: DraftProps) {
  return (
    <DeferredPanel load={loadDraft} title="Guided tours" panelProps={props} />
  );
}
export function PublishedGuidedTourPlayer(props: PublishedProps) {
  return (
    <DeferredPanel
      load={loadPublished}
      title="Guided tour"
      panelProps={props}
    />
  );
}
