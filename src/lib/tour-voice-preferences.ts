import type { TourLanguage } from "./narrated-tour";

export const TOUR_VOICE_PREFERENCE_EVENT = "connectlabs:tour-voice-changed";
const fallbackPreferences = new Map<TourLanguage, string>();
const preferenceKey = (language: TourLanguage) =>
  `connectlabs:tour-voice:${language}`;

/** A voice is device-specific, so keep this preference outside the tour draft. */
export function readTourVoicePreference(language: TourLanguage): string {
  if (fallbackPreferences.has(language))
    return fallbackPreferences.get(language) || "";
  try {
    if (typeof window !== "undefined")
      return (
        window.localStorage.getItem(preferenceKey(language)) ||
        fallbackPreferences.get(language) ||
        ""
      );
  } catch {
    // Private browsing and blocked storage still allow an in-memory choice.
  }
  return fallbackPreferences.get(language) || "";
}

/** Returns whether the choice was saved beyond the current page session. */
export function writeTourVoicePreference(
  language: TourLanguage,
  voiceURI: string,
): boolean {
  fallbackPreferences.set(language, voiceURI);
  let persisted = false;
  try {
    if (typeof window !== "undefined") {
      if (voiceURI)
        window.localStorage.setItem(preferenceKey(language), voiceURI);
      else window.localStorage.removeItem(preferenceKey(language));
      persisted = true;
      fallbackPreferences.delete(language);
    }
  } catch {
    // Keep the session preference when browser storage is unavailable.
  }
  if (typeof window !== "undefined")
    window.dispatchEvent(
      new CustomEvent(TOUR_VOICE_PREFERENCE_EVENT, {
        detail: { language, voiceURI, persisted },
      }),
    );
  return persisted;
}
