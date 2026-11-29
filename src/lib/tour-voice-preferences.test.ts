import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOUR_LANGUAGES } from "./narrated-tour";
import {
  readTourVoicePreference,
  writeTourVoicePreference,
  TOUR_VOICE_PREFERENCE_EVENT,
} from "./tour-voice-preferences";

describe("device tour voice preferences", () => {
  const values = new Map<string, string>();
  let dispatchEvent = vi.fn();
  const storage = {
    getItem: (key: string) => values.get(key) || null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  beforeEach(() => {
    values.clear();
    dispatchEvent = vi.fn();
    vi.stubGlobal("window", { localStorage: storage, dispatchEvent });
    TOUR_LANGUAGES.forEach((language) =>
      writeTourVoicePreference(language, ""),
    );
    dispatchEvent.mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("saves a separate voice per language and can return to automatic", () => {
    expect(writeTourVoicePreference("en-US", "Samantha")).toBe(true);
    expect(writeTourVoicePreference("fr-FR", "Thomas")).toBe(true);
    expect(readTourVoicePreference("en-US")).toBe("Samantha");
    expect(readTourVoicePreference("fr-FR")).toBe("Thomas");
    expect(dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: TOUR_VOICE_PREFERENCE_EVENT,
        detail: { language: "fr-FR", voiceURI: "Thomas", persisted: true },
      }),
    );
    writeTourVoicePreference("en-US", "");
    expect(readTourVoicePreference("en-US")).toBe("");
  });

  it("keeps the latest session choice when browser storage is blocked", () => {
    writeTourVoicePreference("en-US", "Old voice");
    vi.stubGlobal("window", {
      dispatchEvent,
      localStorage: {
        getItem: storage.getItem,
        setItem: () => {
          throw new Error("Blocked");
        },
        removeItem: () => {
          throw new Error("Blocked");
        },
      },
    });
    expect(writeTourVoicePreference("en-US", "Samantha")).toBe(false);
    expect(readTourVoicePreference("en-US")).toBe("Samantha");
    expect(writeTourVoicePreference("en-US", "")).toBe(false);
    expect(readTourVoicePreference("en-US")).toBe("");
  });
});
