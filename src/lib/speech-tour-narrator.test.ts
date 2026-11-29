import { afterEach, describe, expect, it, vi } from "vitest";
import type { NarrationCallbacks } from "./guided-tour-controller";
import type { TourLanguage, TourTrack } from "./narrated-tour";
import {
  createSpeechTourNarrator,
  selectTourVoice,
  speechLocale,
} from "./speech-tour-narrator";

it("maps the existing tour codes to browser speech locales", () => {
  expect(speechLocale("es-US")).toBe("es-ES");
  expect(speechLocale("ar")).toBe("ar-SA");
  expect(speechLocale("ja-JP")).toBe("ja-JP");
  expect(speechLocale("pt-BR")).toBe("pt-BR");
});
import {
  createCameraSequenceProgress,
  runCameraSequence,
} from "./guided-camera-sequence";
import {
  getTourVoiceChoices,
  getTourNarrationChoices,
  resolveTourNarrationChoice,
  resolveTourVoiceProfile,
} from "./tour-voice-catalog";

const voice = (name: string, lang = "en-US", overrides = {}) =>
  ({
    name,
    lang,
    voiceURI: name,
    localService: true,
    default: false,
    ...overrides,
  }) as SpeechSynthesisVoice;

class Utterance {
  lang = "";
  rate = 1;
  volume = 1;
  voice: SpeechSynthesisVoice | null = null;
  onstart: SpeechSynthesisUtterance["onstart"] = null;
  onend: SpeechSynthesisUtterance["onend"] = null;
  onerror: SpeechSynthesisUtterance["onerror"] = null;
  onpause: SpeechSynthesisUtterance["onpause"] = null;
  onresume: SpeechSynthesisUtterance["onresume"] = null;
  constructor(public text: string) {}
}

const track: TourTrack = {
  storagePath: "",
  durationMs: 0,
  title: "Welcome",
  description: "Welcome",
  narration: "Welcome. Look around.",
  audioDescription: "",
  captions: [],
  cues: [
    {
      atMs: 0,
      segmentIndex: 0,
      horizontalDegrees: 10,
      verticalDegrees: 0,
      speedDegreesPerSecond: 4,
    },
  ],
};

async function settle() {
  for (let count = 0; count < 5; count++) await Promise.resolve();
}

function speechFixture() {
  let voices: SpeechSynthesisVoice[] = [];
  const spoken: SpeechSynthesisUtterance[] = [];
  const synthesis = Object.assign(new EventTarget(), {
    getVoices: () => voices,
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    speak: vi.fn((utterance: SpeechSynthesisUtterance) =>
      spoken.push(utterance),
    ),
  }) as unknown as SpeechSynthesis;
  return {
    synthesis,
    spoken,
    setVoices: (next: SpeechSynthesisVoice[]) => {
      voices = next;
      synthesis.dispatchEvent(new Event("voiceschanged"));
    },
  };
}

describe("guided tour voice choice", () => {
  it("uses Samantha for English Female while keeping two choices and studio voices for other profiles", () => {
    const samantha = voice("Samantha (Enhanced)");
    const daniel = voice("Daniel", "en-GB");
    expect(getTourNarrationChoices([samantha, daniel], "en-US", true)).toEqual([
      { profile: "female", voice: samantha, source: "device" },
      { profile: "male", voice: undefined, source: "studio" },
    ]);
    expect(
      resolveTourNarrationChoice([samantha], "en-US", "female", true),
    ).toMatchObject({
      source: "device",
      voice: samantha,
    });
    expect(
      resolveTourNarrationChoice([samantha, daniel], "en-US", "male", true),
    ).toMatchObject({
      profile: "male",
      source: "studio",
    });
    expect(
      getTourNarrationChoices([voice("Salma", "ar-SA")], "ar", true).map(
        (choice) => choice.source,
      ),
    ).toEqual(["studio", "studio"]);
  });

  it("uses studio fallback when Samantha is missing and retains device-only speech when studio is unavailable", () => {
    expect(
      resolveTourNarrationChoice([voice("Ava")], "en-US", "female", true),
    ).toMatchObject({
      source: "studio",
      voice: undefined,
    });
    const samantha = voice("Samantha");
    expect(
      resolveTourNarrationChoice([samantha], "en-US", "Samantha", false),
    ).toMatchObject({
      profile: "female",
      source: "device",
      voice: samantha,
    });
    expect(resolveTourNarrationChoice([], "en-US", "female", true).source).toBe(
      "studio",
    );
  });

  it("uses an explicit matching-language choice before the automatic natural voice", () => {
    const samantha = voice("Samantha (Enhanced)");
    const alex = voice("Alex");
    expect(selectTourVoice([samantha, alex], "en-US", "Alex")).toBe(alex);
    expect(selectTourVoice([alex, samantha], "en-US")).toBe(samantha);
    const plainSamantha = voice("Samantha");
    expect(selectTourVoice([alex, plainSamantha], "en-US")).toBe(plainSamantha);
  });

  it("ignores a missing or different-language preference and chooses a natural matching voice", () => {
    const french = voice("Thomas (Enhanced)", "fr-FR");
    const english = voice("Samantha");
    expect(selectTourVoice([french, english], "en-US", french.voiceURI)).toBe(
      english,
    );
    expect(
      selectTourVoice([french, english], "en-US", "old-device-voice"),
    ).toBe(english);
    expect(selectTourVoice([english], "ja-JP")).toBeUndefined();
  });

  it("uses a same-language browser voice when the preferred profile is unavailable", () => {
    const cases: [TourLanguage, string, string][] = [
      ["en-US", "Samantha", "en-US"],
      ["es-US", "Jorge", "es-ES"],
      ["fr-FR", "Thomas", "fr-FR"],
      ["ar", "Majed", "ar-001"],
      ["zh-CN", "Yunxi", "zh-CN"],
      ["ja-JP", "Otoya", "ja-JP"],
      ["pt-BR", "Bruno", "pt-BR"],
    ];
    const english = voice("Samantha");
    for (const [language, name, locale] of cases) {
      const sameLanguage = voice(name, locale);
      expect(
        selectTourVoice([english, sameLanguage], language, "female", true),
      ).toBe(language === "en-US" ? english : sameLanguage);
    }
    const arabic = voice("Majed", "ar-001");
    expect(selectTourVoice([english, arabic], "ar", "female", true)).toBe(
      arabic,
    );
    expect(selectTourVoice([english], "ar", "female", true)).toBeUndefined();
  });

  it("prefers an exact locale and an available configured voice before a base-language fallback", () => {
    const canadian = voice("Amélie", "fr-CA");
    const french = voice("Thomas", "fr-FR");
    expect(selectTourVoice([canadian, french], "fr-FR", "female", true)).toBe(
      french,
    );
    expect(
      selectTourVoice([canadian, french], "fr-FR", canadian.voiceURI, true),
    ).toBe(canadian);
    expect(selectTourVoice([canadian], "fr-FR", "female", true)).toBe(canadian);
    const unclassified = voice("Device voice", "fr-FR");
    expect(
      selectTourVoice([canadian, unclassified], "fr-FR", "female", true),
    ).toBe(unclassified);
    expect(
      selectTourVoice([voice("Bubbles", "fr-FR")], "fr-FR", "female", true),
    ).toBeUndefined();
  });

  it("offers only Samantha and the best curated male option, excluding novelty and unknown voices", () => {
    const samantha = voice("Samantha");
    const enhancedSamantha = voice("Samantha (Enhanced)");
    const alex = voice("Alex");
    const daniel = voice("Daniel", "en-GB");
    const voices = [
      voice("Bubbles"),
      voice("Whisper"),
      voice("Novel Robot"),
      voice("Unknown natural voice"),
      alex,
      daniel,
      samantha,
      enhancedSamantha,
    ];
    const choices = getTourVoiceChoices(voices, "en-US");
    expect(
      choices.map((choice) => [choice.profile, choice.voice?.name]),
    ).toEqual([
      ["female", "Samantha (Enhanced)"],
      ["male", "Daniel"],
    ]);
    expect(selectTourVoice(voices, "en-US", "Bubbles")).toBe(enhancedSamantha);
    expect(selectTourVoice(voices, "en-US", "male")).toBe(daniel);
    expect(resolveTourVoiceProfile(voices, "en-US", alex.voiceURI)).toBe(
      "male",
    );
    expect(getTourVoiceChoices([voice("Bubbles")], "en-US")).toEqual([
      { profile: "female", voice: undefined },
      { profile: "male", voice: undefined },
    ]);
    expect(selectTourVoice([samantha], "en-US", "male")).toBeUndefined();
    const france = voice("Thomas (Enhanced)", "fr-FR");
    const canada = voice("Thomas (Enhanced)", "fr-CA");
    expect(selectTourVoice([canada, france], "fr-FR")).toBe(france);
  });

  it("recognizes installed Mac voices in all seven languages without inventing missing genders", () => {
    // Names, locales, and IDs were read from NSSpeechSynthesizer on the
    // development Mac; Majed's display name differs from its underlying ID.
    const installed = [
      voice("Samantha", "en_US", {
        voiceURI: "com.apple.voice.compact.en-US.Samantha",
      }),
      voice("Daniel", "en_GB", {
        voiceURI: "com.apple.voice.compact.en-GB.Daniel",
      }),
      voice("Mónica", "es_ES", {
        voiceURI: "com.apple.voice.compact.es-ES.Monica",
      }),
      voice("Amélie", "fr_CA", {
        voiceURI: "com.apple.voice.compact.fr-CA.Amelie",
      }),
      voice("Thomas", "fr_FR", {
        voiceURI: "com.apple.voice.compact.fr-FR.Thomas",
      }),
      voice("Majed", "ar_001", {
        voiceURI: "com.apple.voice.compact.ar-001.Maged",
      }),
      voice("Tingting", "zh_CN", {
        voiceURI: "com.apple.voice.compact.zh-CN.Tingting",
      }),
      voice("Kyoko", "ja_JP", {
        voiceURI: "com.apple.voice.compact.ja-JP.Kyoko",
      }),
      voice("Luciana", "pt_BR", {
        voiceURI: "com.apple.voice.compact.pt-BR.Luciana",
      }),
    ];
    const expected: [TourLanguage, string | undefined, string | undefined][] = [
      ["en-US", "Samantha", "Daniel"],
      ["es-US", "Mónica", undefined],
      ["fr-FR", "Amélie", "Thomas"],
      ["ar", undefined, "Majed"],
      ["zh-CN", "Tingting", undefined],
      ["ja-JP", "Kyoko", undefined],
      ["pt-BR", "Luciana", undefined],
    ];
    for (const [language, female, male] of expected) {
      expect(
        getTourVoiceChoices(installed, language).map(
          ({ profile, voice: item }) => [profile, item?.name],
        ),
      ).toEqual([
        ["female", female],
        ["male", male],
      ]);
    }
    expect(resolveTourVoiceProfile(installed, "ar")).toBe("male");
  });

  it("uses known provider IDs when display names are localized", () => {
    const majed = voice("ماجِد", "ar-001", {
      voiceURI: "com.apple.voice.compact.ar-001.Maged",
    });
    const kyoko = voice("京子", "ja-JP", {
      voiceURI: "com.apple.voice.compact.ja-JP.Kyoko",
    });
    const tingting = voice("婷婷", "zh-CN", {
      voiceURI: "com.apple.voice.compact.zh-CN.Tingting",
    });
    expect(selectTourVoice([majed, kyoko, tingting], "ar", "male")).toBe(majed);
    expect(selectTourVoice([majed, kyoko, tingting], "ja-JP", "female")).toBe(
      kyoko,
    );
    expect(selectTourVoice([majed, kyoko, tingting], "zh-CN", "female")).toBe(
      tingting,
    );
    expect(selectTourVoice([majed], "ar", "female")).toBeUndefined();
    expect(
      getTourVoiceChoices(
        [voice("Samantha", "en-US", { voiceURI: "novelty.Whisper" })],
        "en-US",
      ).every(({ voice: item }) => !item),
    ).toBe(true);
  });

  it("plays Arabic with the installed Arabic voice when female is only a preference", async () => {
    const fixture = speechFixture();
    fixture.setVoices([voice("Samantha"), voice("Majed", "ar-001")]);
    const narrator = createSpeechTourNarrator(
      fixture.synthesis,
      Utterance as unknown as typeof SpeechSynthesisUtterance,
      () => "female",
    );
    await narrator.prepare({ ...track, narration: "مرحبًا." }, "ar", {
      isCurrent: () => true,
      onCaption: vi.fn(),
      onProgress: vi.fn(),
      onCue: async () => true,
    });
    const playing = narrator.play();
    expect(fixture.spoken).toHaveLength(1);
    expect(fixture.spoken[0].voice?.name).toBe("Majed");
    expect(fixture.spoken[0].lang).toBe("ar-SA");
    fixture.spoken[0].onend?.call(
      fixture.spoken[0],
      {} as SpeechSynthesisEvent,
    );
    await playing;
    narrator.dispose();
  });

  it("applies voice changes at the next sentence while waiting for camera completion", async () => {
    const fixture = speechFixture();
    fixture.setVoices([voice("Samantha"), voice("Alex")]);
    let preferred = "Samantha";
    let finishCue = (_result: boolean) => {};
    const callbacks: NarrationCallbacks = {
      isCurrent: () => true,
      onCaption: vi.fn(),
      onProgress: vi.fn(),
      onCue: vi.fn(
        () =>
          new Promise<boolean>((resolve) => {
            finishCue = resolve;
          }),
      ),
    };
    const narrator = createSpeechTourNarrator(
      fixture.synthesis,
      Utterance as unknown as typeof SpeechSynthesisUtterance,
      () => preferred,
    );
    await narrator.prepare(track, "en-US", callbacks);
    const playing = narrator.play();
    const first = fixture.spoken[0];
    expect(first.voice?.name).toBe("Samantha");
    first.onstart?.call(first, {} as SpeechSynthesisEvent);
    expect(callbacks.onCaption).toHaveBeenCalledWith("Welcome.");
    first.onend?.call(first, {} as SpeechSynthesisEvent);
    await settle();
    expect(fixture.spoken).toHaveLength(1);
    preferred = "Alex";
    finishCue(true);
    await settle();
    const second = fixture.spoken[1];
    expect(second.voice?.name).toBe("Alex");
    second.onend?.call(second, {} as SpeechSynthesisEvent);
    await playing;
    expect(callbacks.onCaption).toHaveBeenLastCalledWith("");
    narrator.dispose();
  });

  it("waits for the device voice list instead of speaking a random default", async () => {
    const fixture = speechFixture();
    const narrator = createSpeechTourNarrator(
      fixture.synthesis,
      Utterance as unknown as typeof SpeechSynthesisUtterance,
      () => "Samantha",
    );
    const preparing = narrator.prepare({ ...track, cues: [] }, "en-US", {
      isCurrent: () => true,
      onCaption: vi.fn(),
      onProgress: vi.fn(),
      onCue: async () => true,
    });
    expect(fixture.spoken).toHaveLength(0);
    fixture.setVoices([voice("Samantha")]);
    await preparing;
    const playing = narrator.play();
    expect(fixture.spoken[0].voice?.name).toBe("Samantha");
    fixture.spoken[0].onend?.call(
      fixture.spoken[0],
      {} as SpeechSynthesisEvent,
    );
    await settle();
    expect(fixture.spoken[1].voice?.name).toBe("Samantha");
    fixture.spoken[1].onend?.call(
      fixture.spoken[1],
      {} as SpeechSynthesisEvent,
    );
    await playing;
    narrator.dispose();
  });

  it("rejects missing or novelty-only voices without speaking", async () => {
    const fixture = speechFixture();
    fixture.setVoices([voice("Bubbles"), voice("Zarvox")]);
    const narrator = createSpeechTourNarrator(
      fixture.synthesis,
      Utterance as unknown as typeof SpeechSynthesisUtterance,
      () => "female",
    );
    await expect(
      narrator.prepare(track, "en-US", {
        isCurrent: () => true,
        onCaption: vi.fn(),
        onProgress: vi.fn(),
        onCue: async () => true,
      }),
    ).rejects.toThrow("unavailable");
    expect(fixture.spoken).toHaveLength(0);
    narrator.dispose();
  });

  it("cancels a pending voice-list wait when stopped", async () => {
    const fixture = speechFixture();
    const remove = vi.spyOn(fixture.synthesis, "removeEventListener");
    const narrator = createSpeechTourNarrator(
      fixture.synthesis,
      Utterance as unknown as typeof SpeechSynthesisUtterance,
      () => "female",
    );
    const preparing = narrator.prepare(track, "en-US", {
      isCurrent: () => true,
      onCaption: vi.fn(),
      onProgress: vi.fn(),
      onCue: async () => true,
    });
    narrator.stop();
    await preparing;
    expect(remove).toHaveBeenCalledWith("voiceschanged", expect.any(Function));
    expect(fixture.spoken).toHaveLength(0);
  });

  it("does not fall back to a novelty voice if the selected voice disappears before play", async () => {
    const fixture = speechFixture();
    fixture.setVoices([voice("Samantha")]);
    const narrator = createSpeechTourNarrator(
      fixture.synthesis,
      Utterance as unknown as typeof SpeechSynthesisUtterance,
      () => "female",
    );
    await narrator.prepare(track, "en-US", {
      isCurrent: () => true,
      onCaption: vi.fn(),
      onProgress: vi.fn(),
      onCue: async () => true,
    });
    fixture.setVoices([voice("Whisper")]);
    await expect(narrator.play()).rejects.toThrow("unavailable");
    expect(fixture.spoken).toHaveLength(0);
    narrator.dispose();
  });
});

describe("device speech playback progress", () => {
  afterEach(() => vi.useRealTimers());

  function setup() {
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "performance",
      ],
    });
    const fixture = speechFixture();
    fixture.setVoices([voice("Samantha")]);
    const callbacks: NarrationCallbacks = {
      isCurrent: vi.fn(() => true),
      onCaption: vi.fn(),
      onProgress: vi.fn(),
      onCue: vi.fn(async () => true),
    };
    const narrator = createSpeechTourNarrator(
      fixture.synthesis,
      Utterance as unknown as typeof SpeechSynthesisUtterance,
      () => "Samantha",
    );
    const event = (
      utterance: SpeechSynthesisUtterance,
      type: "start" | "end" | "pause" | "resume",
    ) => utterance[`on${type}`]?.call(utterance, {} as SpeechSynthesisEvent);
    return { ...fixture, narrator, callbacks, event };
  }

  it("counts actual speaking across sentences, excluding voice queue and camera waits, while preserving captions and cues", async () => {
    const { narrator, spoken, callbacks, event } = setup();
    let finishCue = (_success: boolean) => {};
    vi.mocked(callbacks.onCue).mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          finishCue = resolve;
        }),
    );
    await narrator.prepare(track, "en-US", callbacks);
    const playing = narrator.play();
    await vi.advanceTimersByTimeAsync(2000);
    expect(callbacks.onProgress).not.toHaveBeenCalled();
    event(spoken[0], "start");
    expect(callbacks.onCaption).toHaveBeenLastCalledWith("Welcome.");
    expect(callbacks.onCue).toHaveBeenCalledExactlyOnceWith(track.cues[0]);
    await vi.advanceTimersByTimeAsync(1234);
    event(spoken[0], "end");
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(1234);
    const updates = vi.mocked(callbacks.onProgress).mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(callbacks.onProgress).toHaveBeenCalledTimes(updates);
    finishCue(true);
    await settle();
    expect(spoken).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(callbacks.onProgress).toHaveBeenCalledTimes(updates);
    event(spoken[1], "start");
    expect(callbacks.onCaption).toHaveBeenLastCalledWith("Look around.");
    await vi.advanceTimersByTimeAsync(321);
    event(spoken[1], "end");
    await playing;
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(1555);
    expect(callbacks.onCaption).toHaveBeenLastCalledWith("");
    expect(callbacks.onCue).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    narrator.dispose();
  });

  it("excludes pauses and waits for the actual resume event before advancing the speech clock", async () => {
    const { narrator, spoken, synthesis, callbacks, event } = setup();
    await narrator.prepare(
      { ...track, narration: "One sentence.", cues: [] },
      "en-US",
      callbacks,
    );
    const playing = narrator.play();
    event(spoken[0], "start");
    await vi.advanceTimersByTimeAsync(350);
    narrator.pause();
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(350);
    const updates = vi.mocked(callbacks.onProgress).mock.calls.length;
    event(spoken[0], "pause");
    await vi.advanceTimersByTimeAsync(5000);
    expect(callbacks.onProgress).toHaveBeenCalledTimes(updates);
    const resumed = narrator.resume();
    expect(synthesis.resume).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1000);
    expect(callbacks.onProgress).toHaveBeenCalledTimes(updates);
    event(spoken[0], "resume");
    await vi.advanceTimersByTimeAsync(250);
    event(spoken[0], "end");
    await Promise.all([playing, resumed]);
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(600);
    expect(vi.getTimerCount()).toBe(0);
    narrator.dispose();
  });

  it("does not replay a finished sentence when resumed during its camera cue", async () => {
    const { narrator, spoken, callbacks, event } = setup();
    let finishCue = (_success: boolean) => {};
    vi.mocked(callbacks.onCue).mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          finishCue = resolve;
        }),
    );
    await narrator.prepare(track, "en-US", callbacks);
    const playing = narrator.play();
    event(spoken[0], "start");
    await vi.advanceTimersByTimeAsync(500);
    event(spoken[0], "end");
    narrator.pause();
    void narrator.resume();
    await vi.advanceTimersByTimeAsync(2000);
    expect(spoken).toHaveLength(1);
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(500);
    finishCue(true);
    await settle();
    expect(spoken).toHaveLength(2);
    event(spoken[1], "start");
    await vi.advanceTimersByTimeAsync(250);
    event(spoken[1], "end");
    await playing;
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(750);
    narrator.dispose();
  });

  it.each(["stop", "dispose"] as const)(
    "clears timers and rejects stale utterance events after %s and replay",
    async (method) => {
      const { narrator, spoken, callbacks, event } = setup();
      await narrator.prepare({ ...track, cues: [] }, "en-US", callbacks);
      const oldPlaying = narrator.play();
      const oldUtterance = spoken[0];
      event(oldUtterance, "start");
      await vi.advanceTimersByTimeAsync(500);
      narrator[method]();
      await oldPlaying;
      vi.mocked(callbacks.onProgress).mockClear();
      vi.mocked(callbacks.onCaption).mockClear();
      await vi.advanceTimersByTimeAsync(2000);
      event(oldUtterance, "start");
      event(oldUtterance, "resume");
      event(oldUtterance, "end");
      expect(callbacks.onProgress).not.toHaveBeenCalled();
      expect(callbacks.onCaption).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
      await narrator.prepare(
        { ...track, narration: "Fresh start.", cues: [] },
        "en-US",
        callbacks,
      );
      const replaying = narrator.play();
      event(spoken[1], "start");
      expect(callbacks.onProgress).toHaveBeenLastCalledWith(0);
      await vi.advanceTimersByTimeAsync(300);
      event(oldUtterance, "end");
      event(spoken[1], "end");
      await replaying;
      expect(callbacks.onProgress).toHaveBeenLastCalledWith(300);
      narrator.dispose();
    },
  );

  it("stops publishing progress when its controller session is no longer current", async () => {
    const { narrator, spoken, callbacks, event } = setup();
    await narrator.prepare({ ...track, cues: [] }, "en-US", callbacks);
    const playing = narrator.play();
    event(spoken[0], "start");
    await vi.advanceTimersByTimeAsync(100);
    vi.mocked(callbacks.isCurrent).mockReturnValue(false);
    const updates = vi.mocked(callbacks.onProgress).mock.calls.length;
    await vi.advanceTimersByTimeAsync(1000);
    event(spoken[0], "end");
    expect(callbacks.onProgress).toHaveBeenCalledTimes(updates);
    expect(vi.getTimerCount()).toBe(0);
    narrator.dispose();
    await playing;
  });

  it("restarts completed playback at the first sentence with a fresh clock", async () => {
    const { narrator, spoken, callbacks, event } = setup();
    await narrator.prepare(
      { ...track, narration: "Replay this sentence.", cues: [] },
      "en-US",
      callbacks,
    );
    const firstPlay = narrator.play();
    event(spoken[0], "start");
    await vi.advanceTimersByTimeAsync(500);
    event(spoken[0], "end");
    await firstPlay;
    const secondPlay = narrator.play();
    expect(spoken).toHaveLength(2);
    expect(spoken[1].text).toBe("Replay this sentence.");
    event(spoken[1], "start");
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(0);
    event(spoken[0], "resume");
    await vi.advanceTimersByTimeAsync(250);
    event(spoken[1], "end");
    await secondPlay;
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(250);
    expect(vi.getTimerCount()).toBe(0);
    narrator.dispose();
  });

  it("clears the speech clock when voice playback fails", async () => {
    const { narrator, spoken, callbacks, event } = setup();
    await narrator.prepare(track, "en-US", callbacks);
    const playing = narrator.play();
    const rejection = expect(playing).rejects.toThrow(
      "Browser voice playback failed",
    );
    event(spoken[0], "start");
    await vi.advanceTimersByTimeAsync(250);
    spoken[0].onerror?.call(spoken[0], {
      error: "synthesis-failed",
    } as SpeechSynthesisErrorEvent);
    await rejection;
    expect(callbacks.onProgress).toHaveBeenLastCalledWith(250);
    const updates = vi.mocked(callbacks.onProgress).mock.calls.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(callbacks.onProgress).toHaveBeenCalledTimes(updates);
    expect(vi.getTimerCount()).toBe(0);
    narrator.dispose();
  });

  it("releases a positive camera timestamp during device speech and preserves its clock across a pause", async () => {
    const { narrator, spoken, callbacks, event } = setup();
    let currentMs = 0;
    let complete = false;
    vi.mocked(callbacks.onProgress).mockImplementation((value) => {
      currentMs = value;
    });
    await narrator.prepare(
      { ...track, narration: "One continuous sentence.", cues: [] },
      "en-US",
      callbacks,
    );
    const playing = narrator.play().then(() => {
      complete = true;
    });
    const progress = createCameraSequenceProgress();
    const sequence = runCameraSequence(
      {
        movementType: "custom",
        points: [],
        actions: [{ id: "cue", type: "wait-cue", atMs: 1000 }],
      },
      progress,
      {
        isCurrent: () => true,
        navigate: async () => true,
        rotate: async () => true,
        orient: async () => true,
        frame: async () => true,
        getNarrationMs: () => currentMs,
        isNarrationComplete: () => complete,
      },
    );
    event(spoken[0], "start");
    await vi.advanceTimersByTimeAsync(500);
    narrator.pause();
    await vi.advanceTimersByTimeAsync(5000);
    expect(progress.complete).toBe(false);
    expect(currentMs).toBe(500);
    void narrator.resume();
    event(spoken[0], "resume");
    await vi.advanceTimersByTimeAsync(550);
    await expect(sequence).resolves.toBe("complete");
    expect(currentMs).toBe(1000);
    expect(complete).toBe(false);
    event(spoken[0], "end");
    await playing;
    narrator.dispose();
  });
});
