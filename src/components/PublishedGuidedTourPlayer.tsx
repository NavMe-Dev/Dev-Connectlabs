import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useAccessibility } from "../lib/accessibility";
import i18n, { languages, t, useTranslation } from "../i18n";
import {
  createGuidedTourController,
  type CameraSequencePlayback,
} from "../lib/guided-tour-controller";
import { createSpeechTourNarrator } from "../lib/speech-tour-narrator";
import { createRecordedTourNarrator } from "../lib/recorded-tour-narrator";
import {
  tourLocale,
  type NarratedTourStop,
  type TourLanguage,
} from "../lib/narrated-tour";
import {
  publishedGuidedTourAvailable,
  publishedGuidedTourAudioUrl,
  selectPublishedGuidedTour,
  initialPublishedNarration,
  type PublishedGuidedTourManifest,
  type PublishedGuidedTourOption,
} from "../lib/published-guided-tour";
import type { TourVoiceProfile } from "../lib/tour-voice-catalog";
import type { ExperienceDeviceProfile } from "../lib/experience-device";
import { useTourFocus } from "../lib/use-tour-focus";
import { useExperienceProtection } from "../lib/experience-session-context";
import "./PublishedGuidedTourPlayer.css";
import { PublishedTourSelector } from "./PublishedTourSelector";
import "./TourFocus.css";

export type PublishedGuidedTourPlayerProps = {
  manifest: PublishedGuidedTourManifest;
  tourOptions?: PublishedGuidedTourOption[];
  onSelectTour?: (tourId: string) => void;
  device: ExperienceDeviceProfile;
  ready: boolean;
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
  onContact?: () => void;
  /** Set only by a launcher which explicitly names the available narration. */
  autoStart?: boolean;
};

/** One recorded narrator and the existing viewer callbacks; no second SDK. */
export function PublishedGuidedTourPlayer(
  props: PublishedGuidedTourPlayerProps,
) {
  const protectExperience = useExperienceProtection();
  const [manifest] = useState(() => structuredClone(props.manifest));
  const playerRef = useRef<HTMLElement | null>(null);
  const { reducedMotion } = useAccessibility();
  const { i18n: activeLanguage } = useTranslation();
  const latest = useRef({ ...props, reducedMotion });
  latest.current = { ...props, reducedMotion };
  const initialLanguage = tourLocale(activeLanguage.language);
  const { variant: first } = initialPublishedNarration(
    manifest,
    initialLanguage,
  );
  const [voice, setVoice] = useState<TourVoiceProfile>(first.voice);
  const [revoked, setRevoked] = useState(false);
  const activeVoice = useRef(voice);
  activeVoice.current = voice;
  const controller = useMemo(() => {
    const initial = selectPublishedGuidedTour(manifest, first.voice);
    // Getter-backed tracks preserve the controller/session while a visitor
    // changes voice. Replaying uses the newly selected approved recording.
    const tour = {
      ...initial,
      stops: initial.stops.map((stop, index) => ({
        ...stop,
        tracks: Object.fromEntries(
          [
            ...new Set(manifest.variants.map((variant) => variant.language)),
          ].map((language) => [language, undefined]),
        ),
      })),
    };
    tour.stops.forEach((stop, index) => {
      for (const language of new Set(
        manifest.variants.map((variant) => variant.language),
      ))
        Object.defineProperty(stop.tracks, language, {
          enumerable: true,
          get: () => {
            const track =
              manifest.stops[index].variants[language]?.[activeVoice.current];
            return track ? { ...track, storagePath: track.assetId } : undefined;
          },
        });
    });
    const narrator =
      manifest.playbackMode === "browser-speech"
        ? createSpeechTourNarrator(
            window.speechSynthesis,
            window.SpeechSynthesisUtterance,
            () => activeVoice.current,
          )
        : createRecordedTourNarrator(async (assetId) =>
            publishedGuidedTourAudioUrl(manifest.versionId, assetId),
          );
    return createGuidedTourController({
      tour,
      language: first.language,
      narrator:
        manifest.playbackMode === "browser-speech"
          ? narrator
          : { ...narrator, getVoiceProfile: () => activeVoice.current },
      navigate: (stop, current) =>
        latest.current.navigate(stop, current, latest.current.reducedMotion),
      cameraCue: async () => true,
      cameraOrbit: (stop, duration, getProgress, onProgress, current) =>
        latest.current.reducedMotion
          ? Promise.resolve(true)
          : latest.current.cameraOrbit(
              stop,
              duration,
              getProgress,
              onProgress,
              current,
            ),
      cameraSequence: (stop, playback) =>
        latest.current.cameraSequence(
          stop,
          playback,
          latest.current.reducedMotion,
        ),
    });
    // The manifest is intentionally pinned until the visitor closes this player.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest]);
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const sessionProtected = [
    "narrating",
    "navigating",
    "loading-audio",
  ].includes(snapshot.phase);
  // Progress renews the bounded protection while audible playback advances.
  const progressToken = `${snapshot.phase}:${snapshot.index}:${Math.floor(snapshot.currentMs / 10_000)}`;
  useEffect(() => {
    protectExperience("published-tour", sessionProtected, progressToken);
    return () => protectExperience("published-tour", false);
  }, [protectExperience, sessionProtected, progressToken]);
  const requestedLanguage = tourLocale(activeLanguage.language);
  const languageAvailable = manifest.variants.some(
    (variant) => variant.language === requestedLanguage,
  );
  useLayoutEffect(() => {
    const matchingVoice = manifest.variants.find(
      (variant) =>
        variant.language === requestedLanguage &&
        variant.voice === activeVoice.current,
    );
    if (!matchingVoice) {
      const available = manifest.variants.find(
        (variant) => variant.language === requestedLanguage,
      );
      if (available) {
        activeVoice.current = available.voice;
        setVoice(available.voice);
      }
    }
    void controller.changeLanguage(requestedLanguage);
  }, [controller, manifest, requestedLanguage]);
  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(() => {
    const pause = () => controller.pause();
    const hidden = () => {
      if (document.hidden) controller.pause();
    };
    window.addEventListener("connectlabs:tour-interaction", pause);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("connectlabs:tour-interaction", pause);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [controller]);
  useEffect(() => {
    let current = true;
    const check = async () => {
      try {
        const available = await publishedGuidedTourAvailable(
          manifest.versionId,
        );
        if (current && !available) {
          controller.exit();
          setRevoked(true);
        }
      } catch {
        /* A transient network failure does not replace the pinned version. */
      }
    };
    const timer = setInterval(() => void check(), 15000);
    const refresh = () => void check();
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      current = false;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [manifest, controller]);
  const selectedTour = props.tourOptions?.find(
    (option) => option.tourId === manifest.tourId,
  );
  const stop = manifest.stops[snapshot.index];
  const track = stop?.variants[snapshot.language]?.[voice];
  const started = snapshot.index >= 0;
  const introTrack = manifest.stops[0]?.variants[snapshot.language]?.[voice];
  const playing = ["narrating", "navigating", "loading-audio"].includes(
    snapshot.phase,
  );
  const completed = snapshot.phase === "completed";
  const durationMs = manifest.stops.reduce(
    (total, stop) =>
      total + (stop.variants[snapshot.language]?.[voice]?.durationMs || 0),
    0,
  );

  const autoStarted = useRef(false);
  useEffect(() => {
    if (
      props.autoStart &&
      props.ready &&
      languageAvailable &&
      !autoStarted.current
    ) {
      autoStarted.current = true;
      void controller.start();
    }
  }, [props.autoStart, props.ready, languageAvailable, controller]);
  useTourFocus(playerRef, !revoked);
  const availableLanguages = [
    ...new Set(manifest.variants.map((variant) => variant.language)),
  ];
  async function chooseLanguage(language: TourLanguage) {
    if (
      !manifest.variants.some(
        (variant) => variant.language === language && variant.voice === voice,
      )
    ) {
      const next = manifest.variants.find(
        (variant) => variant.language === language,
      )!;
      activeVoice.current = next.voice;
      setVoice(next.voice);
    }
    const appLanguage = languages.find(
      (item) => tourLocale(item.code) === language,
    )?.code;
    if (appLanguage) await i18n.changeLanguage(appLanguage);
    await controller.changeLanguage(language);
  }
  const translationPending =
    snapshot.language !== requestedLanguage ||
    !languageAvailable ||
    (started && !track);
  const localizedTitle = (value: string) => {
    const translated = t(value);
    return activeLanguage.language === "en" || translated !== value
      ? translated
      : t("Guided tour");
  };
  return (
    <section
      ref={playerRef}
      className="published-guided-tour-player"
      data-device-layout={props.device.layout}
      aria-label={t("Published guided tour")}
      lang={activeLanguage.language}
      dir={activeLanguage.dir()}
    >
      <header>
        <div>
          <strong>{t("Guided tour")}</strong>
        </div>
        <button
          type="button"
          aria-label={t("Close guided tour")}
          onClick={() => {
            controller.exit();
            props.onClose();
          }}
        >
          <X size={20} />
          <span>{t("Exit")}</span>
        </button>
      </header>
      <PublishedTourSelector
        options={props.tourOptions || []}
        value={manifest.tourId}
        onChange={(id) => {
          controller.exit();
          props.onSelectTour?.(id);
        }}
        language={activeLanguage.language}
      />
      {revoked ? (
        <p role="alert">
          {t(
            "This tour version was withdrawn. You can continue exploring the space.",
          )}
        </p>
      ) : (
        <>
          {manifest.variants.length > 1 && (
            <div className="published-guided-tour-choices">
              <label>
                {t("Language")}
                <select
                  value={snapshot.language}
                  onChange={(event) =>
                    void chooseLanguage(event.target.value as TourLanguage)
                  }
                >
                  {availableLanguages.map((language) => (
                    <option key={language} value={language}>
                      {languages.find(
                        (item) =>
                          item.code === language ||
                          item.code === language.split("-")[0],
                      )?.name || language}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Voice")}
                <select
                  value={voice}
                  onChange={(event) => {
                    const next = event.target.value as TourVoiceProfile;
                    activeVoice.current = next;
                    setVoice(next);
                    if (started && !completed) void controller.replay();
                  }}
                >
                  {manifest.variants
                    .filter((variant) => variant.language === snapshot.language)
                    .map((variant) => (
                      <option value={variant.voice} key={variant.voice}>
                        {t(variant.voice === "female" ? "Female" : "Male")}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          )}
          <p className="published-guided-tour-progress">
            {completed
              ? t("Tour complete")
              : started
                ? t("Stop {{current}} of {{total}}", {
                    current: snapshot.index + 1,
                    total: manifest.stops.length,
                  })
                : `${t("{{count}} stops", { count: manifest.stops.length })}${durationMs > 0 ? ` · ${t("{{minutes}} min", { minutes: Math.ceil(durationMs / 60000) })}` : ""}`}
          </p>
          <h3>
            {completed
              ? t("Thank you for visiting")
              : translationPending
                ? t("Guided tour")
                : (!started &&
                    selectedTour?.title &&
                    localizedTitle(selectedTour.title)) ||
                  (!started && introTrack?.title) ||
                  track?.title ||
                  t("Explore Connect Labs")}
          </h3>
          <p className="published-guided-tour-description">
            {completed
              ? t("Keep exploring the spaces and community at your own pace.")
              : translationPending
                ? t(
                    "This tour is not yet available in the selected language. Choose another language to hear narration.",
                  )
                : (!started &&
                    activeLanguage.language === "en" &&
                    selectedTour?.description) ||
                  (!started && introTrack?.description) ||
                  track?.description ||
                  t("Discover the spaces and stories of Connect Labs.")}
          </p>
          {snapshot.error && (
            <>
              <p role="alert">
                {activeLanguage.language === "en"
                  ? snapshot.error
                  : t(
                      "Narration is unavailable. You can still explore the tour stops.",
                    )}
              </p>
              {manifest.playbackMode === "browser-speech" && (
                <button onClick={() => controller.continueWithoutVoice()}>
                  {t("Continue without voice")}
                </button>
              )}
            </>
          )}
          <div className="published-guided-tour-actions">
            {!started ? (
              <button
                className="button primary"
                disabled={!props.ready || !languageAvailable}
                onClick={() => void controller.start()}
              >
                <Play size={16} />
                {t("Start Guided Tour")}
              </button>
            ) : (
              <>
                <button
                  aria-label={t("Previous tour stop")}
                  disabled={!props.ready || snapshot.index <= 0}
                  onClick={() => void controller.previous()}
                >
                  <SkipBack size={18} />
                </button>
                <button
                  className="button primary"
                  disabled={!props.ready || completed}
                  onClick={() =>
                    playing
                      ? controller.pause()
                      : void (snapshot.phase === "paused" ||
                        snapshot.phase === "awaiting-play"
                          ? controller.resume()
                          : controller.retry())
                  }
                >
                  {playing ? <Pause size={16} /> : <Play size={16} />}{" "}
                  {playing
                    ? t("Pause")
                    : snapshot.phase === "paused" ||
                        snapshot.phase === "awaiting-play"
                      ? t("Resume")
                      : t("Play")}
                </button>
                <button
                  aria-label={t("Replay tour stop")}
                  disabled={!props.ready}
                  onClick={() => void controller.replay()}
                >
                  <RotateCcw size={18} />
                </button>
                <button
                  aria-label={t("Next tour stop")}
                  disabled={!props.ready || completed}
                  onClick={() => void controller.next()}
                >
                  <SkipForward size={18} />
                </button>
              </>
            )}
          </div>
          <div className="published-guided-tour-audio-controls">
            <button
              type="button"
              className="button secondary published-guided-tour-mute"
              aria-pressed={snapshot.muted}
              onClick={() => controller.setMuted(!snapshot.muted)}
            >
              {snapshot.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              {t(snapshot.muted ? "Unmute" : "Mute")}
            </button>
            <label className="published-guided-tour-inline">
              {t("Volume")}
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={snapshot.volume}
                onChange={(event) =>
                  controller.setVolume(Number(event.target.value))
                }
              />
            </label>
          </div>
          <details>
            <summary>{t("Tour stops")}</summary>
            <ol>
              {manifest.stops.map((stop, index) => (
                <li key={stop.id}>
                  <button
                    type="button"
                    disabled={!props.ready}
                    aria-current={index === snapshot.index ? "step" : undefined}
                    onClick={() => void controller.goTo(index)}
                  >
                    {stop.variants[snapshot.language]?.[voice]?.title ||
                      t("Stop {{number}}", { number: index + 1 })}
                  </button>
                </li>
              ))}
            </ol>
          </details>
          {manifest.playbackMode !== "browser-speech" && (
            <a
              className="published-guided-tour-credits"
              href="/legal/guided-tour-narration-notices.txt"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("Narration credits")}
            </a>
          )}
        </>
      )}
      {(completed || revoked) && (
        <div className="published-guided-tour-actions">
          {props.onExplore && (
            <button className="button primary" onClick={props.onExplore}>
              {t("Explore the Space")}
            </button>
          )}
          {props.onContact && (
            <button className="button secondary" onClick={props.onContact}>
              {t("Contact the team")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
