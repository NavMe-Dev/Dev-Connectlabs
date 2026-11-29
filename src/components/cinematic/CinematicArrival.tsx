import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
} from "lucide-react";
import { useAccessibility } from "../../lib/accessibility";
import { ViewerPlatformBrand } from "../ViewerPlatformBrand";
import { pearlPlanBounds } from "../../lib/pearl-plan-bounds";
import type { Row } from "../../lib/types";
import { t, useTranslation } from "../../i18n";
import {
  arrivalScene,
  floorplanReveal,
  INTRO_DURATION_MS,
  SHARED_INTRO_DURATION_MS,
  SHARED_ROOM_START_MS,
  sharedArrivalScene,
  destinationPlanView,
  rememberArrival,
  smooth,
} from "./sequence";
import receptionImage from "../../assets/reception-landing.png";
import { AdaptiveImage } from "../AdaptiveImage";
import {
  receptionImages,
  type ExperienceDeviceProfile,
} from "../../lib/experience-device";
import "./cinematic-arrival.css";

const EarthGlobe = lazy(() => import("./EarthGlobe"));
const CharlotteFlyover = lazy(() => import("./CharlotteFlyover"));
class VisualBoundary extends Component<
  { children: ReactNode; onFailure: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFailure();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
export type ViewerReadiness = "connecting" | "ready" | "unavailable" | "native";

export default function CinematicArrival({
  plan,
  floors,
  selectedFloorId,
  viewerState,
  destinationLabel,
  destinationPolygon,
  destinationWalkthrough = true,
  destinationReady = true,
  playbackRequested = false,
  onComplete,
  onReduceMotion,
  onClose,
  onAvailable,
  onAskCraig,
  previewDevice,
}: {
  plan?: Row;
  floors: Row[];
  selectedFloorId: string;
  viewerState: ViewerReadiness;
  destinationLabel?: string;
  destinationPolygon?: Row;
  destinationWalkthrough?: boolean;
  destinationReady?: boolean;
  playbackRequested?: boolean;
  onComplete?: () => void;
  onReduceMotion?: () => void;
  onClose: () => void;
  onAvailable: () => void;
  onAskCraig: () => void;
  previewDevice?: ExperienceDeviceProfile;
}) {
  useTranslation();
  const { reducedMotion, update } = useAccessibility();
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const [graphicsFailed, setGraphicsFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [receptionReady, setReceptionReady] = useState(false);
  const [planState, setPlanState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const planUrl = String(plan?.asset_path || "");
  const [slowConnection] = useState(() => {
    const connection = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    return Boolean(
      connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || ""),
    );
  });
  // Replay is an explicit request for this introduction only. Browsing and
  // other accessibility tools retain the session/system motion preference.
  const staticArrival = (reducedMotion && !playbackRequested) || slowConnection;
  // The opening globe never shows the floor plan or reception. Begin loading
  // the original assets as the city sequence starts, ahead of their reveal.
  const preparePlan = !staticArrival && elapsed >= 3000;
  const prepareReception =
    !destinationLabel && (elapsed >= 3000 || staticArrival || graphicsFailed);
  useEffect(() => {
    if (!preparePlan || !planUrl) return;
    setPlanState("loading");
    const image = new Image();
    image.onload = () => setPlanState("ready");
    image.onerror = () => setPlanState("error");
    image.src = planUrl;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [planUrl, preparePlan, retry]);
  const waitsForDestination = Boolean(
    destinationLabel &&
    destinationWalkthrough &&
    !destinationReady &&
    !["unavailable", "native"].includes(viewerState),
  );
  const waitingAtDestination =
    waitsForDestination && elapsed >= SHARED_ROOM_START_MS;
  const duration = destinationLabel
    ? destinationWalkthrough && !["unavailable", "native"].includes(viewerState)
      ? SHARED_INTRO_DURATION_MS
      : SHARED_ROOM_START_MS
    : INTRO_DURATION_MS;
  const scene = staticArrival
    ? "complete"
    : waitingAtDestination
      ? "floorplan"
      : destinationLabel
        ? elapsed >= duration
          ? "complete"
          : sharedArrivalScene(elapsed)
        : arrivalScene(elapsed);
  const finished = scene === "complete";
  const reveal = floorplanReveal(elapsed);
  const planWidth = Number(plan?.width) || 3024;
  const planHeight = Number(plan?.height) || 2160;
  const bounds =
    planUrl.includes("pearl-l7.webp") &&
    planWidth === 3024 &&
    planHeight === 2160
      ? pearlPlanBounds
      : { x: 0, y: 0, w: planWidth, h: planHeight };
  const destinationPoints: number[][] = Array.isArray(
    destinationPolygon?.points,
  )
    ? destinationPolygon.points.filter(
        (point: unknown) =>
          Array.isArray(point) &&
          point.length === 2 &&
          point.every(Number.isFinite),
      )
    : [];
  const planView = destinationLabel
    ? destinationPlanView(bounds, destinationPoints, elapsed)
    : bounds;
  const labelX = destinationPoints.length
    ? destinationPoints.reduce((sum, point) => sum + point[0], 0) /
      destinationPoints.length
    : 0;
  const labelY = destinationPoints.length
    ? Math.min(...destinationPoints.map((point) => point[1])) - 34
    : 0;
  const mapLabel =
    (destinationLabel || "").length > 28
      ? `${destinationLabel!.slice(0, 27)}…`
      : destinationLabel;
  const mapLabelWidth = Math.max(
    156,
    Math.min(560, (mapLabel?.length || 0) * 20 + 36),
  );
  const floorStage = [
    "building",
    "floorplan",
    "matterport",
    "complete",
  ].includes(scene);
  const arrivalFloor = floors.find((floor) => floor.id === selectedFloorId);
  useEffect(() => {
    if (finished) rememberArrival();
  }, [finished]);
  useEffect(() => {
    // Shared locations enter automatically. The existing viewer retains the
    // requested room while its SDK connects, including after Skip/Escape.
    if (finished && destinationLabel) {
      if (!staticArrival && destinationWalkthrough && destinationReady)
        onComplete?.();
      onClose();
    }
  }, [
    finished,
    destinationLabel,
    destinationWalkthrough,
    destinationReady,
    staticArrival,
    onComplete,
    onClose,
  ]);
  const showingReception =
    !destinationLabel && (scene === "matterport" || finished) && receptionReady;
  const skipRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    skipRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (paused || staticArrival || finished || waitingAtDestination) return;
    let previous = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const delta = now - previous;
      previous = now;
      setElapsed((value) =>
        Math.min(
          waitsForDestination ? SHARED_ROOM_START_MS : duration,
          value + delta,
        ),
      );
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [
    paused,
    staticArrival,
    finished,
    retry,
    duration,
    waitsForDestination,
    waitingAtDestination,
  ]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) setPaused(true);
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  function close() {
    rememberArrival();
    onClose();
  }
  const title =
    scene === "globe"
      ? t("Discover spaces that inspire innovation.")
      : scene === "charlotte" || scene === "city"
        ? t("Charlotte, North Carolina")
        : scene === "floorplan"
          ? `${t("2D FloorPlan")}${destinationLabel ? ` · ${destinationLabel}` : ""}`
          : scene === "matterport" || finished
            ? destinationLabel || t("Connect Labs by Wexford")
            : t("Connect Labs by Wexford");
  return (
    <section
      className="cinematic-arrival"
      data-scene={scene}
      data-playback-requested={playbackRequested}
      data-destination={Boolean(destinationLabel)}
      data-graphics-failed={graphicsFailed}
      data-status-notice={
        waitingAtDestination ||
        graphicsFailed ||
        paused ||
        (scene === "floorplan" && (!planUrl || planState !== "ready")) ||
        ((scene === "matterport" || finished) && viewerState !== "ready")
      }
      data-reception-visible={showingReception}
      aria-label={t("ConnectLabs introduction")}
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
    >
      <div className="arrival-visual" aria-hidden="true" inert>
        {prepareReception &&
          (previewDevice ? (
            <AdaptiveImage
              key={`reception-${retry}`}
              className="arrival-reception"
              variants={receptionImages}
              fallbackSrc={receptionImage}
              quality={previewDevice.quality}
              pixelRatio={previewDevice.pixelRatio}
              displayWidth={previewDevice.width}
              displayHeight={previewDevice.height}
              fit="cover"
              alt=""
              loading="eager"
              fetchPriority="high"
              onLoad={() => setReceptionReady(true)}
              onError={() => {
                setReceptionReady(false);
                setGraphicsFailed(true);
              }}
            />
          ) : (
            <img
              key={`reception-${retry}`}
              className="arrival-reception"
              src={receptionImage}
              alt=""
              fetchPriority="high"
              decoding="async"
              onLoad={() => setReceptionReady(true)}
              onError={() => {
                setReceptionReady(false);
                setGraphicsFailed(true);
              }}
            />
          ))}
        <VisualBoundary key={retry} onFailure={() => setGraphicsFailed(true)}>
          {!staticArrival && !graphicsFailed && elapsed < 6800 && (
            <div
              className="arrival-layer arrival-earth"
              style={{
                opacity: 1 - smooth((elapsed - 6000) / 800),
              }}
            >
              <Suspense fallback={null}>
                <EarthGlobe
                  key={retry}
                  elapsed={elapsed}
                  onFailure={() => setGraphicsFailed(true)}
                />
              </Suspense>
            </div>
          )}
          {!staticArrival &&
            !graphicsFailed &&
            elapsed >= 3000 &&
            !finished && (
              <div
                className="arrival-layer arrival-map"
                style={{
                  opacity: smooth((elapsed - 5700) / 800),
                  transform: `scale(${1.06 - 0.06 * smooth((elapsed - 6000) / 3000)})`,
                }}
              >
                <Suspense fallback={null}>
                  <CharlotteFlyover
                    key={retry}
                    elapsed={elapsed}
                    floorNumber={Number(arrivalFloor?.floor_number || 7)}
                    onFailure={() => setGraphicsFailed(true)}
                  />
                </Suspense>
              </div>
            )}
        </VisualBoundary>
      </div>
      <div className="arrival-stage">
        {!staticArrival && planUrl && (
          <figure
            className="arrival-floorplan"
            data-ready={planState === "ready"}
            aria-hidden={scene !== "floorplan" || planState !== "ready"}
            style={{
              opacity:
                !showingReception &&
                scene !== "complete" &&
                planState === "ready"
                  ? reveal.opacity *
                    (destinationLabel && scene === "matterport"
                      ? 1 - smooth((elapsed - SHARED_ROOM_START_MS) / 800)
                      : 1)
                  : 0,
              transform: `translateY(${24 * (1 - reveal.opacity)}px) perspective(1200px) rotateX(${reveal.tilt}deg) scale(${reveal.scale})`,
            }}
          >
            <svg
              viewBox={`${planView.x} ${planView.y} ${planView.w} ${planView.h}`}
              role="img"
              aria-label={t("Published 2D FloorPlan")}
              preserveAspectRatio="xMidYMid meet"
            >
              <defs>
                <clipPath id="arrival-plan-crop">
                  <rect
                    x={bounds.x}
                    y={bounds.y}
                    width={bounds.w}
                    height={bounds.h}
                  />
                </clipPath>
              </defs>
              <image
                href={preparePlan ? planUrl : undefined}
                width={planWidth}
                height={planHeight}
                clipPath="url(#arrival-plan-crop)"
              />
              {destinationLabel && destinationPoints.length >= 3 && (
                <g className="arrival-destination-highlight">
                  <polygon
                    points={destinationPoints
                      .map((point: number[]) => point.join(","))
                      .join(" ")}
                    fill="#ff701f"
                    fillOpacity={
                      0.24 + (0.12 * (1 + Math.sin(elapsed / 220))) / 2
                    }
                    stroke="#bd4300"
                    strokeWidth={6}
                  />
                  <rect
                    x={labelX - mapLabelWidth / 2}
                    y={labelY - 38}
                    width={mapLabelWidth}
                    height={56}
                    rx={12}
                    fill="#a53700"
                  />
                  <text
                    x={labelX}
                    y={labelY}
                    textAnchor="middle"
                    fill="white"
                    fontSize={36}
                    fontWeight={800}
                  >
                    {mapLabel}
                  </text>
                </g>
              )}
            </svg>
            <figcaption>
              {t("Floor {{value0}}", {
                value0: arrivalFloor?.floor_number || 7,
              })}{" "}
              · {t("2D FloorPlan")}
            </figcaption>
          </figure>
        )}
      </div>
      <div className="arrival-panel" data-tooltip-boundary>
        {!finished && (
          <div className="arrival-controls">
            {!finished && (
              <button
                className="button secondary"
                onClick={() => setPaused(!paused)}
                aria-pressed={paused}
              >
                {paused ? <Play size={16} /> : <Pause size={16} />}
                {t(paused ? "Resume Animation" : "Pause Animation")}
              </button>
            )}
            <button ref={skipRef} className="button secondary" onClick={close}>
              <SkipForward size={16} />
              {t("Skip Intro")}
            </button>
            {!staticArrival && (
              <button
                className="button secondary"
                onClick={() => {
                  onReduceMotion?.();
                  update({ motion: "reduce" });
                }}
              >
                {t("Reduce motion")}
              </button>
            )}
          </div>
        )}
        <div className="arrival-copy">
          <span className="arrival-eyebrow">
            <MapPin size={14} />
            {t("THE PEARL · CHARLOTTE")}
            {destinationLabel && <> · {destinationLabel}</>}
          </span>
          {floorStage && (
            <div
              className="arrival-steps"
              aria-label={t("Introduction progress")}
            >
              <span
                className="arrival-floor-label"
                aria-current={scene === "building" ? "step" : undefined}
              >
                {t("Floor {{value0}}", {
                  value0: arrivalFloor?.floor_number || 7,
                })}
              </span>
              <ArrowRight size={14} aria-hidden="true" />
              <span aria-current={scene === "floorplan" ? "step" : undefined}>
                {t("2D FloorPlan")}
              </span>
              <ArrowRight size={14} aria-hidden="true" />
              <span
                aria-current={
                  scene === "matterport" || finished ? "step" : undefined
                }
              >
                {t("Walkthrough")}
              </span>
            </div>
          )}
          <h1 aria-live="polite" aria-atomic="true">
            {title}
          </h1>
          {(!floorStage || finished) && (
            <p>
              {scene === "globe"
                ? t("A world of possibility. One extraordinary place.")
                : t("905 Pearl Park Way · Charlotte, NC 28204")}
            </p>
          )}
          {(finished || graphicsFailed) && (
            <div className="arrival-actions">
              <button
                className="button primary"
                ref={finished ? skipRef : undefined}
                aria-label={t("Explore the 3D Space")}
                onClick={close}
              >
                {t("Explore the Space")}
                <ArrowRight size={18} />
              </button>
              {viewerState === "ready" && (
                <button
                  className="button secondary"
                  onClick={() => {
                    rememberArrival();
                    onAvailable();
                  }}
                >
                  {t("View Available Spaces")}
                </button>
              )}
              {graphicsFailed && (
                <button
                  className="button secondary"
                  onClick={() => {
                    setGraphicsFailed(false);
                    setElapsed(0);
                    setPaused(false);
                    setRetry((value) => value + 1);
                  }}
                >
                  <RotateCcw size={16} />
                  {t("Retry introduction")}
                </button>
              )}
            </div>
          )}
          <p className="arrival-status" role="status">
            {waitingAtDestination
              ? t("Preparing your 3D experience…")
              : scene === "floorplan" && (!planUrl || planState === "error")
                ? t("FloorPlan unavailable. Continuing to the 3D experience.")
                : scene === "floorplan" && planState === "loading"
                  ? t("Loading FloorPlan…")
                  : graphicsFailed
                    ? t(
                        "The introduction could not load. You can enter the 3D experience directly.",
                      )
                    : finished && !destinationLabel && !receptionReady
                      ? t("Loading image…")
                      : finished && viewerState === "ready"
                        ? t("Your space is ready to explore.")
                        : viewerState === "unavailable" ||
                            viewerState === "native"
                          ? t(
                              "The 3D connection is unavailable. Enter the viewer for connection details and retry options.",
                            )
                          : (scene === "matterport" || finished) &&
                              viewerState !== "ready"
                            ? t("Preparing your 3D experience…")
                            : paused
                              ? t("Animation paused")
                              : destinationLabel
                                ? t("Skip Intro")
                                : t("15-second introduction · Skip anytime")}
          </p>
          {!finished && (
            <progress
              max={duration}
              value={elapsed}
              aria-label={t("Introduction progress")}
            />
          )}
        </div>
      </div>
      {finished && (
        <ViewerPlatformBrand
          detached
          onAskCraig={onAskCraig}
          previewDevice={previewDevice}
        />
      )}
      <div className="arrival-attribution">
        {!staticArrival && elapsed < 6000 ? (
          <span>{t("Earth imagery: NASA / Visible Earth")}</span>
        ) : (
          <>
            <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
              OpenFreeMap
            </a>{" "}
            ·{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
            >
              © OpenStreetMap contributors
            </a>
          </>
        )}
      </div>
    </section>
  );
}
