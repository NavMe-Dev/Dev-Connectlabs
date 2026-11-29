import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createLocalNarrationSpeech } from "./lib/local-narration-speech.mjs";
import {
  verifyAudio,
  verifyTimedCaptions,
} from "../supabase/functions/_shared/guided-tour-media-core.ts";

// Local preparation only. This script has no Supabase client or upload/review/
// publication operation. A missing or unapproved source is never invented.
const root = process.cwd();
const sourcePath = process.argv[2];
const option = (name) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
};
const profilePath = option("--voice-profiles");
const profileData = profilePath
  ? JSON.parse(await readFile(profilePath, "utf8"))
  : undefined;
const voiceProfiles = profileData?.profiles || profileData;
if (!sourcePath || sourcePath === "--help") {
  console.log(
    "node scripts/prepare-english-female-release.mjs /path/to/read-only-tour-snapshot.json\nGenerates only English female draft MP3/WebVTT/JSON for C-3, paintaing, R705. No production writes or approvals.",
  );
  process.exit(sourcePath ? 0 : 1);
}
const sourceBytes = await readFile(sourcePath);
const source = JSON.parse(sourceBytes.toString("utf8"));
const document = source.document || source.snapshot?.document;
const stops = source.stops || document?.resolved_stops;
assert.ok(
  Array.isArray(stops),
  "Source must contain stops or document.resolved_stops.",
);
const names = ["C-3", "paintaing", "R705"];
const output = option("--output-dir")
  ? path.resolve(option("--output-dir"))
  : path.join(root, "artifacts/guided-tour-english-release");
await mkdir(output, { recursive: true });
const digest = (value) => createHash("sha256").update(value).digest("hex");
const manifest = {
  startedAt: new Date().toISOString(),
  sourceFile: path.relative(root, path.resolve(sourcePath)),
  sourceSnapshotSha256: digest(sourceBytes),
  tourId: source.tour_id || source.tourId || source.id || null,
  draftRevision: source.draft_revision || source.draftRevision || null,
  language: "en-US",
  voice: "female",
  localDraftPreparation: true,
  voiceRightsApproved: false,
  administratorListeningApproved: false,
  productionWrites: 0,
  providerRequests: 0,
  recordings: [],
  missingScripts: [],
};
const speech = await createLocalNarrationSpeech({
  root,
  allowUnreviewedDraftVoices: !voiceProfiles,
  voiceProfiles,
  onStatus: (state) =>
    console.log(JSON.stringify({ event: "speech-status", state })),
});
const selectedProfile = speech.profiles().female;
manifest.voiceProfile = {
  id: selectedProfile.id,
  displayName: selectedProfile.displayName,
  kind: selectedProfile.kind,
  referenceSha256: selectedProfile.referenceSha256,
  provenance: selectedProfile.provenance || null,
};
const controller = new AbortController();
const interrupted = () => {
  controller.abort();
  speech.close();
};
process.once("SIGINT", interrupted);
process.once("SIGTERM", interrupted);
async function save() {
  manifest.worker = speech.status();
  manifest.updatedAt = new Date().toISOString();
  await writeFile(
    path.join(output, "recording-manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );
}
try {
  for (let index = 0; index < names.length; index++) {
    const title = names[index];
    const matching = stops.filter(
      (stop) =>
        (stop.title ||
          stop.source_track?.title ||
          stop.tracks?.["en-US"]?.title) === title,
    );
    assert.equal(
      matching.length,
      1,
      `Exactly one existing ${title} stop is required.`,
    );
    const stop = matching[0];
    const track = stop.source_track || stop.tracks?.["en-US"] || {};
    const narration = track.narration;
    if (typeof narration !== "string" || !narration.trim()) {
      manifest.missingScripts.push({
        stopId: stop.id,
        title,
        sequence: index + 1,
        reason:
          "No saved English narration script. Accurate source-grounded script review is required before generation.",
      });
      await save();
      continue;
    }
    const scriptHash = digest(narration);
    const key =
      !selectedProfile.custom &&
      title === "C-3" &&
      scriptHash ===
        "eafe5af1fa7577beb7cdc44b5fdc7830af7e83954160c5702562c33954ed48b7"
        ? "c3-authored-local-v1:en-US:female"
        : undefined;
    const started = Date.now();
    console.log(
      JSON.stringify({
        event: "preparing",
        stop: title,
        language: "en-US",
        voice: "female",
      }),
    );
    const result = await speech.synthesize(narration, "en-US", "female", {
      signal: controller.signal,
      ...(key ? { regenerateKey: key } : {}),
    });
    const measured = verifyAudio(result.audio, "audio/mpeg");
    assert.ok(verifyTimedCaptions(result.captions, measured.durationMs));
    assert.ok(result.webvtt.startsWith("WEBVTT\n"));
    assert.equal(
      result.captions
        .map((cue) => cue.text)
        .join("")
        .replace(/\s/gu, ""),
      narration.replace(/\s/gu, ""),
    );
    const slug = title === "C-3" ? "c-3" : title.toLowerCase();
    const directory = path.join(output, slug);
    await mkdir(directory, { recursive: true });
    const metadata = {
      tourId: manifest.tourId,
      stopId: stop.id,
      title,
      sequence: index + 1,
      language: "en-US",
      voice: "female",
      narration,
      scriptSha256: scriptHash,
      durationMs: result.durationMs,
      captions: result.captions,
      provider: result.provider,
      voiceName: result.voiceName,
      license: result.license,
      metadata: result.metadata,
      preparation: {
        sourceSnapshotSha256: manifest.sourceSnapshotSha256,
        regenerateKey: key || null,
        administratorListeningApproved: false,
      },
    };
    await writeFile(path.join(directory, "female.mp3"), result.audio);
    await writeFile(path.join(directory, "female.vtt"), result.webvtt);
    await writeFile(
      path.join(directory, "female.json"),
      JSON.stringify(metadata, null, 2) + "\n",
    );
    const entry = {
      stopId: stop.id,
      title,
      sequence: index + 1,
      language: "en-US",
      voice: "female",
      scriptSha256: scriptHash,
      sha256: digest(result.audio),
      bytes: result.audio.length,
      durationMs: measured.durationMs,
      pcmDurationMs: result.metadata.durationMs,
      captions: result.captions.length,
      captionEndMs: result.captions.at(-1).endMs,
      elapsedSeconds: (Date.now() - started) / 1000,
      inferenceRun: result.metadata.inferenceRun,
      reusedWav: result.metadata.reusedWav,
      gaplessDecodeVerified: result.metadata.encoding.gaplessDecodeVerified,
      snrDb: result.metadata.encoding.snrDb,
      licenseStatus: result.license.status,
      modelRevision: result.metadata.modelRevision,
      backend: result.metadata.backend,
      watermarked: result.metadata.watermarked,
      mp3: path.relative(root, path.join(directory, "female.mp3")),
      webvtt: path.relative(root, path.join(directory, "female.vtt")),
      json: path.relative(root, path.join(directory, "female.json")),
    };
    manifest.recordings.push(entry);
    await save();
    console.log(JSON.stringify({ event: "prepared", ...entry }));
  }
  manifest.completedAt = new Date().toISOString();
  manifest.totalAudioBytes = manifest.recordings.reduce(
    (sum, row) => sum + row.bytes,
    0,
  );
  manifest.totalDurationMs = manifest.recordings.reduce(
    (sum, row) => sum + row.durationMs,
    0,
  );
  manifest.complete =
    manifest.recordings.length === 3 && manifest.missingScripts.length === 0;
  manifest.voiceRightsApproved =
    manifest.complete &&
    manifest.recordings.every((row) => row.licenseStatus === "permitted");
  manifest.technicalStockVoiceClearance =
    selectedProfile.kind === "synthetic-stock" && manifest.voiceRightsApproved;
  await save();
} finally {
  process.off("SIGINT", interrupted);
  process.off("SIGTERM", interrupted);
  await speech.close();
}
