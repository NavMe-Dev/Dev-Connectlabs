import assert from "node:assert/strict";
import { Agent, request } from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  startGuidedTourLoadEnvironment,
  LOAD_TIERS,
  percentiles,
} from "./lib/guided-tour-load-environment.mjs";

// This runner intentionally has no remote-origin or credential option. It can
// only create and load a disposable local server, protecting production systems.
const args = new Map(
  process.argv.slice(2).map((value) => {
    const [key, ...parts] = value.replace(/^--/, "").split("=");
    return [key, parts.join("=")];
  }),
);
for (const key of args.keys())
  if (!["tiers", "cycles", "think-ms", "output"].includes(key))
    throw new Error(`Unknown option: ${key}`);
const tiers = (args.get("tiers") || LOAD_TIERS.join(","))
  .split(",")
  .map(Number);
const cycles = Number(args.get("cycles") || 1);
const thinkMs = Number(args.get("think-ms") || 100);
if (
  !tiers.length ||
  tiers.some((value) => !LOAD_TIERS.includes(value)) ||
  !Number.isInteger(cycles) ||
  cycles < 1 ||
  cycles > 20 ||
  !Number.isInteger(thinkMs) ||
  thinkMs < 0 ||
  thinkMs > 10000
)
  throw new Error(
    "Use tier values 10,50,100,500,1000, cycles1..20, think-ms0..10000.",
  );
const output = resolve(
  args.get("output") ||
    "artifacts/guided-tour-production/load/http-results.json",
);
const environment = await startGuidedTourLoadEnvironment();
const rows = [];
function get(url, agent) {
  const start = performance.now();
  return new Promise((resolve, reject) => {
    const req = request(url, { agent, method: "GET" }, (res) => {
      const firstByteMs = performance.now() - start;
      let bytes = 0;
      const chunks = [];
      res.on("data", (chunk) => {
        bytes += chunk.length;
        if (res.headers["content-type"]?.includes("json")) chunks.push(chunk);
      });
      res.on("end", () =>
        resolve({
          status: res.statusCode,
          firstByteMs,
          durationMs: performance.now() - start,
          bytes,
          body: chunks.length
            ? JSON.parse(Buffer.concat(chunks).toString("utf8"))
            : null,
        }),
      );
      res.on("error", reject);
    });
    req.setTimeout(60000, () =>
      req.destroy(new Error("Isolated load request timed out.")),
    );
    req.on("error", reject);
    req.end();
  });
}
try {
  for (const visitors of tiers) {
    const agent = new Agent({
      keepAlive: true,
      maxSockets: visitors,
      maxFreeSockets: visitors,
    });
    environment.reset();
    const audio = [],
      manifests = [],
      failures = [];
    let totalBytes = 0;
    const memoryBefore = process.memoryUsage();
    const started = performance.now();
    await Promise.all(
      Array.from({ length: visitors }, async (_, visitor) => {
        try {
          const response = await get(`${environment.origin}/manifest`, agent);
          assert.equal(response.status, 200);
          assert.equal(response.body.isolated, true);
          manifests.push(response.durationMs);
          totalBytes += response.bytes;
          // A visitor keeps one selected language/voice and loads two stops, not
          // all fourteen variants. Requests run sequentially within each visitor.
          const variant = visitor % 14;
          for (let cycle = 0; cycle < cycles; cycle++) {
            for (const stop of response.body.stops.slice(0, 2)) {
              const recording = await get(
                `${environment.origin}${stop.variants[variant].playbackPath}`,
                agent,
              );
              assert.equal(recording.status, 200);
              assert.equal(recording.bytes, environment.audioBytes);
              audio.push(recording);
              totalBytes += recording.bytes;
              if (thinkMs) await delay(thinkMs);
            }
          }
        } catch (error) {
          failures.push(error.message);
        }
      }),
    );
    const elapsedMs = performance.now() - started;
    agent.destroy();
    const memoryAfter = process.memoryUsage();
    const row = {
      visitors,
      cycles,
      selectedRecordingsPerVisitor: 2 * cycles,
      maximumClientSockets: visitors,
      elapsedMs,
      successfulVisitors: visitors - failures.length,
      failures,
      requestCount: environment.metrics.requests,
      observedPeakServerRequests: environment.metrics.peakActiveRequests,
      audioRequests: audio.length,
      audioFirstByteMs: percentiles(audio.map((value) => value.firstByteMs)),
      completeAudioDownloadMs: percentiles(
        audio.map((value) => value.durationMs),
      ),
      localMetadataQueryMs: percentiles(environment.metrics.metadataQueries),
      manifestResponseMs: percentiles(manifests),
      audioBytes: environment.metrics.audioBytes,
      totalResponseBodyBytes: totalBytes,
      audioEgressMbps:
        (environment.metrics.audioBytes * 8) / (elapsedMs / 1000) / 1e6,
      serverAndLoadGeneratorMemoryDeltaBytes: {
        rss: memoryAfter.rss - memoryBefore.rss,
        heapUsed: memoryAfter.heapUsed - memoryBefore.heapUsed,
      },
      generationAttempts: environment.metrics.generationAttempts,
      providerCalls: environment.metrics.providerCalls,
      passed:
        failures.length === 0 &&
        audio.length === visitors * 2 * cycles &&
        environment.metrics.errors === 0 &&
        environment.metrics.generationAttempts === 0,
    };
    rows.push(row);
    console.log(
      JSON.stringify({
        visitors,
        passed: row.passed,
        audioP95Ms: row.audioFirstByteMs.p95,
        metadataP95Ms: row.localMetadataQueryMs.p95,
        audioBytes: row.audioBytes,
        observedPeakServerRequests: row.observedPeakServerRequests,
      }),
    );
  }
  const report = {
    testedAt: new Date().toISOString(),
    type: "isolated transport smoke benchmark",
    scope:
      "Same-process Node HTTP client/server and isolated PGlite metadata query; real application media GET hashing and stored MP3 bytes. Not Supabase, CDN, real browser, full publication RPC validation, or Matterport capacity.",
    audioFixture: {
      bytes: environment.audioBytes,
      durationMs: environment.durationMs,
      format: "24kHz48kbps mono MP3; locally generated tone",
    },
    liveProviderCalls: 0,
    productionRequests: 0,
    stages: rows,
  };
  await mkdir(resolve(output, ".."), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  if (rows.some((row) => !row.passed)) process.exitCode = 1;
} finally {
  await environment.close();
}
