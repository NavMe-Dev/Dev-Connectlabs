import type { NarrationDriver } from "./guided-tour-controller";
import { createSpeechTourNarrator } from "./speech-tour-narrator";
import { createRecordedTourNarrator } from "./recorded-tour-narrator";
import { readTourVoicePreference } from "./tour-voice-preferences";
import {
  resolveTourNarrationChoice,
  type TourVoiceProfile,
} from "./tour-voice-catalog";
import {
  refreshPreviewSpeechStatus,
  synthesizePreviewSpeech,
} from "./preview-tour-speech";

/** Samantha is preferred for English Female; studio audio supplies other profiles. */
export function createPreviewTourNarrator(): NarrationDriver {
  let devicePreference: string | null = null;
  const browser = createSpeechTourNarrator(
    window.speechSynthesis,
    window.SpeechSynthesisUtterance,
    (language) => devicePreference ?? readTourVoicePreference(language),
  );
  const generated = createRecordedTourNarrator(async (path) => path);
  let active: NarrationDriver = browser;
  let request: AbortController | null = null;
  let generation = 0;
  let preparedDurationMs: number | null = null;
  let preparedProfile: TourVoiceProfile | null = null;

  function estimateDeviceSpeechMs(script: string) {
    // Web Speech does not expose a duration before playback. This estimate
    // sets a gentle camera pace; completion still waits for the actual voice.
    const words = script.trim().split(/\s+/u).filter(Boolean).length;
    const ideographs = [...script].filter((character) =>
      /[\u3040-\u30ff\u3400-\u9fff]/u.test(character),
    ).length;
    return Math.max(20_000, (words / 145 + ideographs / 260) * 60_000);
  }

  function stop() {
    generation++;
    request?.abort();
    request = null;
    active.stop();
    preparedDurationMs = null;
    preparedProfile = null;
  }

  return {
    async prepare(track, language, callbacks) {
      stop();
      const token = generation;
      const preference = readTourVoicePreference(language);
      const local = await refreshPreviewSpeechStatus();
      if (token !== generation || !callbacks.isCurrent()) return;
      const selection = resolveTourNarrationChoice(
        window.speechSynthesis?.getVoices() ?? [],
        language,
        preference,
        local,
      );
      preparedProfile = selection.profile;
      if (selection.source === "device") {
        // A studio/device switch takes effect at the next stop. Keep this
        // device track on its chosen voice while it finishes its sentences.
        devicePreference =
          local || callbacks.lockVoiceProfile
            ? selection.voice?.voiceURI || preference || selection.profile
            : null;
        active = browser;
        preparedDurationMs = estimateDeviceSpeechMs(track.narration);
        return browser.prepare(track, language, callbacks);
      }
      devicePreference = null;
      const pending = new AbortController();
      request = pending;
      const asset = await synthesizePreviewSpeech(
        track.narration,
        language,
        selection.profile,
        pending.signal,
      );
      if (token !== generation || !callbacks.isCurrent()) return;
      request = null;
      if (
        track.cues.some(
          (cue) =>
            !Number.isFinite(cue.atMs) ||
            cue.atMs < 0 ||
            cue.atMs > asset.durationMs,
        )
      )
        throw new Error(
          "The camera movement timing falls outside this narration. Review the cue timing before previewing this stop.",
        );
      active = generated;
      preparedDurationMs = asset.durationMs;
      return generated.prepare(
        {
          ...track,
          storagePath: asset.url,
          durationMs: asset.durationMs,
          captions: asset.captions,
          // The builder includes only reviewed camera cues. Keep their real
          // timebase so playback completes only after the camera also finishes.
          cues: track.cues,
        },
        language,
        callbacks,
      );
    },
    play: () => active.play(),
    getDurationMs: () => preparedDurationMs,
    getVoiceProfile: () => preparedProfile,
    getTimingSource: () => (active === browser ? "browser-speech" : "recorded"),
    pause: () => active.pause(),
    resume: () => active.resume(),
    stop,
    setMuted(value) {
      browser.setMuted(value);
      generated.setMuted(value);
    },
    setVolume(value) {
      browser.setVolume(value);
      generated.setVolume(value);
    },
    dispose() {
      stop();
      browser.dispose();
      generated.dispose();
    },
  };
}
