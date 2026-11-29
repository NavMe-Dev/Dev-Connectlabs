import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const baselineFile =
  "supabase/migrations/20261127190404_browser_speech_tour_publication.sql";
const migrationFile =
  "supabase/migrations/20261128051732_multilingual_browser_speech_variants.sql";
const outputFile =
  "artifacts/guided-tour-multilingual-review/migration-validation.json";
const oldSql = await readFile(baselineFile, "utf8");
const baseline = oldSql.slice(
  oldSql.indexOf(
    "create or replace function spatial_private.tour_validate_version(",
  ),
);
const migration = await readFile(migrationFile, "utf8");
assert.match(
  migration,
  /'validated_variant_count',jsonb_array_length\(p_variants\)/,
  "The migration must report how many requested variants it validated",
);
const languages = ["en-US", "es-US", "fr-FR", "ar", "zh-CN", "ja-JP", "pt-BR"];
const tourId = "11111111-1111-4111-8111-111111111111";
const versionId = "22222222-2222-4222-8222-222222222222";
const stopId = "33333333-3333-4333-8333-333333333333";
const languageVariants = languages.map((language) => ({
  language,
  voice: "female",
}));
const englishVariants = [languageVariants[0]];
const source = Object.fromEntries(
  languages.map((language) => [
    language,
    {
      title: language === "en-US" ? "C-3" : `C-3 ${language}`,
      narration:
        language === "en-US"
          ? "Welcome to C-3."
          : `${language} narration for C-3.`,
      cues: [],
    },
  ]),
);
const db = new PGlite();
try {
  await db.exec(`
    create schema spatial_private;
    create table public.guided_tours (
      id uuid primary key, scan_id uuid not null, model_id text not null,
      mode text not null, title text not null
    );
    create table public.guided_tour_versions (
      id uuid primary key, tour_id uuid not null, document jsonb not null,
      version_number integer not null, published_at timestamptz not null
    );
    create table public.guided_tour_stops (
      id uuid primary key, version_id uuid not null, deleted_at timestamptz,
      is_enabled boolean not null, stable_stop_id text not null,
      sequence integer not null, building_id uuid not null, scan_id uuid not null,
      floor_id uuid not null, model_id text not null, sweep_id text not null,
      rotation_x numeric not null, rotation_y numeric not null,
      room_id uuid, equipment_id uuid, payload jsonb not null
    );
    create table public.guided_tour_media (id uuid primary key);
    alter table public.guided_tours enable row level security;
    alter table public.guided_tour_versions enable row level security;
    alter table public.guided_tour_stops enable row level security;
    alter table public.guided_tour_media enable row level security;
    create policy stop_read on public.guided_tour_stops for select using (true);
    create function spatial_private.tour_uuid(value text) returns uuid
      language sql immutable as $$ select nullif(value, '')::uuid $$;
    create function spatial_private.tour_sha256(value text) returns text
      language sql immutable as $$ select repeat(md5(value), 2) $$;
  `);
  await db.query(
    "insert into public.guided_tours values ($1::uuid,$1::uuid,'model','complete','Existing English tour')",
    [tourId],
  );
  await db.query(
    "insert into public.guided_tour_versions values ($1::uuid,$2::uuid,$3::jsonb,1,'2026-11-27T00:00:00Z')",
    [
      versionId,
      tourId,
      JSON.stringify({ draft: { playbackMode: "browser-speech" } }),
    ],
  );
  await db.query(
    `insert into public.guided_tour_stops
     (id,version_id,is_enabled,stable_stop_id,sequence,building_id,scan_id,floor_id,model_id,sweep_id,rotation_x,rotation_y,payload)
     values ($1::uuid,$2::uuid,true,'existing-stop',1,$3::uuid,$3::uuid,$3::uuid,'model','sweep',0,0,$4::jsonb)`,
    [stopId, versionId, tourId, JSON.stringify({ tracks: source })],
  );
  await db.exec(baseline);
  const snapshot = async () => {
    const rows = await db.query(`select
      (select jsonb_agg(to_jsonb(t) order by t.id) from public.guided_tours t) as tours,
      (select jsonb_agg(to_jsonb(v) order by v.id) from public.guided_tour_versions v) as versions,
      (select jsonb_agg(to_jsonb(s) order by s.id) from public.guided_tour_stops s) as stops,
      (select jsonb_agg(jsonb_build_object('table',c.relname,'rls',c.relrowsecurity) order by c.relname)
        from pg_class c where c.relnamespace='public'::regnamespace and c.relname like 'guided_tour_%') as rls,
      (select jsonb_agg(to_jsonb(p) order by p.tablename,p.policyname) from pg_policies p
        where p.schemaname='public' and p.tablename='guided_tour_stops') as policies,
      (select jsonb_agg(jsonb_build_object('name',p.proname,'acl',p.proacl) order by p.proname)
        from pg_proc p where p.pronamespace='spatial_private'::regnamespace
        and p.proname in ('tour_validate_version','tour_build_manifest')) as function_acl`);
    return rows.rows[0];
  };
  const manifest = async (variants) => {
    const result = await db.query(
      "select spatial_private.tour_build_manifest($1::uuid,$2::uuid,$3::jsonb) as value",
      [tourId, versionId, JSON.stringify(variants)],
    );
    return result.rows[0].value;
  };
  const before = await snapshot();
  const oldManifest = await manifest(languageVariants);
  assert.deepEqual(oldManifest.variants, englishVariants);
  await db.exec(migration);
  const after = await snapshot();
  assert.deepEqual(
    after,
    before,
    "Migration changed tour rows, RLS, policies, or function ACLs",
  );
  const seven = await manifest(languageVariants);
  assert.deepEqual(seven.variants, languageVariants);
  assert.equal(seven.tourId, tourId);
  assert.equal(seven.versionId, versionId);
  assert.equal(seven.stops[0].id, "existing-stop");
  assert.deepEqual(
    seven.stops[0].variants["en-US"],
    oldManifest.stops[0].variants["en-US"],
  );
  for (const language of languages)
    assert.equal(
      seven.stops[0].variants[language].female.narration,
      source[language].narration,
    );
  const single = await manifest(englishVariants);
  assert.deepEqual(
    single,
    oldManifest,
    "Legacy English-only publication changed",
  );
  // Reapplying the previous function bodies is a forward-only rollback.
  await db.exec(baseline);
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(await manifest(languageVariants), oldManifest);
  const result = {
    status: "PASS",
    database: "isolated in-memory PGlite/PostgreSQL",
    testedAt: new Date().toISOString(),
    assertions: {
      migrationApplied: true,
      tourRowsUnchanged: true,
      versionAndStopIdsUnchanged: true,
      englishManifestUnchanged: true,
      sevenLanguagesStoredAndRetrieved: true,
      rlsPoliciesUnchanged: true,
      functionPermissionsUnchanged: true,
      forwardRollbackRestoresBaseline: true,
      validationReportsRequestedVariantCount: true,
    },
    limits:
      "Fixture schema and hash helper stand in for the hosted Supabase schema; no production or hosted database was modified.",
  };
  await mkdir("artifacts/guided-tour-multilingual-review", { recursive: true });
  await writeFile(outputFile, JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result));
} finally {
  await db.close();
}
