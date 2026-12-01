import { afterEach, describe, expect, it, vi } from "vitest";
import { createTextTourNarrator } from "./text-tour-narrator";
import type { TourTrack } from "./narrated-tour";
import { createGuidedTourController } from "./guided-tour-controller";

afterEach(() => vi.useRealTimers());

describe("text-only tour playback", () => {
  it("presents a description-only stop after confirmed arrival", async () => {
    vi.useFakeTimers();
    const tour = {
      id: "tour",
      versionId: "draft",
      mode: "quick" as const,
      scanId: "scan",
      modelId: "model",
      stops: [
        {
          id: "stop",
          sequence: 1,
          buildingId: "building",
          scanId: "scan",
          floorId: "floor",
          modelId: "model",
          sweepId: "verified-sweep",
          rotationX: 0,
          rotationY: 0,
          tracks: {
            "en-US": {
              title: "Reception",
              description: "Welcome to ConnectLabs.",
              narration: "",
              storagePath: "",
              durationMs: 4000,
              audioDescription: "",
              captions: [],
              cues: [],
            },
          },
        },
      ],
    };
    const controller = createGuidedTourController({
      tour,
      language: "en-US",
      narrator: createTextTourNarrator(),
      navigate: async () => true,
      cameraCue: async () => true,
    });
    void controller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(controller.getSnapshot().phase).toBe("narrating");
    await vi.advanceTimersByTimeAsync(4000);
    expect(controller.getSnapshot().phase).toBe("completed");
    controller.dispose();
  });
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
    void resumed.then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await resumed;
    expect(done).toBe(true);
    narrator.dispose();
  });
});
