import assert from "node:assert/strict";
import test from "node:test";
import {
  createAnalyticsAccountHandler,
  validateAnalyticsAccount,
} from "../supabase/functions/_shared/analytics-account-handler.ts";
import { provisionAnalyticsAccount } from "../supabase/functions/_shared/analytics-account-provisioning.ts";
import { AccountAuthorizationError } from "../supabase/functions/_shared/account-session.ts";

const origin = "http://127.0.0.1:5173";
const buildingId = "b1000000-0000-4000-8000-000000000001";
const input = {
  email: "client@example.test",
  password: "sample-client-passphrase",
  buildingIds: [buildingId],
};
const request = (body = input, headers = {}, method = "POST") =>
  new Request("https://example.test/functions/v1/create-analytics-user", {
    method,
    headers: {
      Origin: origin,
      Authorization: "Bearer owner-token",
      "Content-Type": "application/json",
      ...headers,
    },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
const handler = (overrides = {}) =>
  createAnalyticsAccountHandler({
    allowedOrigins: [origin, "*"],
    authorize: async () => "owner-id",
    create: async () => ({ userId: "client-id", email: input.email }),
    ...overrides,
  });

test("account creation requires exact origin, POST, JSON and owner authentication", async () => {
  let calls = 0;
  const run = handler({
    create: async () => {
      calls++;
      return { userId: "id", email: input.email };
    },
  });
  assert.equal(
    (await run(request(input, { Origin: "https://forbidden.example" }))).status,
    403,
  );
  assert.equal((await run(request(input, { Authorization: "" }))).status, 401);
  assert.equal(
    (await run(request(input, { "Content-Type": "text/plain" }))).status,
    415,
  );
  assert.equal((await run(request(input, {}, "GET"))).status, 405);
  assert.equal(
    (await run(request(input, { "content-length": "9000" }))).status,
    413,
  );
  assert.equal(
    (await handler({ authorize: async () => null })(request())).status,
    403,
  );
  assert.equal(calls, 0);
  assert.equal((await run(request(input, {}, "OPTIONS"))).status, 204);
});

test("expired sign-in requests reauthentication without creating an analytics account", async () => {
  let creates = 0;
  const response = await handler({
    authorize: async () => {
      throw new AccountAuthorizationError(
        401,
        "Your sign-in has expired. Sign in again to create a user.",
        "reauthentication_required",
      );
    },
    create: async () => {
      creates++;
      return { userId: "client-id", email: input.email };
    },
  })(request());
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    error: "Your sign-in has expired. Sign in again to create a user.",
    code: "reauthentication_required",
  });
  assert.equal(creates, 0);
});

test("validated account request ignores forged role and owner fields and scopes distinct properties", async () => {
  let captured;
  const response = await handler({
    authorize: async (token, ids) => {
      assert.equal(token, "owner-token");
      assert.deepEqual(ids, [buildingId]);
      return "verified-owner";
    },
    create: async (...args) => {
      captured = args;
      return { userId: "client-id", email: input.email };
    },
  })(
    request({
      ...input,
      email: " Client@Example.Test ",
      buildingIds: [buildingId, buildingId],
      role: "Superadmin",
      ownerId: "forged",
    }),
  );
  assert.equal(response.status, 201);
  assert.deepEqual(captured, [input, "verified-owner", "owner-token"]);
  assert.deepEqual(await response.json(), {
    userId: "client-id",
    email: input.email,
  });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("invalid account values and oversized streaming bodies are rejected", async () => {
  for (const changed of [
    { email: "invalid" },
    { password: "short" },
    { buildingIds: [] },
    { buildingIds: ["invalid-id"] },
  ])
    assert.equal(
      (await handler()(request({ ...input, ...changed }))).status,
      400,
    );
  assert.equal(
    (await handler()(request({ ...input, extra: "x".repeat(8192) }))).status,
    413,
  );
  assert.throws(() => validateAnalyticsAccount(null));
});

test("provider exceptions do not echo credentials or internal errors", async () => {
  const response = await handler({
    create: async () => {
      throw new Error(input.password);
    },
  })(request());
  assert.equal(response.status, 503);
  assert.ok(!(await response.text()).includes(input.password));
});

function store(overrides = {}) {
  const calls = [];
  return {
    calls,
    adapter: {
      createUser: async (values) => {
        calls.push(["create", values]);
        return { id: "fresh-client" };
      },
      grant: async (...args) => {
        calls.push(["grant", ...args]);
      },
      activate: async (id) => {
        calls.push(["activate", id]);
      },
      remove: async (id) => {
        calls.push(["remove", id]);
      },
      ...overrides,
    },
  };
}

test("new identity is banned with trusted owner metadata until owner-scoped grants persist", async () => {
  const { calls, adapter } = store();
  assert.deepEqual(
    await provisionAnalyticsAccount(input, "owner-id", "owner-token", adapter),
    { userId: "fresh-client", email: input.email },
  );
  assert.deepEqual(calls, [
    [
      "create",
      {
        email: input.email,
        password: input.password,
        email_confirm: true,
        ban_duration: "876000h",
        app_metadata: { connectlabs_analytics_created_by: "owner-id" },
      },
    ],
    ["grant", "fresh-client", [buildingId], "owner-token"],
    ["activate", "fresh-client"],
  ]);
});

test("grant failure never activates and cleanup touches only this request's fresh identity", async () => {
  const { calls, adapter } = store({
    grant: async () => {
      throw new Error("denied");
    },
  });
  await assert.rejects(
    provisionAnalyticsAccount(input, "owner-id", "owner-token", adapter),
  );
  assert.equal(
    calls.some(([action]) => action === "activate"),
    false,
  );
  assert.deepEqual(calls.at(-1), ["remove", "fresh-client"]);
});

test("existing identity is never reused or deleted and activation failure is cleaned up", async () => {
  const existing = store({
    createUser: async () => {
      throw new Error("existing account");
    },
  });
  await assert.rejects(
    provisionAnalyticsAccount(
      input,
      "owner-id",
      "owner-token",
      existing.adapter,
    ),
  );
  assert.deepEqual(existing.calls, []);
  const partial = store({
    activate: async () => {
      throw new Error("unavailable");
    },
    remove: async (id) => {
      partial.calls.push(["remove", id]);
      throw new Error("cleanup unavailable");
    },
  });
  await assert.rejects(
    provisionAnalyticsAccount(
      input,
      "owner-id",
      "owner-token",
      partial.adapter,
    ),
    /Account setup failed/,
  );
  assert.deepEqual(partial.calls.at(-1), ["remove", "fresh-client"]);
});
