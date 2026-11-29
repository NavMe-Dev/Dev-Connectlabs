import { describe, expect, it, vi } from "vitest";
import { createRecordedTourNarrator } from "./recorded-tour-narrator";
import type { NarrationCallbacks } from "./guided-tour-controller";
import type { TourTrack } from "./narrated-tour";

function fixture() {
  const audio = new EventTarget() as HTMLAudioElement;
  Object.assign(audio, {
    preload: "",
    src: "",
    currentTime: 0,
    pause: vi.fn(),
    play: vi.fn(async () => {}),
    load: vi.fn(),
    removeAttribute: vi.fn(() => {
      audio.src = "";
    }),
  });
  const resolve = vi.fn(async (path: string) => `https://audio.test/${path}`);
  const narrator = createRecordedTourNarrator(resolve, audio);
  const callbacks: NarrationCallbacks = {
    isCurrent: () => true,
    onCaption: vi.fn(),
    onProgress: vi.fn(),
    onCue: vi.fn(async () => true),
  };
  return { audio, narrator, resolve, callbacks };
}
const track = (path: string, text = path): TourTrack => ({
  storagePath: path,
  durationMs: 1000,
  title: text,
  description: "",
  narration: text,
  audioDescription: "",
  captions: [{ startMs: 0, endMs: 1000, text }],
  cues: [],
});

describe("recorded visitor narration", () => {
  it("allocates no browser audio resource for a render that never starts playback", () => {
    const constructor = vi.fn();
    vi.stubGlobal("Audio", constructor);
    try {
      const narrator = createRecordedTourNarrator(async (path) => path);
      narrator.stop();
      narrator.dispose();
      expect(constructor).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("resolves only the requested recording and reuses one audio element across language switches", async () => {
    const { narrator, audio, resolve, callbacks } = fixture();
    expect(resolve).not.toHaveBeenCalled();
    await narrator.prepare(track("english-female.mp3"), "en-US", callbacks);
    const english = narrator.play();
    await narrator.prepare(track("arabic-male.mp3", "مرحبا"), "ar", callbacks);
    await english;
    const arabic = narrator.play();
    audio.currentTime = 0.25;
    audio.dispatchEvent(new Event("timeupdate"));
    expect(callbacks.onCaption).toHaveBeenLastCalledWith("مرحبا");
    expect(audio.src).toBe("https://audio.test/arabic-male.mp3");
    expect(resolve.mock.calls.map(([path]) => path)).toEqual([
      "english-female.mp3",
      "arabic-male.mp3",
    ]);
    audio.dispatchEvent(new Event("ended"));
    await arabic;
    narrator.dispose();
  });

  it("does not replace a newly selected recording when an older URL lookup finishes late", async () => {
    const { narrator, audio, resolve, callbacks } = fixture();
    let finish!: (url: string) => void;
    resolve.mockImplementationOnce(
      () =>
        new Promise((done) => {
          finish = done;
        }),
    );
    const old = narrator.prepare(track("english.mp3"), "en-US", callbacks);
    await narrator.prepare(track("japanese.mp3"), "ja-JP", callbacks);
    finish("https://audio.test/english.mp3");
    await old;
    expect(audio.src).toBe("https://audio.test/japanese.mp3");
    narrator.dispose();
  });

  it("does not settle the new voice when the old browser play request rejects late", async () => {
    const { narrator, audio, callbacks } = fixture();
    let rejectOld!: (reason: Error) => void;
    vi.mocked(audio.play).mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectOld = reject;
        }),
    );
    await narrator.prepare(track("female.mp3"), "en-US", callbacks);
    const old = narrator.play().catch((error) => error);
    await narrator.prepare(track("male.mp3"), "en-US", callbacks);
    let finished = false;
    const current = narrator.play().then(() => {
      finished = true;
    });
    rejectOld(new Error("Previous play interrupted"));
    await old;
    await Promise.resolve();
    expect(finished).toBe(false);
    audio.dispatchEvent(new Event("ended"));
    await current;
    narrator.dispose();
  });

  it("fails unavailable recordings without attempting device speech or another language", async () => {
    const { narrator, audio, resolve, callbacks } = fixture();
    await expect(
      narrator.prepare(track(""), "fr-FR", callbacks),
    ).rejects.toThrow("No approved audio");
    expect(resolve).not.toHaveBeenCalled();
    await narrator.prepare(track("french.mp3"), "fr-FR", callbacks);
    const completion = narrator.play();
    audio.dispatchEvent(new Event("error"));
    await expect(completion).rejects.toThrow("could not be loaded");
    expect(resolve).toHaveBeenCalledTimes(1);
    narrator.dispose();
  });
});
