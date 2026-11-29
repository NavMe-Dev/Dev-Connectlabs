import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

/** Isolated PostgreSQL-compatible staging. Auth/storage service schemas are shims;
 * application tables, transactions, functions and RLS use the actual migrations.
 * This factory never reads credentials or connects to a hosted project.
 */
export async function createGuidedTourTestDatabase({ dataDir } = {}) {
  const db = new PGlite({
    ...(dataDir ? { dataDir } : {}),
    extensions: { btree_gist },
  });
  try {
    if (
      dataDir &&
      (await db.query("select to_regclass('public.guided_tours') as installed"))
        .rows[0].installed
    )
      return db;
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage; create schema extensions;
      create table auth.users(id uuid primary key,email text,aud text,role text,
        raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to anon,authenticated,service_role;
      grant execute on function auth.uid() to anon,authenticated,service_role;
      create table storage.buckets(id text primary key,name text,public boolean,
        file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),
        bucket_id text,name text,metadata jsonb default '{}',user_metadata jsonb default '{}');
      alter table storage.objects enable row level security;
      grant usage on schema storage to anon,authenticated,service_role;
      grant select,insert,update,delete on storage.objects to anon,authenticated,service_role;
      create function storage.foldername(name text) returns text[] language sql immutable as $$
        select string_to_array(name,'/') $$;
    `);
    const directory = fileURLToPath(
      new URL("../../supabase/migrations/", import.meta.url),
    );
    for (const name of (await readdir(directory))
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      try {
        await db.exec(await readFile(`${directory}/${name}`, "utf8"));
      } catch (error) {
        throw new Error(`Migration ${name}: ${error.message}`, {
          cause: error,
        });
      }
    }
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}

export const GUIDED_TOUR_STAGING_IDS = Object.freeze({
  owner: "11111111-1111-4111-8111-111111111111",
  outsider: "22222222-2222-4222-8222-222222222222",
  building: "41111111-1111-4111-8111-111111111111",
  scan: "51111111-1111-4111-8111-111111111111",
  floor: "61111111-1111-4111-8111-111111111111",
  model: "dAEG5d4UhFo",
});

export async function seedGuidedTourTestDatabase(db) {
  const ids = GUIDED_TOUR_STAGING_IDS;
  await db.exec(`
    insert into auth.users(id,email,aud,role) values
      ('${ids.owner}','owner@tour-staging.test','authenticated','authenticated'),
      ('${ids.outsider}','outsider@tour-staging.test','authenticated','authenticated');
    insert into public.spatial_buildings(id,owner_id,name,public_published)
      values('${ids.building}','${ids.owner}','Isolated guided-tour staging',true);
    insert into public.spatial_floors(id,building_id,name,floor_number,public_published)
      values('${ids.floor}','${ids.building}','Level 7',7,true);
    insert into public.spatial_scans(id,building_id,name,model_id,original_url)
      values('${ids.scan}','${ids.building}','Staging scan','${ids.model}',
        'https://my.matterport.com/show/?m=${ids.model}');
    insert into public.spatial_scan_floors(building_id,scan_id,floor_id)
      values('${ids.building}','${ids.scan}','${ids.floor}');
  `);
}
