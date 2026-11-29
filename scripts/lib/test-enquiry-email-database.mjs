import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export async function testEnquiryEmailDatabase({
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
}) {
  await as("postgres");
  const before = (
    await db.query("select count(*)::int n from public.spatial_enquiries")
  ).rows[0].n;
  await db.exec(
    readFileSync(
      root +
        "/supabase/migrations/20261111175922_ask_craig_email_notifications.sql",
      "utf8",
    ),
  );
  assert.equal(
    (await db.query("select count(*)::int n from public.spatial_enquiries"))
      .rows[0].n,
    before,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from public.spatial_enquiry_emails",
      )
    ).rows[0].n,
    0,
  );
  await as("anon");
  for (const table of [
    "spatial_enquiry_email_settings",
    "spatial_enquiry_emails",
  ])
    await denied(() => db.query(`select * from public.${table}`));
  await denied(() =>
    db.query(
      "select public.spatial_claim_enquiry_email(gen_random_uuid(),'{}')",
    ),
  );
  await denied(() =>
    db.query("select public.spatial_queue_enquiry_test($1,gen_random_uuid())", [
      building,
    ]),
  );
  await as("authenticated", stranger);
  await denied(() =>
    db.query(
      "insert into public.spatial_enquiry_email_settings(building_id) values($1)",
      [building],
    ),
  );
  await as("authenticated", owner);
  await db.query(
    "insert into public.spatial_enquiry_email_settings(building_id,recipient_email,sender_email,sender_domain) values($1,'craig@example.test','ask@example.test','example.test')",
    [building],
  );
  await denied(() =>
    db.query(
      "update public.spatial_enquiry_email_settings set domain_verified_at=now()",
    ),
  );
  await denied(() =>
    db.query(
      "update public.spatial_enquiry_email_settings set provider_domain_id='forged'",
    ),
  );
  await denied(() =>
    db.query(
      "update public.spatial_enquiry_email_settings set building_id=$1",
      [otherBuilding],
    ),
  );
  await denied(
    () =>
      db.query(
        "update public.spatial_enquiry_email_settings set sender_domain='different.test'",
      ),
    "23514",
  );
  await as("authenticated", stranger);
  assert.equal(
    (await db.query("select * from public.spatial_enquiry_email_settings")).rows
      .length,
    0,
  );
  assert.equal(
    (
      await db.query(
        "update public.spatial_enquiry_email_settings set notifications_enabled=true returning building_id",
      )
    ).rows.length,
    0,
  );
  await as("service_role");
  // Off by default: saving still works; no historical or disabled emails.
  await submit(
    300,
    { ...values, email: "off@example.test" },
    undefined,
    "email-off-network",
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from public.spatial_enquiry_emails",
      )
    ).rows[0].n,
    0,
  );
  await as("authenticated", owner);
  await db.query(
    "update public.spatial_enquiry_email_settings set notifications_enabled=true,visitor_confirmation_enabled=true where building_id=$1",
    [building],
  );
  await as("service_role");
  const receipt = await submit(
    301,
    { ...values, email: "on@example.test" },
    undefined,
    "email-on-network",
  );
  await submit(
    301,
    { ...values, email: "on@example.test" },
    undefined,
    "email-on-network",
  );
  let jobs = (
    await db.query(
      "select * from public.spatial_enquiry_emails where enquiry_id=$1 order by kind",
      [receipt.enquiryId],
    )
  ).rows;
  assert.equal(jobs.length, 2);
  assert.deepEqual(
    jobs.map((job) => job.kind),
    ["confirmation", "notification"],
  );
  const job = jobs[1];
  const payload = {
    from: "ask@example.test",
    to: ["craig@example.test"],
    subject: "Test",
    text: "Test",
  };
  const claim = async (id, data = payload) =>
    (
      await db.query("select public.spatial_claim_enquiry_email($1,$2) job", [
        id,
        JSON.stringify(data),
      ])
    ).rows[0].job;
  const first = await claim(job.id);
  assert.equal(first.attempt_count, 1);
  assert.equal(await claim(job.id), null); // Other isolates cannot steal a live lease.
  await db.query(
    "update public.spatial_enquiry_emails set lease_until=now()-interval '1 second' where id=$1",
    [job.id],
  );
  const retry = await claim(job.id, {
    ...payload,
    to: ["changed@example.test"],
  });
  assert.deepEqual(retry.payload, payload); // Snapshot survives configuration changes.
  assert.notEqual(first.lease_token, retry.lease_token);
  const staleWrite = await db.query(
    "update public.spatial_enquiry_emails set status='failed' where id=$1 and lease_token=$2 returning id",
    [job.id, first.lease_token],
  );
  assert.equal(staleWrite.rows.length, 0);
  await db.query(
    "update public.spatial_enquiry_emails set status='accepted',provider_id='provider-1',lease_until=null,lease_token=null where id=$1",
    [job.id],
  );
  assert.equal(await claim(job.id), null);
  const other = jobs[0];
  await db.query(
    "update public.spatial_enquiry_emails set first_attempt_at=now()-interval '24 hours',status='failed' where id=$1",
    [other.id],
  );
  assert.equal(await claim(other.id), null);
  assert.equal(
    (
      await db.query(
        "select status from public.spatial_enquiry_emails where id=$1",
        [other.id],
      )
    ).rows[0].status,
    "uncertain",
  );
  await db.query(
    "update public.spatial_enquiry_email_settings set provider_domain_id='domain-1',domain_verified_at=now() where building_id=$1",
    [building],
  );
  await as("authenticated", owner);
  await db.query(
    "update public.spatial_enquiry_email_settings set recipient_email='another@example.test' where building_id=$1",
    [building],
  );
  assert.ok(
    (
      await db.query(
        "select domain_verified_at from public.spatial_enquiry_email_settings",
      )
    ).rows[0].domain_verified_at,
  );
  await db.query(
    "update public.spatial_enquiry_email_settings set sender_email='new@example.test' where building_id=$1",
    [building],
  );
  assert.equal(
    (
      await db.query(
        "select domain_verified_at from public.spatial_enquiry_email_settings",
      )
    ).rows[0].domain_verified_at,
    null,
  );
  assert.equal(
    (
      await db.query(
        "select id,status,attempt_count from public.spatial_enquiry_emails",
      )
    ).rows.length,
    2,
  );
  await denied(() =>
    db.query("select payload from public.spatial_enquiry_emails"),
  );
  await denied(() =>
    db.query("update public.spatial_enquiry_emails set status='delivered'"),
  );
  await as("authenticated", stranger);
  assert.equal(
    (await db.query("select id from public.spatial_enquiry_emails")).rows
      .length,
    0,
  );
  await as("service_role");
  const testId = "f9000000-0000-4000-8000-000000000001";
  const queue = async (id) =>
    (
      await db.query("select public.spatial_queue_enquiry_test($1,$2) id", [
        building,
        id,
      ])
    ).rows[0].id;
  assert.equal(await queue(testId), await queue(testId));
  for (let i = 2; i <= 5; i++)
    await queue(`f9000000-0000-4000-8000-00000000000${i}`);
  await denied(() => queue("f9000000-0000-4000-8000-000000000006"), "P0001");
  assert.equal(
    (await db.query("select count(*)::int n from public.spatial_enquiries"))
      .rows[0].n,
    before + 2,
  );
  console.log(
    "Email migration checks passed: no backfill, owner-only configuration/status, hidden payloads, disabled delivery, transactional outbox, duplicate receipts, immutable retry payloads, leases, expired retry window, verification invalidation and bounded idempotent tests.",
  );
}
