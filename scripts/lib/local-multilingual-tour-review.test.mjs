import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { localMultilingualTourManifest } from "./local-multilingual-tour-review.mjs";

const candidates = JSON.parse(
  readFileSync(
    new URL(
      "../../artifacts/guided-tour-multilingual-review/production-candidates.json",
      import.meta.url,
    ),
  ),
);
const hash = (text) => createHash("sha256").update(text).digest("hex");

for (const versionId of new Set(
  candidates.stops.map((stop) => stop.publishedVersionId),
)) {
  test(`review overlay preserves the English publication ${versionId}`, () => {
    const sourceStops = candidates.stops.filter(
      (stop) => stop.publishedVersionId === versionId,
    );
    const manifest = {
      versionId,
      playbackMode: "browser-speech",
      variants: [{ language: "en-US", voice: "female" }],
      stops: sourceStops.map((stop, index) => ({
        id: stop.stableStopId,
        sequence: index + 1,
        cameraSequence: { actions: [{ id: "unchanged-camera-action" }] },
        variants: {
          "en-US": {
            female: {
              ...stop.source,
              scriptHash: hash(stop.source.narration),
              cues: [],
              durationMs: 0,
            },
          },
        },
      })),
    };
    const before = structuredClone(manifest);
    const reviewed = localMultilingualTourManifest(manifest, candidates);
    assert.deepEqual(manifest, before);
    assert.equal(reviewed.variants.length, 7);
    assert.equal(reviewed.stops.length, before.stops.length);
    for (const [index, stop] of reviewed.stops.entries()) {
      assert.deepEqual(
        stop.variants["en-US"],
        before.stops[index].variants["en-US"],
      );
      assert.deepEqual(stop.cameraSequence, before.stops[index].cameraSequence);
      for (const language of [
        "es-US",
        "fr-FR",
        "ar",
        "zh-CN",
        "ja-JP",
        "pt-BR",
      ]) {
        const actual = stop.variants[language].female;
        const expected = sourceStops[index].tracks[language];
        assert.equal(actual.description, expected.description);
        assert.equal(actual.narration, actual.description);
        assert.equal(actual.scriptHash, hash(actual.narration));
      }
    }
    const drifted = structuredClone(manifest);
    drifted.stops[0].variants["en-US"].female.narration =
      "Changed after review";
    assert.throws(() => localMultilingualTourManifest(drifted, candidates));
  });
}
