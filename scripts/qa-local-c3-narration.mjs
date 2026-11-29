import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { openLocalNarrationStaging } from "./lib/local-narration-staging.mjs";
import { createLocalNarrationQueue } from "./lib/local-narration-queue.mjs";
import { createDiskNarrationStorage } from "./lib/local-narration-storage.mjs";
import { createNarrationTranslator } from "./lib/spatial-narration-translation.mjs";
import { createLocalNarrationSpeech } from "./lib/local-narration-speech.mjs";
import { runGenerationUnit } from "../supabase/functions/_shared/guided-tour-generation-worker.ts";
const directory = resolve("artifacts/guided-tour-local-narration");
const data = resolve(".cache/local-narration/c3-acceptance");
await mkdir(data, { recursive: true });
const staging = await openLocalNarrationStaging({
  dataDir: resolve(data, "database"),
});
const { db, tourId, stopId, owner } = staging;
const queue = createLocalNarrationQueue({ db });
const storage = createDiskNarrationStorage({
  db,
  root: resolve(data, "storage"),
});
const translator = await createNarrationTranslator();
const speech = await createLocalNarrationSpeech({
  allowUnreviewedDraftVoices: true,
});
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
let speechCalls = 0;
const progress = [];
try {
  const original = JSON.parse(
    await readFile(resolve(directory, "c3-stop.json"), "utf8"),
  );
  const expected = JSON.parse(
    await readFile(resolve(directory, "c3-translations.json"), "utf8"),
  );
  assert.equal(
    expected.provider,
    "existing-authored-draft",
    "Run final authored-script sample generation first.",
  );
  const before = (
    await db.query(
      "select id,document from public.guided_tour_versions order by id",
    )
  ).rows;
  const queued = await queue.enqueue({
    tour_id: tourId,
    actor_id: owner,
    stop_id: stopId,
    source_hash: sha(original.tracks["en-US"].narration),
    voices: ["female", "male"],
    request_id: randomUUID(),
  });
  let deadline = Date.now() + 20 * 60_000;
  while (Date.now() < deadline) {
    const job = (await queue.status(tourId, owner)).find(
      (item) => item.id === queued.job.id,
    );
    progress.push({
      status: job.status,
      completed: job.completed_units,
      total: job.total_units,
    });
    if (job.status === "completed") break;
    if (["failed", "needs_attention", "stale"].includes(job.status))
      throw new Error(job.error || "Actual C-3 pipeline stopped.");
    await runGenerationUnit({
      enabled: () => true,
      rpc: queue.rpc,
      current: queue.current,
      existing: queue.existing,
      checkpoint: queue.checkpoint,
      upload: storage.upload,
      speechLimit: 1000000,
      translationLimit: 1000000,
      speechCharacters: (script) => Array.from(script).length,
      validateScript(script) {
        if (!script.trim() || script.length > 5000)
          throw new Error("Invalid local narration length.");
      },
      translate: (source) => translator.translate(source),
      synthesize: async (script, language, voice) => {
        speechCalls++;
        // Same generation identity as the separately executed fresh-model test.
        // This deliberately verifies generate-once cache reuse, not new inference.
        return speech.synthesize(script, language, voice, {
          regenerateKey: `c3-authored-local-v1:${language}:${voice}`,
        });
      },
    });
    queue.release();
  }
  const final = (await queue.status(tourId, owner)).find(
    (item) => item.id === queued.job.id,
  );
  assert.equal(final.status, "completed");
  assert.equal(final.completed_units, 15);
  const media = (
    await db.query(
      "select * from public.guided_tour_media where tour_id=$1 order by language_code,voice_profile",
      [tourId],
    )
  ).rows;
  assert.equal(media.length, 14);
  const saved = (
    await db.query(
      "select v.document from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id where t.id=$1",
      [tourId],
    )
  ).rows[0].document;
  const translations = (
    await db.query(
      "select tr.* from public.guided_tour_translations tr join public.guided_tour_stops s on s.id=tr.stop_id join public.guided_tours t on t.draft_version_id=s.version_id where t.id=$1 order by tr.language_code",
      [tourId],
    )
  ).rows;
  assert.equal(translations.length, 7);
  for (const track of translations)
    assert.equal(
      track.narration_script,
      expected.tracks[track.language_code].narration,
    );
  for (const asset of media) {
    assert.equal(
      asset.script_sha256,
      sha(expected.tracks[asset.language_code].narration),
    );
    assert.equal(asset.license.status, "review_required");
    const bytes = await storage.read(asset.storage_bucket, asset.storage_path);
    assert.equal(sha(bytes), asset.checksum);
    const vtt = await storage.read(
      "guided-tour-drafts",
      asset.license.captions_storage_path,
    );
    assert.match(vtt.toString(), /^WEBVTT/);
    assert.ok(asset.file_verified_at);
    assert.ok(asset.playback_validated_at);
    assert.notEqual(asset.approval_status, "approved");
  }
  assert.deepEqual(
    saved.resolved_stops[0].cameraSequence,
    original.cameraSequence,
  );
  assert.deepEqual(saved.resolved_stops[0].viewpoint, original.viewpoint);
  for (const old of before)
    assert.deepEqual(
      (
        await db.query(
          "select document from public.guided_tour_versions where id=$1",
          [old.id],
        )
      ).rows[0].document,
      old.document,
    );
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.guided_tour_reviews",
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.guided_tour_versions where manifest is not null",
      )
    ).rows[0].n,
    0,
  );
  const report = {
    tested_at: new Date().toISOString(),
    scope:
      "Actual Chatterbox-generated MP3/WebVTT bytes through the existing queue, SQL materializer and immutable local Storage transport. SQL/RLS are real; hosted Auth and Storage are not exercised.",
    passed: true,
    tour_id: tourId,
    stop_id: stopId,
    source_narration_sha256: sha(original.tracks["en-US"].narration),
    translation_rows: translations.length,
    media_rows: media.length,
    raw_webvtt_files: media.length,
    json_caption_files: media.length,
    audio_bytes: media.reduce(
      (sum, asset) => sum + Number(asset.byte_length),
      0,
    ),
    speech_adapter_calls: speechCalls,
    storage_phase_model_loads: speech.status().modelLoads,
    progress,
    camera_sequence_preserved: true,
    viewpoint_preserved: true,
    prior_versions_preserved: true,
    voice_rights_status: "review_required",
    native_language_review_completed: false,
    approved_reviews: 0,
    published_tours: 0,
    hosted_writes: 0,
    paid_api_requests: 0,
    local_persistence_directory: data,
    recordings: media.map((asset) => ({
      id: asset.id,
      language: asset.language_code,
      voice: asset.voice_profile,
      bytes: asset.byte_length,
      duration_ms: asset.duration_ms,
      checksum: asset.checksum,
      storage_path: asset.storage_path,
      vtt_path: asset.license.captions_storage_path,
    })),
  };
  await writeFile(
    resolve(directory, "c3-local-pipeline-qa.json"),
    JSON.stringify(report, null, 2),
  );
  await writeFile(
    resolve(data, "review-state.json"),
    JSON.stringify(
      { tourId, stopId, owner, scope: "isolated fixture identities only" },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      passed: true,
      translation_rows: translations.length,
      media_rows: media.length,
      storage_model_loads: report.storage_phase_model_loads,
      bytes: report.audio_bytes,
      hosted_writes: 0,
    }),
  );
} catch (error) {
  console.error(error.message);
  if (error.query) console.error(error.query.slice(0, 200));
  process.exitCode = 1;
} finally {
  await translator.close();
  await speech.close();
  await db.close();
}
