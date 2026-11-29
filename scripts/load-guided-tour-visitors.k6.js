import http from "k6/http";
import { check, fail, sleep } from "k6";
import { Counter, Trend } from "k6/metrics";

// PREPARED, NOT EXECUTED: k6 is optional and is not installed by this release.
// The exact staging origin and a disposable-load marker must both be present.
// This script has no provider/generation/upload/publish request path.
const base = (__ENV.BASE_URL || "").replace(/\/$/, "");
const visitors = Number(__ENV.VISITORS || 10);
const duration = __ENV.DURATION || "5m";
const authorizedOrigin = __ENV.AUTHORIZED_LOAD_ORIGIN || "";
if (!/^https?:\/\/[^/]+$/.test(base) || authorizedOrigin !== base)
  throw new Error(
    "Set BASE_URL and matching AUTHORIZED_LOAD_ORIGIN for an explicitly authorized isolated environment.",
  );
if (
  [
    "connectlabs.navme.space",
    "connectlabs.onrender.com",
    "mrlljcfrybwwhdcbouqr",
    "my.matterport.com",
  ].some((value) => base.includes(value))
)
  throw new Error(
    "Production ConnectLabs, production Supabase and Matterport origins are excluded.",
  );
if (
  ![10, 50, 100, 500, 1000].includes(visitors) ||
  !/^(?:[1-9]|10)m$/.test(duration)
)
  throw new Error("Use VISITORS=10,50,100,500,1000 and DURATION=1m..10m.");

const audioFirstByte = new Trend("selected_audio_first_byte_ms", true);
const metadata = new Trend("fixture_metadata_query_ms", true);
const audioBodyBytes = new Counter("selected_audio_body_bytes");
export const options = {
  discardResponseBodies: true,
  scenarios: {
    selected_stored_narration: {
      executor: "constant-vus",
      vus: visitors,
      duration,
      gracefulStop: "40s",
    },
  },
  thresholds: {
    http_req_failed: [
      { threshold: "rate<0.01", abortOnFail: true, delayAbortEval: "30s" },
    ],
    checks: ["rate==1"],
    selected_audio_first_byte_ms: ["p(95)<1500"],
  },
};
export function setup() {
  const response = http.get(`${base}/health`, { responseType: "text" });
  if (response.status !== 200) fail("Isolated load marker unavailable.");
  const health = response.json();
  if (
    health.isolated_load_environment !== true ||
    health.provider_generation !== false ||
    health.production_access !== false
  )
    fail("Target is not an isolated, generation-disabled load environment.");
  return { audioBytes: health.audioBytes };
}
export default function (fixture) {
  // Request only the two next selected-language/voice recordings per iteration.
  // Pace with clip duration so this models visitors, rather than an asset flood.
  const response = http.get(`${base}/manifest`, {
    responseType: "text",
    tags: { kind: "manifest" },
  });
  if (
    !check(response, {
      "fixture manifest is available": (value) => value.status === 200,
    })
  )
    return;
  const manifest = response.json();
  if (!manifest.isolated || manifest.variants.length !== 14)
    fail("Unexpected load manifest.");
  const variant = (__VU - 1) % 14;
  for (const stop of manifest.stops.slice(0, 2)) {
    const recording = stop.variants[variant];
    if (
      !/^\/functions\/v1\/guided-tour-media\?version=[a-f0-9-]+&asset=[a-f0-9-]+$/.test(
        recording.playbackPath,
      )
    )
      fail("Only the immutable audio GET path is allowed.");
    const audio = http.get(`${base}${recording.playbackPath}`, {
      tags: { kind: "stored_audio" },
    });
    const okay = check(audio, {
      "stored MP3 available": (value) =>
        value.status === 200 &&
        String(value.headers["Content-Type"]).startsWith("audio/mpeg"),
      "expected stored bytes": (value) =>
        Number(value.headers["Content-Length"]) === fixture.audioBytes,
    });
    if (!okay) return;
    audioFirstByte.add(audio.timings.waiting);
    audioBodyBytes.add(Number(audio.headers["Content-Length"]));
    const timing = String(audio.headers["Server-Timing"] || "").match(
      /metadata;dur=([\d.]+)/,
    );
    if (timing) metadata.add(Number(timing[1]));
    sleep(Math.min(60, Math.max(5, recording.durationMs / 1000)));
  }
}
