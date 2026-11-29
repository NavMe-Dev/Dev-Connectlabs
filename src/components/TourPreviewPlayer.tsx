import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ChevronUp,
  Info,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import { t, useTranslation } from "../i18n";
import { useAccessibility } from "../lib/accessibility";
import { accessibleDescription } from "../lib/accessibility-content";
import {
  guidedTourStops,
  guidedStopLabel,
  guidedStopRevision,
  type GuidedTourKind,
  type GuidedTourStop,
} from "../lib/guided-tour-stops";
import {
  useTourPlayback,
  type TourLookAroundContext,
  type TourNavigationContext,
} from "../lib/use-tour-playback";
import { tourStopDuration, tourTime } from "../lib/tour-preview";
import { roomViewpoint } from "../lib/room-navigation";
import "./GuidedTours.css";
import type { Data } from "../lib/data";
import type { Row } from "../lib/types";
import type { ExperienceDeviceProfile } from "../lib/experience-device";
import { useCompactTourPosition } from "../lib/use-compact-tour-position";
import { useTourFocus } from "../lib/use-tour-focus";
import "./TourPreviewPlayer.css";
import "./TourFocus.css";

export type TourPreviewNavigationContext = TourNavigationContext;
export type TourPreviewLookAroundContext = TourLookAroundContext;

export function TourPreviewPlayer({
  data,
  scan,
  publishedSource,
  ready,
  navigating,
  device,
  navigate,
  lookAround,
  onClose,
  onCurrentEquipmentChange,
  onCurrentEquipmentGroupChange,
  onEdit,
}: {
  data: Data;
  scan: Row;
  publishedSource: boolean;
  ready: boolean;
  navigating: boolean;
  device: ExperienceDeviceProfile;
  navigate: (
    stop: GuidedTourStop,
    context: TourPreviewNavigationContext,
  ) => Promise<boolean>;
  lookAround?: (
    stop: GuidedTourStop,
    context: TourPreviewLookAroundContext,
  ) => Promise<boolean>;
  onClose: () => void;
  onCurrentEquipmentChange?: (item: Row | null) => void;
  onCurrentEquipmentGroupChange?: (items: Row[]) => void;
  onEdit?: (kind: GuidedTourKind) => void;
}) {
  const { i18n } = useTranslation();
  const { reducedMotion } = useAccessibility();
  const [animateWhileReduced, setAnimateWhileReduced] = useState(false);
  const manualPlayback = reducedMotion && !animateWhileReduced;
  const [kind, setKind] = useState<GuidedTourKind>("amenities");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [arrivedStopId, setArrivedStopId] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const playerBox = useRef<HTMLElement>(null);
  const opener = useRef(
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const tours = useMemo(
    () => guidedTourStops(data, scan, publishedSource),
    [data, scan, publishedSource],
  );
  const stops = tours[kind];
  const label = (stop: GuidedTourStop) =>
    stop.kind === "equipment"
      ? t(guidedStopLabel(stop))
      : [stop.row.office_number, stop.row.name]
          .filter(
            (value, index, values) => value && values.indexOf(value) === index,
          )
          .map((value) => t(String(value)))
          .join(" · ");
  const descriptions = stops.map((stop) =>
    stop.items && stop.items.length > 1
      ? { text: t("Explore the equipment in this lab."), translated: true }
      : accessibleDescription(stop.row, i18n.language),
  );
  const resetKey = JSON.stringify([
    scan.id,
    scan.model_id,
    Boolean(lookAround),
    kind,
    stops.map((stop) => [
      stop.row.description,
      stop.row.description_translations,
    ]),
    stops.map((stop) => [
      stop.id,
      stop.kind === "amenities"
        ? roomViewpoint(data, scan, stop.row.id)
        : guidedStopRevision(data, scan, stop),
    ]),
  ]);
  const playback = useTourPlayback({
    stopIds: stops.map((stop) => stop.id),
    resetKey,
    reducedMotion: manualPlayback,
    lookAround: lookAround
      ? (id, context) => {
          const stop = stops.find((candidate) => candidate.id === id);
          return stop && ready
            ? lookAround(stop, context)
            : Promise.resolve(false);
        }
      : undefined,
    durationFor: (id) =>
      tourStopDuration(
        descriptions[stops.findIndex((stop) => stop.id === id)]?.text || "",
      ),
    navigate: async (id, context) => {
      setArrivedStopId(null);
      const stop = stops.find((candidate) => candidate.id === id);
      if (!stop || !ready) return false;
      const arrived = await navigate(stop, context);
      if (arrived && context.isCurrent()) setArrivedStopId(id);
      return arrived;
    },
  });
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    return () => {
      if (opener.current?.isConnected)
        opener.current.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (!ready) {
      setArrivedStopId(null);
      playback.pause(true);
    }
  }, [ready]);
  useEffect(() => {
    const pause = (event: Event) => {
      const revisit = Boolean(
        (event as CustomEvent<{ revisit?: boolean }>).detail?.revisit,
      );
      if (revisit) setArrivedStopId(null);
      playback.pause(revisit);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        playback.stop();
        onClose();
      }
    };
    window.addEventListener("connectlabs:tour-interaction", pause);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("connectlabs:tour-interaction", pause);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  const current = stops[playback.index];
  const next = stops[playback.index + 1];
  const description = descriptions[playback.index];
  const traveling = playback.phase === "traveling";
  const exploring = playback.phase === "exploring";
  const paused = playback.phase === "paused";
  const finished = playback.phase === "complete";
  const started = playback.index >= 0;
  const focused = started && !finished;
  useLayoutEffect(() => {
    onCurrentEquipmentGroupChange?.(
      ready &&
        (exploring || paused) &&
        current?.kind === "equipment" &&
        current.id === arrivedStopId &&
        (current.items?.length || 1) > 1
        ? current.items!
        : [],
    );
    onCurrentEquipmentChange?.(
      ready &&
        (exploring || paused) &&
        current?.kind === "equipment" &&
        (current.items?.length || 1) === 1 &&
        current.id === arrivedStopId
        ? current.row
        : null,
    );
  }, [
    onCurrentEquipmentChange,
    onCurrentEquipmentGroupChange,
    ready,
    exploring,
    paused,
    current,
    arrivedStopId,
  ]);
  useLayoutEffect(
    () => () => {
      onCurrentEquipmentChange?.(null);
      onCurrentEquipmentGroupChange?.([]);
    },
    [onCurrentEquipmentChange, onCurrentEquipmentGroupChange],
  );
  useTourFocus(playerBox, focused);
  const position = useCompactTourPosition(playerBox, device.layout, focused);
  const duration = playback.totalMs;
  const elapsed = tourTime(Math.floor(playback.elapsedMs / 1000) * 1000);
  const remaining = tourTime(Math.max(0, duration - playback.elapsedMs));
  const overallProgress = playback.totalMs
    ? Math.min(100, (playback.elapsedMs / playback.totalMs) * 100)
    : 0;
  const stopProgress = playback.stopDurationMs
    ? Math.min(
        100,
        ((playback.stopDurationMs - playback.remainingMs) /
          playback.stopDurationMs) *
          100,
      )
    : 0;
  function close() {
    playback.stop();
    onClose();
  }
  function mainAction() {
    if (exploring || traveling) playback.pause();
    else if (paused && manualPlayback) {
      if (next) playback.next();
      else playback.start();
    } else if (paused) playback.resume();
    else if (playback.phase === "error") playback.retry();
    else playback.start();
  }
  const action =
    exploring || traveling
      ? "Pause tour"
      : paused
        ? manualPlayback
          ? next
            ? "Next stop"
            : "Replay tour"
          : "Resume tour"
        : playback.phase === "error"
          ? "Retry stop"
          : finished
            ? "Replay tour"
            : "Start Tour";
  const tourName = t(
    kind === "amenities" ? "Amenities Tour" : "Equipment Tour",
  );
  const status = t(
    traveling
      ? "Moving to stop"
      : exploring
        ? playback.lookingAround
          ? "Looking around"
          : "NOW EXPLORING"
        : paused
          ? "Tour paused"
          : finished
            ? "Tour complete"
            : "Tour ready",
  );
  const tourChoice = (
    <select
      aria-label={t("Tour type")}
      value={kind}
      disabled={navigating || traveling}
      onChange={(event) => {
        playback.stop();
        setKind(event.target.value as GuidedTourKind);
      }}
    >
      {(["amenities", "equipment"] as const).map((choice) => (
        <option key={choice} value={choice}>
          {t(choice === "amenities" ? "Amenities Tour" : "Equipment Tour")}
          {` (${t(tours[choice].length === 1 ? "{{count}} stop" : "{{count}} stops", { count: tours[choice].length })})`}
        </option>
      ))}
    </select>
  );
  const closeButton = (
    <button
      className="icon-button tour-preview-close"
      aria-label={t("Close guided tour")}
      title={t("Close guided tour")}
      onClick={close}
    >
      <X size={18} />
    </button>
  );
  return (
    <section
      ref={playerBox}
      className="tour-preview-player"
      style={position}
      role="dialog"
      aria-modal="false"
      aria-label={t("Guided tours")}
      data-phase={playback.phase}
      data-layout={device.layout}
      data-orientation={device.orientation}
      data-started={started}
      data-focused={focused}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="tour-preview-heading">
        <div
          className="tour-preview-heading-copy"
          aria-live="polite"
          aria-atomic="true"
        >
          <h2
            id="tour-preview-title"
            ref={heading}
            tabIndex={-1}
            className={focused ? "sr-only" : undefined}
            aria-label={
              started
                ? `${t("Guided tours")} · ${t("Stop {{current}} of {{total}}", { current: playback.index + 1, total: stops.length })}`
                : undefined
            }
          >
            {t("Guided tours")}
            {started && (
              <span>
                {" "}
                · {playback.index + 1}/{stops.length}
              </span>
            )}
          </h2>
          {started && (
            <strong title={current ? label(current) : tourName}>
              {finished
                ? t("Tour complete")
                : current
                  ? label(current)
                  : tourName}
            </strong>
          )}
          {current?.items && current.items.length > 1 && (
            <small>
              {t("{{count}} instruments", { count: current.items.length })}
            </small>
          )}
          {focused && (
            <span className="tour-preview-counter" aria-hidden="true">
              {playback.index + 1}/{stops.length}
            </span>
          )}
        </div>
        <span
          className="tour-preview-status"
          data-active={exploring || traveling}
          title={status}
        >
          <span aria-hidden="true" />
          <span className="tour-preview-status-text">
            {traveling && playback.travelProgress.total > 0
              ? t("Walkthrough point {{current}} of {{total}}", {
                  current: playback.travelProgress.point,
                  total: playback.travelProgress.total,
                })
              : status}
          </span>
        </span>
        {!focused && closeButton}
      </div>
      {focused &&
        current?.kind === "equipment" &&
        current.items &&
        current.items.length > 1 && (
          <div className="tour-chapter-names" aria-label={t("Equipment")}>
            {current.items.map((item) => (
              <strong key={item.id}>{t(String(item.name))}</strong>
            ))}
          </div>
        )}
      <div
        className="tour-preview-transport"
        role="group"
        aria-label={t("Tour playback controls")}
      >
        {!started ? (
          tourChoice
        ) : (
          <button
            className="icon-button tour-preview-skip"
            disabled={!ready || playback.index <= 0}
            aria-label={t("Previous stop")}
            title={t("Previous stop")}
            onClick={playback.previous}
          >
            <SkipBack size={18} />
          </button>
        )}
        <button
          className="button primary tour-preview-play"
          aria-label={t(action)}
          disabled={!ready || !stops.length || (navigating && !started)}
          onClick={() => {
            setDetailsOpen(false);
            mainAction();
          }}
          title={t(action)}
        >
          {exploring || traveling ? (
            <Pause size={17} fill="currentColor" />
          ) : finished ? (
            <RotateCcw size={17} />
          ) : (
            <Play size={17} fill="currentColor" />
          )}
          <span className={focused ? "sr-only" : undefined}>{t(action)}</span>
        </button>
        {started && (
          <>
            <button
              className="icon-button tour-preview-skip"
              disabled={!ready || playback.index >= stops.length - 1}
              aria-label={t("Next stop")}
              title={t("Next stop")}
              onClick={playback.next}
            >
              <SkipForward size={18} />
            </button>
            <div className="tour-preview-stop-clock">
              <span>
                {t(
                  traveling
                    ? "Moving to stop"
                    : finished
                      ? "Tour complete"
                      : next
                        ? "Next stop in"
                        : "Tour ends in",
                )}
              </span>
              <strong
                className="tour-preview-timer"
                role="timer"
                aria-label={t("Time remaining at this stop")}
              >
                {traveling ? "···" : tourTime(playback.remainingMs)}
              </strong>
            </div>
            {focused && (
              <button
                className="icon-button tour-preview-info"
                aria-label={t("Tour details")}
                aria-expanded={detailsOpen}
                aria-controls="tour-preview-details"
                title={t(detailsOpen ? "Hide tour details" : "Tour details")}
                onClick={() => {
                  if (!detailsOpen) playback.pause();
                  setDetailsOpen(!detailsOpen);
                }}
              >
                <Info size={19} />
              </button>
            )}
            {focused && closeButton}
          </>
        )}
      </div>
      {!started && reducedMotion && lookAround && (
        <label className="tour-preview-motion-choice">
          <input
            type="checkbox"
            checked={animateWhileReduced}
            onChange={(event) => setAnimateWhileReduced(event.target.checked)}
          />
          {t("Play animated look-around")}
        </label>
      )}
      <div className="tour-preview-footer">
        {started && (
          <div
            className="tour-preview-duration"
            role="group"
            aria-label={t("Tour duration")}
            title={t("viewing time")}
          >
            <span>
              {elapsed} / {tourTime(duration)}{" "}
              <small>{t("viewing time")}</small>
            </span>
            <span aria-label={t("Tour time remaining")}>
              {t("{{time}} left", { time: remaining })}
            </span>
          </div>
        )}
        {!started && (
          <span
            className="tour-preview-next"
            role="group"
            aria-label={t("Tour duration")}
          >
            {t("Total {{time}}", { time: tourTime(duration) })} ·{" "}
            {t("viewing time")}
          </span>
        )}
        {!started && onEdit && (
          <button
            type="button"
            className="tour-preview-details-toggle tour-preview-edit"
            disabled={navigating}
            onClick={() => onEdit(kind)}
          >
            {t("Edit guided tour")}
          </button>
        )}
        {!focused && (
          <button
            className="tour-preview-details-toggle"
            aria-label={t("Tour details")}
            aria-expanded={detailsOpen}
            aria-controls="tour-preview-details"
            title={t(detailsOpen ? "Hide tour details" : "Tour details")}
            onClick={() => {
              if (!detailsOpen) playback.pause();
              setDetailsOpen(!detailsOpen);
            }}
          >
            {t("Tour details")}
            <ChevronUp size={14} />
          </button>
        )}
      </div>
      <div
        className="tour-preview-overall"
        role="progressbar"
        aria-label={t("Overall tour progress")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(overallProgress)}
      >
        <span style={{ width: `${overallProgress}%` }} />
      </div>
      <div
        className="sr-only"
        role="progressbar"
        aria-label={t("Time at this stop")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(stopProgress)}
      />
      {(!ready || !stops.length || playback.phase === "error") && (
        <p
          className="tour-preview-message"
          role={playback.phase === "error" ? "alert" : "status"}
        >
          {t(
            !ready
              ? "Your walkthrough is connecting. The guide will be ready shortly."
              : !stops.length
                ? "No published stops with saved navigation are available for this tour."
                : "This stop is unavailable. Retry it or continue to the next stop.",
          )}
        </p>
      )}
      {detailsOpen && (
        <div className="tour-preview-details" id="tour-preview-details">
          {current?.items && current.items.length > 1 && (
            <ul className="equipment-chapter-items">
              {current.items.map((item) => (
                <li key={item.id}>{t(String(item.name))}</li>
              ))}
            </ul>
          )}
          {started && tourChoice}
          {description?.text && (
            <p className="tour-preview-description">{description.text}</p>
          )}
          {manualPlayback && (
            <p>
              {t(
                "Reduced motion is on. Move through the stops at your own pace.",
              )}
            </p>
          )}
          <h3>{t("Tour itinerary")}</h3>
          <ol
            className="tour-preview-itinerary"
            aria-label={t("Tour itinerary")}
          >
            {stops.map((stop, index) => (
              <li
                key={stop.id}
                aria-current={playback.index === index ? "step" : undefined}
              >
                <button
                  disabled={!ready}
                  onClick={() => {
                    setDetailsOpen(false);
                    playback.goTo(index);
                  }}
                >
                  <span>{index + 1}</span>
                  <span>{label(stop)}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
