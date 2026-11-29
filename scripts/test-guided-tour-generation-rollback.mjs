import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import {
  createGuidedTourTestDatabase,
  seedGuidedTourTestDatabase,
  GUIDED_TOUR_STAGING_IDS as ids,
} from "./lib/guided-tour-test-db.mjs";

// Isolated real migrations and RLS. This runner never reads credentials,
// reaches a hosted project, starts a worker, or contacts a provider.
const db = await createGuidedTourTestDatabase();
const rollback = await readFile(
  new URL("./disable-guided-tour-generation.sql", import.meta.url),
  "utf8",
);
const restore = await readFile(
  new URL("./restore-guided-tour-generation-access.sql", import.meta.url),
  "utf8",
);
const checks = [];
const sha = (value) => createHash("sha256").update(value).digest("hex");

async function queryAs(role, sql, args = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    await tx.query(
      "select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','',true),set_config('request.jwt.claims',$2,true)",
      [ids.owner, JSON.stringify({ role, sub: ids.owner })],
    );
    return tx.query(sql, args);
  });
}
async function queue(action, payload = {}) {
  return (
    await queryAs(
      "service_role",
      "select public.guided_tour_generation($1,$2::jsonb) result",
      [action, JSON.stringify(payload)],
    )
  ).rows[0].result;
}
async function snapshot() {
  const names = (
    await db.query(
      "select tablename from pg_tables where schemaname='public' and tablename like 'guided_tour%' order by tablename",
    )
  ).rows.map((row) => row.tablename);
  const data = {};
  for (const name of names)
    data[name] = (
      await db.query(
        `select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') rows from public.${name} t`,
      )
    ).rows[0].rows;
  for (const [key, table] of [
    ["jobs", "spatial_private.guided_tour_generation_jobs"],
    ["buckets", "storage.buckets"],
    ["objects", "storage.objects"],
  ])
    data[key] = (
      await db.query(
        `select coalesce(jsonb_agg(to_jsonb(t) order by id),'[]') rows from ${table} t`,
      )
    ).rows[0].rows;
  data.policies = (
    await db.query(
      "select schemaname,tablename,policyname,roles,cmd,qual,with_check from pg_policies where schemaname in ('public','storage','spatial_private') order by schemaname,tablename,policyname",
    )
  ).rows;
  data.supportFunctions = (
    await db.query(
      "select proname,pg_get_functiondef(oid) definition from pg_proc where pronamespace='spatial_private'::regnamespace and proname in ('tour_record_verification','tour_storage_mutable') order by proname",
    )
  ).rows;
  return data;
}

try {
  await seedGuidedTourTestDatabase(db);
  const created = (
    await queryAs(
      "authenticated",
      "select public.guided_tour_create($1,$2,$3,$4) result",
      [ids.scan, ids.model, "Rollback fixture", randomUUID()],
    )
  ).rows[0].result;
  const tourId = created.tour_id;
  const track = {
    title: "C-3",
    description: "",
    narration: "Rollback fixture narration.",
    audioDescription: "",
    captions: [],
    cues: [],
    durationMs: 0,
    storagePath: "",
  };
  const doc = structuredClone(created.document);
  doc.draft.stops = { "C-3": { scripts: { "en-US": track.narration } } };
  doc.draft.order = ["C-3"];
  doc.draft.customStops = {
    "C-3": { id: "C-3", title: "C-3", scripts: { "en-US": track.narration } },
  };
  doc.resolved_stops = [
    {
      id: "C-3",
      buildingId: ids.building,
      scanId: ids.scan,
      modelId: ids.model,
      floorId: ids.floor,
      locationReviewed: false,
      tracks: { "en-US": track },
      media: {},
      source: { type: "captured_viewpoint" },
    },
  ];
  const saved = (
    await queryAs(
      "authenticated",
      "select public.guided_tour_save_draft($1,$2,$3::jsonb,$4) result",
      [tourId, created.revision, JSON.stringify(doc), randomUUID()],
    )
  ).rows[0].result;
  assert.equal(saved.status, "saved");
  const enqueued = await queue("enqueue", {
    actor_id: ids.owner,
    tour_id: tourId,
    stop_id: "C-3",
    source_hash: sha(track.narration),
    voices: ["female", "male"],
    request_id: randomUUID(),
  });
  assert.equal(enqueued.job.status, "queued");
  const claimed = await queue("claim");
  assert.equal(claimed.id, enqueued.job.id);
  await assert.rejects(db.exec(rollback), /live lease/);
  await db.exec("rollback");
  assert.equal(
    (await queue("status", { actor_id: ids.owner, tour_id: tourId }))[0].status,
    "running",
  );
  checks.push(
    "Rollback refuses a live lease and changes no queue access or running work",
  );
  await queue("fail", {
    job_id: claimed.id,
    lease_token: claimed.lease_token,
    error: "Isolated pre-provider rollback rehearsal",
  });
  // Keep a queued fixture alongside terminal history to prove rollback retains both.
  await db.query(
    "insert into spatial_private.guided_tour_generation_jobs(request_id,tour_id,actor_id,stop_id,source_hash,source_content_hash,source_track,expected_tracks,input_hash,voices,total_units) select $1,tour_id,actor_id,stop_id,source_hash,source_content_hash,source_track,expected_tracks,input_hash,voices,total_units from spatial_private.guided_tour_generation_jobs where id=$2",
    [randomUUID(), claimed.id],
  );
  const before = await snapshot();
  await db.exec(rollback);
  assert.deepEqual(await snapshot(), before);
  checks.push(
    "Rollback preserves all guided-tour rows/versions, queued and terminal jobs, Storage objects/buckets, RLS policies and MP3/caption protection functions byte-for-byte",
  );
  for (const role of ["anon", "authenticated", "service_role"]) {
    await assert.rejects(
      queryAs(role, "select public.guided_tour_generation('claim','{}')"),
      /permission denied/,
    );
    await assert.rejects(
      queryAs(role, "select spatial_private.tour_generation('claim','{}')"),
      /permission denied/,
    );
  }
  checks.push(
    "Public, authenticated and service callers cannot claim through either dispatcher after rollback",
  );
  assert.ok(
    (
      await db.query(
        "select has_function_privilege('service_role','public.guided_tour_record_verification(text,jsonb)','execute') allowed",
      )
    ).rows[0].allowed,
  );
  checks.push(
    "Existing trusted media-verification RPC stays executable for manual WAV/MP3 verification",
  );
  await db.exec(rollback);
  assert.deepEqual(await snapshot(), before);
  checks.push("Rollback is repeatable without data loss or schema deletion");
  await db.exec(restore);
  assert.deepEqual(await snapshot(), before);
  assert.equal(
    (await queue("status", { actor_id: ids.owner, tour_id: tourId })).length,
    2,
  );
  for (const role of ["anon", "authenticated"])
    await assert.rejects(
      queryAs(role, "select public.guided_tour_generation('claim','{}')"),
      /permission denied/,
    );
  checks.push(
    "Restoring queue access permits the trusted service only and preserves every data snapshot",
  );
  const report = {
    tested_at: new Date().toISOString(),
    passed: checks.length,
    checks,
    migration_sha256: sha(
      await readFile(
        new URL(
          "../supabase/migrations/20261127141807_guided_tour_generation_jobs.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    ),
    rollback_sha256: sha(rollback),
    restore_sha256: sha(restore),
    environment: "isolated PGlite with actual application migrations/RLS/RPCs",
    provider_calls: 0,
    production_mutations: 0,
  };
  await mkdir(
    new URL("../artifacts/guided-tour-production/", import.meta.url),
    { recursive: true },
  );
  await writeFile(
    new URL(
      "../artifacts/guided-tour-production/security-rollback-qa.json",
      import.meta.url,
    ),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  console.error(
    JSON.stringify(
      { error: error.message, code: error.code, where: error.where },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
