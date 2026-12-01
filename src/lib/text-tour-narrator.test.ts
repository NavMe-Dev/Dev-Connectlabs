import { afterEach, describe, expect, it, vi } from "vitest";
import { createTextTourNarrator } from "./text-tour-narrator";
import type { TourTrack } from "./narrated-tour";

afterEach(() => vi.useRealTimers());

describe("text-only tour playback", () => {
  it("waits for the configured presentation duration and pauses cleanly", async () => {
    vi.useFakeTimers();
    const narrator = createTextTourNarrator();
    const track = {
      durationMs: 8000,
      title: "Reception",
      description: "Welcome to the building.",
      narration: "",
      storagePath: "",
      audioDescription: "",
      captions: [],
      cues: [],
    } satisfies TourTrack;
    await narrator.prepare(track, "en-US", {
      isCurrent: () => true,
      onCaption: () => undefined,
      onProgress: () => undefined,
      onCue: async () => true,
    });
    const first = narrator.play();
    await vi.advanceTimersByTimeAsync(3000);
    narrator.pause();
    await first;
    const resumed = narrator.resume();
    await vi.advanceTimersByTimeAsync(4999);
    let done = false;
    void resumed.then(() => { done = true; });
    await Promise.resolve();
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await resumed;
    expect(done).toBe(true);
    narrator.dispose();
  });
});
