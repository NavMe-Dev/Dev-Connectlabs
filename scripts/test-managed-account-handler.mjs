import assert from "node:assert/strict";
import test from "node:test";
import {
  createManagedAccountHandler,
  validateManagedAccount,
} from "../supabase/functions/_shared/managed-account-handler.ts";
import { provisionManagedAccount } from "../supabase/functions/_shared/managed-account-provisioning.ts";
import { AccountAuthorizationError } from "../supabase/functions/_shared/account-session.ts";

const origin = "https://connectlabs.navme.space";
const buildingId = "b1000000-0000-4000-8000-000000000001";
const sections = {
  analytics: "view",
  spaces: "manage",
  companies: "none",
  equipment: "view",
  enquiries: "none",
};
const input = {
  email: "client@example.test",
  password: "sample-client-passphrase",
  buildingIds: [buildingId],
  sections,
};
const request = (body = input, headers = {}, method = "POST") =>
  new Request("https://example.test/functions/v1/create-managed-user", {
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
  createManagedAccountHandler({
    allowedOrigins: [origin, "*"],
    authorize: async () => "owner-id",
    create: async () => ({ userId: "new-id", email: input.email }),
    ...overrides,
  });

test("validates exact supported section permissions and refuses empty or owner capabilities", () => {
  assert.deepEqual(validateManagedAccount(input), input);
  assert.deepEqual(
    validateManagedAccount({ ...input, sections: { analytics: "view" } })
      .sections,
    {
      analytics: "view",
      spaces: "none",
      companies: "none",
      equipment: "none",
      enquiries: "none",
    },
  );
  for (const permissions of [
    undefined,
    [],
    {},
    { analytics: "manage" },
    { spaces: "admin" },
    { user_management: "manage" },
    { analytics: "view", publishing: "manage" },
  ])
    assert.throws(() =>
      validateManagedAccount({ ...input, sections: permissions }),
    );
});

test("requires exact origin, POST, JSON, bounded body and valid owner authentication", async () => {
  let creates = 0;
  const run = handler({
    create: async () => {
      creates++;
      return { userId: "id", email: input.email };
    },
  });
  assert.equal(
    (await run(request(input, { Origin: "https://foreign.example" }))).status,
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
    (await run(request({ ...input, extra: "x".repeat(8192) }))).status,
    413,
  );
  assert.equal(
    (await handler({ authorize: async () => null })(request())).status,
    403,
  );
  assert.equal(creates, 0);
  assert.equal((await run(request(input, {}, "OPTIONS"))).status, 204);
});

test("expired sign-in requests reauthentication without creating a managed account", async () => {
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
      return { userId: "new-id", email: input.email };
    },
  })(request());
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    error: "Your sign-in has expired. Sign in again to create a user.",
    code: "reauthentication_required",
  });
  assert.equal(creates, 0);
});

test("forged caller and owner roles are ignored and selected properties are deduplicated", async () => {
  let actual;
  const response = await handler({
    authorize: async (token, ids) => {
      assert.equal(token, "owner-token");
      assert.deepEqual(ids, [buildingId]);
      return "verified-owner";
    },
    create: async (...args) => {
      actual = args;
      return { userId: "new-id", email: input.email };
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
  assert.deepEqual(actual, [input, "verified-owner", "owner-token"]);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("bursts of more than ten owner account requests are rejected until the window expires", async () => {
  let now = 1000;
  const run = handler({ now: () => now });
  for (let attempt = 0; attempt < 10; attempt++)
    assert.equal((await run(request())).status, 201);
  const blocked = await run(request());
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get("Retry-After"), "60");
  now += 60_001;
  assert.equal((await run(request())).status, 201);
});

test("provider failures never echo credentials or internal errors", async () => {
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
        return { id: "fresh-user" };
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

test("identity stays banned until trusted ownership, exact sections and property grants persist", async () => {
  const { calls, adapter } = store();
  assert.deepEqual(
    await provisionManagedAccount(input, "owner-id", "owner-token", adapter),
    { userId: "fresh-user", email: input.email },
  );
  assert.deepEqual(calls, [
    [
      "create",
      {
        email: input.email,
        password: input.password,
        email_confirm: true,
        ban_duration: "876000h",
        app_metadata: { connectlabs_managed_created_by: "owner-id" },
      },
    ],
    ["grant", "fresh-user", [buildingId], sections, "owner-token"],
    ["activate", "fresh-user"],
  ]);
});

test("failed grants never activate and cleanup touches only the newly created identity", async () => {
  const { calls, adapter } = store({
    grant: async () => {
      throw new Error("denied");
    },
  });
  await assert.rejects(
    provisionManagedAccount(input, "owner-id", "owner-token", adapter),
  );
  assert.equal(
    calls.some(([action]) => action === "activate"),
    false,
  );
  assert.deepEqual(calls.at(-1), ["remove", "fresh-user"]);
});

test("existing identities are never repurposed and failed activation is safely cleaned up", async () => {
  const existing = store({
    createUser: async () => {
      throw new Error("existing account");
    },
  });
  await assert.rejects(
    provisionManagedAccount(input, "owner-id", "owner-token", existing.adapter),
  );
  assert.deepEqual(existing.calls, []);
  const failed = store({
    activate: async () => {
      throw new Error("unavailable");
    },
    remove: async (id) => {
      failed.calls.push(["remove", id]);
      throw new Error("cleanup unavailable");
    },
  });
  await assert.rejects(
    provisionManagedAccount(input, "owner-id", "owner-token", failed.adapter),
  );
  assert.deepEqual(failed.calls.at(-1), ["remove", "fresh-user"]);
});
