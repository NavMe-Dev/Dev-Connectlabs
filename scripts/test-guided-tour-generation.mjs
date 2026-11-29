import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import {
  createGuidedTourTestDatabase,
  seedGuidedTourTestDatabase,
  GUIDED_TOUR_STAGING_IDS as ids,
} from "./lib/guided-tour-test-db.mjs";
import { runGenerationUnit } from "../supabase/functions/_shared/guided-tour-generation-worker.ts";
import { verifyMp3Audio } from "../supabase/functions/_shared/guided-tour-media-core.ts";

// Actual application SQL/transactions and orchestration. Auth and Storage are
// isolated service shims; provider output is a local tone, never paid synthesis.
const db = await createGuidedTourTestDatabase();
const hash = (value) => createHash("sha256").update(value).digest("hex");
const tone = new Uint8Array(
  await readFile(
    new URL("../tests/fixtures/narration-tone.mp3", import.meta.url),
  ),
);
const measured = verifyMp3Audio(tone);
const languages = ["en-US", "es-US", "fr-FR", "ar", "zh-CN", "ja-JP", "pt-BR"];
const localized = {
  "es-US": ["Sala C-3", "Bienvenidos a C-3."],
  "fr-FR": ["Salle C-3", "Bienvenue à C-3."],
  ar: ["الغرفة C-3", "مرحبًا بكم في C-3."],
  "zh-CN": ["C-3 房间", "欢迎来到 C-3。"],
  "ja-JP": ["C-3 の部屋", "C-3 へようこそ。"],
  "pt-BR": ["Sala C-3", "Bem-vindo ao C-3."],
};
let translationCalls = 0;
let synthesisCalls = 0;
let synthesisFailure = false;
const uploads = new Map();
const checks = [];

async function queryAs(role, actor, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    await tx.query(
      "select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role',$2,true)",
      [actor || "", role],
    );
    return tx.query(sql, params);
  });
}
async function generation(action, payload = {}) {
  const result = await queryAs(
    "service_role",
    "",
    "select public.guided_tour_generation($1,$2::jsonb) as result",
    [action, JSON.stringify(payload)],
  );
  return result.rows[0].result;
}
async function queryModernService(sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role service_role");
    await tx.query(
      "select set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','',true),set_config('request.jwt.claims',$1,true)",
      [JSON.stringify({ role: "service_role" })],
    );
    return tx.query(sql, params);
  });
}
async function generationModern(action, payload = {}) {
  const result = await queryModernService(
    "select public.guided_tour_generation($1,$2::jsonb) as result",
    [action, JSON.stringify(payload)],
  );
  return result.rows[0].result;
}
async function savedDocument(tourId) {
  const result = await db.query(
    "select v.document,t.draft_revision from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id where t.id=$1",
    [tourId],
  );
  return result.rows[0];
}
async function save(tourId, document) {
  const { draft_revision: revision } = await savedDocument(tourId);
  const result = await queryAs(
    "authenticated",
    ids.owner,
    "select public.guided_tour_save_draft($1,$2,$3::jsonb,$4) as result",
    [tourId, revision, JSON.stringify(document), randomUUID()],
  );
  assert.equal(result.rows[0].result.status, "saved");
}
async function enqueue(
  tourId,
  script,
  voices = ["female", "male"],
  requestId = randomUUID(),
) {
  return generation("enqueue", {
    actor_id: ids.owner,
    tour_id: tourId,
    stop_id: "C-3",
    source_hash: hash(script),
    voices,
    request_id: requestId,
  });
}
const dependencies = {
  enabled: () => true,
  rpc: generation,
  current: async (job) => {
    const { document } = await savedDocument(job.tour_id);
    return {
      buildingId: ids.building,
      tracks: document.resolved_stops.find((stop) => stop.id === job.stop_id)
        .tracks,
    };
  },
  translate: async (source) => {
    translationCalls += 1;
    return Object.fromEntries(
      languages.map((language) => [
        language,
        language === "en-US"
          ? source
          : {
              title: localized[language][0],
              narration: localized[language][1],
              description: "",
              audioDescription: "",
            },
      ]),
    );
  },
  synthesize: async (script) => {
    synthesisCalls += 1;
    if (synthesisFailure)
      throw new Error("Injected provider timeout after billable reservation");
    return {
      audio: tone,
      captions: [{ startMs: 0, endMs: measured.durationMs, text: script }],
      durationMs: measured.durationMs,
      voiceName: "isolated-tone-fixture",
    };
  },
  existing: async (job, language, voice, scriptHash) => {
    const result = await db.query(
      "select id from public.guided_tour_media where tour_id=$1 and stable_stop_id=$2 and language_code=$3 and voice_profile=$4 and script_sha256=$5 and media_type='audio/mpeg' and revoked_at is null and approval_status<>'rejected' and file_verified_at is not null and playback_validated_at is not null order by created_at desc limit 1",
      [job.tour_id, job.stop_id, language, voice, scriptHash],
    );
    return result.rows[0] || null;
  },
  upload: async (bucket, path, bytes, mime) => {
    const key = `${bucket}/${path}`;
    if (uploads.has(key)) assert.deepEqual(uploads.get(key).bytes, bytes);
    uploads.set(key, { bytes, mime });
    await db.query(
      "insert into storage.objects(bucket_id,name,metadata) select $1,$2,$3::jsonb where not exists(select 1 from storage.objects where bucket_id=$1 and name=$2)",
      [bucket, path, JSON.stringify({ mimetype: mime, size: bytes.length })],
    );
  },
  speechLimit: 1000000,
  translationLimit: 1000000,
};

try {
  await seedGuidedTourTestDatabase(db);
  const created = await queryAs(
    "authenticated",
    ids.owner,
    "select public.guided_tour_create($1,$2,$3,$4) as result",
    [ids.scan, ids.model, "C-3 generation QA", randomUUID()],
  );
  const tourId = created.rows[0].result.tour_id;
  const english = {
    title: "C-3",
    description: "",
    narration: "Welcome to C-3.",
    audioDescription: "",
    captions: [],
    cues: [],
    storagePath: "",
    durationMs: 0,
  };
  const view = {
    buildingId: ids.building,
    scanId: ids.scan,
    modelId: ids.model,
    floorId: ids.floor,
    sweepId: "fixture-sweep",
    rotationX: 5,
    rotationY: 45,
    positionX: 1,
    positionY: 2,
    positionZ: 3,
  };
  const cameraSequence = {
    movementType: "static",
    points: [
      {
        id: "primary",
        name: "C-3",
        viewpoint: view,
        reviewed: true,
        holdMs: 0,
        transition: "smooth",
      },
    ],
    actions: [
      {
        id: "arrival",
        type: "navigate",
        pointId: "primary",
        transition: "smooth",
      },
    ],
  };
  const initialDocument = {
    format: "connectlabs-guided-tour-server-draft",
    version: 1,
    draft: {
      itinerary: "custom",
      order: ["C-3"],
      stops: {
        "C-3": { scripts: { "en-US": english.narration }, viewpoint: view },
      },
      customStops: {
        "C-3": {
          id: "C-3",
          title: "C-3",
          scripts: { "en-US": english.narration },
        },
      },
      preservedFutureField: { intact: true },
    },
    resolved_stops: [
      {
        id: "C-3",
        ...view,
        viewpoint: view,
        source: { type: "captured_viewpoint" },
        locationReviewed: true,
        tracks: { "en-US": english },
        cameraSequence,
        media: {},
      },
    ],
  };
  async function scenarioTour(script) {
    const response = await queryAs(
      "authenticated",
      ids.owner,
      "select public.guided_tour_create($1,$2,$3,$4) as result",
      [
        ids.scan,
        ids.model,
        "Isolated generation failure scenario",
        randomUUID(),
      ],
    );
    const id = response.rows[0].result.tour_id;
    const document = structuredClone(initialDocument);
    document.resolved_stops[0].tracks["en-US"].narration = script;
    document.draft.stops["C-3"].scripts["en-US"] = script;
    await save(id, document);
    return id;
  }
  await save(tourId, initialDocument);
  const originalVersions = (
    await db.query(
      "select id,document from public.guided_tour_versions where tour_id=$1 order by version_number",
      [tourId],
    )
  ).rows;

  for (const role of ["anon", "authenticated"]) {
    await assert.rejects(
      queryAs(
        role,
        ids.owner,
        "select public.guided_tour_generation('claim','{}')",
      ),
      /permission denied/,
    );
    await assert.rejects(
      queryAs(
        role,
        ids.owner,
        "select * from spatial_private.guided_tour_generation_jobs",
      ),
      /permission denied/,
    );
  }
  await assert.rejects(
    generation("status", { actor_id: ids.outsider, tour_id: tourId }),
    /Tour unavailable/,
  );
  checks.push(
    "Queue/RPC inaccessible to anonymous and authenticated callers; current owner authorization checked for service requests",
  );

  const requestId = randomUUID();
  const queued = await generationModern("enqueue", {
    actor_id: ids.owner,
    tour_id: tourId,
    stop_id: "C-3",
    source_hash: hash(english.narration),
    voices: ["female", "male"],
    request_id: requestId,
  });
  assert.equal(queued.reused, false);
  assert.equal(queued.job.total_units, 15);
  const modernStatus = await generationModern("status", {
    actor_id: ids.owner,
    tour_id: tourId,
  });
  assert.equal(modernStatus[0].id, queued.job.id);
  assert.equal(modernStatus[0].status, "queued");
  checks.push(
    "Modern PostgREST service role with JSON JWT claims and empty legacy role claim can enqueue and read owner-scoped job status",
  );
  const replay = await enqueue(
    tourId,
    english.narration,
    ["female", "male"],
    requestId,
  );
  const duplicate = await enqueue(tourId, english.narration);
  assert.equal(replay.job.id, queued.job.id);
  assert.equal(duplicate.job.id, queued.job.id);
  assert.equal(duplicate.reused, true);
  checks.push(
    "Repeated request IDs and concurrent equivalent requests reuse one durable job",
  );

  const firstLease = await generation("claim");
  assert.equal(firstLease.id, queued.job.id);
  assert.equal(await generation("claim"), null);
  await db.query(
    "update spatial_private.guided_tour_generation_jobs set lease_until=now()-interval '1 second' where id=$1",
    [firstLease.id],
  );
  await assert.rejects(
    generation("start", {
      job_id: firstLease.id,
      lease_token: firstLease.lease_token,
      unit: "translate",
      characters: 100,
      daily_limit: 1000000,
    }),
    /lease unavailable/,
  );
  checks.push(
    "Only one global lease can be claimed; expired leases cannot perform provider reservations and unstarted work is recovered",
  );

  for (let unit = 0; unit < 15; unit++)
    assert.equal(await runGenerationUnit(dependencies), true);
  assert.equal(await runGenerationUnit(dependencies), false);
  const job = (
    await generation("status", { actor_id: ids.owner, tour_id: tourId })
  )[0];
  assert.equal(job.status, "completed");
  assert.equal(job.completed_units, 15);
  assert.equal(translationCalls, 1);
  assert.equal(synthesisCalls, 14);
  const translations = (
    await db.query(
      "select tr.language_code,tr.narration_script from public.guided_tour_translations tr join public.guided_tour_stops s on s.id=tr.stop_id join public.guided_tours t on t.draft_version_id=s.version_id where t.id=$1 order by tr.language_code",
      [tourId],
    )
  ).rows;
  assert.equal(translations.length, 7);
  assert.deepEqual(
    translations.map((row) => row.language_code).sort(),
    languages.slice().sort(),
  );
  const media = (
    await db.query("select * from public.guided_tour_media where tour_id=$1", [
      tourId,
    ])
  ).rows;
  assert.equal(media.length, 14);
  for (const asset of media) {
    assert.equal(asset.media_type, "audio/mpeg");
    assert.equal(asset.approval_status, "draft");
    assert.ok(asset.file_verified_at && asset.playback_validated_at);
    assert.ok(uploads.has(`${asset.storage_bucket}/${asset.storage_path}`));
    assert.ok(
      uploads.has(
        `${asset.storage_bucket}/${asset.license.captions_storage_path}`,
      ),
    );
    assert.deepEqual(
      JSON.parse(
        new TextDecoder().decode(
          uploads.get(
            `${asset.storage_bucket}/${asset.license.captions_storage_path}`,
          ).bytes,
        ),
      ),
      asset.captions,
    );
  }
  checks.push(
    "One English source yields seven translation rows, fourteen verified MP3 rows, fourteen private audio files and fourteen caption files",
  );

  const receiptAsset = media[0];
  const receipt = {
    asset_id: receiptAsset.id,
    checksum: receiptAsset.checksum,
    byte_length: receiptAsset.byte_length,
    duration_ms: receiptAsset.duration_ms,
    mime_type: receiptAsset.media_type,
    playback_validated: true,
    verification_provider: "connectlabs-mp3-frames-v1",
    published_storage_bucket: receiptAsset.published_storage_bucket,
    published_storage_path: receiptAsset.published_storage_path,
  };
  const recordReceipt = (payload) =>
    queryModernService(
      "select public.guided_tour_record_verification('media',$1::jsonb) as result",
      [JSON.stringify(payload)],
    );
  assert.equal(
    (await recordReceipt(receipt)).rows[0].result.id,
    receiptAsset.id,
  );
  const missingProvider = { ...receipt };
  delete missingProvider.verification_provider;
  for (const invalid of [
    missingProvider,
    { ...receipt, verification_provider: null },
    { ...receipt, verification_provider: "connectlabs-wav-decoder-v1" },
    { ...receipt, verification_provider: "untrusted-mp3-verifier" },
  ])
    await assert.rejects(recordReceipt(invalid), /Verified bytes do not match/);
  assert.equal(
    (
      await db.query(
        "select verification_provider from public.guided_tour_media where id=$1",
        [receiptAsset.id],
      )
    ).rows[0].verification_provider,
    "connectlabs-mp3-frames-v1",
  );
  checks.push(
    "Existing MP3 receipt RPC accepts the exact trusted verifier under modern service claims and rejects missing, null, WAV or unknown verifier metadata without changing the asset",
  );

  const after = await savedDocument(tourId);
  assert.deepEqual(
    after.document.resolved_stops[0].cameraSequence,
    cameraSequence,
  );
  assert.deepEqual(after.document.resolved_stops[0].viewpoint, view);
  assert.deepEqual(
    after.document.draft.preservedFutureField,
    initialDocument.draft.preservedFutureField,
  );
  assert.deepEqual(
    (
      await db.query(
        "select id,document from public.guided_tour_versions where id=any($1::uuid[]) order by version_number",
        [originalVersions.map((version) => version.id)],
      )
    ).rows,
    originalVersions,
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
  assert.equal(
    (
      await db.query(
        "select count(*)::int as count from public.guided_tour_reviews where tour_id=$1",
        [tourId],
      )
    ).rows[0].count,
    0,
  );
  const reviewed = await queryAs(
    "authenticated",
    ids.owner,
    "select public.guided_tour_review_media($1,true,$2,$3) as result",
    [media[0].id, media[0].checksum, media[0].script_sha256],
  );
  assert.equal(reviewed.rows[0].result.approval_status, "approved");
  assert.equal(
    (
      await db.query(
        "select count(*)::int as count from public.guided_tour_reviews where tour_id=$1 and reviewed_by=$2 and approved",
        [tourId, ids.owner],
      )
    ).rows[0].count,
    1,
  );
  checks.push(
    "Existing versions, viewpoints, camera actions and unknown fields preserved; no automatic approval/publication; explicit owner review uses existing review table",
  );

  const reused = await enqueue(tourId, english.narration, ["male"]);
  assert.equal(reused.job.translated, true);
  for (let unit = 0; unit < 7; unit++) await runGenerationUnit(dependencies);
  assert.equal(translationCalls, 1);
  assert.equal(synthesisCalls, 14);
  assert.equal(
    (
      await db.query(
        "select count(*)::int as count from public.guided_tour_media where tour_id=$1",
        [tourId],
      )
    ).rows[0].count,
    14,
  );
  checks.push(
    "A later voice selection reuses translations and verified audio with zero additional provider calls",
  );

  const changed = structuredClone((await savedDocument(tourId)).document);
  changed.resolved_stops[0].tracks["en-US"].narration =
    "Changed English source.";
  changed.draft.stops["C-3"].scripts["en-US"] = "Changed English source.";
  await save(tourId, changed);
  const stale = await enqueue(tourId, "Changed English source.");
  const concurrent = structuredClone(changed);
  concurrent.resolved_stops[0].tracks["fr-FR"].narration =
    "Manually edited French text.";
  concurrent.draft.stops["C-3"].scripts["fr-FR"] =
    "Manually edited French text.";
  await save(tourId, concurrent);
  await runGenerationUnit(dependencies);
  const staleStatus = (
    await generation("status", { actor_id: ids.owner, tour_id: tourId })
  ).find((value) => value.id === stale.job.id);
  assert.equal(staleStatus.status, "stale");
  assert.equal(translationCalls, 1);
  assert.equal(
    (await savedDocument(tourId)).document.resolved_stops[0].tracks["fr-FR"]
      .narration,
    "Manually edited French text.",
  );
  checks.push(
    "Concurrent localized edits stop stale jobs before a provider call and remain intact",
  );

  const rerun = await enqueue(tourId, "Changed English source.");
  assert.notEqual(rerun.job.id, stale.job.id);
  assert.equal(rerun.reused, false);
  for (let unit = 0; unit < 15; unit++) await runGenerationUnit(dependencies);
  assert.equal(
    (await generation("status", { actor_id: ids.owner, tour_id: tourId })).find(
      (value) => value.id === rerun.job.id,
    ).status,
    "completed",
  );
  assert.equal(
    (await enqueue(tourId, "Changed English source.")).job.id,
    rerun.job.id,
  );
  checks.push(
    "An explicit same-English rerun after a localized edit creates a fresh job and then deduplicates its exact result",
  );
  const translationBeforeFailure = translationCalls;
  const synthesisBeforeFailure = synthesisCalls;
  const broken = structuredClone((await savedDocument(tourId)).document);
  broken.resolved_stops[0].tracks["en-US"].narration =
    "Provider timeout scenario.";
  broken.draft.stops["C-3"].scripts["en-US"] = "Provider timeout scenario.";
  await save(tourId, broken);
  const failed = await enqueue(tourId, "Provider timeout scenario.");
  await runGenerationUnit(dependencies);
  synthesisFailure = true;
  await runGenerationUnit(dependencies);
  assert.equal(synthesisCalls, synthesisBeforeFailure + 1);
  assert.equal(await runGenerationUnit(dependencies), false);
  const failedStatus = (
    await generation("status", { actor_id: ids.owner, tour_id: tourId })
  ).find((value) => value.id === failed.job.id);
  assert.equal(failedStatus.status, "needs_attention");
  assert.ok(failedStatus.speech_characters > 0);
  const duplicateFailure = await enqueue(tourId, "Provider timeout scenario.");
  assert.equal(duplicateFailure.job.id, failed.job.id);
  assert.equal(await runGenerationUnit(dependencies), false);
  assert.equal(synthesisCalls, synthesisBeforeFailure + 1);
  checks.push(
    "A provider timeout preserves billable usage, requires attention and cannot automatically charge again",
  );

  await assert.rejects(
    enqueue(tourId, "Provider timeout scenario.", ["male"]),
    /job for this stop is pending/,
  );
  const interruptedTour = await scenarioTour(
    "Expired billable lease scenario.",
  );
  const interruptedJob = await enqueue(
    interruptedTour,
    "Expired billable lease scenario.",
  );
  const interruptedLease = await generation("claim");
  await generation("start", {
    job_id: interruptedLease.id,
    lease_token: interruptedLease.lease_token,
    unit: "translate",
    characters: 100,
    daily_limit: 1000000,
  });
  await db.query(
    "update spatial_private.guided_tour_generation_jobs set lease_until=now()-interval '1 second' where id=$1",
    [interruptedLease.id],
  );
  assert.equal(await runGenerationUnit(dependencies), false);
  assert.equal(
    (
      await generation("status", {
        actor_id: ids.owner,
        tour_id: interruptedTour,
      })
    ).find((value) => value.id === interruptedJob.job.id).status,
    "needs_attention",
  );
  assert.equal(translationCalls, translationBeforeFailure + 1);
  assert.equal(synthesisCalls, synthesisBeforeFailure + 1);
  checks.push(
    "Expired provider-started leases stop for attention without repeating a possibly charged request",
  );

  const cappedTour = await scenarioTour("Daily cap scenario.");
  const cappedJob = await enqueue(cappedTour, "Daily cap scenario.");
  await runGenerationUnit({ ...dependencies, translationLimit: 1 });
  assert.equal(
    (
      await generation("status", { actor_id: ids.owner, tour_id: cappedTour })
    ).find((value) => value.id === cappedJob.job.id).status,
    "failed",
  );
  assert.equal(translationCalls, translationBeforeFailure + 1);
  checks.push(
    "Daily provider character caps reject work before contacting the provider",
  );

  // Simulate reservations across a UTC midnight by moving only isolated fixture
  // ledger dates. No host clock, production record or provider is changed.
  await db.exec(
    "update spatial_private.guided_tour_generation_jobs q set billable_units=coalesce((select jsonb_agg(jsonb_set(u,'{day}',to_jsonb(((now() at time zone 'utc')::date-1)::text))) from jsonb_array_elements(q.billable_units) u),'[]'::jsonb)",
  );
  const quotaTourA = await scenarioTour("Cross-job quota A.");
  const quotaTourB = await scenarioTour("Cross-job quota B.");
  await enqueue(quotaTourA, "Cross-job quota A.");
  await enqueue(quotaTourB, "Cross-job quota B.");
  const quotaA = await generation("claim");
  assert.equal(await generation("claim"), null);
  await generation("start", {
    job_id: quotaA.id,
    lease_token: quotaA.lease_token,
    unit: "translate",
    characters: 100,
    daily_limit: 150,
  });
  await generation("fail", {
    job_id: quotaA.id,
    lease_token: quotaA.lease_token,
    error: "Isolated reservation fixture",
  });
  const quotaB = await generation("claim");
  assert.notEqual(quotaB.id, quotaA.id);
  await assert.rejects(
    generation("start", {
      job_id: quotaB.id,
      lease_token: quotaB.lease_token,
      unit: "translate",
      characters: 51,
      daily_limit: 150,
    }),
    /Daily generation character limit/,
  );
  // The failed quota transaction must not reserve any of these 51 characters.
  assert.equal(
    (
      await db.query(
        "select jsonb_array_length(billable_units)::int as count from spatial_private.guided_tour_generation_jobs where id=$1",
        [quotaB.id],
      )
    ).rows[0].count,
    0,
  );
  await db.query(
    "update spatial_private.guided_tour_generation_jobs q set billable_units=(select jsonb_agg(jsonb_set(u,'{day}',to_jsonb(((now() at time zone 'utc')::date-1)::text))) from jsonb_array_elements(q.billable_units) u) where id=$1",
    [quotaA.id],
  );
  await generation("start", {
    job_id: quotaB.id,
    lease_token: quotaB.lease_token,
    unit: "translate",
    characters: 150,
    daily_limit: 150,
  });
  const ledger = (
    await db.query(
      "select billable_units from spatial_private.guided_tour_generation_jobs where id=$1",
      [quotaB.id],
    )
  ).rows[0].billable_units;
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].characters, 150);
  assert.equal(
    ledger[0].day,
    (await db.query("select ((now() at time zone 'utc')::date)::text as day"))
      .rows[0].day,
  );
  await generation("fail", {
    job_id: quotaB.id,
    lease_token: quotaB.lease_token,
    error: "Isolated reservation fixture",
  });
  checks.push(
    "Different queued tours share one global lease and daily cap; rejected reservations are atomic and prior UTC-day usage does not consume today's cap",
  );

  const disabledCount = synthesisCalls;
  assert.equal(
    await runGenerationUnit({ ...dependencies, enabled: () => false }),
    false,
  );
  assert.equal(synthesisCalls, disabledCount);
  checks.push("Disabled worker performs no claim or paid provider request");
  const report = {
    passed: checks.length,
    checks,
    qa: {
      database: "isolated PGlite with real migrations/RLS/RPCs",
      provider: "fixture translations and real locally encoded MP3 tone",
      live_provider_calls: 0,
      production_mutations: 0,
    },
  };
  await mkdir(
    new URL("../artifacts/guided-tour-automation/", import.meta.url),
    { recursive: true },
  );
  await writeFile(
    new URL(
      "../artifacts/guided-tour-automation/database-worker-qa.json",
      import.meta.url,
    ),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(
    JSON.stringify(
      {
        error: error.message,
        where: error.where,
        query: error.internalQuery,
        code: error.code,
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
