import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import {
  createGuidedTourTestDatabase,
  seedGuidedTourTestDatabase,
  GUIDED_TOUR_STAGING_IDS as ids,
} from "./guided-tour-test-db.mjs";
import { createGuidedTourMediaHandler } from "../../supabase/functions/_shared/guided-tour-media-handler.ts";

export const LOAD_TIERS = Object.freeze([10, 50, 100, 500, 1000]);
const languages = ["en-US", "es-US", "fr-FR", "ar", "zh-CN", "ja-JP", "pt-BR"];
const tourId = "e1111111-1111-4111-8111-111111111111";
const versionId = "e2222222-2222-4222-8222-222222222222";
const assetId = (stop, variant) =>
  `e3333333-3333-4333-8333-${String(stop * 100 + variant).padStart(12, "0")}`;
export function percentiles(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (fraction) =>
    sorted.length
      ? sorted[
          Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)
        ]
      : null;
  return {
    count: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: sorted.at(-1) ?? null,
  };
}

/** Local-only transport benchmark, never a Supabase capacity claim. The real
 * media GET handler hashes stored MP3 bytes; private metadata queries execute
 * against the actual application table schema in isolated PGlite. The metadata
 * callback deliberately excludes full publication-validation RPC cost. */
export async function startGuidedTourLoadEnvironment({
  allowedOrigins = [],
} = {}) {
  const db = await createGuidedTourTestDatabase();
  await seedGuidedTourTestDatabase(db);
  const tone = await readFile(
    new URL("../../tests/fixtures/narration-tone.mp3", import.meta.url),
  );
  const audio = new Uint8Array(
    Buffer.concat(Array.from({ length: 105 }, () => tone)),
  );
  const checksum = createHash("sha256").update(audio).digest("hex");
  const durationMs = 288 * 105;
  await db.query(
    `insert into public.guided_tours(id,building_id,scan_id,model_id,mode,title)
    values($1,$2,$3,$4,'complete','Isolated load fixture')`,
    [tourId, ids.building, ids.scan, ids.model],
  );
  const assets = [];
  for (let stop = 1; stop <= 3; stop++) {
    for (let variant = 0; variant < 14; variant++) {
      const id = assetId(stop, variant);
      const path = `${ids.building}/${tourId}/${id}/${checksum}.mp3`;
      const language = languages[Math.floor(variant / 2)];
      const voice = variant % 2 ? "male" : "female";
      await db.query(
        `insert into public.guided_tour_media(id,tour_id,stable_stop_id,language_code,voice_profile,
        storage_bucket,storage_path,published_storage_bucket,published_storage_path,media_type,duration_ms,
        checksum,approval_status,captions,byte_length)
        values($1,$2,$3,$4,$5,'guided-tour-drafts',$6,'guided-tour-published',$6,'audio/mpeg',$7,$8,'approved',$9,$10)`,
        [
          id,
          tourId,
          `C-${stop}`,
          language,
          voice,
          path,
          durationMs,
          checksum,
          JSON.stringify([
            {
              startMs: 0,
              endMs: durationMs,
              text: `Isolated ${language} ${voice} stored audio.`,
            },
          ]),
          audio.byteLength,
        ],
      );
      assets.push({ id, stop, variant, language, voice, path });
    }
  }
  const manifest = {
    isolated: true,
    fixture: true,
    tourId,
    versionId,
    stopCount: 3,
    variants: assets
      .filter((asset) => asset.stop === 1)
      .map(({ language, voice }) => ({ language, voice })),
    stops: [1, 2, 3].map((stop) => ({
      id: `C-${stop}`,
      variants: assets
        .filter((asset) => asset.stop === stop)
        .map(({ id, language, voice }) => ({
          assetId: id,
          language,
          voice,
          playbackPath: `/functions/v1/guided-tour-media?version=${versionId}&asset=${id}`,
          captions: [
            {
              startMs: 0,
              endMs: durationMs,
              text: `Isolated ${language} ${voice} stored audio.`,
            },
          ],
          durationMs,
        })),
    })),
  };
  const metrics = {
    requests: 0,
    audioRequests: 0,
    audioBytes: 0,
    metadataQueries: [],
    activeRequests: 0,
    peakActiveRequests: 0,
    generationAttempts: 0,
    providerCalls: 0,
    errors: 0,
  };
  let origin;
  const server = createServer(async (request, response) => {
    metrics.requests++;
    metrics.activeRequests++;
    metrics.peakActiveRequests = Math.max(
      metrics.peakActiveRequests,
      metrics.activeRequests,
    );
    response.once("close", () => metrics.activeRequests--);
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader("Access-Control-Allow-Headers", "content-type");
    const url = new URL(request.url, origin || "http://127.0.0.1");
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }
    if (request.method !== "GET") {
      metrics.generationAttempts++;
      response.writeHead(403, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          error:
            "All writes and generation are disabled in this load environment.",
        }),
      );
      return;
    }
    if (url.pathname === "/health" || url.pathname === "/manifest") {
      response.setHeader("Content-Type", "application/json");
      response.end(
        JSON.stringify(
          url.pathname === "/health"
            ? {
                isolated_load_environment: true,
                database: "PGlite",
                provider_generation: false,
                production_access: false,
                audioBytes: audio.byteLength,
                durationMs,
              }
            : manifest,
        ),
      );
      return;
    }
    if (url.pathname !== "/functions/v1/guided-tour-media") {
      response.writeHead(404);
      response.end();
      return;
    }
    try {
      let queryMs = 0;
      const handler = createGuidedTourMediaHandler({
        allowedOrigins: [...allowedOrigins, origin],
        authorizedAsset: async () => null,
        authorizedScan: async () => false,
        download: async (bucket, path) => {
          if (
            bucket !== "guided-tour-published" ||
            !assets.some((asset) => asset.path === path)
          )
            throw new Error("Unknown isolated audio fixture.");
          return audio;
        },
        publishCopy: async () => {
          throw new Error("No writes during load tests.");
        },
        record: async () => {
          throw new Error("No writes during load tests.");
        },
        verifyModel: async () => {
          throw new Error("No external Matterport requests during load tests.");
        },
        playbackAsset: async (requestedVersion, requestedAsset) => {
          if (requestedVersion !== versionId) return null;
          const start = performance.now();
          const row = await db.query(
            `select published_storage_bucket as bucket,published_storage_path as path,checksum,media_type as mime_type
            from public.guided_tour_media where id=$1 and tour_id=$2 and approval_status='approved' and revoked_at is null`,
            [requestedAsset, tourId],
          );
          queryMs = performance.now() - start;
          metrics.metadataQueries.push(queryMs);
          return row.rows[0] || null;
        },
      });
      const result = await handler(
        new Request(url, {
          method: "GET",
          headers: {
            ...(request.headers.origin
              ? { Origin: request.headers.origin }
              : {}),
          },
        }),
      );
      result.headers.forEach((value, key) => response.setHeader(key, value));
      response.setHeader("Access-Control-Allow-Origin", "*");
      response.setHeader("Server-Timing", `metadata;dur=${queryMs.toFixed(3)}`);
      response.writeHead(result.status);
      const bytes = Buffer.from(await result.arrayBuffer());
      if (result.status === 200) {
        metrics.audioRequests++;
        metrics.audioBytes += bytes.byteLength;
      } else metrics.errors++;
      response.end(bytes);
    } catch (error) {
      metrics.errors++;
      response.writeHead(500, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: error.message }));
    }
  });
  server.maxConnections = 2100;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    manifest,
    metrics,
    audioBytes: audio.byteLength,
    durationMs,
    reset() {
      Object.assign(metrics, {
        requests: 0,
        audioRequests: 0,
        audioBytes: 0,
        metadataQueries: [],
        activeRequests: 0,
        peakActiveRequests: 0,
        generationAttempts: 0,
        providerCalls: 0,
        errors: 0,
      });
    },
    async close() {
      server.closeIdleConnections();
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await db.close();
    },
  };
}
