import { useEffect, useRef, useState } from "react";
import type { AccessibilityPreferences } from "./accessibility";

export function useDescriptionSpeech(
  preferences: AccessibilityPreferences,
  language: string,
) {
  const supported =
    typeof window !== "undefined" &&
    Boolean(window.speechSynthesis) &&
    Boolean(window.SpeechSynthesisUtterance);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [state, setState] = useState<"idle" | "playing" | "paused">("idle");
  const [error, setError] = useState("");
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  function stop() {
    current.current = null;
    if (supported) speechSynthesis.cancel();
    setState("idle");
  }
  useEffect(() => {
    if (!supported) return;
    const refresh = () => setVoices(speechSynthesis.getVoices());
    refresh();
    speechSynthesis.addEventListener("voiceschanged", refresh);
    return () => {
      current.current = null;
      speechSynthesis.cancel();
      speechSynthesis.removeEventListener("voiceschanged", refresh);
    };
  }, [supported]);
  useEffect(() => {
    stop();
  }, [language, preferences.voiceURI, preferences.speechRate]);
  const voice =
    voices.find((v) => v.voiceURI === preferences.voiceURI) ||
    voices.find((v) => v.lang.toLowerCase() === language.toLowerCase()) ||
    voices.find((v) => v.lang.split("-")[0] === language.split("-")[0]);
  function play(text: string) {
    if (!supported || !text.trim()) return;
    stop();
    setError("");
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = preferences.speechRate;
    utterance.lang = voice?.lang || language;
    if (voice) utterance.voice = voice;
    current.current = utterance;
    utterance.onend = () => {
      if (current.current === utterance) {
        current.current = null;
        setState("idle");
      }
    };
    utterance.onerror = (event) => {
      if (current.current === utterance) {
        current.current = null;
        setState("idle");
        if (event.error !== "canceled" && event.error !== "interrupted")
          setError("Speech is unavailable. Use the text description below.");
      }
    };
    setState("playing");
    try {
      speechSynthesis.resume();
      speechSynthesis.speak(utterance);
    } catch {
      current.current = null;
      setState("idle");
      setError("Speech is unavailable. Use the text description below.");
    }
  }
  return {
    supported,
    voices,
    voice,
    state,
    error,
    play,
    stop,
    pause: () => {
      if (supported && current.current) {
        speechSynthesis.pause();
        setState("paused");
      }
    },
    resume: () => {
      if (supported && current.current) {
        speechSynthesis.resume();
        setState("playing");
      }
    },
  };
}
