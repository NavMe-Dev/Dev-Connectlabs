import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { testEnquiryEmailDatabase } from "./lib/test-enquiry-email-database.mjs";

// An isolated local rehearsal. This script never connects to Supabase.
const root = fileURLToPath(new URL("..", import.meta.url));
const db = new PGlite({ extensions: { btree_gist } });
const owner = "a1000000-0000-4000-8000-000000000001";
const stranger = "a1000000-0000-4000-8000-000000000002";
const building = "b1000000-0000-4000-8000-000000000001";
const otherBuilding = "b1000000-0000-4000-8000-000000000002";
const floor = "d1000000-0000-4000-8000-000000000001";
const scan = "c1000000-0000-4000-8000-000000000001";
const room = "e1000000-0000-4000-8000-000000000001";
const draft = "e1000000-0000-4000-8000-000000000002";
const values = {
  firstName: "Ada",
  lastName: "Lovelace",
  company: "Example Lab",
  email: "ada@example.test",
  phone: "",
  interest: "Taking a Tour",
  referral: "Internet Search",
  message: "Please tell me about this space.",
};
const context = {
  buildingId: building,
  scanId: scan,
  spaceId: room,
  source: "space",
};
const hash = (value) => createHash("sha256").update(value).digest("hex");
const id = (n) => `f1000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
async function submit(
  n,
  data = values,
  metadata = context,
  network = "network-one",
  digest = null,
) {
  return (
    await db.query(
      "select public.spatial_submit_enquiry($1::uuid,$2::jsonb,$3::jsonb,$4,$5,$6) as receipt",
      [
        id(n),
        JSON.stringify(data),
        JSON.stringify(metadata),
        digest || hash(JSON.stringify({ data, metadata })),
        hash(network),
        hash(data.email.toLowerCase()),
      ],
    )
  ).rows[0].receipt;
}
async function denied(action, code = "42501") {
  await assert.rejects(action, (error) => error.code === code);
}
async function as(role, user = "") {
  await db.exec(`reset role; set role ${role}`);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
}

try {
  await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage; create schema extensions;
  create table auth.users(id uuid primary key,email text,aud text,role text,raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
  alter table storage.objects enable row level security;
  grant usage on schema storage to anon,authenticated;
  grant select,insert,update,delete on storage.objects to anon,authenticated;
  create function storage.foldername(name text) returns text[] language sql immutable as $$select string_to_array(name,'/')$$;
  `);
  // Mirror the approved/live schema. --email rehearses the additive email
  // migration after the original enquiry fixtures, so it is applied later.
  for (const name of readdirSync(root + "/supabase/migrations")
    .filter(
      (name) =>
        name.endsWith(".sql") &&
        !name.endsWith("_space_option_management.sql") &&
        (!process.argv.includes("--email") ||
          !name.endsWith("_ask_craig_email_notifications.sql")),
    )
    .sort())
    await db.exec(readFileSync(root + "/supabase/migrations/" + name, "utf8"));
  await db.query(
    "insert into auth.users(id,email) values ($1,'owner@example.test'),($2,'stranger@example.test')",
    [owner, stranger],
  );
  await db.query(
    "insert into public.spatial_buildings(id,owner_id,name,public_published) values ($1,$2,'Example Building',true),($3,$4,'Other Building',false)",
    [building, owner, otherBuilding, stranger],
  );
  await db.query(
    "insert into public.spatial_floors(id,building_id,name,floor_number,public_published) values ($1,$2,'Level 7',7,true)",
    [floor, building],
  );
  await db.query(
    "insert into public.spatial_scans(id,building_id,name,model_id,original_url) values ($1,$2,'Example Scan','example1234','https://my.matterport.com/show/?m=example1234')",
    [scan, building],
  );
  await db.query(
    "insert into public.spatial_scan_floors(building_id,scan_id,floor_id) values ($1,$2,$3)",
    [building, scan, floor],
  );
  await db.query(
    "insert into public.spatial_spaces(id,building_id,floor_id,name,office_number,type,status,public_published) values ($1,$2,$3,'Lab One','L-1','Private office','Available',true),($4,$2,$3,'Draft Lab','L-2','Private office','Available',false)",
    [room, building, floor, draft],
  );

  await as("anon");
  await denied(() => db.query("select id,email from public.spatial_enquiries"));
  await denied(() =>
    db.query("insert into public.spatial_enquiries(id) values ($1)", [id(1)]),
  );
  await denied(() =>
    db.query("update public.spatial_enquiries set status='closed'"),
  );
  await denied(() => submit(1));

  await as("service_role");
  const receipt = await submit(1);
  assert.deepEqual(receipt, { enquiryId: id(1) });
  assert.deepEqual(await submit(1), receipt);
  await denied(
    () => submit(1, values, context, "network-one", hash("changed")),
    "P0001",
  );
  await denied(
    () => submit(2, { ...values, interest: "Invented option" }),
    "22023",
  );
  await denied(() => submit(2, { ...values, message: "" }), "22023");
  await denied(() => submit(2, { ...values, email: "invalid" }), "22023");
  await denied(
    () => submit(2, { ...values, message: "a".repeat(5001) }),
    "22023",
  );
  await denied(
    () => submit(2, values, { ...context, spaceId: draft }),
    "P0001",
  );
  await denied(
    () => submit(2, values, { ...context, buildingId: otherBuilding }),
    "P0001",
  );
  await denied(
    () => submit(2, values, { ...context, source: "general" }),
    "22023",
  );

  await as("postgres");
  const persisted = (
    await db.query(
      "select room_number,model_id,consent,status from public.spatial_enquiries where id=$1",
      [id(1)],
    )
  ).rows[0];
  assert.deepEqual(persisted, {
    room_number: "L-1",
    model_id: "example1234",
    consent: null,
    status: "new",
  });
  await db.query(
    "update public.spatial_spaces set public_published=false where id=$1",
    [room],
  );
  await as("service_role");
  assert.deepEqual(await submit(1), receipt); // Lost response retry after unpublication.
  await denied(() => submit(2), "P0001");
  await as("postgres");
  await db.query(
    "update public.spatial_spaces set public_published=true where id=$1",
    [room],
  );

  await as("authenticated", stranger);
  assert.equal(
    (await db.query("select id,email from public.spatial_enquiries")).rows
      .length,
    0,
  );
  assert.equal(
    (
      await db.query(
        "update public.spatial_enquiries set status='closed' returning id",
      )
    ).rows.length,
    0,
  );
  await denied(() => submit(2));
  await as("authenticated", owner);
  assert.equal(
    (await db.query("select id,email from public.spatial_enquiries")).rows
      .length,
    1,
  );
  assert.equal(
    (
      await db.query(
        "update public.spatial_enquiries set status='contacted' returning status",
      )
    ).rows[0].status,
    "contacted",
  );
  await denied(
    () => db.query("update public.spatial_enquiries set status='booked'"),
    "23514",
  );
  await denied(() =>
    db.query(
      "update public.spatial_enquiries set email='changed@example.test'",
    ),
  );
  await denied(() =>
    db.query("update public.spatial_enquiries set building_id=$1", [
      otherBuilding,
    ]),
  );
  await denied(() =>
    db.query("select request_hash from public.spatial_enquiries"),
  );
  await denied(() => db.query("select * from spatial_private.enquiry_limits"));

  await as("service_role");
  for (let n = 2; n <= 5; n++) await submit(n);
  await denied(() => submit(6), "P0001");
  assert.deepEqual(await submit(1), receipt); // Idempotency still works at the limit.
  for (let n = 100; n < 120; n++)
    await submit(
      n,
      { ...values, email: `sender${n}@example.test` },
      context,
      "network-two",
    );
  await denied(
    () =>
      submit(
        120,
        { ...values, email: "sender120@example.test" },
        context,
        "network-two",
      ),
    "P0001",
  );
  const concurrent = await Promise.all(
    Array.from({ length: 5 }, () =>
      submit(
        200,
        { ...values, email: "concurrent@example.test" },
        context,
        "network-three",
      ),
    ),
  );
  assert.ok(concurrent.every((result) => result.enquiryId === id(200)));
  await as("postgres");
  assert.equal(
    (
      await db.query(
        "select count(*)::integer as n from public.spatial_enquiries where id=$1",
        [id(200)],
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::integer as n from public.spatial_enquiries",
      )
    ).rows[0].n,
    26,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::integer as n from public.spatial_occupancies",
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::integer as n from public.spatial_spaces where status='Available'",
      )
    ).rows[0].n,
    2,
  );
  console.log(
    "Ask Craig database checks passed: private owner access, status-only updates, server validation, published context, receipts, durable sender/network limits and concurrent duplicate protection. Existing spaces/occupancy preserved.",
  );
  if (process.argv.includes("--email"))
    await testEnquiryEmailDatabase({
      db,
      root,
      as,
      denied,
      owner,
      stranger,
      building,
      otherBuilding,
      submit,
      values,
    });
} finally {
  await db.close();
}
