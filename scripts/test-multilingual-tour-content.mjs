import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { translationSourceHash } from "./lib/spatial-narration-translation.mjs";

const directory = "artifacts/guided-tour-multilingual-review";
const source = JSON.parse(
  await readFile(`${directory}/production-source.json`, "utf8"),
);
const candidates = JSON.parse(
  await readFile(`${directory}/production-candidates.json`, "utf8"),
);
const languages = ["en-US", "es-US", "fr-FR", "ar", "zh-CN", "ja-JP", "pt-BR"];
assert.equal(source.stops.length, 6);
assert.equal(candidates.stops.length, 6);
let additionalVariants = 0;
for (const [index, row] of candidates.stops.entries()) {
  const original = source.stops[index];
  assert.equal(row.stableStopId, original.stableStopId);
  assert.equal(row.publishedVersionId, original.publishedVersionId);
  assert.deepEqual(
    row.source,
    original.source,
    "Original English content changed",
  );
  assert.equal(row.sourceHash, translationSourceHash(original.source));
  assert.equal(
    createHash("sha256").update(original.source.narration).digest("hex"),
    row.englishScriptSha256,
  );
  assert.deepEqual(Object.keys(row.tracks).sort(), [...languages].sort());
  assert.deepEqual(row.tracks["en-US"], original.source);
  assert.equal(row.status, "review-required");
  for (const language of languages.slice(1)) {
    const track = row.tracks[language];
    assert.equal(
      track.title,
      original.source.title,
      "Official room title changed",
    );
    assert.ok(track.description.trim());
    assert.equal(
      track.description,
      track.narration,
      "Displayed and spoken text differ",
    );
    assert.notEqual(
      track.narration,
      original.source.narration,
      "English leaked into a target language",
    );
    assert.equal(track.translationReview.status, "review-required");
    assert.equal(track.translationReview.sourceHash, row.sourceHash);
    additionalVariants++;
  }
}
assert.equal(additionalVariants, 36);
const result = {
  status: "PASS",
  stops: source.stops.length,
  additionalVariants,
  languages,
  assertions: [
    "Original English and source hashes unchanged",
    "All 36 additional variants complete",
    "Displayed description matches spoken narration",
    "Official room titles preserved",
    "Every translation remains review-required",
  ],
  limitation:
    "Programmatic and editorial checks do not replace native-speaker or audible pronunciation review.",
  testedAt: new Date().toISOString(),
};
await writeFile(
  `${directory}/content-validation.json`,
  JSON.stringify(result, null, 2) + "\n",
);
console.log(JSON.stringify(result));
