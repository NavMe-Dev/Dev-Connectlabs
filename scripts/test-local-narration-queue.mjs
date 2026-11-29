import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { mkdtemp, rm, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLocalNarrationStaging } from "./lib/local-narration-staging.mjs";
import {
  createLocalNarrationQueue,
  NARRATION_LANGUAGES,
} from "./lib/local-narration-queue.mjs";
import { createDiskNarrationStorage } from "./lib/local-narration-storage.mjs";
import { runGenerationUnit } from "../supabase/functions/_shared/guided-tour-generation-worker.ts";
import { verifyMp3Audio } from "../supabase/functions/_shared/guided-tour-media-core.ts";
import { captionsToWebVtt } from "./lib/local-narration-speech.mjs";
const root = await mkdtemp(join(tmpdir(), "connectlabs-local-queue-"));
const staging = await openLocalNarrationStaging({
  dataDir: join(root, "database"),
});
const { db, tourId, stopId, owner } = staging;
const queue = createLocalNarrationQueue({ db });
const storage = createDiskNarrationStorage({ db, root: join(root, "storage") });
const sha = (text) => createHash("sha256").update(text).digest("hex");
const originalStop = JSON.parse(
  await readFile(
    new URL("../tests/fixtures/local-narration-stop.json", import.meta.url),
    "utf8",
  ),
);
const source = originalStop.tracks["en-US"];
const audio = new Uint8Array(
  await readFile(
    new URL("../tests/fixtures/narration-tone.mp3", import.meta.url),
  ),
);
const measured = verifyMp3Audio(audio);
const checks = [];
let synthesisCalls = 0,
  failOnce = false;
const initialVersions = (
  await db.query(
    "select id,document from public.guided_tour_versions order by id",
  )
).rows;
const payload = () => ({
  tour_id: tourId,
  actor_id: owner,
  stop_id: stopId,
  source_hash: sha(source.narration),
  voices: ["female", "male"],
  request_id: randomUUID(),
});
const deps = {
  enabled: () => true,
  rpc: queue.rpc,
  current: queue.current,
  existing: queue.existing,
  checkpoint: queue.checkpoint,
  upload: storage.upload,
  speechLimit: 1000000,
  translationLimit: 1000000,
  validateScript: (text) => assert.ok(text.trim()),
  translate: async (original) =>
    Object.fromEntries(
      NARRATION_LANGUAGES.map((lang) => [
        lang,
        lang === "en-US"
          ? original
          : {
              title: "C-3",
              description: "",
              audioDescription: "",
              narration: `${lang} controlled queue fixture.`,
            },
      ]),
    ),
  synthesize: async (script) => {
    synthesisCalls++;
    if (failOnce) {
      failOnce = false;
      throw new Error("Invalid fixture synthesis result.");
    }
    const captions = [{ startMs: 0, endMs: measured.durationMs, text: script }];
    return {
      audio,
      captions,
      durationMs: measured.durationMs,
      webvtt: captionsToWebVtt(captions),
      voiceName: "queue-fixture",
      provider: "local-chatterbox",
      license: {
        status: "review_required",
        evidence: "Isolated fixture, not a commercial voice approval.",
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
try {
  const first = await queue.enqueue(payload());
  const repeated = await queue.enqueue(payload());
  assert.equal(repeated.job.id, first.job.id);
  assert.equal(repeated.reused, true);
  assert.equal((await queue.status(tourId, owner))[0].status, "queued");
  await assert.rejects(
    queue.status(tourId, "22222222-2222-4222-8222-222222222222"),
    /permission/i,
  );
  checks.push(
    "Offline queue persists; duplicate requests reuse one row; outsider controls/status denied.",
  );
  const claim = await queue.rpc("claim");
  assert.equal(await queue.rpc("claim"), null);
  await queue.rpc("start", {
    job_id: claim.id,
    lease_token: claim.lease_token,
    unit: "translate",
    characters: 1,
    daily_limit: 1000000,
  });
  await queue.control("cancel", {
    tour_id: tourId,
    actor_id: owner,
    job_id: claim.id,
  });
  await assert.rejects(queue.checkpoint(claim), /lease unavailable/i);
  assert.equal((await queue.status(tourId, owner))[0].cancelled, true);
  queue.release();
  checks.push(
    "One global lease; cancellation revokes it and prevents stale registration.",
  );
  const job = await queue.enqueue(payload());
  assert.notEqual(job.job.id, claim.id);
  for (let i = 0; i < 15; i++) assert.equal(await unit(), true);
  assert.equal(await unit(), false);
  const media = (
    await db.query("select * from public.guided_tour_media where tour_id=$1", [
      tourId,
    ])
  ).rows;
  assert.equal(media.length, 14);
  assert.equal(synthesisCalls, 14);
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.guided_tour_translations tr join public.guided_tour_stops s on s.id=tr.stop_id join public.guided_tours t on t.draft_version_id=s.version_id where t.id=$1",
        [tourId],
      )
    ).rows[0].n,
    7,
  );
  for (const asset of media) {
    assert.equal(asset.provider, "local-chatterbox");
    assert.equal(asset.license.status, "review_required");
    assert.match(asset.license.captions_storage_path, /\.vtt$/);
    assert.match(
      (
        await storage.read(
          "guided-tour-drafts",
          asset.license.captions_storage_path,
        )
      ).toString(),
      /^WEBVTT/,
    );
  }
  const doc = (
    await db.query(
      "select v.document from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id where t.id=$1",
      [tourId],
    )
  ).rows[0].document;
  assert.deepEqual(
    doc.resolved_stops[0].cameraSequence,
    originalStop.cameraSequence,
  );
  assert.deepEqual(doc.resolved_stops[0].viewpoint, originalStop.viewpoint);
  for (const version of initialVersions)
    assert.deepEqual(
      (
        await db.query(
          "select document from public.guided_tour_versions where id=$1",
          [version.id],
        )
      ).rows[0].document,
      version.document,
    );
  checks.push(
    "Real existing SQL saves seven scripts and fourteen fixture recordings with raw WebVTT/JSON; prior versions and C-3 360-degree sequence preserved.",
  );
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        owner,
      ]);
      return tx.query("select public.guided_tour_review_media($1,true,$2,$3)", [
        media[0].id,
        media[0].checksum,
        media[0].script_sha256,
      ]);
    }),
    /rights|permitted|verified/i,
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
        "select published_version_id from public.guided_tours where id=$1",
        [tourId],
      )
    ).rows[0].published_version_id,
    null,
  );
  checks.push(
    "Existing SQL rejects approval for review-required voices; no review approval or tour publication is automatic.",
  );
  const regenPayload = {
    tour_id: tourId,
    actor_id: owner,
    stop_id: stopId,
    source_hash: sha(source.narration),
    language: "fr-FR",
    voice: "female",
    request_id: randomUUID(),
  };
  const selected = await queue.regenerate(regenPayload);
  assert.equal(selected.job.total_units, 2);
  assert.equal((await queue.regenerate(regenPayload)).job.id, selected.job.id);
  await unit();
  assert.equal(synthesisCalls, 15);
  assert.equal(
    (
      await db.query(
        "select count(*)::int as n from public.guided_tour_media where tour_id=$1",
        [tourId],
      )
    ).rows[0].n,
    15,
  );
  checks.push(
    "Selected regeneration creates one new requested recording and deduplicates its request ID.",
  );
  const failed = await queue.regenerate({
    ...regenPayload,
    language: "pt-BR",
    voice: "male",
    request_id: randomUUID(),
  });
  failOnce = true;
  await unit();
  assert.equal(
    (await queue.status(tourId, owner)).find(
      (item) => item.id === failed.job.id,
    ).status,
    "needs_attention",
  );
  await queue.control("retry", {
    tour_id: tourId,
    actor_id: owner,
    job_id: failed.job.id,
  });
  const interrupted = await queue.rpc("claim");
  await queue.rpc("start", {
    job_id: interrupted.id,
    lease_token: interrupted.lease_token,
    unit: "pt-BR:male",
    characters: 1,
    daily_limit: 1000000,
  });
  await db.query(
    "update spatial_private.guided_tour_generation_jobs set lease_until=now()-interval '1 second' where id=$1",
    [interrupted.id],
  );
  const resumed = await queue.rpc("claim");
  assert.equal(resumed.id, interrupted.id);
  assert.notEqual(resumed.lease_token, interrupted.lease_token);
  await queue.rpc("fail", {
    job_id: resumed.id,
    lease_token: resumed.lease_token,
    error: "Intentional retry test checkpoint.",
  });
  queue.release();
  await queue.control("retry", {
    tour_id: tourId,
    actor_id: owner,
    job_id: resumed.id,
  });
  await unit();
  checks.push(
    "Failed local units resume safely; expired local leases recover with new tokens and cached progress.",
  );
  const partial = await queue.regenerate({
    ...regenPayload,
    language: "ja-JP",
    request_id: randomUUID(),
  });
  let failPlaybackUpload = true;
  const countBefore = (
    await db.query("select count(*)::int as n from public.guided_tour_media")
  ).rows[0].n;
  deps.upload = async (bucket, ...args) => {
    if (bucket === "guided-tour-published" && failPlaybackUpload) {
      failPlaybackUpload = false;
      throw new Error("Injected interruption after registration.");
    }
    return storage.upload(bucket, ...args);
  };
  await unit();
  assert.equal(
    (await queue.status(tourId, owner)).find((job) => job.id === partial.job.id)
      .status,
    "queued",
  );
  assert.equal(
    (await db.query("select count(*)::int as n from public.guided_tour_media"))
      .rows[0].n,
    countBefore + 1,
  );
  await db.query(
    "update spatial_private.guided_tour_generation_jobs set billable_units=(select jsonb_agg(u-'next_retry_at') from jsonb_array_elements(billable_units) u) where id=$1",
    [partial.job.id],
  );
  await unit();
  assert.equal(
    (await queue.status(tourId, owner)).find((job) => job.id === partial.job.id)
      .status,
    "completed",
  );
  assert.equal(
    (await db.query("select count(*)::int as n from public.guided_tour_media"))
      .rows[0].n,
    countBefore + 1,
  );
  deps.upload = storage.upload;
  checks.push(
    "An interruption after media registration resumes the same immutable asset without duplicate rows or a unique-path failure.",
  );
  const future = await queue.regenerate({
    ...regenPayload,
    request_id: randomUUID(),
  });
  await db.query(
    'update spatial_private.guided_tour_generation_jobs set status=\'needs_attention\',billable_units=billable_units||\'[ {"unit":"speech","kind":"speech","characters":1} ]\'::jsonb where id=$1',
    [future.job.id],
  );
  await assert.rejects(
    queue.control("retry", {
      tour_id: tourId,
      actor_id: owner,
      job_id: future.job.id,
    }),
    /usage review/i,
  );
  checks.push(
    "Unknown or potentially paid reservations cannot use free local retry recovery.",
  );
  const report = {
    tested_at: new Date().toISOString(),
    passed: checks.length,
    checks,
    scope:
      "Actual isolated application SQL and file transport; tone/translation fixtures only for queue controls. This is not live narration or hosted Supabase QA.",
    production_mutations: 0,
    migrations_added: 0,
  };
  await mkdir("artifacts/guided-tour-local-narration", { recursive: true });
  await writeFile(
    "artifacts/guided-tour-local-narration/queue-control-qa.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(error.message);
  if (error.query) console.error(error.query.slice(0, 250));
  process.exitCode = 1;
} finally {
  await db.close();
  await rm(root, { recursive: true, force: true });
}
