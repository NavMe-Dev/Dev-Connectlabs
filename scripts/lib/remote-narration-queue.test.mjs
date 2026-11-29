import assert from "node:assert/strict";
import test from "node:test";
import { createRemoteNarrationQueue } from "./remote-narration-queue.mjs";

const url = "https://exampleproject.supabase.co";
const workerSecret = "private-test-worker-secret-32-characters";
const job = {
  id: "job-a",
  tour_id: "tour-a",
  lease_token: "lease-a",
  source_hash: "a".repeat(64),
};
const response = (result) =>
  new Response(JSON.stringify({ result }), { status: 200 });

test("remote transport claims and renews the exact lease without sending database credentials", async () => {
  const calls = [];
  const queue = createRemoteNarrationQueue({
    url,
    workerSecret,
    fetcher: async (target, request) => {
      calls.push({ target, ...request, body: JSON.parse(request.body) });
      return response(calls.length === 1 ? job : true);
    },
  });
  assert.deepEqual(await queue.rpc("claim", { host: "test-worker" }), job);
  assert.deepEqual(queue.active(), job);
  assert.equal(await queue.renew(), true);
  assert.equal(calls.length, 2);
  assert.equal(
    calls[0].target,
    `${url}/functions/v1/guided-tour-generation-worker`,
  );
  assert.deepEqual(calls[0].body, {
    action: "worker-call",
    method: "rpc",
    payload: { action: "claim", args: { host: "test-worker" } },
  });
  assert.deepEqual(calls[1].body, {
    action: "worker-call",
    method: "renew",
    payload: { job },
  });
  assert.equal(calls[0].headers["x-guided-tour-worker"], workerSecret);
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(calls[0].redirect, "error");
  queue.release();
  assert.equal(queue.active(), null);
  assert.equal(await queue.renew(), true);
  assert.equal(calls.length, 2);
});

test("a lost renewal response retains the active lease and does not retry ambiguously", async () => {
  let requests = 0;
  const queue = createRemoteNarrationQueue({
    url,
    workerSecret,
    fetcher: async () => {
      if (++requests === 1) return response(job);
      throw new Error("Response lost after commit");
    },
  });
  await queue.rpc("claim");
  await assert.rejects(queue.renew(), /Response lost/);
  assert.equal(requests, 2);
  assert.deepEqual(queue.active(), job);
});

test("a failed checkpoint preserves the lease and hides upstream response bodies", async () => {
  let requests = 0;
  const queue = createRemoteNarrationQueue({
    url,
    workerSecret,
    fetcher: async () => {
      if (++requests === 1) return response(job);
      return new Response("private upstream diagnostics and credentials", {
        status: 503,
      });
    },
  });
  await queue.rpc("claim");
  await assert.rejects(queue.checkpoint(job), (error) => {
    assert.match(error.message, /HTTP 503.*saved progress is retained/);
    assert.doesNotMatch(error.message, /private upstream|credentials/);
    return true;
  });
  assert.deepEqual(queue.active(), job);
  assert.equal(requests, 2);
});

test("losing a claim response never starts a second claim automatically", async () => {
  let requests = 0;
  const queue = createRemoteNarrationQueue({
    url,
    workerSecret,
    fetcher: async () => {
      requests++;
      throw new Error("Response lost after server leased the job");
    },
  });
  await assert.rejects(queue.rpc("claim"), /Response lost/);
  assert.equal(requests, 1);
  assert.equal(queue.active(), null);
  // The server lease remains authoritative; a later scheduler iteration can
  // recover it after expiry without pretending this request did not commit.
});

test("only HTTPS Supabase project endpoints and a private worker secret are accepted", () => {
  for (const invalid of [
    "http://exampleproject.supabase.co",
    "https://foreign.example",
    "https://user:password@exampleproject.supabase.co",
  ])
    assert.throws(
      () => createRemoteNarrationQueue({ url: invalid, workerSecret }),
      /Supabase project URL/,
    );
  assert.throws(
    () => createRemoteNarrationQueue({ url, workerSecret: "short" }),
    /private worker secret/,
  );
});
