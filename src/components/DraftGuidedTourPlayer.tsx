import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  X,
} from "lucide-react";
import i18n, { languages, t, useTranslation } from "../i18n";
import { useAccessibility } from "../lib/accessibility";
import type { Data } from "../lib/data";
import {
  buildDraftNarratedTour,
  DRAFT_TOUR_STOPS,
} from "../lib/draft-tour-content";
import { draftTourCopy } from "../lib/draft-tour-ui";
import {
  GUIDED_TOUR_CHAPTERS,
  guidedTourCompletionCopy,
  guidedTourChapter,
} from "../lib/guided-tour-chapters";
import type { GuidedTourDraft } from "../lib/guided-tour-draft";
import { evaluateGuidedTourReadiness } from "../lib/guided-tour-readiness";
import {
  createGuidedTourController,
  type CameraSequencePlayback,
} from "../lib/guided-tour-controller";
import {
  cameraSequenceActions,
  isDraftCameraSequence,
} from "../lib/guided-camera-sequence";
import {
  hasVerifiedNarratedLocation,
  tourLocale,
  type NarratedTourMode,
  type NarratedTourStop,
} from "../lib/narrated-tour";
import { createSpeechTourNarrator } from "../lib/speech-tour-narrator";
import { createPreviewTourNarrator } from "../lib/preview-tour-narrator";
import {
  synthesizePreviewSpeech,
  usePreviewSpeechAvailability,
} from "../lib/preview-tour-speech";
import { readTourVoicePreference } from "../lib/tour-voice-preferences";
import { resolveTourNarrationChoice } from "../lib/tour-voice-catalog";
import { recordDraftTourEvent } from "../lib/guided-tour-insights";
import type { Row } from "../lib/types";
import type { ExperienceDeviceProfile } from "../lib/experience-device";
import { useCompactTourPosition } from "../lib/use-compact-tour-position";
import { TourVoiceSettings, stopTourVoiceSamples } from "./TourVoiceSettings";
import "./TourPreviewPlayer.css";
import "./DraftGuidedTourPlayer.css";

export function DraftGuidedTourPlayer({
  data,
  scan,
  draft,
  initialMode = "complete",
  previewStopId,
  previewPointId,
  previewActionId,
  autoStart = false,
  withoutVoice = false,
  ready,
  device,
  navigate,
  cameraOrbit,
  cameraSequence,
  onClose,
  onExplore,
  onExploreCategory,
  onContact,
  analyticsScope,
}: {
  data: Data;
  scan: Row;
  draft?: GuidedTourDraft;
  initialMode?: NarratedTourMode;
  previewStopId?: string;
  previewPointId?: string;
  previewActionId?: string;
  autoStart?: boolean;
  withoutVoice?: boolean;
  ready: boolean;
  device: ExperienceDeviceProfile;
  navigate: (
    stop: NarratedTourStop,
    isCurrent: () => boolean,
    reducedMotion: boolean,
  ) => Promise<boolean>;
  cameraOrbit: (
    stop: NarratedTourStop,
    durationMs: number,
    getProgress: () => number,
    onProgress: (degrees: number) => void,
    isCurrent: () => boolean,
  ) => Promise<boolean>;
  cameraSequence: (
    stop: NarratedTourStop,
    playback: CameraSequencePlayback,
    reducedMotion: boolean,
  ) => Promise<"complete" | "interrupted" | "error">;
  onClose: () => void;
  onExplore?: () => void;
  onExploreCategory?: (category: "labs" | "offices" | "equipment") => void;
  onContact?: () => void;
  analyticsScope?: { userId: string; scanId: string; modelId: string };
}) {
  const { i18n: activeLanguage } = useTranslation();
  const { reducedMotion } = useAccessibility();
  const localSpeechAvailable = usePreviewSpeechAvailability();
  const [mode, setMode] = useState<NarratedTourMode>(initialMode);
  const [expanded, setExpanded] = useState(true);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [preparing, setPreparing] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [preparationError, setPreparationError] = useState("");
  const preparationRequest = useRef<AbortController | null>(null);
  const [tourReducedMotion, setTourReducedMotion] = useState(reducedMotion);
  const panel = useRef<HTMLElement>(null);
  const latest = useRef({
    navigate,
    cameraOrbit,
    cameraSequence,
    tourReducedMotion,
  });
  latest.current = { navigate, cameraOrbit, cameraSequence, tourReducedMotion };
  const { tour, missing } = useMemo(
    () => {
      let projected = draft;
      let scopeError = "";
      if (previewStopId && (previewPointId || previewActionId)) {
        const edit = draft?.stops[previewStopId];
        const sequence = edit?.cameraSequence;
        if (isDraftCameraSequence(sequence)) {
          if (previewPointId) {
            const point = sequence.points.find(
              (point) => point.id === previewPointId,
            );
            if (point)
              projected = {
                ...draft!,
                stops: {
                  ...draft!.stops,
                  [previewStopId]: {
                    ...edit,
                    cameraSequence: {
                      ...sequence,
                      movementType:
                        autoStart && withoutVoice ? "static" : "cinematic",
                      points: [{ ...point, reviewed: true }],
                      actions: [],
                      reviewed: true,
                    },
                  },
                },
              };
            else
              scopeError =
                "This saved preview point is no longer available. Return to Camera Sequence and select a current point.";
          } else if (previewActionId) {
            const actions = cameraSequenceActions(sequence);
            const index = actions.findIndex(
              (action) => action.id === previewActionId,
            );
            const action = actions[index];
            if (action) {
              const pointId =
                action.pointId ||
                actions
                  .slice(0, index)
                  .reverse()
                  .find((item) => item.type === "navigate")?.pointId ||
                sequence.points[0]?.id;
              const point = sequence.points.find(
                (point) => point.id === pointId,
              );
              if (point)
                projected = {
                  ...draft!,
                  stops: {
                    ...draft!.stops,
                    [previewStopId]: {
                      ...edit,
                      cameraSequence: {
                        ...sequence,
                        movementType: "custom",
                        points: [point],
                        actions:
                          action.type === "navigate"
                            ? [action]
                            : [
                                {
                                  id: "preview:arrival",
                                  type: "navigate",
                                  pointId,
                                  transition: "direct",
                                },
                                action,
                              ],
                        reviewed: sequence.reviewed,
                      },
                    },
                  },
                };
              else
                scopeError =
                  "This action no longer has a captured viewpoint. Return to Camera Sequence to repair it.";
            } else
              scopeError =
                "This preview action is no longer available. Return to Camera Sequence and select a current action.";
          }
        } else
          scopeError =
            "This camera sequence is incomplete or damaged. Return to the editor to review it.";
      }
      const built =
        mode === "complete" && projected
          ? evaluateGuidedTourReadiness({ data, scan, draft: projected })
          : buildDraftNarratedTour(data, scan, mode, projected);
      if (!previewStopId) return built;
      const selected = built.tour.stops.find(
        (stop) => stop.id === `draft:${previewStopId}`,
      );
      return selected
        ? {
            tour: {
              ...built.tour,
              stops: [
                {
                  ...selected,
                  sequence: 1,
                  ...(scopeError
                    ? {
                        locationStatus: "pending" as const,
                        cameraSequence: undefined,
                        cameraSequenceError: scopeError,
                      }
                    : {}),
                },
              ],
            },
            missing: built.missing.filter(
              (title) => title === selected.tracks["en-US"]?.title,
            ),
          }
        : {
            tour: { ...built.tour, stops: [] },
            missing: ["The selected tour stop is no longer active."],
          };
    },
    // The host reprojects Data during viewer updates. Keep the itinerary and
    // controller stable for an active narration session on the same scan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      scan.id,
      scan.model_id,
      mode,
      draft,
      previewStopId,
      previewPointId,
      previewActionId,
      autoStart,
      withoutVoice,
    ],
  );
  const controller = useMemo(
    () =>
      createGuidedTourController({
        tour,
        language:
          draft?.playbackMode === "browser-speech"
            ? "en-US"
            : tourLocale(i18n.language),
        narrator:
          draft?.playbackMode === "browser-speech"
            ? createSpeechTourNarrator(
                window.speechSynthesis,
                window.SpeechSynthesisUtterance,
                () => "female",
              )
            : createPreviewTourNarrator(),
        navigate: (stop, isCurrent) =>
          latest.current.navigate(
            stop,
            isCurrent,
            latest.current.tourReducedMotion,
          ),
        cameraSequence: (stop, playback) =>
          latest.current.cameraSequence(
            stop,
            playback,
            latest.current.tourReducedMotion,
          ),
        // Advanced action cues use the selected narration timeline in the sequence runtime.
        cameraCue: async () => true,
        onEvent: (event, stop) =>
          recordDraftTourEvent(analyticsScope, event, stop?.id, draft),
        cameraOrbit: (stop, durationMs, getProgress, onProgress, isCurrent) =>
          latest.current.tourReducedMotion
            ? Promise.resolve(true)
            : latest.current.cameraOrbit(
                stop,
                durationMs,
                getProgress,
                onProgress,
                isCurrent,
              ),
      }),
    [tour],
  );
  const autoStarted = useRef<ReturnType<
    typeof createGuidedTourController
  > | null>(null);
  useEffect(() => {
    if (!autoStart || !ready || autoStarted.current === controller) return;
    autoStarted.current = controller;
    if (withoutVoice) void controller.startWithoutVoice();
    else void controller.start();
  }, [controller, ready, autoStart, withoutVoice]);
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const ui = draftTourCopy(snapshot.language);
  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(
    () => () => {
      preparationRequest.current?.abort();
    },
    [controller],
  );
  useEffect(() => {
    stopTourVoiceSamples();
    preparationRequest.current?.abort();
    setPreparing(null);
    setPreparationError("");
    void controller.changeLanguage(
      draft?.playbackMode === "browser-speech"
        ? "en-US"
        : tourLocale(activeLanguage.language),
    );
  }, [controller, activeLanguage.language]);
  useEffect(() => {
    const interrupt = () => controller.pause();
    const visibility = () => {
      if (document.hidden) controller.pause();
    };
    window.addEventListener("connectlabs:tour-interaction", interrupt);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("connectlabs:tour-interaction", interrupt);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [controller]);
  const started = snapshot.index >= 0;
  const current = tour.stops[snapshot.index];
  const track = current?.tracks[snapshot.language];
  const currentTitle = track?.title || current?.tracks["en-US"]?.title;
  const chapter =
    tour.stops.length === 16
      ? guidedTourChapter(snapshot.index, snapshot.language)
      : null;
  const completionCopy = guidedTourCompletionCopy[snapshot.language];
  const pending = ["pending-location", "content-pending"].includes(
    snapshot.phase,
  );
  useEffect(() => {
    if (pending) setExpanded(true);
  }, [pending, snapshot.index]);
  const progressLabel = ui.stopProgress
    .replace("{current}", String(snapshot.index + 1))
    .replace("{total}", String(tour.stops.length));
  const canVisit = (index: number) => {
    const stop = tour.stops[index];
    return Boolean(stop && (ready || !hasVerifiedNarratedLocation(stop)));
  };
  const playing = ["narrating", "navigating", "loading-audio"].includes(
    snapshot.phase,
  );
  const completed = snapshot.phase === "completed";
  const languageUpdating =
    draft?.playbackMode !== "browser-speech" &&
    snapshot.language !== tourLocale(activeLanguage.language);
  const position = useCompactTourPosition(
    panel,
    device.layout,
    started && !expanded,
  );
  const available =
    localSpeechAvailable ||
    (typeof window !== "undefined" &&
      Boolean(window.speechSynthesis) &&
      Boolean(window.SpeechSynthesisUtterance));

  function close() {
    preparationRequest.current?.abort();
    controller.exit();
    onClose();
  }
  async function primaryAction() {
    stopTourVoiceSamples();
    if (preparing) return;
    if (
      (!started || completed) &&
      !hasVerifiedNarratedLocation(tour.stops[0])
    ) {
      void controller.start();
      return;
    }
    const selection = resolveTourNarrationChoice(
      window.speechSynthesis?.getVoices() ?? [],
      snapshot.language,
      readTourVoicePreference(snapshot.language),
      localSpeechAvailable,
    );
    if (selection.source === "studio" && (!started || completed)) {
      const request = new AbortController();
      preparationRequest.current = request;
      const language = snapshot.language;
      const playableStops = tour.stops
        .slice(0, 1)
        .filter(
          (stop) =>
            hasVerifiedNarratedLocation(stop) &&
            stop.tracks[language]?.narration.trim(),
        );
      setPreparing({ done: 0, total: playableStops.length });
      setPreparationError("");
      try {
        for (const [index, stop] of playableStops.entries()) {
          await synthesizePreviewSpeech(
            stop.tracks[language]?.narration || "",
            language,
            selection.profile,
            request.signal,
          );
          if (request.signal.aborted) return;
          setPreparing({ done: index + 1, total: playableStops.length });
        }
      } catch (error) {
        if (!request.signal.aborted)
          setPreparationError(
            error instanceof Error ? error.message : ui.unavailable,
          );
        return;
      } finally {
        if (preparationRequest.current === request) {
          preparationRequest.current = null;
          setPreparing(null);
        }
      }
      if (!request.signal.aborted) void controller.start();
      return;
    }
    if (playing) controller.pause();
    else if (snapshot.phase === "paused" || snapshot.phase === "awaiting-play")
      void controller.resume();
    else if (snapshot.phase === "error") void controller.retry();
    else if (snapshot.phase === "silent") void controller.replay();
    else if (!available) void controller.startWithoutVoice();
    else void controller.start();
  }
  return (
    <section
      ref={panel}
      className="tour-preview-player narrated-tour-player"
      style={position}
      role="dialog"
      aria-modal="false"
      aria-label={ui.draft}
      data-layout={device.layout}
      data-expanded={expanded}
      data-started={started}
      data-phase={snapshot.phase}
      lang={snapshot.language}
      dir={snapshot.language === "ar" ? "rtl" : undefined}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <div className="narrated-tour-heading">
        <div>
          <small>
            {ui.draft} · {tour.mode === "quick" ? ui.quick : ui.complete}
          </small>
          <strong>
            {started
              ? `${progressLabel} · ${currentTitle || ui.contentPending}`
              : ui.discover}
          </strong>
        </div>
        {started && device.layout === "phone" && (
          <button
            type="button"
            className="icon-button"
            aria-label={expanded ? ui.collapse : ui.expand}
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
          </button>
        )}
        <button
          type="button"
          className="icon-button narrated-tour-close"
          aria-label={ui.exit}
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
      {snapshot.phase === "pending-location" && (
        <p className="narrated-tour-pending" role="status">
          <strong>{ui.locationPending}</strong>
          {current?.cameraSequenceError || ui.locationPendingDetails}
        </p>
      )}
      {started && (!track || snapshot.phase === "content-pending") && (
        <p className="narrated-tour-pending" role="status">
          {ui.contentPending}
        </p>
      )}
      {!started && (
        <div className="narrated-tour-welcome">
          <p>{ui.intro}</p>
          {draft?.itinerary === "custom" && (
            <label>
              {ui.mode}
              <select
                value={mode}
                disabled={Boolean(preparing)}
                onChange={(event) =>
                  setMode(event.target.value as NarratedTourMode)
                }
              >
                <option value="quick">{ui.quick}</option>
                <option value="complete">{ui.complete}</option>
              </select>
            </label>
          )}
          <p className="narrated-tour-readiness">
            {tour.stops.length} {ui.stops}
            {` · ${tour.stops.filter(hasVerifiedNarratedLocation).length} ${ui.mapped}`}
            {missing.length > 0 ? ` · ${missing.length} ${ui.missing}` : ""}
            <br />
            {ui.duration}
          </p>
        </div>
      )}
      {(!started || expanded || device.layout !== "phone") && (
        <div className="narrated-tour-options">
          {draft?.playbackMode !== "browser-speech" && (
            <>
              <label>
                {ui.language}
                <select
                  value={activeLanguage.language}
                  disabled={Boolean(preparing)}
                  onChange={(event) =>
                    void activeLanguage.changeLanguage(event.target.value)
                  }
                >
                  {languages.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <TourVoiceSettings
                language={snapshot.language}
                voiceChangesAfterStop={Boolean(
                  (current || tour.stops[0])?.cameraSequence?.actions.some(
                    (action) => action.cueTimings !== undefined,
                  ),
                )}
                sampleText={
                  track?.narration ||
                  tour.stops[0]?.tracks[snapshot.language]?.narration ||
                  DRAFT_TOUR_STOPS[0].scripts[snapshot.language]
                }
                allowSample={
                  (!started || completed) && !preparing && !languageUpdating
                }
                disabled={Boolean(preparing) || languageUpdating}
              />
            </>
          )}
          <label className="narrated-tour-check">
            <input
              type="checkbox"
              checked={!snapshot.muted}
              onChange={(event) => controller.setMuted(!event.target.checked)}
            />
            {ui.voice}
          </label>
          <label className="narrated-tour-check">
            <input
              type="checkbox"
              checked={snapshot.captionsVisible}
              onChange={(event) =>
                controller.setCaptionsVisible(event.target.checked)
              }
            />
            {ui.subtitles}
          </label>
          <label className="narrated-tour-check">
            <input
              type="checkbox"
              checked={tourReducedMotion}
              onChange={(event) => setTourReducedMotion(event.target.checked)}
            />
            {ui.motion}
          </label>
          {started && (
            <label>
              {ui.volume}
              <input
                type="range"
                min="0"
                max="1"
                step="0.1"
                value={snapshot.volume}
                onChange={(event) =>
                  controller.setVolume(Number(event.target.value))
                }
              />
            </label>
          )}
        </div>
      )}
      {started && track && expanded && (
        <p className="narrated-tour-description">{track.description}</p>
      )}
      {started && snapshot.captionsVisible && snapshot.caption && (
        <p className="narrated-tour-caption" aria-live="polite">
          {snapshot.caption}
        </p>
      )}
      {snapshot.error && (
        <p className="narrated-tour-error" role="alert">
          {snapshot.error}
        </p>
      )}
      {preparationError && (
        <p className="narrated-tour-error" role="alert">
          {preparationError}
        </p>
      )}
      {preparing && (
        <p role="status">
          {ui.preparing} {preparing.done}/{preparing.total}
        </p>
      )}
      {!available && <p role="status">{ui.unavailable}</p>}
      {!ready && !pending && <p role="status">{ui.connecting}</p>}
      {started && (
        <div
          className="narrated-tour-progress"
          role="progressbar"
          aria-label={progressLabel}
          aria-valuenow={Math.max(0, snapshot.index + 1)}
          aria-valuemin={0}
          aria-valuemax={tour.stops.length}
        >
          <span
            style={{
              width: `${((snapshot.index + 1) / tour.stops.length) * 100}%`,
            }}
          />
        </div>
      )}
      {started && chapter && (
        <div className="narrated-tour-chapters">
          <button
            type="button"
            aria-expanded={chaptersOpen}
            aria-label={`Tour chapters · ${chapter.title}`}
            onClick={() => setChaptersOpen((value) => !value)}
          >
            <span>
              {chapter.index + 1} / {GUIDED_TOUR_CHAPTERS.length} ·{" "}
              {chapter.title}
            </span>
            {chaptersOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          {chaptersOpen && (
            <ol>
              {GUIDED_TOUR_CHAPTERS.map((item, chapterIndex) => (
                <li key={item.start}>
                  <strong>
                    {chapterIndex + 1}.{" "}
                    {guidedTourChapter(item.start, snapshot.language)?.title}
                  </strong>
                  <ul>
                    {tour.stops
                      .slice(item.start, item.end + 1)
                      .map((stop, offset) => {
                        const index = item.start + offset;
                        return (
                          <li key={stop.id}>
                            <button
                              type="button"
                              aria-current={
                                snapshot.index === index ? "step" : undefined
                              }
                              disabled={!hasVerifiedNarratedLocation(stop)}
                              onClick={() => {
                                setChaptersOpen(false);
                                void controller.goTo(index);
                              }}
                            >
                              {index + 1}.{" "}
                              {stop.tracks[snapshot.language]?.title ||
                                stop.tracks["en-US"]?.title}
                            </button>
                          </li>
                        );
                      })}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
      <div className="narrated-tour-controls">
        {started && expanded && (
          <button
            type="button"
            className="icon-button"
            disabled={
              !canVisit(snapshot.index) || pending || Boolean(preparing)
            }
            aria-label={ui.replayStop}
            title={ui.replayStop}
            onClick={() => {
              stopTourVoiceSamples();
              void controller.replay();
            }}
          >
            <RotateCcw size={18} />
          </button>
        )}
        {started && expanded && (
          <button
            type="button"
            className="icon-button"
            disabled={!canVisit(snapshot.index - 1) || Boolean(preparing)}
            aria-label={ui.previous}
            onClick={() => void controller.previous()}
          >
            <SkipBack size={18} />
          </button>
        )}
        <button
          type="button"
          className="button primary"
          disabled={
            !canVisit(started ? snapshot.index : 0) ||
            !tour.stops.length ||
            pending ||
            Boolean(preparing)
          }
          onClick={() => {
            void primaryAction();
            if (!started)
              setExpanded(
                device.layout !== "phone" ||
                  !hasVerifiedNarratedLocation(tour.stops[0]),
              );
          }}
        >
          {playing ? (
            <Pause size={17} />
          ) : completed ? (
            <RotateCcw size={17} />
          ) : (
            <Play size={17} />
          )}
          <span>
            {preparing
              ? ui.preparing
              : playing
                ? ui.pause
                : snapshot.phase === "awaiting-play"
                  ? ui.playVoice
                  : snapshot.phase === "paused"
                    ? ui.resume
                    : completed
                      ? ui.replay
                      : started
                        ? ui.retry
                        : available
                          ? ui.start
                          : ui.silentStart}
          </span>
        </button>
        {started && (
          <button
            type="button"
            className="icon-button"
            disabled={!canVisit(snapshot.index + 1) || Boolean(preparing)}
            aria-label={ui.next}
            onClick={() => void controller.next()}
          >
            <SkipForward size={18} />
          </button>
        )}
      </div>
      {started && expanded && (
        <button type="button" className="narrated-tour-explore" onClick={close}>
          {ui.stop}
        </button>
      )}
      {!started && (
        <button type="button" className="narrated-tour-explore" onClick={close}>
          {ui.explore}
        </button>
      )}
      {snapshot.phase === "error" && current?.cameraSequence && (
        <div className="narrated-tour-final-actions">
          <button type="button" onClick={() => void controller.retry()}>
            Retry Action
          </button>
          <button
            type="button"
            disabled={!controller.canSkipAction()}
            onClick={() => void controller.skipAction()}
          >
            Skip Action
          </button>
          <button type="button" onClick={() => void controller.skipStop()}>
            Skip Stop
          </button>
        </div>
      )}
      {(snapshot.phase === "error" || snapshot.phase === "content-pending") && (
        <button
          type="button"
          className="narrated-tour-explore"
          onClick={controller.continueWithoutVoice}
        >
          {ui.continueSilent}
        </button>
      )}
      {completed && (
        <div className="narrated-tour-final-actions">
          <strong>{completionCopy.title}</strong>
          <p>{completionCopy.subtitle}</p>
          <small>
            {tour.stops.length} / {tour.stops.length} stops visited
          </small>
          {onExploreCategory && (
            <>
              <button
                type="button"
                onClick={() => {
                  close();
                  onExploreCategory("labs");
                }}
              >
                {completionCopy.labs}
              </button>
              <button
                type="button"
                onClick={() => {
                  close();
                  onExploreCategory("offices");
                }}
              >
                {completionCopy.offices}
              </button>
              <button
                type="button"
                onClick={() => {
                  close();
                  onExploreCategory("equipment");
                }}
              >
                {completionCopy.equipment}
              </button>
            </>
          )}
          {!onExploreCategory && onExplore && (
            <button
              type="button"
              onClick={() => {
                close();
                onExplore();
              }}
            >
              {ui.exploreSpaces}
            </button>
          )}
          {onContact && (
            <button
              type="button"
              onClick={() => {
                recordDraftTourEvent(
                  analyticsScope,
                  "guided_tour_enquiry",
                  current?.id,
                  draft,
                );
                close();
                onContact();
              }}
            >
              {completionCopy.contact}
            </button>
          )}
          <button type="button" onClick={close}>
            {completionCopy.continue}
          </button>
          <button type="button" onClick={() => void primaryAction()}>
            {completionCopy.replay}
          </button>
        </div>
      )}
      {missing.length > 0 && expanded && (
        <details className="narrated-tour-missing">
          <summary>{ui.missingHeading}</summary>
          <ul>
            {missing.map((title) => (
              <li key={title}>{title}</li>
            ))}
          </ul>
        </details>
      )}
      <span className="sr-only">{t("Guided tours")}</span>
    </section>
  );
}
