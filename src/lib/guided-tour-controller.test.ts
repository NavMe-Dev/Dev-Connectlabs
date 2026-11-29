import { describe, expect, it, vi } from "vitest";
import {
  createGuidedTourController,
  type CameraSequencePlayback,
  type NarrationCallbacks,
  type NarrationDriver,
} from "./guided-tour-controller";
import {
  knownTourDuration,
  tourLocale,
  type NarratedTour,
  type NarratedTourStop,
  type TourTrack,
} from "./narrated-tour";
import { speechSegments } from "./speech-tour-narrator";

const track = (title: string): TourTrack => ({
  storagePath: "",
  durationMs: 0,
  title,
  description: title,
  narration: `${title}. Welcome.`,
  audioDescription: "",
  captions: [],
  cues: [],
});
const tour: NarratedTour = {
  id: "draft-tour",
  versionId: "draft",
  mode: "quick",
  modelId: "msie3zFeryv",
  scanId: "scan-1",
  stops: ["Café", "Laboratory"].map((title, index) => ({
    id: `stop-${index + 1}`,
    sequence: index + 1,
    buildingId: "building-1",
    scanId: "scan-1",
    floorId: "floor-1",
    modelId: "msie3zFeryv",
    sweepId: `verified-sweep-${index + 1}`,
    rotationX: 0,
    rotationY: 0,
    tracks: { "en-US": track(title), "es-US": track(`${title} ES`) },
  })),
};

function narrator() {
  let finish = () => {};
  let callbacks: NarrationCallbacks | null = null;
  let completion: Promise<void> | null = null;
  const stop = vi.fn(() => {
    finish();
    completion = null;
  });
  const driver: NarrationDriver = {
    prepare: vi.fn(async (_track, _language, next) => {
      callbacks = next;
    }),
    play: vi.fn(() => {
      completion = new Promise<void>((resolve) => {
        finish = resolve;
      });
      return completion;
    }),
    pause: vi.fn(),
    resume: vi.fn(() => completion || Promise.resolve()),
    stop,
    setMuted: vi.fn(),
    setVolume: vi.fn(),
    dispose: vi.fn(),
  };
  return { driver, end: () => finish(), callbacks: () => callbacks };
}

async function settle() {
  for (let index = 0; index < 8; index++) await Promise.resolve();
}

describe("narrated guided tour controller", () => {
  it("waits for the single camera pass after the voice ends before moving to the next stop", async () => {
    const voice = narrator();
    voice.driver.getDurationMs = () => 24_000;
    let finishOrbit = (_complete: boolean) => {};
    const cameraOrbit = vi.fn(
      (
        _stop: NarratedTourStop,
        _duration: number,
        _getProgress: () => number,
        onProgress: (degrees: number) => void,
      ) =>
        new Promise<boolean>((resolve) => {
          finishOrbit = (complete) => {
            if (complete) onProgress(300);
            resolve(complete);
          };
        }),
    );
    const navigate = vi.fn(async () => true);
    const controller = createGuidedTourController({
      tour,
      language: "en-US",
      narrator: voice.driver,
      navigate,
      cameraCue: async () => true,
      cameraOrbit,
    });
    const running = controller.start();
    await settle();
    expect(cameraOrbit).toHaveBeenCalledWith(
      tour.stops[0],
      24_000,
      expect.any(Function),
      expect.any(Function),
      expect.any(Function),
      undefined,
      expect.any(Function),
    );
    voice.end();
    await settle();
    expect(navigate).toHaveBeenCalledTimes(1);
    finishOrbit(true);
    await settle();
    expect(navigate).toHaveBeenCalledTimes(2);
    controller.exit();
    await running;
  });
  it("waits for confirmed Matterport arrival and narration completion before advancing", async () => {
    const voice = narrator();
    let arrive = (_value: boolean) => {};
    const navigate = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          arrive = resolve;
        }),
    );
    const controller = createGuidedTourController({
      tour,
      language: "en-US",
      narrator: voice.driver,
      navigate,
      cameraCue: async () => true,
    });
    const first = controller.start();
    expect(controller.getSnapshot().phase).toBe("navigating");
    expect(voice.driver.play).not.toHaveBeenCalled();
    arrive(true);
    await settle();
    expect(controller.getSnapshot().phase).toBe("narrating");
    expect(navigate).toHaveBeenCalledTimes(1);
    voice.end();
    await settle();
    expect(navigate).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot().phase).toBe("navigating");
    arrive(true);
    await settle();
    voice.end();
    await first;
    expect(controller.getSnapshot().phase).toBe("completed");
    controller.dispose();
  });

  it("does not advance after an interrupted navigation or paused narration", async () => {
    const voice = narrator();
    const arrivals: Array<(value: boolean) => void> = [];
    const navigate = vi.fn(
      () => new Promise<boolean>((resolve) => arrivals.push(resolve)),
    );
    const controller = createGuidedTourController({
      tour,
      language: "en-US",
      narrator: voice.driver,
      navigate,
      cameraCue: async () => true,
    });
    void controller.start();
    controller.pause();
    arrivals[0](true);
    await settle();
    expect(voice.driver.play).not.toHaveBeenCalled();
    void controller.resume();
    arrivals[1](true);
    await settle();
    expect(controller.getSnapshot().phase).toBe("narrating");
    controller.pause();
    expect(controller.getSnapshot().phase).toBe("paused");
    voice.end();
    await settle();
    expect(navigate).toHaveBeenCalledTimes(2);
    controller.dispose();
  });

  it("switches language at the current stop without starting a second navigation", async () => {
    const voice = narrator();
    const navigate = vi.fn(async () => true);
    const controller = createGuidedTourController({
      tour,
      language: "en-US",
      narrator: voice.driver,
      navigate,
      cameraCue: async () => true,
    });
    void controller.start();
    await settle();
    void controller.changeLanguage("es-US");
    await settle();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().language).toBe("es-US");
    expect(voice.driver.stop).toHaveBeenCalled();
    expect(voice.driver.prepare).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "Café ES" }),
      "es-US",
      expect.any(Object),
    );
    controller.dispose();
  });

  it("uses the new language after an in-flight arrival without moving the camera twice", async () => {
    const voice = narrator();
    let arrive = (_value: boolean) => {};
    const navigate = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          arrive = resolve;
        }),
    );
    const controller = createGuidedTourController({
      tour,
      language: "en-US",
      narrator: voice.driver,
      navigate,
      cameraCue: async () => true,
    });
    void controller.start();
    await controller.changeLanguage("es-US");
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toMatchObject({
      phase: "navigating",
      language: "es-US",
    });
    arrive(true);
    await settle();
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(voice.driver.prepare).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Café ES" }),
      "es-US",
      expect.any(Object),
    );
    controller.dispose();
  });

  it("keeps a paused arrival paused while the language changes", async () => {
    const voice = narrator();
    const navigate = vi.fn(() => new Promise<boolean>(() => {}));
    const controller = createGuidedTourController({
      tour,
      language: "en-US",
      narrator: voice.driver,
      navigate,
      cameraCue: async () => true,
    });
    void controller.start();
    controller.pause();
    await controller.changeLanguage("es-US");
    expect(controller.getSnapshot()).toMatchObject({
      phase: "paused",
      language: "es-US",
    });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(voice.driver.play).not.toHaveBeenCalled();
    controller.dispose();
  });

  it("keeps completed camera turns through pause and same-stop language changes", async () => {
    const voice = narrator();
    const runs: Array<{ start: number; progress: (degrees: number) => void }> =
      [];
    const controller = createGuidedTourController({
      tour,
      language: "en-US",
      narrator: voice.driver,
      navigate: async () => true,
      cameraCue: async () => true,
      cameraOrbit: async (_stop, _duration, getProgress, onProgress) => {
        runs.push({ start: getProgress(), progress: onProgress });
        return true;
      },
    });
    void controller.start();
    await settle();
    runs[0].progress(54);
    controller.pause();
    runs[0].progress(60);
    void controller.resume();
    await settle();
    expect(runs[1].start).toBe(60);
    void controller.changeLanguage("es-US");
    // A provider command from the old voice can finish while the new voice loads.
    runs[1].progress(66);
    await settle();
    expect(runs[2].start).toBe(66);
    runs[2].progress(300);
    void controller.changeLanguage("en-US");
    await settle();
    expect(runs[3].start).toBe(300);
    void controller.next();
    runs[3].progress(300);
    await settle();
    expect(runs[4].start).toBe(0);
    controller.dispose();
  });

  it("leaves duration unknown for device voices and maps the existing locale codes", () => {
    expect(knownTourDuration(tour, "en-US")).toBeNull();
    expect(tourLocale("es")).toBe("es-US");
    expect(tourLocale("zh-CN")).toBe("zh-CN");
    expect(speechSegments("Welcome. Look around! Thank you.")).toEqual([
      "Welcome.",
      "Look around!",
      "Thank you.",
    ]);
  });

  it("retains all sixteen positions and pauses at unverified locations without navigating or skipping them", async () => {
    const voice = narrator();
    const navigate = vi.fn(async (_stop: NarratedTourStop) => true);
    const stops = Array.from({ length: 16 }, (_, index) => ({
      ...tour.stops[index % 2],
      id: `sequence-${index + 1}`,
      sequence: index + 1,
      sweepId: index === 1 ? "" : `verified-${index + 1}`,
      locationStatus:
        index === 1 ? ("pending" as const) : ("verified" as const),
    }));
    const controller = createGuidedTourController({
      tour: { ...tour, mode: "complete", stops },
      language: "en-US",
      narrator: voice.driver,
      navigate,
      cameraCue: async () => true,
    });
    void controller.start();
    await settle();
    voice.end();
    await settle();
    expect(controller.getSnapshot()).toMatchObject({
      index: 1,
      phase: "pending-location",
      caption: "",
    });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(voice.driver.prepare).toHaveBeenCalledTimes(1);
    await controller.changeLanguage("es-US");
    expect(controller.getSnapshot()).toMatchObject({
      index: 1,
      phase: "pending-location",
      language: "es-US",
    });
    expect(navigate).toHaveBeenCalledTimes(1);
    void controller.next();
    await settle();
    expect(controller.getSnapshot()).toMatchObject({
      index: 2,
      phase: "narrating",
    });
    expect(navigate.mock.calls[1][0].id).toBe("sequence-3");
    await controller.previous();
    expect(controller.getSnapshot()).toMatchObject({
      index: 1,
      phase: "pending-location",
    });
    expect(navigate).toHaveBeenCalledTimes(2);
    controller.dispose();
  });

  it("shows content pending for a missing translation while preserving the current stop and language", async () => {
    const voice = narrator();
    const navigate = vi.fn(async () => true);
    const controller = createGuidedTourController({
      tour,
      language: "en-US",
      narrator: voice.driver,
      navigate,
      cameraCue: async () => true,
    });
    void controller.start();
    await settle();
    await controller.changeLanguage("ar");
    expect(controller.getSnapshot()).toMatchObject({
      index: 0,
      phase: "content-pending",
      language: "ar",
      caption: "",
      error: null,
    });
    expect(voice.driver.prepare).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    void controller.changeLanguage("es-US");
    await settle();
    expect(controller.getSnapshot()).toMatchObject({
      index: 0,
      phase: "narrating",
      language: "es-US",
    });
    expect(navigate).toHaveBeenCalledTimes(1);
    controller.dispose();
  });

  it("never invokes navigation for an unverified first stop, including replay and language changes", async () => {
    const voice = narrator();
    const navigate = vi.fn(async () => true);
    const controller = createGuidedTourController({
      tour: {
        ...tour,
        stops: [{ ...tour.stops[0], locationStatus: "pending" }],
      },
      language: "en-US",
      narrator: voice.driver,
      navigate,
      cameraCue: async () => true,
    });
    await controller.start();
    await controller.replay();
    await controller.changeLanguage("es-US");
    controller.continueWithoutVoice();
    expect(controller.getSnapshot()).toMatchObject({
      index: 0,
      phase: "pending-location",
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(voice.driver.prepare).not.toHaveBeenCalled();
    controller.dispose();
  });
});

describe("advanced camera sequence coordination", () => {
  const advancedTour = (): NarratedTour => ({
    ...tour,
    stops: [
      {
        ...tour.stops[0],
        cameraSequence: {
          movementType: "custom",
          points: [],
          actions: [{ id: "hold", type: "hold", durationMs: 1000 }],
        },
      },
    ],
  });

  it("threads the prepared voice and active language into timed subjects without resetting camera progress", async () => {
    const voice = narrator();
    voice.driver.getVoiceProfile = () => "male";
    const configured = advancedTour();
    configured.stops[0].cameraSequence!.actions[0].cueTimings = {
      "en-US": { male: { atMs: 2000, reviewed: true } },
      "es-US": { male: { atMs: 3500, reviewed: true } },
    };
    const timelines: CameraSequencePlayback["narrationTimeline"][] = [];
    const progress: CameraSequencePlayback["progress"][] = [];
    const controller = createGuidedTourController({
      tour: configured,
      language: "en-US",
      narrator: voice.driver,
      navigate: async () => true,
      cameraCue: async () => true,
      cameraSequence: async (_stop, playback) => {
        timelines.push(playback.narrationTimeline);
        progress.push(playback.progress);
        return "complete";
      },
    });
    const running = controller.start();
    await settle();
    expect(voice.callbacks()?.lockVoiceProfile).toBe(true);
    const changed = controller.changeLanguage("es-US");
    await settle();
    expect(timelines).toEqual([
      { language: "en-US", profile: "male" },
      { language: "es-US", profile: "male" },
    ]);
    expect(progress[0]).toBe(progress[1]);
    controller.exit();
    await Promise.all([running, changed]);
  });

  it("attributes a manual skip to the source stop and does not count replay or completed navigation as skips", async () => {
    const voice = narrator();
    const events: [string, string | undefined][] = [];
    const controller = createGuidedTourController({
      tour,
      language: "en-US",
      narrator: voice.driver,
      navigate: async () => true,
      cameraCue: async () => true,
      onEvent: (event, stop) => events.push([event, stop?.id]),
    });
    const running = controller.start();
    await settle();
    const replayed = controller.replay();
    await settle();
    expect(
      events.filter(([event]) => event === "guided_tour_stop_skipped"),
    ).toEqual([]);
    const next = controller.next();
    await settle();
    expect(
      events.filter(([event]) => event === "guided_tour_stop_skipped"),
    ).toEqual([["guided_tour_stop_skipped", "stop-1"]]);
    voice.end();
    await settle();
    expect(controller.getSnapshot().phase).toBe("completed");
    const previous = controller.previous();
    await settle();
    expect(
      events.filter(([event]) => event === "guided_tour_stop_skipped"),
    ).toHaveLength(1);
    controller.exit();
    await Promise.all([running, replayed, next, previous]);
  });

  it("keeps one narration while multiple camera actions complete and waits for both", async () => {
    const voice = narrator();
    let finishCamera = () => {};
    const cameraSequence = vi.fn(
      async (_stop: NarratedTourStop, playback: CameraSequencePlayback) => {
        playback.progress.actionIndex = 2;
        await new Promise<void>((resolve) => {
          finishCamera = resolve;
        });
        return "complete" as const;
      },
    );
    const controller = createGuidedTourController({
      tour: advancedTour(),
      language: "en-US",
      narrator: voice.driver,
      navigate: async () => true,
      cameraCue: async () => true,
      cameraSequence,
    });
    const running = controller.start();
    await settle();
    expect(voice.driver.play).toHaveBeenCalledTimes(1);
    finishCamera();
    await settle();
    expect(controller.getSnapshot().phase).toBe("narrating");
    voice.end();
    await running;
    expect(controller.getSnapshot().phase).toBe("completed");
    expect(voice.driver.prepare).toHaveBeenCalledTimes(1);
  });

  it("retains the exact sequence state across pause and language changes", async () => {
    const voice = narrator();
    const states: unknown[] = [];
    const cameraSequence = vi.fn(
      async (_stop: NarratedTourStop, playback: CameraSequencePlayback) => {
        states.push(playback.progress);
        playback.progress.actionIndex = 3;
        playback.progress.rotationDegrees = 72;
        return "complete" as const;
      },
    );
    const controller = createGuidedTourController({
      tour: advancedTour(),
      language: "en-US",
      narrator: voice.driver,
      navigate: async () => true,
      cameraCue: async () => true,
      cameraSequence,
    });
    const running = controller.start();
    await settle();
    controller.pause();
    const resumed = controller.resume();
    await settle();
    const changed = controller.changeLanguage("es-US");
    await settle();
    expect(states).toHaveLength(3);
    expect(states[0]).toBe(states[1]);
    expect(states[1]).toBe(states[2]);
    expect(states[2]).toMatchObject({ actionIndex: 3, rotationDegrees: 72 });
    controller.exit();
    await Promise.all([running, resumed, changed]);
  });

  it("reports a failed action immediately and retries from retained progress", async () => {
    const voice = narrator();
    const cameraSequence = vi.fn(
      async (_stop: NarratedTourStop, playback: CameraSequencePlayback) => {
        if (playback.progress.actionIndex === 0) {
          playback.progress.error = "Point 2 unavailable";
          return "error" as const;
        }
        return "complete" as const;
      },
    );
    const controller = createGuidedTourController({
      tour: advancedTour(),
      language: "en-US",
      narrator: voice.driver,
      navigate: async () => true,
      cameraCue: async () => true,
      cameraSequence,
    });
    await controller.start();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "error",
      error: "Point 2 unavailable",
    });
    expect(voice.driver.pause).toHaveBeenCalled();
    const skipping = controller.skipAction();
    await settle();
    voice.end();
    await skipping;
    expect(controller.getSnapshot().phase).toBe("completed");
    expect(voice.driver.play).toHaveBeenCalledTimes(1);
    expect(voice.driver.resume).toHaveBeenCalledTimes(1);
  });

  it("keeps a silent sequence paused while the visitor changes language", async () => {
    const voice = narrator();
    const cameraSequence = vi.fn(
      async () =>
        new Promise<"complete">((resolve) => {
          void resolve;
        }),
    );
    const controller = createGuidedTourController({
      tour: advancedTour(),
      language: "en-US",
      narrator: voice.driver,
      navigate: async () => true,
      cameraCue: async () => true,
      cameraSequence,
    });
    const running = controller.startWithoutVoice();
    await settle();
    controller.pause();
    await controller.changeLanguage("es-US");
    expect(controller.getSnapshot().phase).toBe("paused");
    expect(cameraSequence).toHaveBeenCalledTimes(1);
    const resumed = controller.resume();
    await settle();
    expect(cameraSequence).toHaveBeenCalledTimes(2);
    controller.exit();
    await Promise.all([running, resumed]);
  });

  it("runs required camera work without voice and does not prepare narration", async () => {
    const voice = narrator();
    const cameraSequence = vi.fn(
      async (_stop: NarratedTourStop, playback: CameraSequencePlayback) => {
        expect(playback.withoutVoice()).toBe(true);
        expect(playback.isNarrationComplete()).toBe(true);
        return "complete" as const;
      },
    );
    const controller = createGuidedTourController({
      tour: advancedTour(),
      language: "en-US",
      narrator: voice.driver,
      navigate: async () => true,
      cameraCue: async () => true,
      cameraSequence,
    });
    await controller.startWithoutVoice();
    expect(controller.getSnapshot().phase).toBe("completed");
    expect(cameraSequence).toHaveBeenCalledTimes(1);
    expect(voice.driver.prepare).not.toHaveBeenCalled();
  });
});
