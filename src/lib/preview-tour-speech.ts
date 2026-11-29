import { useEffect, useState } from "react";
import type { TourLanguage, TourCaption } from "./narrated-tour";
import type { TourVoiceProfile } from "./tour-voice-catalog";

let available = false;
let statusRequest: Promise<boolean> | null = null;
const changedEvent = "connectlabs:preview-speech-availability";

export function previewSpeechAvailable() {
  return import.meta.env.DEV && available;
}

export function refreshPreviewSpeechStatus(): Promise<boolean> {
  if (!import.meta.env.DEV) return Promise.resolve(false);
  if (statusRequest) return statusRequest;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  return (statusRequest = fetch("/__guided-tour-speech/status", {
    signal: controller.signal,
  })
    .then(async (response) => {
      if (
        !response.ok ||
        !response.headers.get("content-type")?.includes("application/json")
      )
        return false;
      return (await response.json()).available === true;
    })
    .catch(() => false)
    .then((next) => {
      available = next;
      window.dispatchEvent(new Event(changedEvent));
      return next;
    })
    .finally(() => {
      clearTimeout(timer);
      statusRequest = null;
    }));
}

export function usePreviewSpeechAvailability() {
  const [ready, setReady] = useState(previewSpeechAvailable);
  useEffect(() => {
    const changed = () => setReady(previewSpeechAvailable());
    const refresh = () => {
      void refreshPreviewSpeechStatus();
    };
    window.addEventListener(changedEvent, changed);
    window.addEventListener("focus", refresh);
    const timer = setInterval(() => {
      if (!document.hidden && !previewSpeechAvailable()) refresh();
    }, 15000);
    refresh();
    return () => {
      window.removeEventListener(changedEvent, changed);
      window.removeEventListener("focus", refresh);
      clearInterval(timer);
    };
  }, []);
  return ready;
}

export type PreviewSpeechAsset = {
  url: string;
  durationMs: number;
  captions: TourCaption[];
};
const preparedAssets = new Map<string, PreviewSpeechAsset>();

export async function synthesizePreviewSpeech(
  text: string,
  language: TourLanguage,
  profile: TourVoiceProfile,
  signal: AbortSignal,
): Promise<PreviewSpeechAsset> {
  if (!import.meta.env.DEV)
    throw new Error("Draft speech is available only in local preview.");
  const key = JSON.stringify([language, profile, text.trim()]);
  const cached = preparedAssets.get(key);
  if (cached) return cached;
  const response = await fetch("/__guided-tour-speech/synthesize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, language, profile }),
    signal,
  });
  if (!response.ok) {
    let message =
      "The local draft voice could not load. Prepare the narration and retry.";
    try {
      const result = await response.json();
      if (typeof result.error === "string") message = result.error;
    } catch {
      /* The local server may be restarting. */
    }
    throw new Error(message);
  }
  const result = await response.json();
  if (
    typeof result.url !== "string" ||
    !/^\/__guided-tour-speech\/audio\/[a-f0-9]{64}\.(wav|mp3)$/.test(
      result.url,
    ) ||
    !Array.isArray(result.captions)
  )
    throw new Error("The draft voice returned an invalid audio asset.");
  const asset = {
    url: result.url,
    durationMs: Number.isFinite(result.durationMs) ? result.durationMs : 0,
    captions: result.captions.filter(
      (cue: TourCaption) =>
        Number.isFinite(cue.startMs) &&
        Number.isFinite(cue.endMs) &&
        cue.startMs >= 0 &&
        cue.endMs > cue.startMs &&
        typeof cue.text === "string",
    ),
  };
  preparedAssets.set(key, asset);
  return asset;
}
