import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLocalNarrationStaging } from "./lib/local-narration-staging.mjs";
import { createLocalNarrationQueue } from "./lib/local-narration-queue.mjs";
import { createDiskNarrationStorage } from "./lib/local-narration-storage.mjs";
import { runGenerationUnit } from "../supabase/functions/_shared/guided-tour-generation-worker.ts";
import { verifyMp3Audio } from "../supabase/functions/_shared/guided-tour-media-core.ts";
import { captionsToWebVtt } from "./lib/local-narration-speech.mjs";

// Real isolated application SQL + MP3 bytes. Fixture speech never claims to be
// real generated narration; production synthesis is verified separately.
const directory = await mkdtemp(join(tmpdir(), "connectlabs-english-queue-"));
const { db, tourId, stopId, owner } = await openLocalNarrationStaging({
  dataDir: join(directory, "db"),
});
// Use the pinned production driver's real JSON serializers at the PGlite wire
// boundary. PGlite's default preserves pre-encoded strings, while Postgres.js4
// serializes every server-typed jsonb value, exposing accidental double encoding.
const { types: postgresTypes } = await import(
  new URL("types.js", import.meta.resolve("postgres"))
);
const productionSerializers = {
  25: postgresTypes.string.serialize,
  114: postgresTypes.json.serialize,
  3802: postgresTypes.json.serialize,
};
const typedConnection = (connection) => ({
  query: (sql, values = []) =>
    connection.query(sql, values, { serializers: productionSerializers }),
  transaction: (fn) => connection.transaction((tx) => fn(typedConnection(tx))),
});
const queue = createLocalNarrationQueue({ db: typedConnection(db) });
const storage = createDiskNarrationStorage({
  db,
  root: join(directory, "storage"),
});
const sha = (text) => createHash("sha256").update(text).digest("hex");
const audio = new Uint8Array(
  await readFile(
    new URL("../tests/fixtures/narration-tone.mp3", import.meta.url),
  ),
);
const durationMs = verifyMp3Audio(audio).durationMs;
let synthesis = 0,
  translation = 0,
  failUpload = false;
const deps = {
  enabled: () => true,
  rpc: queue.rpc,
  current: queue.current,
  existing: queue.existing,
  checkpoint: queue.checkpoint,
  speechLimit: 1000000,
  translationLimit: 1000000,
  validateScript: (script) => assert.ok(script.trim()),
  translate: async () => {
    translation++;
    throw new Error("Translation must never run.");
  },
  upload: async (...args) => {
    if (failUpload) {
      failUpload = false;
      throw new Error("Temporary Storage upload failure.");
    }
    return storage.upload(...args);
  },
  synthesize: async (script, language, voice) => {
    synthesis++;
    assert.equal(language, "en-US");
    assert.equal(voice, "female");
    const captions = [{ startMs: 0, endMs: durationMs, text: script }];
    return {
      audio,
      captions,
      durationMs,
      webvtt: captionsToWebVtt(captions),
      provider: "local-chatterbox",
      voiceName: "isolated-fixture",
      license: {
        status: "permitted",
        evidence:
          "Isolated synthetic test receipt, not production rights or listening approval.",
      },
    };
  },
};
const unit = async () => {
  try {
    return await runGenerationUnit(deps);
  } finally {
    queue.release();
  }
};
const snapshot = async () =>
  (
    await db.query(
      "select t.draft_revision,v.document from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id where t.id=$1",
      [tourId],
    )
  ).rows[0];
let document = (await snapshot()).document;
const originalTracks = structuredClone(document.resolved_stops[0].tracks);
const input = (
  script = document.resolved_stops[0].tracks["en-US"].narration,
) => ({
  tour_id: tourId,
  actor_id: owner,
  stop_id: stopId,
  source_hash: sha(script),
  language: "en-US",
  voice: "female",
  request_id: randomUUID(),
});
const status = async (id) =>
  (await queue.status(tourId, owner)).find((job) => job.id === id);
const checks = [];
try {
  const encoded = JSON.stringify({ job_id: "test-lease" });
  const wrongType = await db.query(
    "select jsonb_typeof($1::jsonb) as shape",
    [encoded],
    { serializers: productionSerializers },
  );
  const rightType = await db.query(
    "select jsonb_typeof($1::text::jsonb) as shape",
    [encoded],
    { serializers: productionSerializers },
  );
  assert.equal(wrongType.rows[0].shape, "string");
  assert.equal(rightType.rows[0].shape, "object");
  checks.push(
    "Pinned Postgres.js serializers reproduce JSONB double encoding; text bindings preserve structured job payloads through the actual SQL type boundary.",
  );
  const sync = await queue.syncSavedDescriptions();
  assert.equal(sync.queued, 1);
  assert.equal((await queue.syncSavedDescriptions()).queued, 0);
  const first = await queue.generate(input());
  const duplicate = await queue.generate(input());
  assert.equal(duplicate.job.id, first.job.id);
  await assert.rejects(
    queue.generate({ ...input(), source_hash: "a".repeat(64) }),
    /Save the current/,
  );
  await assert.rejects(
    queue.generate({ ...input(), actor_id: randomUUID() }),
    /permission/,
  );
  assert.equal(first.job.total_units, 2);
  assert.equal(first.job.completed_units, 1);
  assert.equal(await unit(), true);
  assert.equal(await unit(), false);
  assert.equal((await status(first.job.id)).status, "completed");
  assert.equal(synthesis, 1);
  assert.equal(translation, 0);
  assert.deepEqual(
    (await snapshot()).document.resolved_stops[0].tracks,
    originalTracks,
  );
  checks.push(
    "One saved English female job; concurrent-save duplicates share it; outsider and unsaved source denied; no translation or localization mutation.",
  );
  const media = (
    await db.query("select * from public.guided_tour_media where tour_id=$1", [
      tourId,
    ])
  ).rows;
  assert.equal(media.length, 1);
  assert.equal(media[0].approval_status, "draft");
  assert.equal(media[0].script_sha256, first.job.source_hash);
  assert.match(
    (
      await storage.read(
        "guided-tour-drafts",
        media[0].license.captions_storage_path,
      )
    ).toString(),
    /^WEBVTT/,
  );
  assert.equal((await queue.syncSavedDescriptions()).inspected, 0);
  const reused = await queue.generate(input());
  assert.equal(reused.reused, true);
  assert.equal(reused.job.status, "completed");
  assert.equal(reused.job.assets["en-US:female"], media[0].id);
  assert.equal(await unit(), false);
  assert.equal(synthesis, 1);
  checks.push(
    "MP3, matching WebVTT/JSON, measured duration and exact script/content version stored; valid prior media reused even without a new worker run; approval remains pending.",
  );
  const regenerate = await queue.regenerate(input());
  assert.equal((await queue.regenerate(input())).job.id, regenerate.job.id);
  failUpload = true;
  await unit();
  assert.equal((await status(regenerate.job.id)).status, "queued");
  assert.match(
    (await status(regenerate.job.id)).error,
    /Retrying narration automatically/,
  );
  assert.equal(await unit(), false);
  await db.query(
    "update spatial_private.guided_tour_generation_jobs set billable_units=(select jsonb_agg(u-'next_retry_at') from jsonb_array_elements(billable_units) u) where id=$1",
    [regenerate.job.id],
  );
  await unit();
  assert.equal((await status(regenerate.job.id)).status, "completed");
  assert.equal((await status(regenerate.job.id)).error, null);
  checks.push(
    "Regenerate deduplicates requests; recoverable Storage failure retries automatically after backoff and completes without manual upload.",
  );
  const interrupted = await queue.regenerate(input());
  const oldLease = await queue.rpc("claim");
  await queue.rpc("start", {
    job_id: oldLease.id,
    lease_token: oldLease.lease_token,
    unit: "en-US:female",
    characters: 10,
    daily_limit: 1000000,
  });
  await db.query(
    "update spatial_private.guided_tour_generation_jobs set lease_until=now()-interval '1 second' where id=$1",
    [oldLease.id],
  );
  const recovered = await queue.rpc("claim");
  assert.equal(recovered.id, interrupted.job.id);
  assert.notEqual(recovered.lease_token, oldLease.lease_token);
  await assert.rejects(queue.checkpoint(oldLease), /lease unavailable/);
  const saved = await snapshot();
  document = structuredClone(saved.document);
  const edited = "A new saved description for this exact C-3 stop.";
  document.resolved_stops[0].tracks["en-US"].narration = edited;
  document.draft.stops[stopId].scripts["en-US"] = edited;
  const result = await db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      owner,
    ]);
    return (
      await tx.query(
        "select public.guided_tour_save_draft($1,$2,$3::jsonb,$4) as result",
        [tourId, saved.draft_revision, JSON.stringify(document), randomUUID()],
      )
    ).rows[0].result;
  });
  assert.equal(result.status, "saved");
  const current = await queue.generate(input(edited));
  assert.equal((await status(interrupted.job.id)).status, "stale");
  await assert.rejects(
    queue.checkpoint(recovered),
    /lease unavailable|content changed/,
  );
  queue.release();
  await unit();
  assert.equal((await status(current.job.id)).status, "completed");
  const latest = (
    await db.query(
      "select * from public.guided_tour_media where script_sha256=$1",
      [sha(edited)],
    )
  ).rows;
  assert.equal(latest.length, 1);
  assert.equal(latest[0].approval_status, "draft");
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
        "select published_version_id from public.guided_tours where id=$1",
        [tourId],
      )
    ).rows[0].published_version_id,
    null,
  );
  checks.push(
    "Expired free local leases resume; new saved description revokes older lease; only current script gets new media; no automatic approval or publication.",
  );
  const exhausted = await queue.regenerate(input(edited));
  deps.upload = async () => {
    throw new Error("Temporary network Storage failure.");
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    assert.equal(await unit(), true);
    const failed = await status(exhausted.job.id);
    assert.equal(failed.status, attempt < 3 ? "queued" : "needs_attention");
    if (attempt < 3)
      await db.query(
        "update spatial_private.guided_tour_generation_jobs set billable_units=(select jsonb_agg(u-'next_retry_at') from jsonb_array_elements(billable_units) u) where id=$1",
        [exhausted.job.id],
      );
  }
  assert.equal((await queue.syncSavedDescriptions()).queued, 0);
  assert.equal((await queue.generate(input(edited))).job.id, exhausted.job.id);
  const manual = await queue.regenerate(input(edited));
  assert.notEqual(manual.job.id, exhausted.job.id);
  assert.equal((await status(exhausted.job.id)).status, "stale");
  checks.push(
    "Automatic retry is bounded to three attempts; reopening does not create an endless retry loop; explicit Regenerate can recover after the retry budget is exhausted.",
  );
  // Production descriptions can share a saved document with megabyte-sized
  // image thumbnails. Exercise the real SQL transport boundary and measure
  // query receipts so a full-document/stop fetch fails this regression test.
  const large = await snapshot();
  const thumbnail = `data:image/png;base64,${"A".repeat(750000)}`;
  large.document.resolved_stops[0].thumbnailDataUrl = thumbnail;
  large.document.draft.stops[stopId].thumbnailDataUrl = thumbnail;
  assert.equal(
    (
      await db.transaction(async (tx) => {
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
          owner,
        ]);
        return (
          await tx.query(
            "select public.guided_tour_save_draft($1,$2,$3::jsonb,$4) as result",
            [
              tourId,
              large.draft_revision,
              JSON.stringify(large.document),
              randomUUID(),
            ],
          )
        ).rows[0].result;
      })
    ).status,
    "saved",
  );
  const receipts = [];
  const projectConnection = (connection) => ({
    query: async (...args) => {
      const result = await connection.query(...args);
      receipts.push(Buffer.byteLength(JSON.stringify(result.rows)));
      return result;
    },
    transaction: (fn) =>
      connection.transaction((tx) => fn(projectConnection(tx))),
  });
  const projected = createLocalNarrationQueue({
    db: projectConnection(typedConnection(db)),
  });
  const selected = await projected.current({
    tour_id: tourId,
    stop_id: stopId,
  });
  assert.equal(selected.tracks["en-US"].narration, edited);
  await assert.rejects(
    projected.current({ tour_id: tourId, stop_id: "removed-stop" }),
    /Saved stop unavailable/,
  );
  const another = await projected.generate(input(edited));
  assert.equal(another.job.id, manual.job.id);
  assert.ok(
    receipts.every((size) => size < 20000),
    `Queue SQL receipt included image data: ${Math.max(...receipts)} bytes`,
  );
  checks.push(
    "Saved documents with large embedded thumbnails return only selected track data across the worker and generation SQL boundary.",
  );
  console.log(
    JSON.stringify(
      {
        passed: checks.length,
        checks,
        synthesisFixtureCalls: synthesis,
        translationCalls: translation,
        productionWrites: 0,
        migrationsAdded: 0,
      },
      null,
      2,
    ),
  );
} finally {
  await db.close();
  await rm(directory, { recursive: true, force: true });
}
