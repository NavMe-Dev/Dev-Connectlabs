import type {
  NarrationCallbacks,
  NarrationDriver,
} from "./guided-tour-controller";
import type { TourLanguage, TourTrack } from "./narrated-tour";
import { readTourVoicePreference } from "./tour-voice-preferences";
import {
  getTourVoiceChoices,
  resolveTourVoiceProfile,
} from "./tour-voice-catalog";

export function speechSegments(script: string) {
  return script
    .trim()
    .split(/(?<=[.!?。！？؟])\s+|\n+/u)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

/** Internal publication codes are stable; Web Speech needs BCP 47 regions. */
export function speechLocale(language: TourLanguage): string {
  if (language === "es-US") return "es-ES";
  if (language === "ar") return "ar-SA";
  return language;
}

export function selectTourVoice(
  voices: SpeechSynthesisVoice[],
  language: TourLanguage,
  preferredVoiceURI = "",
  allowProfileFallback = false,
) {
  voices = voices.filter(
    (voice) =>
      !/\b(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|fred|good news|hysterical|jester|junior|kathy|organ|pipe organ|ralph|robot|superstar|trinoids|whisper|wobble|zarvox)\b/i.test(
        `${voice.name} ${voice.voiceURI}`,
      ),
  );
  const desired = speechLocale(language).toLowerCase().replaceAll("_", "-");
  const base = desired.split("-")[0];
  const matching = voices.filter(
    (voice) =>
      voice.lang.toLowerCase().replaceAll("_", "-").split("-")[0] === base,
  );
  if (!matching.length) return undefined;
  // A remembered device voice wins only while it still speaks this language.
  if (preferredVoiceURI !== "female" && preferredVoiceURI !== "male") {
    const preferred = matching.find(
      (voice) => voice.voiceURI === preferredVoiceURI,
    );
    if (preferred) return preferred;
  }
  const profile = resolveTourVoiceProfile(
    matching,
    language,
    preferredVoiceURI,
  );
  // Keep the established Samantha/Daniel ranking for English, including
  // Daniel's en-GB voice when another en-US male voice is installed.
  if (language === "en-US") {
    const established = getTourVoiceChoices(matching, language).find(
      (choice) => choice.profile === profile,
    )?.voice;
    if (established) return established;
  }
  const profiles = allowProfileFallback
    ? ([profile, profile === "female" ? "male" : "female"] as const)
    : ([profile] as const);
  const exact = matching.filter(
    (voice) => voice.lang.toLowerCase().replaceAll("_", "-") === desired,
  );
  for (const group of [exact, matching]) {
    for (const choiceProfile of profiles) {
      const voice = getTourVoiceChoices(group, language).find(
        (choice) => choice.profile === choiceProfile,
      )?.voice;
      if (voice) return voice;
    }
    // Browser voices expose no gender metadata. An unclassified voice in the
    // selected language is safer than silently switching to English.
    if (allowProfileFallback && group[0])
      return group.find((voice) => voice.default) || group[0];
  }
  return language === "en-US" && profile === "female"
    ? matching.find((voice) => voice.default) || matching[0]
    : undefined;
}

export function createSpeechTourNarrator(
  synthesis: SpeechSynthesis | undefined = window.speechSynthesis,
  Utterance:
    | typeof SpeechSynthesisUtterance
    | undefined = window.SpeechSynthesisUtterance,
  getPreferredVoiceURI: (
    language: TourLanguage,
  ) => string = readTourVoicePreference,
): NarrationDriver {
  let track: TourTrack | null = null;
  let language: TourLanguage = "en-US";
  let callbacks: NarrationCallbacks | null = null;
  let segments: string[] = [];
  let index = 0;
  let generation = 0;
  let current: SpeechSynthesisUtterance | null = null;
  let pending: Promise<void> | null = null;
  let resolvePending: (() => void) | null = null;
  let rejectPending: ((error: Error) => void) | null = null;
  let muted = false;
  let volume = 1;
  let paused = false;
  let cancelVoiceWait: (() => void) | null = null;
  let elapsedMs = 0;
  let speakingSince: number | null = null;
  let progressTimer: ReturnType<typeof setInterval> | null = null;
  let waitingForCue = false;

  function freezeProgress(publish = false) {
    if (progressTimer !== null) clearInterval(progressTimer);
    progressTimer = null;
    if (speakingSince === null) return;
    elapsedMs += Math.max(0, performance.now() - speakingSince);
    speakingSince = null;
    if (publish && callbacks?.isCurrent()) callbacks.onProgress(elapsedMs);
  }
  function startProgress(token: number, utterance: SpeechSynthesisUtterance) {
    if (paused || speakingSince !== null) return;
    speakingSince = performance.now();
    // Web Speech has no audio currentTime. Count elapsed active speech from
    // real start/resume events, excluding queued voices, pauses and cue waits.
    // This is an event-based clock, not a sample-accurate media timebase.
    progressTimer = setInterval(() => {
      if (
        token !== generation ||
        current !== utterance ||
        !callbacks?.isCurrent()
      ) {
        freezeProgress();
        return;
      }
      if (speakingSince !== null)
        callbacks.onProgress(
          elapsedMs + Math.max(0, performance.now() - speakingSince),
        );
    }, 100);
    callbacks?.onProgress(elapsedMs);
  }

  function settle(error?: Error) {
    freezeProgress();
    if (error) rejectPending?.(error);
    else resolvePending?.();
    resolvePending = null;
    rejectPending = null;
    pending = null;
  }
  function stop() {
    generation++;
    freezeProgress();
    elapsedMs = 0;
    index = 0;
    waitingForCue = false;
    cancelVoiceWait?.();
    current = null;
    paused = false;
    synthesis?.cancel();
    settle();
    callbacks?.onCaption("");
  }
  function runSegment(token: number) {
    if (
      token !== generation ||
      !callbacks?.isCurrent() ||
      !track ||
      !synthesis ||
      !Utterance
    )
      return;
    if (index >= segments.length) {
      callbacks.onCaption("");
      settle();
      return;
    }
    const segmentIndex = index;
    const utterance = new Utterance(segments[segmentIndex]);
    utterance.lang = speechLocale(language);
    utterance.rate = 0.94;
    utterance.volume = muted ? 0 : volume;
    // Fetch voices and the preference for every sentence: mobile Safari can
    // populate its voices late, and changing the voice need not restart a tour.
    const voice = selectTourVoice(
      synthesis.getVoices(),
      language,
      getPreferredVoiceURI(language),
      true,
    );
    if (!voice) {
      settle(
        new Error(
          "The selected narration voice is unavailable on this device. Choose another voice or continue without voice.",
        ),
      );
      return;
    }
    utterance.voice = voice;
    current = utterance;
    let cameraPending: Promise<boolean> = Promise.resolve(true);
    utterance.onstart = () => {
      if (
        token !== generation ||
        current !== utterance ||
        !callbacks?.isCurrent()
      )
        return;
      startProgress(token, utterance);
      callbacks?.onCaption(segments[segmentIndex]);
      // Legacy sentence cues retain their language-specific segment indices.
      const cue = track?.cues.find(
        (item) => item.segmentIndex === segmentIndex,
      );
      if (cue && callbacks) cameraPending = callbacks.onCue(cue);
    };
    utterance.onpause = () => {
      if (token !== generation || current !== utterance) return;
      freezeProgress(true);
    };
    utterance.onresume = () => {
      if (
        token !== generation ||
        current !== utterance ||
        !callbacks?.isCurrent()
      )
        return;
      startProgress(token, utterance);
    };
    utterance.onend = () => {
      if (token !== generation || current !== utterance) return;
      freezeProgress(true);
      current = null;
      waitingForCue = true;
      void cameraPending
        .then((success) => {
          if (token !== generation) return;
          waitingForCue = false;
          if (!success) {
            settle(new Error("Camera movement could not finish."));
            return;
          }
          index++;
          if (paused) return;
          runSegment(token);
        })
        .catch(() => {
          if (token === generation) {
            waitingForCue = false;
            settle(new Error("Camera movement could not finish."));
          }
        });
    };
    utterance.onerror = (event) => {
      if (token !== generation || current !== utterance) return;
      freezeProgress(true);
      current = null;
      const blocked = event.error === "not-allowed";
      settle(
        blocked
          ? new DOMException("Voice playback was blocked.", "NotAllowedError")
          : new Error(
              "Browser voice playback failed. Retry or skip this stop.",
            ),
      );
    };
    synthesis.speak(utterance);
  }
  return {
    async prepare(nextTrack, nextLanguage, nextCallbacks) {
      stop();
      if (!synthesis || !Utterance)
        throw new Error(
          "Browser voice narration is unavailable on this device.",
        );
      track = nextTrack;
      language = nextLanguage;
      callbacks = nextCallbacks;
      segments = speechSegments(track.narration);
      index = 0;
      if (!segments.length)
        throw new Error("This stop has no draft narration script.");
      const token = generation;
      if (!synthesis.getVoices().length) {
        await new Promise<void>((resolve) => {
          let timer: ReturnType<typeof setTimeout>;
          const finish = () => {
            clearTimeout(timer);
            synthesis.removeEventListener?.("voiceschanged", changed);
            cancelVoiceWait = null;
            resolve();
          };
          const changed = () => {
            if (synthesis.getVoices().length) finish();
          };
          cancelVoiceWait = finish;
          synthesis.addEventListener?.("voiceschanged", changed);
          timer = setTimeout(finish, 1200);
          changed();
        });
      }
      if (token !== generation || !nextCallbacks.isCurrent()) return;
      if (
        !selectTourVoice(
          synthesis.getVoices(),
          language,
          getPreferredVoiceURI(language),
          true,
        )
      )
        throw new Error(
          "The selected narration voice is unavailable on this device. Choose another voice or continue without voice.",
        );
    },
    play() {
      if (!track || !callbacks)
        return Promise.reject(new Error("Narration is not ready."));
      if (pending) return pending;
      index = 0;
      elapsedMs = 0;
      const playing = new Promise<void>((resolve, reject) => {
        resolvePending = resolve;
        rejectPending = reject;
      });
      pending = playing;
      paused = false;
      runSegment(generation);
      return playing;
    },
    pause() {
      if (!pending) return;
      paused = true;
      freezeProgress(true);
      synthesis?.pause();
    },
    resume() {
      if (!pending) return this.play();
      paused = false;
      synthesis?.resume();
      if (!current && !waitingForCue) runSegment(generation);
      return pending;
    },
    stop,
    setMuted(next) {
      muted = next;
      if (current) current.volume = muted ? 0 : volume;
    },
    setVolume(next) {
      volume = next;
      if (current) current.volume = muted ? 0 : volume;
    },
    getTimingSource: () => "browser-speech",
    getDurationMs: () =>
      track
        ? Math.max(
            20_000,
            (track.narration.trim().split(/\s+/u).length / 145) * 60_000,
          )
        : 0,
    dispose: stop,
  };
}
