import { describe, expect, it } from "vitest";
import { emptyData, type Data } from "./data";
import { DRAFT_TOUR_STOPS } from "./draft-tour-content";
import { createCameraSequence } from "./guided-camera-sequence";
import type {
  CapturedTourViewpoint,
  GuidedTourDraft,
} from "./guided-tour-draft";
import {
  FULL_GUIDED_TOUR_VARIANTS,
  guidedTourAssetBlockers,
  guidedTourContentHash,
  guidedTourScriptHash,
  normalizeGuidedTourMedia,
  type GuidedTourMediaAsset,
} from "./guided-tour-media";
import {
  evaluateGuidedTourReadiness,
  materializeGuidedTourDraft,
} from "./guided-tour-readiness";

const scan = { id: "scan", building_id: "building", model_id: "model123456" };
const data: Data = {
  ...structuredClone(emptyData),
  floors: [{ id: "floor", building_id: "building", public_published: true }],
  scan_floors: [{ id: "link", scan_id: "scan", floor_id: "floor" }],
};
const view: CapturedTourViewpoint = {
  buildingId: "building",
  scanId: "scan",
  modelId: "model123456",
  floorId: "floor",
  sweepId: "saved-sweep",
  rotationX: 10,
  rotationY: 177,
  positionX: 1,
  positionY: 2,
  positionZ: 3,
};
const draft = (): GuidedTourDraft => ({
  itinerary: "custom",
  removedStopIds: DRAFT_TOUR_STOPS.map((stop) => stop.id),
  order: ["custom:one"],
  customStops: {
    "custom:one": {
      id: "custom:one",
      title: "Tour-only view",
      scripts: Object.fromEntries(
        FULL_GUIDED_TOUR_VARIANTS.map(({ language }) => [
          language,
          "Reviewed narration",
        ]),
      ) as never,
    },
  },
  stops: { "custom:one": { viewpoint: { ...view }, locationReviewed: true } },
  deletedStops: {
    "custom:deleted": {
      stop: { id: "custom:deleted", title: "Deleted", scripts: {} as never },
      index: 1,
      deletedAt: "2026-11-27T00:00:00Z",
      edit: { viewpoint: { ...view }, locationReviewed: true },
    },
  },
  updatedAt: "2026-11-27T00:00:00Z",
});
const asset = (
  variant = FULL_GUIDED_TOUR_VARIANTS[0],
): GuidedTourMediaAsset => ({
  id: `asset-${variant.language}-${variant.voice}`,
  tour_id: "tour",
  stop_id: "custom:one",
  language: variant.language,
  voice: variant.voice,
  script_hash: guidedTourScriptHash("Reviewed narration"),
  content_hash: guidedTourContentHash({
    title: "Tour-only view",
    description: "Reviewed narration",
    narration: "Reviewed narration",
    audioDescription: "Reviewed narration",
  }),
  checksum: "a".repeat(64),
  storage_bucket: "guided-tour-drafts",
  storage_path: "building/tour/file.wav",
  mime_type: "audio/wav",
  duration_ms: 1000,
  byte_length: 64044,
  captions: [{ startMs: 0, endMs: 1000, text: "Reviewed narration" }],
  rights: {
    license: "Written permission",
    attribution: "Voice actor",
    source: "Owner recording",
    commercial_use: true,
  },
  verified_at: "2026-11-27T00:00:00Z",
  playback_validated_at: "2026-11-27T00:00:00Z",
  approved_at: "2026-11-27T00:00:00Z",
  approved_by: "owner",
  approval_status: "approved",
});

describe("central guided tour readiness", () => {
  it("uses the exact same valid advanced sequence for all location counts", () => {
    const input = draft();
    input.stops["custom:one"] = {
      cameraSequence: createCameraSequence(view, true),
    };
    input.stops["custom:one"].cameraSequence!.reviewed = true;
    const result = evaluateGuidedTourReadiness({ data, scan, draft: input });
    expect(result.counts.locationReady).toBe(1);
    expect(result.byId.get("custom:one")).toMatchObject({
      captured: true,
      viewpointReviewed: true,
      cameraSequenceValid: true,
      locationReady: true,
    });
    expect(result.tour.stops[0].sweepId).toBe("saved-sweep");
  });
  it("accepts one reviewed viewpoint without requiring an advanced sequence", () => {
    const result = evaluateGuidedTourReadiness({ data, scan, draft: draft() });
    expect(result.stops[0]).toMatchObject({
      locationReady: true,
      cameraSequenceValid: true,
      previewReady: true,
      publishReady: false,
    });
    expect(
      result.blockers.some((blocker) => blocker.code === "sweep_verification"),
    ).toBe(true);
  });
  it("reports exact stop when a model or floor is invalid", () => {
    const input = draft();
    input.stops["custom:one"].viewpoint!.modelId = "wrong-model";
    const result = evaluateGuidedTourReadiness({ data, scan, draft: input });
    expect(result.counts.locationReady).toBe(0);
    expect(
      result.blockers.find((blocker) => blocker.code === "location"),
    ).toMatchObject({ stopId: "custom:one" });
    expect(result.byId.get("custom:one")?.title).toBe("Tour-only view");
  });
  it("requires all 14 language and voice assets by default", () => {
    const result = evaluateGuidedTourReadiness({
      data,
      scan,
      draft: draft(),
      assets: [asset()],
      knownSweepIds: new Set(["saved-sweep"]),
      serverConfigured: true,
    });
    expect(result.stops[0].variants).toHaveLength(14);
    expect(result.counts.audioReady).toBe(0);
    expect(result.publishReady).toBe(false);
  });
  it("has no audio readiness from old approved booleans or device speech", () => {
    const input = draft();
    input.stops["custom:one"].audio = {
      "en-US": {
        storagePath: "browser-speech",
        durationMs: 1000,
        approved: true,
      },
    };
    expect(
      evaluateGuidedTourReadiness({ data, scan, draft: input }).counts
        .audioReady,
    ).toBe(0);
  });
  it("requires trusted sweep catalogue and all current approved variants for publication", () => {
    const assets = FULL_GUIDED_TOUR_VARIANTS.map((variant) => asset(variant));
    expect(
      evaluateGuidedTourReadiness({
        data,
        scan,
        draft: draft(),
        assets,
        knownSweepIds: new Set(["saved-sweep"]),
        serverConfigured: true,
      }).publishReady,
    ).toBe(true);
    expect(
      evaluateGuidedTourReadiness({
        data,
        scan,
        draft: draft(),
        assets,
        knownSweepIds: new Set(["other-sweep"]),
        serverConfigured: true,
      }).publishReady,
    ).toBe(false);
  });
  it("invalidates approvals on script edits, missing rights, revoked files, or missing playback verification", () => {
    for (const change of [
      { script_hash: "b".repeat(64) },
      { rights: { ...asset().rights, commercial_use: false } },
      { revoked_at: "2026-11-27T00:00:00Z" },
      { playback_validated_at: null },
      { captions: [] },
    ])
      expect(
        guidedTourAssetBlockers({ ...asset(), ...change }, "Reviewed narration")
          .length,
      ).toBeGreaterThan(0);
  });
  it("permits explicit phase requirements without pretending other variants are approved", () => {
    const result = evaluateGuidedTourReadiness({
      data,
      scan,
      draft: draft(),
      assets: [asset()],
      requirements: [FULL_GUIDED_TOUR_VARIANTS[0]],
      knownSweepIds: new Set(["saved-sweep"]),
      serverConfigured: true,
    });
    expect(result.publishReady).toBe(true);
    expect(result.stops[0].variants).toHaveLength(1);
  });
  it("requires a fresh cue review when the approved recording is replaced", () => {
    const input = draft();
    const sequence = createCameraSequence(view, true);
    sequence.movementType = "custom";
    sequence.reviewed = true;
    sequence.actions = [
      {
        id: "arrive",
        type: "navigate",
        pointId: sequence.points[0].id,
        transition: "direct",
      },
      {
        id: "subject",
        type: "wait-cue",
        sync: "timestamp",
        atMs: 100,
        cueTimings: {
          "en-US": {
            female: {
              atMs: 100,
              reviewed: true,
              assetId: asset().id,
              assetChecksum: asset().checksum,
              scriptHash: asset().script_hash,
            },
          },
        },
      },
    ];
    input.stops["custom:one"].cameraSequence = sequence;
    const evaluate = (media: GuidedTourMediaAsset) =>
      evaluateGuidedTourReadiness({
        data,
        scan,
        draft: input,
        assets: [media],
        requirements: [FULL_GUIDED_TOUR_VARIANTS[0]],
        knownSweepIds: new Set(["saved-sweep"]),
        serverConfigured: true,
      });
    expect(evaluate(asset()).publishReady).toBe(true);
    const replaced = evaluate({
      ...asset(),
      id: "new-recording",
      checksum: "b".repeat(64),
    });
    expect(replaced.publishReady).toBe(false);
    expect(replaced.stops[0].variants[0].blockers.join(" ")).toContain(
      "camera cue",
    );
  });
  it("requires content approval after a title or description changes even if spoken text is unchanged", () => {
    const content = {
      title: "Tour-only view",
      description: "Reviewed narration",
      narration: "Reviewed narration",
      audioDescription: "Reviewed narration",
    };
    expect(
      guidedTourAssetBlockers(asset(), content.narration, content),
    ).toEqual([]);
    expect(
      guidedTourAssetBlockers(asset(), content.narration, {
        ...content,
        title: "Unreviewed title",
      }),
    ).toContain(
      "Localized content changed; review and approve the current title, description, script, and audio description.",
    );
  });
});

describe("lossless server materialization", () => {
  it("freezes active translations and cameras while preserving bin and raw editor content exactly", () => {
    const input = draft();
    const before = JSON.stringify(input);
    const result = materializeGuidedTourDraft(data, scan, input, [asset()]);
    expect(result.resolved_stops).toHaveLength(1);
    expect(result.resolved_stops[0]).toMatchObject({
      id: "custom:one",
      stableId: "custom:one",
      source: { type: "custom_poi", tourOnly: true },
      viewpoint: view,
      media: { "en-US": { female: asset().id } },
    });
    expect(result.draft).toEqual(input);
    expect(result.draft).not.toBe(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(result.resolved_stops[0].tracks["en-US"]?.narration).toBe(
      "Reviewed narration",
    );
  });
  it("does not seed an empty custom itinerary with packaged stops", () => {
    const input = draft();
    input.order = [];
    input.customStops = {};
    input.stops = {};
    expect(
      materializeGuidedTourDraft(data, scan, input).resolved_stops,
    ).toEqual([]);
  });
  it("normalizes actual persisted asset columns and preserves metadata", () => {
    const row = normalizeGuidedTourMedia({
      id: "id",
      stable_stop_id: "one",
      language_code: "ar",
      voice_profile: "male",
      script_sha256: "h",
      media_type: "audio/wav",
      file_verified_at: "date",
      license: {
        status: "permitted",
        provider: "Source",
        evidence: "Permission",
        attribution: "Credit",
      },
    });
    expect(row).toMatchObject({
      stop_id: "one",
      language: "ar",
      voice: "male",
      script_hash: "h",
      mime_type: "audio/wav",
      verified_at: "date",
      rights: {
        commercial_use: true,
        source: "Source",
        license: "Permission",
        attribution: "Credit",
      },
    });
  });
  it("uses SHA-256 of exact UTF-8 content rather than a misleading length or trim key", () => {
    expect(guidedTourScriptHash("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(guidedTourScriptHash("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(guidedTourScriptHash("abc ")).not.toBe(guidedTourScriptHash("abc"));
  });
});

it("browser speech is publishable without falsely approving missing recordings", () => {
  const input = draft(); input.playbackMode = "browser-speech";
  const result = evaluateGuidedTourReadiness({data, scan, draft: input, assets: [], knownSweepIds: new Set(["saved-sweep"]), serverConfigured: true});
  expect(result.publishReady).toBe(true);
  expect(result.counts.audioReady).toBe(0);
  expect(result.counts.scriptsApproved).toBe(0);
  expect(result.stops[0].variants).toHaveLength(1);
});
