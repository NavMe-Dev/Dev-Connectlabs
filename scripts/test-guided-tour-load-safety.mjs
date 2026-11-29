import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { spawnSync } from "node:child_process";

// Exercise the k6 target guards with an in-memory HTTP stub. This does not
// install k6, start a server, or call any external target.
const source =
  (
    await readFile(
      new URL("./load-guided-tour-visitors.k6.js", import.meta.url),
      "utf8",
    )
  )
    .replace(/^import .*;\n/gm, "")
    .replace(/export default function/g, "function visitor")
    .replace(/export (const|function)/g, "$1") + "\n;({setup, visitor});";
function fixture(overrides = {}, healthOverrides = {}) {
  const requests = [];
  const env = {
    BASE_URL: "http://127.0.0.1:12345",
    AUTHORIZED_LOAD_ORIGIN: "http://127.0.0.1:12345",
    VISITORS: "10",
    ...overrides,
  };
  const audioPath =
    "/functions/v1/guided-tour-media?version=11111111-1111-4111-8111-111111111111&asset=22222222-2222-4222-8222-222222222222";
  const http = {
    get(url) {
      requests.push(url);
      if (url.endsWith("/health"))
        return {
          status: 200,
          json: () => ({
            isolated_load_environment: true,
            provider_generation: false,
            production_access: false,
            audioBytes: 181440,
            ...healthOverrides,
          }),
        };
      if (url.endsWith("/manifest"))
        return {
          status: 200,
          json: () => ({
            isolated: true,
            variants: Array(14).fill({}),
            stops: Array(2).fill({
              variants: Array(14).fill({
                playbackPath: audioPath,
                durationMs: 30240,
              }),
            }),
          }),
        };
      return {
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "Content-Length": "181440",
          "Server-Timing": "metadata;dur=1",
        },
        timings: { waiting: 1 },
      };
    },
  };
  const script = runInNewContext(source, {
    __ENV: env,
    __VU: 1,
    http,
    Counter: class {
      add() {}
    },
    Trend: class {
      add() {}
    },
    sleep() {},
    check(value, checks) {
      return Object.values(checks).every((check) => check(value));
    },
    fail(message) {
      throw new Error(message);
    },
  });
  return { ...script, requests };
}
const okay = fixture();
okay.visitor(okay.setup());
assert.equal(okay.requests.length, 4);
assert.equal(
  okay.requests.filter((path) => path.includes("guided-tour-media?")).length,
  2,
);
assert.ok(
  okay.requests.every((path) => !/generation|publish|upload|speech/.test(path)),
);
for (const base of [
  "https://connectlabs.navme.space",
  "https://connectlabs.onrender.com",
  "https://mrlljcfrybwwhdcbouqr.supabase.co",
  "https://my.matterport.com",
]) {
  assert.throws(
    () => fixture({ BASE_URL: base, AUTHORIZED_LOAD_ORIGIN: base }),
    /excluded/,
  );
}
assert.throws(() => fixture({ AUTHORIZED_LOAD_ORIGIN: "" }), /matching/);
assert.throws(() => fixture({ VISITORS: "1001" }), /VISITORS/);
assert.throws(
  () => fixture({}, { provider_generation: true }).setup(),
  /generation-disabled/,
);
assert.throws(
  () => fixture({}, { production_access: true }).setup(),
  /generation-disabled/,
);
assert.throws(
  () => fixture({}, { isolated_load_environment: false }).setup(),
  /generation-disabled/,
);
const localRunner = spawnSync(
  process.execPath,
  [
    new URL("./load-guided-tour-visitors.mjs", import.meta.url).pathname,
    "--origin=https://connectlabs.navme.space",
  ],
  { encoding: "utf8" },
);
assert.notEqual(localRunner.status, 0);
assert.match(localRunner.stderr, /Unknown option: origin/);
console.log(
  "Load safety checks passed: local runner rejects remote targets; sustained runner blocks production, unapproved origins, generation-enabled markers and unsupported tiers; visitor uses only2stored-audio GETs.",
);
