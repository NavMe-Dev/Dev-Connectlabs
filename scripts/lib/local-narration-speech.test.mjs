import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createLocalNarrationSpeech,
  captionsToWebVtt,
  voiceReviewPermitsGeneration,
  stockProfilePermitsGeneration,
  resolveNarrationProfile,
} from "./local-narration-speech.mjs";

test("female-only worker starts without a male reference and rejects disabled voices", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "narration-female-only-"));
  try {
    const cache = path.join(root, ".cache/preview-speech");
    const reference = Buffer.from(
      "exact configured synthetic stock reference fixture",
    );
    await mkdir(path.join(cache, "references"), { recursive: true });
    await writeFile(path.join(cache, "references/female.wav"), reference);
    await writeFile(
      path.join(cache, "python"),
      "fixture: no inference requested",
    );
    await writeFile(
      path.join(cache, "config.json"),
      JSON.stringify({
        enabled: true,
        provider: "local-chatterbox",
        python: path.join(cache, "python"),
        encoderPython: path.join(cache, "python"),
      }),
    );
    const speech = await createLocalNarrationSpeech({
      root,
      supportedVoices: ["female"],
      voiceProfiles: {
        female: {
          id: "female-stock-fixture",
          displayName: "Synthetic stock female",
          referenceFile: "female.wav",
          referenceSha256: createHash("sha256").update(reference).digest("hex"),
        },
      },
    });
    assert.deepEqual(Object.keys(speech.profiles()), ["female"]);
    await assert.rejects(
      speech.synthesize("Saved description.", "en-US", "male"),
      /not enabled/,
    );
    await assert.rejects(
      speech.synthesize("Saved description.", "en-US", "__proto__"),
      /not enabled/,
    );
    assert.equal(speech.status().modelLoads, 0);
    await speech.close();
    await assert.rejects(
      createLocalNarrationSpeech({ root, supportedVoices: [] }),
      /distinct supported/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("WebVTT preserves measured multilingual timing and escapes markup/cue injection", () => {
  const value = captionsToWebVtt([
    { startMs: 0, endMs: 1640, text: "C-3 & Connect <Labs>" },
    {
      startMs: 1640,
      endMs: 3_661_025,
      text: "مرحبا\n\n00:00:00.000 --> 00:00:01.000",
    },
  ]);
  assert.match(
    value,
    /^WEBVTT\n\n1\n00:00:00\.000 --> 00:00:01\.640\nC-3 &amp; Connect &lt;Labs&gt;/,
  );
  assert.match(value, /2\n00:00:01\.640 --> 01:01:01\.025/);
  assert.match(value, /مرحبا  00:00:00\.000 --&gt; 00:00:01\.000/);
  assert.equal(value.split(" --> ").length, 3);
});

test("documented synthetic stock clearance stays separate from owner listening approval", () => {
  const sha = "a".repeat(64),
    revision = "b".repeat(40);
  const profile = {
    kind: "synthetic-stock",
    referenceSha256: sha,
    provenance: {
      synthetic: true,
      realPersonReference: false,
      sourceModel: {
        id: "official-stock-engine",
        revision,
        license: "BSD-3-Clause",
        referenceConditioningUseAllowed: true,
        sourceUrl: "https://example.org/model",
      },
      sourceVoice: {
        id: "official-stock-female",
        revision,
        license: "BSD-3-Clause",
        referenceConditioningUseAllowed: true,
        sourceUrl: "https://example.org/voice",
      },
      verification: {
        method: "primary-source-license-review",
        verifiedAt: "2026-11-27T10:00:00Z",
        evidence:
          "Technical fixture: the primary engine and voice grants explicitly permit commercial synthesis and redistribution with retained notices. No administrator listening approval is asserted.",
        sourceUrls: [
          "https://example.org/license",
          "https://example.org/voice-license",
        ],
      },
    },
  };
  assert.equal(stockProfilePermitsGeneration(profile, sha), true);
  const topLevelGrant = structuredClone(profile);
  delete topLevelGrant.provenance.sourceModel.referenceConditioningUseAllowed;
  delete topLevelGrant.provenance.sourceVoice.referenceConditioningUseAllowed;
  topLevelGrant.provenance.referenceConditioningUseAllowed = true;
  assert.equal(stockProfilePermitsGeneration(topLevelGrant, sha), true);
  topLevelGrant.provenance.referenceConditioningUseAllowed = false;
  assert.equal(stockProfilePermitsGeneration(topLevelGrant, sha), false);
  assert.equal(voiceReviewPermitsGeneration(null, "female", sha), false);
  assert.equal(
    stockProfilePermitsGeneration({ ...profile, kind: "human-reference" }, sha),
    false,
  );
  assert.equal(
    stockProfilePermitsGeneration(
      {
        ...profile,
        provenance: { ...profile.provenance, realPersonReference: true },
      },
      sha,
    ),
    false,
  );
  assert.equal(stockProfilePermitsGeneration(profile, "c".repeat(64)), false);
  const custom = structuredClone(profile);
  custom.provenance.sourceVoice = {
    ...custom.provenance.sourceVoice,
    license: "LicenseRef-Official-Stock",
    commercialUseAllowed: true,
    licenseUrl: "https://example.org/official-license",
    licenseTextSha256: "d".repeat(64),
  };
  assert.equal(stockProfilePermitsGeneration(custom, sha), true);
  delete custom.provenance.sourceVoice.licenseTextSha256;
  assert.equal(stockProfilePermitsGeneration(custom, sha), false);
});

test("reference overrides are bounded and leave both existing defaults unchanged", () => {
  assert.equal(
    resolveNarrationProfile("male").referenceFile,
    "p226_003_mic1.flac",
  );
  assert.equal(
    resolveNarrationProfile("female").referenceFile,
    "p225_003_mic1.flac",
  );
  assert.equal(resolveNarrationProfile("male").custom, false);
  const custom = {
    id: "stock-female-v1",
    displayName: "Licensed stock female",
    kind: "synthetic-stock",
    referenceFile: "stock-female.wav",
    referenceSha256: "e".repeat(64),
  };
  assert.equal(resolveNarrationProfile("female", custom).custom, true);
  assert.throws(
    () =>
      resolveNarrationProfile("female", {
        ...custom,
        referenceFile: "../outside.wav",
      }),
    /bounded local reference/,
  );
  assert.throws(
    () =>
      resolveNarrationProfile("female", {
        ...custom,
        referenceSha256: "changed",
      }),
    /bounded local reference/,
  );
});

test("commercial voice-use gate requires approval bound to the exact reference", () => {
  const approval = {
    approved: true,
    scope: "commercial-synthetic-narration",
    referenceSha256: "reference-a",
    reviewedBy: "ConnectLabs owner",
    reviewedAt: "2026-11-27T10:00:00Z",
    evidence:
      "Owner has verified commercial synthetic narration consent and license notices.",
  };
  assert.equal(
    voiceReviewPermitsGeneration(
      { profiles: { female: approval } },
      "female",
      "reference-a",
    ),
    true,
  );
  for (const change of [
    { approved: false },
    { scope: "research-only" },
    { referenceSha256: "changed-reference" },
    { reviewedBy: "" },
    { reviewedAt: "invalid" },
    { evidence: "CC BY" },
  ])
    assert.equal(
      voiceReviewPermitsGeneration(
        { profiles: { female: { ...approval, ...change } } },
        "female",
        "reference-a",
      ),
      false,
    );
  assert.equal(
    voiceReviewPermitsGeneration(null, "female", "reference-a"),
    false,
  );
  assert.equal(
    voiceReviewPermitsGeneration(
      { profiles: { female: approval } },
      "male",
      "reference-a",
    ),
    false,
  );
});
