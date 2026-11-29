import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { createHash } from "node:crypto";
import { productionSupabase } from "./lib/production-supabase.mjs";
import {
  verifyAudio,
  verifyTimedCaptions,
} from "../supabase/functions/_shared/guided-tour-media-core.ts";
const directory = resolve("artifacts/guided-tour-english-release");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const source = JSON.parse(
  await readFile(resolve(directory, "source-snapshot.json"), "utf8"),
);
if (process.argv.includes("--check-access")) {
  const admin = await productionSupabase();
  const result = await admin.storage.getBucket("guided-tour-drafts");
  if (result.error)
    throw new Error("Existing private draft bucket is unavailable.");
  console.log(
    JSON.stringify({
      project: source.project_id,
      serverAccess: true,
      private: result.data.public === false,
      mimeTypes: result.data.allowed_mime_types,
    }),
  );
  process.exit(0);
}
const input =
  process.argv
    .find((arg) => arg.startsWith("--recordings="))
    ?.slice("--recordings=".length) ||
  resolve(directory, "licensed/recording-manifest.json");
const recordings = JSON.parse(await readFile(input, "utf8"));
assert.equal(recordings.tourId, source.tour_id);
assert.equal(recordings.recordings.length, 3);
assert.equal(recordings.complete, true);
const release = sha(
  recordings.recordings.map((item) => item.sha256).join("|"),
).slice(0, 20);
const prefix = `${source.building_id}/${source.tour_id}/prepared/${release}`;
const manifest = {
  version: 1,
  project_id: source.project_id,
  tour_id: source.tour_id,
  building_id: source.building_id,
  source_revision: source.draft_revision,
  release_id: release,
  prepared_at: new Date().toISOString(),
  assets: [],
};
const uploads = [];
for (const item of recordings.recordings) {
  const bytes = new Uint8Array(await readFile(resolve(item.mp3))),
    metadata = JSON.parse(await readFile(resolve(item.json), "utf8"));
  assert.equal(
    metadata.license.status,
    "permitted",
    "A documented commercially permitted stock profile is required.",
  );
  assert.equal(metadata.language, "en-US");
  assert.equal(metadata.voice, "female");
  assert.equal(sha(bytes), item.sha256);
  const stop = source.stops.find((s) => s.id === metadata.stopId);
  assert.ok(stop);
  assert.equal(sha(stop.source_track.narration), metadata.scriptSha256);
  const measured = verifyAudio(bytes, "audio/mpeg");
  assert.ok(verifyTimedCaptions(metadata.captions, measured.durationMs));
  const base = `${prefix}/${String(item.sequence).padStart(2, "0")}-${item.scriptSha256}`;
  const asset = {
    stop_id: item.stopId,
    language: "en-US",
    voice: "female",
    storage_bucket: "guided-tour-drafts",
    storage_path: base + ".mp3",
    mime_type: "audio/mpeg",
    duration_ms: measured.durationMs,
    checksum: item.sha256,
    script_sha256: metadata.scriptSha256,
    captions: metadata.captions,
    provider: "local-chatterbox",
    license: {
      ...metadata.license,
      attribution: metadata.license.attribution || metadata.license.reference?.attribution || '',
      captions_storage_path: base + ".vtt",
      captions_json_storage_path: base + ".captions.json",
    },
  };
  manifest.assets.push(asset);
  uploads.push(
    { path: asset.storage_path, bytes, mime: "audio/mpeg" },
    {
      path: asset.license.captions_storage_path,
      bytes: new Uint8Array(await readFile(resolve(item.webvtt))),
      mime: "text/vtt",
    },
    {
      path: asset.license.captions_json_storage_path,
      bytes: new TextEncoder().encode(JSON.stringify(metadata.captions)),
      mime: "application/json",
    },
  );
}
await writeFile(
  resolve(directory, "prepared-narration.json"),
  JSON.stringify(manifest, null, 2),
);
if (!process.argv.includes("--upload")) {
  console.log(
    JSON.stringify({
      dryRun: true,
      files: uploads.length,
      release,
      assets: manifest.assets.length,
    }),
  );
  process.exit(0);
}
const admin = await productionSupabase();
async function unchanged() {
  const tour = await admin
    .from("guided_tours")
    .select("draft_revision,draft_version_id")
    .eq("id", source.tour_id)
    .single();
  if (
    tour.error ||
    tour.data.draft_revision !== source.draft_revision ||
    tour.data.draft_version_id !== source.draft_version_id
  )
    throw new Error(
      "Saved tour changed; no prepared manifest will be activated.",
    );
}
await unchanged();
const bucket = await admin.storage.getBucket("guided-tour-drafts");
if (bucket.error || bucket.data.public)
  throw new Error("Existing private draft bucket must remain private.");
const previousMimes = bucket.data.allowed_mime_types || [];
if (!previousMimes.includes("text/vtt")) {
  const result = await admin.storage.updateBucket("guided-tour-drafts", {
    public: false,
    allowedMimeTypes: [...previousMimes, "text/vtt"],
    fileSizeLimit: bucket.data.file_size_limit,
  });
  if (result.error)
    throw new Error(
      "Could not add WebVTT to the existing private bucket configuration.",
    );
}
for (const item of uploads) {
  const existing = await admin.storage
    .from("guided-tour-drafts")
    .download(item.path);
  if (!existing.error) {
    assert.equal(
      sha(new Uint8Array(await existing.data.arrayBuffer())),
      sha(item.bytes),
      "Immutable uploaded file differs.",
    );
  } else {
    const result = await admin.storage
      .from("guided-tour-drafts")
      .upload(item.path, item.bytes, {
        contentType: item.mime,
        upsert: false,
        cacheControl: "0",
      });
    if (result.error) throw new Error("Prepared narration upload failed.");
  }
  const saved = await admin.storage
    .from("guided-tour-drafts")
    .download(item.path);
  if (
    saved.error ||
    sha(new Uint8Array(await saved.data.arrayBuffer())) !== sha(item.bytes)
  )
    throw new Error("Uploaded narration checksum verification failed.");
}
await unchanged();
const manifestPath = `${source.building_id}/${source.tour_id}/prepared-narration.json`;
const result = await admin.storage
  .from("guided-tour-drafts")
  .upload(
    manifestPath,
    new Blob([JSON.stringify(manifest)], { type: "application/json" }),
    { contentType: "application/json", upsert: true, cacheControl: "0" },
  );
if (result.error) throw new Error("Prepared manifest activation failed.");
const report = {
  uploaded_at: new Date().toISOString(),
  project_id: source.project_id,
  tour_id: source.tour_id,
  source_revision: source.draft_revision,
  release,
  files: uploads.map((i) => ({
    path: i.path,
    mime: i.mime,
    bytes: i.bytes.length,
    sha256: sha(i.bytes),
  })),
  manifestPath,
  private: true,
  mediaRegistration:
    "Performed through actual signed-in owner when Narration opens.",
  listeningApproval: false,
  published: false,
  previousAllowedMimeTypes: previousMimes,
  addedMimeType: previousMimes.includes("text/vtt") ? null : "text/vtt",
  schemaMigrations: 0,
};
await writeFile(
  resolve(directory, "production-storage-upload.json"),
  JSON.stringify(report, null, 2),
);
console.log(
  JSON.stringify({
    uploaded: true,
    private: true,
    files: uploads.length,
    ownerReviewRequired: true,
    published: false,
  }),
);
