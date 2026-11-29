import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { exportConnectLabsSchema } from "./connectlabs-schema-export.mjs";

const setup = `
create role anon;create role authenticated;create role service_role;
create schema auth;create schema storage;create schema extensions;
create table auth.users(id uuid primary key,email text,aud text,role text,raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
alter table storage.objects enable row level security;
grant usage on schema storage to anon,authenticated;grant select,insert,update,delete on storage.objects to anon,authenticated;
create function storage.foldername(name text) returns text[] language sql immutable as $$select string_to_array(name,'/')$$;
`;
async function database() {
  const db = new PGlite({ extensions: { btree_gist } });
  await db.exec(setup);
  return db;
}

test("live catalog export restores real CL schema, scoped ACLs, comments and sequences without NavMe objects", async () => {
  const source = await database();
  const target = await database();
  try {
    const folder = new URL("../../supabase/migrations/", import.meta.url);
    for (const name of readdirSync(folder)
      .sort()
      .filter(
        (name) =>
          name.endsWith(".sql") && !name.includes("space_option_management"),
      ))
      await source.exec(readFileSync(new URL(name, folder), "utf8"));
    await source.exec(`
      create table public.navme_private(id integer);
      create table public.spatial_ref_sys(id integer);
      create table public.spatial_counter_fixture(id serial primary key, private text);
      comment on table public.spatial_counter_fixture is 'Owner''s sequence fixture';
      comment on column public.spatial_counter_fixture.private is 'Private field';
      grant select(id) on public.spatial_counter_fixture to anon;
      select setval('public.spatial_counter_fixture_id_seq',54,false);
    `);
    // Destination defaults must not accidentally broaden imported ACLs.
    await target.exec(
      "alter default privileges in schema public grant all on tables to anon,authenticated",
    );
    const exported = await exportConnectLabsSchema((sql) => source.query(sql));
    assert.equal(exported.inventory.tables.length, 16);
    assert.equal(exported.inventory.routines.length, 20);
    assert.ok(
      exported.inventory.requiredExtensions.some(
        (value) => value.name === "btree_gist",
      ),
    );
    assert.ok(!exported.sql.includes('CREATE TABLE "public"."navme_private"'));
    assert.ok(
      !exported.sql.includes('CREATE TABLE "public"."spatial_ref_sys"'),
    );
    for (const part of exported.parts) await target.exec(part.sql);
    await target.exec(exported.afterDataSql);
    const roundTrip = await exportConnectLabsSchema((sql) => target.query(sql));
    assert.deepEqual(roundTrip.inventory, exported.inventory);
    const { rows } = await target.query(`select
      has_table_privilege('anon','public.spatial_counter_fixture','SELECT') as table_select,
      has_column_privilege('anon','public.spatial_counter_fixture','id','SELECT') as id_select,
      has_column_privilege('anon','public.spatial_counter_fixture','private','SELECT') as private_select,
      has_table_privilege('authenticated','public.spatial_counter_fixture','TRUNCATE') as truncate,
      obj_description('public.spatial_counter_fixture'::regclass,'pg_class') as comment,
      nextval('public.spatial_counter_fixture_id_seq')::text as next_id`);
    assert.deepEqual(rows[0], {
      table_select: false,
      id_select: true,
      private_select: false,
      truncate: false,
      comment: "Owner's sequence fixture",
      next_id: "54",
    });
  } finally {
    await source.close();
    await target.close();
  }
});

for (const [name, ddl, expected] of [
  [
    "identity",
    "create table public.spatial_unsupported(id integer generated always as identity)",
    /Identity\/generated/,
  ],
  [
    "generated",
    "create table public.spatial_unsupported(id integer,derived integer generated always as (id+1) stored)",
    /Identity\/generated/,
  ],
  [
    "custom type",
    "create type public.owner_enum as enum ('one'); create table public.spatial_unsupported(value public.owner_enum)",
    /user-defined column type/,
  ],
  [
    "partitioned table",
    "create table public.spatial_unsupported(id integer) partition by range(id)",
    /table kind\/inheritance/,
  ],
  [
    "out-of-scope FK",
    "create table public.other_app(id integer primary key);create table public.spatial_unsupported(id integer references public.other_app(id))",
    /out-of-scope table/,
  ],
])
  test(`export fails closed for ${name}`, async () => {
    const source = await database();
    try {
      await source.exec(ddl);
      await assert.rejects(
        exportConnectLabsSchema((sql) => source.query(sql)),
        expected,
      );
    } finally {
      await source.close();
    }
  });
