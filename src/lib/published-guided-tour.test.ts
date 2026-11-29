import { describe, expect, it } from "vitest";
import {
  createCameraSequenceProgress,
  runCameraSequence,
} from "./guided-camera-sequence";
import { guidedTourScriptHash } from "./guided-tour-media";
import {
  parsePublishedGuidedTour,
  selectPublishedGuidedTour,
  initialPublishedNarration,
  publishedNarrationLabel,
  type PublishedGuidedTourManifest,
} from "./published-guided-tour";

const manifest = (): PublishedGuidedTourManifest => ({
  tourId: "11111111-1111-4111-8111-111111111111",
  versionId: "22222222-2222-4222-8222-222222222222",
  versionNumber: 1,
  scanId: "scan",
  modelId: "model123456",
  mode: "complete",
  publishedAt: "2026-11-27T00:00:00Z",
  variants: [{ language: "en-US", voice: "female" }],
  stops: [
    {
      id: "one",
      sequence: 1,
      buildingId: "building",
      scanId: "scan",
      floorId: "floor",
      modelId: "model123456",
      sweepId: "real-sweep",
      rotationX: 0,
      rotationY: 15,
      locationReviewed: true,
      locationStatus: "verified",
      variants: {
        "en-US": {
          female: {
            assetId: "33333333-3333-4333-8333-333333333333",
            scriptHash: guidedTourScriptHash("Welcome"),
            title: "Welcome",
            description: "Welcome",
            narration: "Welcome",
            audioDescription: "Welcome",
            storagePath: "private-source-path",
            durationMs: 1000,
            captions: [{ startMs: 0, endMs: 1000, text: "Welcome" }],
            cues: [],
          },
        },
      },
    },
  ],
});

describe("public immutable guided tour manifests", () => {
  it("keeps English female-only narration separate from an unavailable interface language", () => {
    const input = manifest();
    const selection = initialPublishedNarration(input, "es-US");
    expect(selection).toEqual({
      variant: { language: "en-US", voice: "female" },
      requestedLanguageAvailable: false,
    });
    expect(publishedNarrationLabel(selection.variant)).toBe("English · Female");
    expect(
      initialPublishedNarration(input, "en-US").requestedLanguageAvailable,
    ).toBe(true);
    expect(
      selectPublishedGuidedTour(input, "female").stops[0].tracks["es-US"],
    ).toBeUndefined();
  });
  it("projects only approved server variants and never uses a private Storage path directly", () => {
    const parsed = parsePublishedGuidedTour(manifest(), "scan", "model123456");
    const tour = selectPublishedGuidedTour(parsed, "female");
    expect(tour.versionId).toBe(parsed.versionId);
    expect(tour.stops[0].tracks["en-US"]?.storagePath).toBe(
      "33333333-3333-4333-8333-333333333333",
    );
    expect(tour.stops[0].tracks.ar).toBeUndefined();
    expect(
      selectPublishedGuidedTour(parsed, "male").stops[0].tracks["en-US"],
    ).toBeUndefined();
  });
  it.each(["scan", "model", "location", "script", "caption", "voice"])(
    "rejects an invalid %s manifest without a local template fallback",
    (kind) => {
      const input = manifest();
      if (kind === "scan") input.scanId = "other";
      if (kind === "model") input.modelId = "other";
      if (kind === "location") input.stops[0].locationStatus = "pending";
      if (kind === "script")
        input.stops[0].variants["en-US"]!.female!.narration = "Changed";
      if (kind === "caption")
        input.stops[0].variants["en-US"]!.female!.captions[0].endMs = 2000;
      if (kind === "voice")
        input.variants.push({ language: "en-US", voice: "male" });
      expect(() =>
        parsePublishedGuidedTour(input, "scan", "model123456"),
      ).toThrow();
    },
  );
  it("pins a cloned version independent of subsequent draft or fetched object edits", () => {
    const input = manifest();
    const pinned = parsePublishedGuidedTour(input, "scan", "model123456");
    input.stops[0].variants["en-US"]!.female!.title = "Unpublished change";
    expect(pinned.stops[0].variants["en-US"]!.female!.title).toBe("Welcome");
  });
  it("keeps published viewpoint transitions playable for visitors", async () => {
    const input = manifest();
    const viewpoint = (sweepId: string) => ({
      buildingId: "building",
      scanId: "scan",
      modelId: "model123456",
      floorId: "floor",
      sweepId,
      rotationX: 0,
      rotationY: 15,
      positionX: 1,
      positionY: 2,
      positionZ: 3,
    });
    input.stops[0].cameraSequence = {
      movementType: "showcase",
      points: [
        {
          id: "first",
          name: "First subject",
          viewpoint: viewpoint("real-sweep"),
          reviewed: true,
          holdMs: 0,
          transition: "smooth",
        },
        {
          id: "second",
          name: "Second subject",
          viewpoint: viewpoint("next-sweep"),
          reviewed: true,
          holdMs: 0,
          transition: "fade",
        },
      ],
      actions: [
        { id: "go-first", type: "navigate", pointId: "first" },
        { id: "go-second", type: "navigate", pointId: "second" },
      ],
    };
    const tour = selectPublishedGuidedTour(
      parsePublishedGuidedTour(input, "scan", "model123456"),
      "female",
    );
    const visits: string[] = [];
    expect(
      await runCameraSequence(
        tour.stops[0].cameraSequence!,
        createCameraSequenceProgress(),
        {
          isCurrent: () => true,
          navigate: async (point, transition) => {
            visits.push(`${point.viewpoint.sweepId}:${transition}`);
            return true;
          },
          rotate: async () => true,
          orient: async () => true,
          frame: async () => true,
          getNarrationMs: () => 1000,
          getNarrationDurationMs: () => 1000,
          isNarrationComplete: () => true,
        },
      ),
    ).toBe("complete");
    expect(visits).toEqual(["real-sweep:smooth", "next-sweep:fade"]);
  });
});

it("plays an explicit browser-speech manifest without pretending a recording is approved", () => {
  const input = manifest();
  input.playbackMode = "browser-speech";
  const track = input.stops[0].variants["en-US"]!.female!;
  Object.assign(track, {
    assetId: undefined,
    storagePath: undefined,
    durationMs: 0,
    captions: [],
  });
  expect(
    parsePublishedGuidedTour(input, input.scanId, input.modelId).playbackMode,
  ).toBe("browser-speech");
  input.playbackMode = "recorded";
  expect(() =>
    parsePublishedGuidedTour(input, input.scanId, input.modelId),
  ).toThrow();
});

it("accepts approved multilingual browser-speech scripts without audio assets", () => {
  const input = manifest();
  input.playbackMode = "browser-speech";
  input.variants.push({ language: "es-US", voice: "female" });
  const english = input.stops[0].variants["en-US"]!.female!;
  const spanish = "Bienvenidos a Connect Labs.";
  input.stops[0].variants["es-US"] = {
    female: {
      ...english,
      assetId: "",
      storagePath: "",
      title: "Bienvenidos",
      description: spanish,
      narration: spanish,
      scriptHash: guidedTourScriptHash(spanish),
      durationMs: 0,
      captions: [],
    },
  };
  english.assetId = "";
  english.storagePath = "";
  english.durationMs = 0;
  english.captions = [];
  expect(
    parsePublishedGuidedTour(input, input.scanId, input.modelId).variants,
  ).toHaveLength(2);
});
