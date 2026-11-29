import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
const origin = "http://127.0.0.1:5190";
const path = "artifacts/guided-tour-local-narration/local-api-qa.json";
const health = await (await fetch(origin + "/health")).json();
assert.equal(health.mode, "isolated-local");
assert.equal(health.worker.online, false);
const call = async (
  body,
  headers = { Authorization: "Bearer isolated-owner" },
) => {
  const response = await fetch(origin + "/api/local-narration", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
};
if (process.argv.includes("--verify-restart")) {
  const report = JSON.parse(await readFile(path, "utf8"));
  assert.equal(report.tourId, health.tourId);
  const status = await call({ action: "status", tourId: health.tourId });
  assert.ok(
    status.body.jobs.some(
      (job) => job.id === report.retainedJobId && job.status === "queued",
    ),
  );
  report.restart_persistence_verified = true;
  report.checks.push(
    "Gateway restart retains the same queued SQL job while the worker remains offline.",
  );
  await writeFile(path, JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({ passed: true, restart_persistence_verified: true }),
  );
} else {
  const checks = [];
  assert.equal(
    (await call({ action: "status", tourId: health.tourId }, {})).status,
    401,
  );
  assert.equal(
    (
      await call(
        { action: "status", tourId: health.tourId },
        {
          Authorization: "Bearer isolated-owner",
          Origin: "https://foreign.test",
        },
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await call(
        { action: "process" },
        { Authorization: "Bearer isolated-owner" },
      )
    ).status,
    403,
  );
  checks.push(
    "Missing authentication, foreign origins and browser worker-process requests are rejected.",
  );
  const source = JSON.parse(
    await readFile(
      "artifacts/guided-tour-local-narration/c3-source.json",
      "utf8",
    ),
  ).source_track;
  const request = {
    action: "enqueue",
    tourId: health.tourId,
    stopId: health.stopId,
    voices: ["female", "male"],
    sourceHash: createHash("sha256").update(source.narration).digest("hex"),
    requestId: randomUUID(),
  };
  const first = await call(request);
  assert.equal(first.status, 202);
  assert.equal(first.body.job.status, "queued");
  for (const key of [
    "lease_token",
    "source_track",
    "actor_id",
    "expected_tracks",
  ])
    assert.ok(!(key in first.body.job));
  const duplicate = await call({ ...request, requestId: randomUUID() });
  assert.equal(duplicate.body.job.id, first.body.job.id);
  assert.equal(duplicate.body.reused, true);
  checks.push(
    "Offline worker accepts durable work, strips private fields and deduplicates equivalent requests.",
  );
  const cancelled = await call({
    action: "cancel",
    tourId: health.tourId,
    jobId: first.body.job.id,
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.job.cancelled, true);
  assert.equal(
    (
      await call({
        action: "retry",
        tourId: health.tourId,
        jobId: first.body.job.id,
      })
    ).status,
    422,
  );
  checks.push(
    "Authenticated cancellation persists and cancelled work is not silently replayed.",
  );
  const retained = await call({ ...request, requestId: randomUUID() });
  assert.equal(retained.status, 202);
  const status = await call({ action: "status", tourId: health.tourId });
  assert.equal(status.body.worker.online, false);
  assert.equal(status.body.enabled, true);
  assert.ok(
    status.body.jobs.some(
      (job) => job.id === retained.body.job.id && job.status === "queued",
    ),
  );
  checks.push(
    "Status reports worker offline and retains queued progress instead of blocking enqueue.",
  );
  const report = {
    tested_at: new Date().toISOString(),
    scope:
      "Actual loopback HTTP gateway and persistent isolated SQL; fixture identity is not a hosted owner session.",
    checks,
    tourId: health.tourId,
    retainedJobId: retained.body.job.id,
    restart_persistence_verified: false,
    paid_provider_requests: 0,
    production_writes: 0,
  };
  await writeFile(path, JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({
      passed: true,
      checks: checks.length,
      worker_online: false,
    }),
  );
}
