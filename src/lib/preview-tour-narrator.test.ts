import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NarrationCallbacks } from "./guided-tour-controller";
import type { TourTrack, TourLanguage } from "./narrated-tour";

const fixtures = vi.hoisted(() => {
  const driver = () => ({
    prepare: vi.fn(async () => {}),
    play: vi.fn(async () => {}),
    pause: vi.fn(),
    resume: vi.fn(async () => {}),
    stop: vi.fn(),
    setMuted: vi.fn(),
    setVolume: vi.fn(),
    dispose: vi.fn(),
  });
  return {
    browser: driver(),
    recorded: driver(),
    status: vi.fn(async () => true),
    preference: vi.fn(() => ""),
    devicePreferenceReader: undefined as
      undefined | ((language: TourLanguage) => string),
    synthesize: vi.fn(async () => ({
      url: "/cached-tour.wav",
      durationMs: 6000,
      captions: [{ startMs: 0, endMs: 6000, text: "Welcome to Connect Labs." }],
    })),
  };
});

vi.mock("./speech-tour-narrator", () => ({
  createSpeechTourNarrator: (
    _synthesis: unknown,
    _utterance: unknown,
    preference: (language: TourLanguage) => string,
  ) => {
    fixtures.devicePreferenceReader = preference;
    return fixtures.browser;
  },
}));
vi.mock("./recorded-tour-narrator", () => ({
  createRecordedTourNarrator: () => fixtures.recorded,
}));
vi.mock("./preview-tour-speech", () => ({
  refreshPreviewSpeechStatus: fixtures.status,
  synthesizePreviewSpeech: fixtures.synthesize,
}));
vi.mock("./tour-voice-preferences", () => ({
  readTourVoicePreference: fixtures.preference,
}));

import { createPreviewTourNarrator } from "./preview-tour-narrator";

const track: TourTrack = {
  storagePath: "",
  durationMs: 0,
  title: "Welcome to Connect Labs",
  description: "Welcome",
  narration: "Welcome to Connect Labs.",
  audioDescription: "",
  captions: [],
  cues: [
    {
      atMs: 2000,
      horizontalDegrees: 12,
      verticalDegrees: 0,
      speedDegreesPerSecond: 4,
    },
  ],
};
const callbacks: NarrationCallbacks = {
  isCurrent: () => true,
  onCaption: vi.fn(),
  onProgress: vi.fn(),
  onCue: vi.fn(async () => true),
};

beforeEach(() => {
  vi.clearAllMocks();
  fixtures.status.mockResolvedValue(true);
  fixtures.preference.mockReturnValue("");
  vi.stubGlobal("window", { speechSynthesis: { getVoices: () => [] } });
});
afterEach(() => vi.unstubAllGlobals());

describe("cached tour narration camera synchronization", () => {
  it("reports the prepared voice profile and holds it until a timed storytelling stop finishes", async () => {
    fixtures.status.mockResolvedValue(false);
    fixtures.preference.mockReturnValue("male");
    const narrator = createPreviewTourNarrator();
    expect(narrator.getVoiceProfile?.()).toBeNull();
    await narrator.prepare(track, "en-US", {
      ...callbacks,
      lockVoiceProfile: true,
    });
    expect(narrator.getVoiceProfile?.()).toBe("male");
    fixtures.preference.mockReturnValue("female");
    expect(fixtures.devicePreferenceReader?.("en-US")).toBe("male");
    expect(narrator.getVoiceProfile?.()).toBe("male");
    await narrator.prepare(track, "en-US", {
      ...callbacks,
      lockVoiceProfile: true,
    });
    expect(narrator.getVoiceProfile?.()).toBe("female");
    expect(fixtures.devicePreferenceReader?.("en-US")).toBe("female");
    narrator.stop();
    expect(narrator.getVoiceProfile?.()).toBeNull();
    narrator.dispose();
  });

  it("preserves next-sentence device selection for legacy stops without variant cues", async () => {
    fixtures.status.mockResolvedValue(false);
    fixtures.preference.mockReturnValue("male");
    const narrator = createPreviewTourNarrator();
    await narrator.prepare(track, "en-US", callbacks);
    fixtures.preference.mockReturnValue("female");
    expect(fixtures.devicePreferenceReader?.("en-US")).toBe("female");
    narrator.dispose();
  });
  it("uses the installed Samantha voice instead of preparing studio audio for English Female", async () => {
    vi.stubGlobal("window", {
      speechSynthesis: {
        getVoices: () => [
          {
            name: "Samantha",
            voiceURI: "com.apple.voice.compact.en-US.Samantha",
            lang: "en-US",
            localService: true,
            default: false,
          },
        ],
      },
    });
    const narrator = createPreviewTourNarrator();
    await narrator.prepare(track, "en-US", callbacks);
    await narrator.play();
    expect(fixtures.browser.prepare).toHaveBeenCalledWith(
      track,
      "en-US",
      callbacks,
    );
    expect(fixtures.browser.play).toHaveBeenCalledOnce();
    expect(fixtures.synthesize).not.toHaveBeenCalled();
    expect(fixtures.recorded.prepare).not.toHaveBeenCalled();
    narrator.dispose();
  });

  it("keeps the selected Male studio voice when Samantha is installed", async () => {
    fixtures.preference.mockReturnValue("male");
    vi.stubGlobal("window", {
      speechSynthesis: {
        getVoices: () => [
          {
            name: "Samantha",
            voiceURI: "Samantha",
            lang: "en-US",
            localService: true,
            default: false,
          },
        ],
      },
    });
    const narrator = createPreviewTourNarrator();
    await narrator.prepare(track, "en-US", callbacks);
    expect(fixtures.synthesize).toHaveBeenCalledWith(
      track.narration,
      "en-US",
      "male",
      expect.any(AbortSignal),
    );
    expect(fixtures.browser.prepare).not.toHaveBeenCalled();
    narrator.dispose();
  });

  it("preserves reviewed cues with measured audio duration and captions", async () => {
    const narrator = createPreviewTourNarrator();
    await narrator.prepare(track, "en-US", callbacks);
    expect(fixtures.recorded.prepare).toHaveBeenCalledWith(
      expect.objectContaining({
        storagePath: "/cached-tour.wav",
        durationMs: 6000,
        captions: [
          { startMs: 0, endMs: 6000, text: "Welcome to Connect Labs." },
        ],
        cues: track.cues,
      }),
      "en-US",
      callbacks,
    );
    expect(fixtures.browser.prepare).not.toHaveBeenCalled();
    narrator.dispose();
  });

  it.each([-1, 6001, NaN])(
    "rejects a cue at %s ms outside the measured track instead of moving at a guessed time",
    async (atMs) => {
      const narrator = createPreviewTourNarrator();
      await expect(
        narrator.prepare(
          { ...track, cues: [{ ...track.cues[0], atMs }] },
          "en-US",
          callbacks,
        ),
      ).rejects.toThrow("camera movement timing");
      expect(fixtures.recorded.prepare).not.toHaveBeenCalled();
      narrator.dispose();
    },
  );

  it("keeps the same reviewed cues when local studio audio is unavailable", async () => {
    fixtures.status.mockResolvedValue(false);
    const narrator = createPreviewTourNarrator();
    await narrator.prepare(track, "en-US", callbacks);
    expect(fixtures.browser.prepare).toHaveBeenCalledWith(
      track,
      "en-US",
      callbacks,
    );
    expect(fixtures.synthesize).not.toHaveBeenCalled();
    narrator.dispose();
  });
});
