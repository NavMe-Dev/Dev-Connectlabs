import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
// Supabase auth/storage schemas are stubbed; application tables, RLS and RPCs
// are the real migrations. This runner never connects to a hosted project.
const root = fileURLToPath(new URL("..", import.meta.url));
const db = new PGlite({ extensions: { btree_gist } });
const targetedTest = process.argv[2];
if (
  targetedTest &&
  !readdirSync(root + "/supabase/tests").includes(targetedTest)
)
  throw new Error(`Unknown SQL test: ${targetedTest}`);
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema storage; create schema extensions;
create table auth.users(id uuid primary key,email text,aud text,role text,raw_user_meta_data jsonb default '{}',raw_app_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb default '{}',user_metadata jsonb default '{}');
alter table storage.objects enable row level security;
grant usage on schema storage to anon,authenticated,service_role;
grant select,insert,update,delete on storage.objects to anon,authenticated;
grant select on storage.objects to service_role;
create function storage.foldername(name text) returns text[] language sql immutable as $$select string_to_array(name,'/')$$;
`);
for (const name of readdirSync(root + "/supabase/migrations")
  .filter((x) => x.endsWith(".sql"))
  .sort()) {
  try {
    await db.exec(readFileSync(root + "/supabase/migrations/" + name, "utf8"));
    console.log("Migration OK", name);
  } catch (e) {
    console.error(name, e.message);
    process.exit(1);
  }
}
for (const name of readdirSync(root + "/supabase/tests")
  .filter((x) => x.endsWith(".sql"))
  .filter((x) => !targetedTest || x === targetedTest)
  .sort()) {
  try {
    await db.exec(readFileSync(root + "/supabase/tests/" + name, "utf8"));
    console.log("SQL test OK", name);
  } catch (e) {
    console.error("SQL test FAILED", name, e.message);
    process.exit(1);
  }
}
if (targetedTest) {
  await db.close();
  process.exit(0);
}

// Verify the guarded one-time property configuration against a production-shaped
// fixture. The script itself asserts the property, scan, floorplan and current 40 rooms.
await db.exec(`
insert into auth.users(id,email,aud,role) values
 ('a9000000-0000-4000-8000-000000000001','905-owner@test.invalid','authenticated','authenticated');
insert into public.spatial_buildings(id,owner_id,name) values
 ('b9000000-0000-4000-8000-000000000001','a9000000-0000-4000-8000-000000000001','905 Pearl Park');
insert into public.spatial_scans(id,building_id,name,model_id,original_url) values
 ('c9000000-0000-4000-8000-000000000001','b9000000-0000-4000-8000-000000000001','905 Pearl Park','dAEG5d4UhFo','https://my.matterport.com/show/?m=dAEG5d4UhFo');
insert into public.spatial_spaces(building_id,name,office_number,type,status)
select 'b9000000-0000-4000-8000-000000000001','Room L-'||n,'L-'||n,'Private office',
 case when n=30 then 'Occupied' else 'Available' end
from generate_series(1,40) n;
insert into public.spatial_blueprints(building_id,scan_id,source_key,asset_path,source_sha256,width,height)
values('b9000000-0000-4000-8000-000000000001','c9000000-0000-4000-8000-000000000001','pearl-l7','/blueprints/pearl-l7.webp',repeat('a',64),3024,2160);
insert into public.spatial_markers(building_id,scan_id,space_id,title,position_x,position_y,position_z)
select 'b9000000-0000-4000-8000-000000000001','c9000000-0000-4000-8000-000000000001',id,office_number,1,2,3
from public.spatial_spaces where building_id='b9000000-0000-4000-8000-000000000001'
order by (office_number='L-30') desc, office_number limit 8;
`);
await db.exec(
  readFileSync(root + "/scripts/configure-905-public-experience.sql", "utf8"),
);
const configured = await db.query(`
select
 (select count(*) from public.spatial_buildings where name='905 Pearl Park')::int as buildings,
 (select public_published from public.spatial_buildings where name='905 Pearl Park') as published_building,
 (select count(*) from public.spatial_floors f join public.spatial_buildings b on b.id=f.building_id where b.name='905 Pearl Park' and f.floor_number=7)::int as floors,
 (select f.public_published from public.spatial_floors f join public.spatial_buildings b on b.id=f.building_id where b.name='905 Pearl Park' and f.floor_number=7) as published_floor,
 (select count(*) from public.spatial_scan_floors sf join public.spatial_scans s on s.id=sf.scan_id where s.model_id='dAEG5d4UhFo')::int as links,
 (select count(*) from public.spatial_spaces s join public.spatial_buildings b on b.id=s.building_id where b.name='905 Pearl Park' and s.floor_id is not null)::int as assigned_rooms,
 (select count(*) from public.spatial_spaces s join public.spatial_buildings b on b.id=s.building_id where b.name='905 Pearl Park' and s.public_published)::int as published_rooms,
 (select count(*) from public.spatial_markers m join public.spatial_buildings b on b.id=m.building_id where b.name='905 Pearl Park' and m.floor_id is not null)::int as assigned_markers,
 (select count(*) from public.spatial_companies c join public.spatial_buildings b on b.id=c.building_id where b.name='905 Pearl Park' and c.public_published)::int as published_companies
`);
assert.deepEqual(configured.rows[0], {
  buildings: 1,
  published_building: false,
  floors: 1,
  published_floor: false,
  links: 1,
  assigned_rooms: 0,
  published_rooms: 0,
  assigned_markers: 0,
  published_companies: 0,
});
console.log("Property configuration OK configure-905-public-experience.sql");

// Reconcile the reviewed inventory against the existing property-shaped fixture.
await db.exec(`insert into public.spatial_room_polygons(building_id,blueprint_id,source_room_key,room_number,points,approved)
 select building_id,id,'reviewed-L-26','L-26','[[10,10],[20,10],[20,20]]',true from public.spatial_blueprints where source_key='pearl-l7';`);
const historyBefore = await db.query(`select
 (select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from public.spatial_companies t) companies,
 (select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from public.spatial_occupancies t) assignments,
 (select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from public.spatial_markers t) markers`);
await db.exec(`update public.spatial_buildings set public_published=true;
 update public.spatial_floors set public_published=true;`);
const reconcile = readFileSync(
  root + "/scripts/reconcile-pearl-discovery.sql",
  "utf8",
);
await db.exec(reconcile);
const reviewed =
  await db.query(`select jsonb_array_length(public.spatial_public_experience()->'spaces')::int total,
 (select count(*)::int from public.spatial_spaces where public_published and status='Occupied') occupied,
 (select count(*)::int from public.spatial_spaces where public_published and status='Available') available,
 (select count(*)::int from public.spatial_spaces where public_published and status='Reserved') reserved,
 (select count(*)::int from public.spatial_spaces where public_published and occupancy_source<>'inventory') wrong_source`);
assert.deepEqual(reviewed.rows[0], {
  total: 59,
  occupied: 26,
  available: 10,
  reserved: 23,
  wrong_source: 0,
});
const linked = await db.query(
  `select p.revision,s.office_number from public.spatial_room_polygons p join public.spatial_spaces s on s.id=p.space_id where p.source_room_key='reviewed-L-26'`,
);
assert.deepEqual(linked.rows, [{ revision: 2, office_number: "L-26" }]);
const idsBefore = await db.query(
  `select id from public.spatial_spaces order by id`,
);
await db.exec(reconcile);
assert.deepEqual(
  (await db.query(`select id from public.spatial_spaces order by id`)).rows,
  idsBefore.rows,
);
const historyAfter = await db.query(`select
 (select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from public.spatial_companies t) companies,
 (select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from public.spatial_occupancies t) assignments,
 (select md5(coalesce(jsonb_agg(to_jsonb(t) order by id)::text,'')) from public.spatial_markers t) markers`);
assert.deepEqual(historyAfter.rows, historyBefore.rows);
console.log(
  "Reviewed inventory OK: 59 spaces, exact status totals, idempotent, relationships preserved",
);

const workbookImport = readFileSync(
  root + "/scripts/reconcile-pearl-workbook.sql",
  "utf8",
);
await db.exec(workbookImport);
const workbookCounts = await db.query(`select
 jsonb_array_length(public.spatial_public_experience()->'spaces')::int spaces,
 jsonb_array_length(public.spatial_public_experience()->'desks')::int desks,
 (select count(*)::int from public.spatial_equipment where public_published) equipment,
 (select count(*)::int from public.spatial_desks where availability_verified and status='Occupied') assigned,
 (select count(*)::int from public.spatial_desks where availability_verified and status='Available') available,
 (select count(*)::int from public.spatial_desks where not availability_verified) unconfirmed,
 (select count(*)::int from public.spatial_spaces where public_published and status='Common') common`);
assert.deepEqual(workbookCounts.rows[0], {
  spaces: 74,
  desks: 44,
  equipment: 22,
  assigned: 15,
  available: 29,
  unconfirmed: 0,
  common: 27,
});
const correctedL2 =
  await db.query(`select s.status,s.inventory_member_label,s.inventory_company_id,s.area::text,s.area_sf,
 (select room->>'published_status' from jsonb_array_elements(public.spatial_public_experience()->'spaces') room where room->>'id'=s.id::text) published_status
 from public.spatial_spaces s where s.office_number='L-2'`);
assert.deepEqual(correctedL2.rows[0], {
  status: "Reserved",
  inventory_member_label: null,
  inventory_company_id: null,
  area: "0",
  area_sf: null,
  published_status: "Reserved",
});
// Rehearse the bounded correction against the original import, then repeat it.
const deskCorrection = readFileSync(
  root +
    "/supabase/migrations/20261112234929_reconcile_shared_desk_availability.sql",
  "utf8",
);
await db.exec(
  "update public.spatial_desks set status=null,availability_verified=false where status='Available' and company_id is null",
);
await db.exec(deskCorrection);
await db.exec(deskCorrection);
assert.equal(
  (
    await db.query(
      "select count(*)::int n from public.spatial_desks where status='Available' and availability_verified",
    )
  ).rows[0].n,
  29,
);
assert.equal(
  (
    await db.query(
      "select count(*)::int n from public.spatial_desks where status='Occupied' and availability_verified",
    )
  ).rows[0].n,
  15,
);
const publishedMembers = await db.query(
  `select count(*)::int count from jsonb_array_elements(public.spatial_public_experience()->'desks') d where d->>'company' is not null`,
);
assert.equal(publishedMembers.rows[0].count, 15);
const workbookIds = await db.query(
  `select id from public.spatial_spaces order by id`,
);
await db.exec(workbookImport);
assert.deepEqual(
  (await db.query(`select id from public.spatial_spaces order by id`)).rows,
  workbookIds.rows,
);
console.log(
  "Workbook import OK: 74 spaces, 22 assets, 44 desks; 15 occupied and 29 available; repeat import retains IDs",
);

// Rehearse the emergency rollback after publication metadata has values. The
// public choices are intentionally removed, while every canonical record and
// relationship must survive unchanged.
const beforeRollback = await db.query(`
select
 (select count(*) from public.spatial_buildings)::int as buildings,
 (select count(*) from public.spatial_floors)::int as floors,
 (select count(*) from public.spatial_scans)::int as scans,
 (select count(*) from public.spatial_scan_floors)::int as scan_floors,
 (select count(*) from public.spatial_spaces)::int as spaces,
 (select count(*) from public.spatial_markers)::int as markers,
 (select count(*) from public.spatial_blueprints)::int as blueprints
`);
await db.exec(
  readFileSync(root + "/scripts/rollback-public-experience.sql", "utf8"),
);
const afterRollback = await db.query(`
select
 (select count(*) from public.spatial_buildings)::int as buildings,
 (select count(*) from public.spatial_floors)::int as floors,
 (select count(*) from public.spatial_scans)::int as scans,
 (select count(*) from public.spatial_scan_floors)::int as scan_floors,
 (select count(*) from public.spatial_spaces)::int as spaces,
 (select count(*) from public.spatial_markers)::int as markers,
 (select count(*) from public.spatial_blueprints)::int as blueprints,
 to_regprocedure('public.spatial_public_experience(boolean)') is null as rpc_removed,
 not exists(
   select 1 from information_schema.columns
   where table_schema='public' and table_name='spatial_buildings'
     and column_name='public_published'
 ) as publication_columns_removed
`);
assert.deepEqual(
  Object.fromEntries(
    Object.entries(afterRollback.rows[0]).filter(
      ([key]) => !["rpc_removed", "publication_columns_removed"].includes(key),
    ),
  ),
  beforeRollback.rows[0],
);
assert.equal(afterRollback.rows[0].rpc_removed, true);
assert.equal(afterRollback.rows[0].publication_columns_removed, true);
console.log("Rollback rehearsal OK rollback-public-experience.sql");
await db.close();
