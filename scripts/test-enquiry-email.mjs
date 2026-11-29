import assert from "node:assert/strict";
import test from "node:test";
import {
  createEmailDelivery,
  createResend,
} from "../supabase/functions/_shared/enquiry-email.ts";
import { createEmailAdminHandler } from "../supabase/functions/_shared/enquiry-email-admin-handler.ts";
import { createEnquiryHandler } from "../supabase/functions/_shared/enquiry-handler.ts";
import { emailSettingsError } from "../supabase/functions/_shared/enquiry-email-contract.ts";

const buildingId = "b1000000-0000-4000-8000-000000000001";
const enquiryId = "f1000000-0000-4000-8000-000000000001";
function fixture({
  configured = true,
  verified = true,
  fail = false,
  failReceipt = false,
} = {}) {
  const settings = {
    building_id: buildingId,
    recipient_email: "craig@example.test",
    sender_email: "ask@example.test",
    sender_domain: "example.test",
    notifications_enabled: true,
    visitor_confirmation_enabled: true,
    provider_domain_id: "domain-1",
    domain_verified_at: new Date().toISOString(),
  };
  const enquiry = {
    id: enquiryId,
    first_name: "Ada",
    last_name: "Lovelace",
    company: "Research Co",
    email: "ada@example.test",
    phone: "555",
    interest: "Taking a Tour",
    referral: "Broker",
    message: "<script>alert('unsafe')</script>\nHello",
    room_number: "L-15",
    submitted_at: new Date().toISOString(),
  };
  const job = {
    id: "job-1",
    enquiry_id: enquiryId,
    building_id: buildingId,
    kind: "notification",
    dedupe_key: `notification/${enquiryId}`,
    status: "pending",
    attempt_count: 0,
    payload: null,
    provider_id: null,
    lease_token: null,
  };
  const requests = [];
  const receipts = new Map();
  const provider = createResend(
    configured ? "private-test-key" : "",
    async (url, init) => {
      requests.push({ url, ...init });
      if (url.includes("/domains/"))
        return Response.json({
          name: settings.sender_domain,
          status: verified ? "verified" : "pending",
        });
      if (fail)
        return Response.json(
          { message: "raw secret and PII must not leak" },
          { status: 500 },
        );
      const key = init.headers["Idempotency-Key"];
      if (!receipts.has(key))
        receipts.set(key, `provider-${receipts.size + 1}`);
      return Response.json({ id: receipts.get(key) });
    },
  );
  const store = {
    async settings() {
      return { ...settings };
    },
    async enquiry() {
      return enquiry;
    },
    async job() {
      return { ...job };
    },
    async claim(id, payload) {
      if (
        job.lease_token ||
        job.provider_id ||
        job.next_attempt_at > new Date().toISOString()
      )
        return null;
      job.payload ||= structuredClone(payload);
      job.attempt_count++;
      job.lease_token = crypto.randomUUID();
      job.status = "processing";
      return structuredClone(job);
    },
    async finish(claimed, changes) {
      if (failReceipt && changes.provider_id) {
        failReceipt = false;
        throw new Error("Database temporarily unavailable");
      }
      if (claimed.lease_token !== job.lease_token) return;
      Object.assign(job, changes, { lease_token: null });
    },
    async block(id, reason) {
      if (!job.lease_token)
        Object.assign(job, { status: "blocked", last_error: reason });
    },
  };
  return {
    settings,
    enquiry,
    job,
    requests,
    receipts,
    run: createEmailDelivery(store, provider),
    provider,
  };
}

test("email remains blocked without a key, a verified domain, or enabled notifications", async () => {
  for (const options of [{ configured: false }, { verified: false }, {}]) {
    const f = fixture(options);
    if (!Object.keys(options).length) f.settings.notifications_enabled = false;
    await f.run(f.job.id);
    assert.equal(f.job.status, "blocked");
    assert.equal(f.job.attempt_count, 0);
    assert.equal(f.requests.filter((r) => r.method === "POST").length, 0);
  }
});
test("notification includes every required field as plain text, with an immutable provider key", async () => {
  const f = fixture();
  await f.run(f.job.id);
  await f.run(f.job.id);
  assert.equal(f.job.status, "accepted");
  assert.equal(f.receipts.size, 1);
  assert.equal(f.job.attempt_count, 1);
  assert.equal(f.job.payload.reply_to, f.enquiry.email);
  for (const key of [
    "first_name",
    "last_name",
    "company",
    "email",
    "phone",
    "interest",
    "referral",
    "message",
    "room_number",
  ])
    assert.ok(f.job.payload.text.includes(f.enquiry[key]));
  assert.equal(f.job.payload.html, undefined);
  const request = f.requests.find((r) => r.method === "POST");
  assert.equal(
    request.headers["Idempotency-Key"],
    `ask-craig/notification/${enquiryId}`,
  );
  assert.ok(!JSON.stringify(f.job).includes("private-test-key"));
});
test("concurrent deliveries claim only one message", async () => {
  const f = fixture();
  await Promise.all([f.run(f.job.id), f.run(f.job.id), f.run(f.job.id)]);
  assert.equal(f.job.attempt_count, 1);
  assert.equal(f.receipts.size, 1);
});
test("provider failures retain the enquiry and a retryable job without raw response data", async () => {
  const f = fixture({ fail: true });
  await f.run(f.job.id);
  assert.equal(f.job.status, "failed");
  assert.equal(f.job.attempt_count, 1);
  assert.ok(f.job.next_attempt_at);
  assert.ok(!f.job.last_error.includes("raw secret"));
  assert.equal(f.enquiry.id, enquiryId);
});
test("a lost database acknowledgement retries the same payload and key, even after recipient edits", async () => {
  const f = fixture({ failReceipt: true });
  await assert.rejects(() => f.run(f.job.id));
  const payload = structuredClone(f.job.payload);
  f.job.lease_token = null; // Simulate lease expiration during recovery.
  f.settings.recipient_email = "new-recipient@example.test";
  f.enquiry.message = "Edited after first attempt";
  await f.run(f.job.id);
  assert.deepEqual(f.job.payload, payload);
  assert.equal(f.receipts.size, 1);
  assert.equal(f.requests.filter((r) => r.method === "POST").length, 2);
});
test("visitor confirmations are separate transactional receipts without echoing user content", async () => {
  const f = fixture();
  f.job.kind = "confirmation";
  f.job.dedupe_key = `confirmation/${enquiryId}`;
  await f.run(f.job.id);
  assert.deepEqual(f.job.payload.to, [f.enquiry.email]);
  assert.ok(!f.job.payload.text.includes(f.enquiry.message));
  const disabled = fixture();
  disabled.job.kind = "confirmation";
  disabled.settings.visitor_confirmation_enabled = false;
  await disabled.run(disabled.job.id);
  assert.equal(disabled.job.status, "blocked");
});
test("changing the sender blocks a previously-attempted notification", async () => {
  const f = fixture({ fail: true });
  await f.run(f.job.id);
  f.settings.sender_email = "new@example.test";
  await f.run(f.job.id);
  assert.equal(f.job.status, "blocked");
  assert.equal(f.job.attempt_count, 1);
});
test("admin actions reject missing credentials, outsiders, bad origins and invalid request IDs before execution", async () => {
  let actions = 0;
  const run = createEmailAdminHandler({
    allowedOrigins: ["http://localhost:5173", "*"],
    authorize: async (bid, token) => bid === buildingId && token === "owner",
    perform: async () => {
      actions++;
      return { configured: false };
    },
  });
  const request = (
    token,
    body = { buildingId, action: "status" },
    origin = "http://localhost:5173",
  ) =>
    new Request("https://example.test/admin", {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
  assert.equal((await run(request(null))).status, 401);
  assert.equal((await run(request("stranger"))).status, 403);
  assert.equal(
    (await run(request("owner", undefined, "https://evil.test"))).status,
    403,
  );
  assert.equal(
    (
      await run(
        request("owner", { buildingId, action: "test", requestId: "invalid" }),
      )
    ).status,
    400,
  );
  assert.equal(actions, 0);
  assert.equal((await run(request("owner"))).status, 200);
  assert.equal(actions, 1);
});
test("submission success survives email outages and receipt retries still return the saved ID", async () => {
  const f = fixture();
  let notifications = 0;
  const rows = new Map();
  const run = createEnquiryHandler({
    allowedOrigins: ["http://localhost:5173"],
    rateSecret: "local-only",
    submit: async (args) => {
      rows.set(args.submission_id, args);
      return { data: { enquiryId: args.submission_id }, error: null };
    },
    notify: async () => {
      notifications++;
      throw new Error("Provider unavailable");
    },
  });
  const body = {
    submissionId: enquiryId,
    values: {
      firstName: "Ada",
      lastName: "Lovelace",
      company: "Research Co",
      email: "ada@example.test",
      phone: "",
      interest: "Taking a Tour",
      referral: "Broker",
      message: "Please contact me.",
    },
    context: { buildingId, source: "general" },
  };
  for (let i = 0; i < 2; i++) {
    const response = await run(
      new Request("https://example.test/submit", {
        method: "POST",
        headers: {
          Origin: "http://localhost:5173",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { enquiryId });
  }
  assert.equal(rows.size, 1);
  assert.equal(notifications, 2);
});

test("configuration can be saved incrementally but incomplete configuration never passes the sending gate", () => {
  const partial = {
    recipient_email: "craig@example.test",
    sender_email: "",
    sender_domain: "",
  };
  assert.equal(emailSettingsError(partial, true), "");
  assert.ok(emailSettingsError(partial));
  assert.ok(
    emailSettingsError(
      {
        ...partial,
        sender_email: "ask@wrong.test",
        sender_domain: "example.test",
      },
      true,
    ),
  );
  assert.ok(
    emailSettingsError({ ...partial, recipient_email: "not-an-email" }, true),
  );
});
test("provider configuration checks reject a wrong, pending or sending-disabled domain", async () => {
  const f = fixture();
  for (const domain of [
    { name: "other.test", status: "verified" },
    { name: "example.test", status: "pending" },
    {
      name: "example.test",
      status: "verified",
      capabilities: { sending: "disabled" },
    },
  ]) {
    const provider = createResend("server-only-test", async () =>
      Response.json(domain),
    );
    assert.equal(await provider.verified(f.settings), false);
  }
});
test("delivery reporting distinguishes provider acceptance, delivery, bounce and complaints", async () => {
  for (const [event, expected] of [
    ["sent", "accepted"],
    ["delivered", "delivered"],
    ["bounced", "bounced"],
    ["complained", "complained"],
    ["delivery_delayed", "accepted"],
  ]) {
    const provider = createResend("server-only-test", async () =>
      Response.json({ last_event: event }),
    );
    assert.equal(await provider.delivery("provider-1"), expected);
  }
});
