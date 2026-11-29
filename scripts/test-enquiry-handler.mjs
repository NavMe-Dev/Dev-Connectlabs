import assert from "node:assert/strict";
import test from "node:test";
import { createEnquiryHandler } from "../supabase/functions/_shared/enquiry-handler.ts";

const origin = "http://127.0.0.1:5173";
const body = {
  submissionId: "f1000000-0000-4000-8000-000000000001",
  context: {
    buildingId: "b1000000-0000-4000-8000-000000000001",
    scanId: "c1000000-0000-4000-8000-000000000001",
    source: "general",
  },
  values: {
    firstName: "Ada",
    lastName: "Lovelace",
    company: "Example Lab",
    email: "ada@example.test",
    phone: "",
    interest: "Taking a Tour",
    referral: "Internet Search",
    message: "Please tell me about this space.",
  },
  website: "",
};
const request = (value = body, options = {}) =>
  new Request("https://example.invalid/functions/v1/submit-enquiry", {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "x-forwarded-for": "192.0.2.42",
      ...options.headers,
    },
    body: typeof value === "string" ? value : JSON.stringify(value),
    ...options,
  });
const handler = (submit) =>
  createEnquiryHandler({
    allowedOrigins: [origin, "*"],
    rateSecret: "test-only-private-signing-key",
    submit,
  });

test("submission normalizes fields and sends only verified context keys and private network/sender digests", async () => {
  let captured;
  const run = handler(async (args) => {
    captured = args;
    return { data: { enquiryId: args.submission_id }, error: null };
  });
  const response = await run(
    request({
      ...body,
      context: { ...body.context, roomNumber: "forged", modelId: "forged" },
      values: { ...body.values, firstName: " Ada " },
    }),
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { enquiryId: body.submissionId });
  assert.equal(captured.submitted_values.firstName, "Ada");
  assert.deepEqual(captured.submitted_context, {
    buildingId: body.context.buildingId,
    scanId: body.context.scanId,
    spaceId: null,
    source: "general",
  });
  assert.match(captured.network_hash, /^[a-f0-9]{64}$/);
  assert.match(captured.sender_hash, /^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(captured).includes("192.0.2.42"));
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("exact CORS origins, methods and content types are enforced before submission", async () => {
  let calls = 0;
  const run = handler(async () => {
    calls++;
    return { data: null, error: null };
  });
  const forbidden = await run(
    request(body, {
      headers: {
        Origin: "https://untrusted.invalid",
        "Content-Type": "application/json",
      },
    }),
  );
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.headers.get("Access-Control-Allow-Origin"), null);
  const preflight = await run(
    new Request("https://example.invalid", {
      method: "OPTIONS",
      headers: { Origin: origin },
    }),
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origin);
  assert.equal(
    (
      await run(
        new Request("https://example.invalid", { headers: { Origin: origin } }),
      )
    ).status,
    405,
  );
  assert.equal(
    (
      await run(
        request(body, {
          headers: { Origin: origin, "Content-Type": "text/plain" },
        }),
      )
    ).status,
    415,
  );
  assert.equal(calls, 0);
});

test("server rejects required fields, invalid options, hidden bot fields and oversized streamed bodies", async () => {
  let calls = 0;
  const run = handler(async () => {
    calls++;
    return { data: null, error: null };
  });
  const invalid = await run(
    request({
      ...body,
      values: { ...body.values, email: "bad", interest: "unknown" },
    }),
  );
  assert.equal(invalid.status, 400);
  const result = await invalid.json();
  assert.ok(result.fields.email && result.fields.interest);
  assert.equal((await run(request({ ...body, values: {} }))).status, 400);
  assert.equal(
    (await run(request({ ...body, website: "https://bot.invalid" }))).status,
    400,
  );
  assert.equal(
    (await run(request({ ...body, submissionId: "invalid" }))).status,
    400,
  );
  assert.equal((await run(request("{"))).status, 400);
  assert.equal((await run(request("x".repeat(33 * 1024)))).status, 413);
  assert.equal(calls, 0);
});

test("retry payload digests remain stable after normalization; email case shares a durable sender bucket", async () => {
  const captured = [];
  const run = handler(async (args) => {
    captured.push(args);
    return { data: { enquiryId: args.submission_id }, error: null };
  });
  await run(request(body));
  await run(
    request({ ...body, values: { ...body.values, firstName: " Ada " } }),
  );
  await run(
    request({
      ...body,
      values: { ...body.values, email: body.values.email.toUpperCase() },
    }),
  );
  assert.equal(captured[0].submission_hash, captured[1].submission_hash);
  assert.equal(captured[0].sender_hash, captured[2].sender_hash);
  assert.notEqual(captured[0].submission_hash, captured[2].submission_hash);
});

test("database failures return safe retryable errors, status conflicts and rate headers without leaking SQL", async () => {
  for (const [message, expected] of [
    ["enquiry_rate_limited", 429],
    ["enquiry_conflict", 409],
    ["enquiry_context_unavailable", 409],
    ["private SQL failure details", 503],
  ]) {
    const response = await handler(async () => ({
      data: null,
      error: { message },
    }))(request());
    assert.equal(response.status, expected);
    assert.ok(!(await response.text()).includes("private SQL"));
    if (expected === 429)
      assert.equal(response.headers.get("Retry-After"), "3600");
  }
});
