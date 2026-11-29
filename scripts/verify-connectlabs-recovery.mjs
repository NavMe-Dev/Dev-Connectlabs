import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// Local only. Never connects to Supabase. The approved private snapshot stays
// outside the repository; print counts/checksums only, not private record data.
const snapshotPath = process.argv[2];
if (!snapshotPath)
  throw Error("Provide the approved data-before.json snapshot path.");
const raw = readFileSync(snapshotPath);
const snapshot = JSON.parse(raw);
const root = fileURLToPath(new URL("..", import.meta.url));
const db = new PGlite({ extensions: { btree_gist } });
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage; create schema extensions;
create table auth.users(id uuid primary key,email text,aud text,role text,raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
alter table storage.objects enable row level security;
grant usage on schema storage to anon,authenticated;
grant select,insert,update,delete on storage.objects to anon,authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$select string_to_array(name,'/')$$;
`);
const migrations = readdirSync(root + "/supabase/migrations")
  .filter((x) => x.endsWith(".sql"))
  .sort();
const pending = migrations.filter((x) => x >= "20261110120000");
for (const file of migrations.filter((x) => x < "20261110120000"))
  await db.exec(readFileSync(root + "/supabase/migrations/" + file, "utf8"));
const userIds = new Set(snapshot.spatial_buildings.map((b) => b.owner_id));
for (const row of snapshot.spatial_spaces)
  if (row.archived_by) userIds.add(row.archived_by);
for (const id of userIds)
  await db.query("insert into auth.users(id) values ($1)", [id]);
const order = [
  "spatial_profiles",
  "spatial_buildings",
  "spatial_building_members",
  "spatial_floors",
  "spatial_scans",
  "spatial_scan_floors",
  "spatial_spaces",
  "spatial_companies",
  "spatial_occupancies",
  "spatial_markers",
  "spatial_blueprints",
  "spatial_room_polygons",
  "spatial_room_viewpoints",
  "spatial_building_experiences",
];
// Snapshot restore in this isolated database must preserve original timestamps,
// rather than rerunning edit-time mapping triggers during bulk restoration.
await db.exec("set session_replication_role=replica");
for (const table of order) {
  for (const row of snapshot[table]) {
    await db.query(
      `insert into public.${table} select * from jsonb_populate_record(null::public.${table},$1::jsonb)`,
      [JSON.stringify(row)],
    );
  }
  const result = await db.query(
    `select count(*)::int as count from public.${table}`,
  );
  assert.equal(result.rows[0].count, snapshot[table].length);
}
await db.exec("set session_replication_role=origin");
for (const file of pending)
  await db.exec(readFileSync(root + "/supabase/migrations/" + file, "utf8"));
for (const table of order) {
  const result = await db.query(
    `select to_jsonb(t) as row from public.${table} t order by id`,
  );
  assert.equal(result.rows.length, snapshot[table].length);
  const expected = new Map(snapshot[table].map((row) => [row.id, row]));
  for (const { row } of result.rows) {
    for (const [key, value] of Object.entries(expected.get(row.id))) {
      assert.deepEqual(row[key], value, `Existing ${table}.${key} changed`);
    }
  }
}
await db.exec(
  readFileSync(
    root + "/scripts/verify-connectlabs-restored-fixture.sql",
    "utf8",
  ),
);
const expectedSchema = await db.query(
  readFileSync(root + "/scripts/connectlabs-schema-audit.sql", "utf8"),
);
writeFileSync(
  join(dirname(snapshotPath), "schema-expected.json"),
  JSON.stringify(expectedSchema.rows[0].audit, null, 2),
  { mode: 0o600 },
);
console.log(
  JSON.stringify({
    snapshotSHA256: createHash("sha256").update(raw).digest("hex"),
    restoredTables: order.length,
    verifiedMigrations: pending,
    existingFieldsPreserved: true,
    restoredFixtureSaveTests: "passed",
  }),
);
await db.close();
