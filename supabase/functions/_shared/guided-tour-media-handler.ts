// @ts-ignore Deno requires explicit .ts extensions; the browser test compiler uses Bundler resolution.
import * as mediaCore from "./guided-tour-media-core.ts";
const { audioSha256, verifyTimedCaptions, verifyAudio } = mediaCore;

type Asset = {
  id: string;
  tour_id?: string;
  checksum: string;
  storage_bucket: string;
  storage_path: string;
  duration_ms: number;
  media_type: string;
  captions: unknown;
  license: { status?: string; evidence?: string; provider?: string };
  byte_length?: number;
};
export type GuidedTourMediaDependencies = {
  allowedOrigins: string[];
  authorizedAsset: (assetId: string, token: string) => Promise<Asset | null>;
  authorizedScan: (
    scanId: string,
    modelId: string,
    token: string,
  ) => Promise<boolean>;
  download: (bucket: string, path: string) => Promise<Uint8Array>;
  publishCopy: (
    asset: Asset,
    bytes: Uint8Array,
  ) => Promise<{ bucket: string; path: string }>;
  record: (
    kind: "media" | "sweeps",
    payload: Record<string, unknown>,
  ) => Promise<unknown>;
  playbackAsset: (
    versionId: string,
    assetId: string,
  ) => Promise<{
    bucket: string;
    path: string;
    checksum: string;
    mime_type: string;
  } | null>;
  verifyModel: (
    scanId: string,
    modelId: string,
  ) => Promise<{ id: string; enabled: true }[]>;
  speechStatus?: (
    tourId: string,
    token: string,
  ) => Promise<Record<string, unknown>>;
  generateNarration?: (input: {
    tourId: string;
    stopId: string;
    language: string;
    voice: string;
    scriptHash: string;
    requestId: string;
    regenerate: boolean;
    token: string;
  }) => Promise<Record<string, unknown>>;
  previewVoice?: (input: {
    tourId: string;
    language: string;
    voice: string;
    requestId: string;
    token: string;
  }) => Promise<Record<string, unknown>>;
  importPrepared?: (
    tourId: string,
    token: string,
  ) => Promise<Record<string, unknown>>;
};
const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export function createGuidedTourMediaHandler(
  deps: GuidedTourMediaDependencies,
) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("Origin") || "";
    const permitted = deps.allowedOrigins.includes(origin);
    const headers: Record<string, string> = {
      "Cache-Control": "no-store, max-age=0",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
      ...(permitted ? { "Access-Control-Allow-Origin": origin } : {}),
    };
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...headers, "Content-Type": "application/json" },
      });
    if (origin && !permitted)
      return json({ error: "Origin not allowed." }, 403);
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers":
            "authorization, apikey, content-type, x-client-info",
        },
      });
    try {
      if (request.method === "GET") {
        const url = new URL(request.url);
        const versionId = url.searchParams.get("version") || "";
        const assetId = url.searchParams.get("asset") || "";
        if (!uuid.test(versionId) || !uuid.test(assetId))
          return json(
            { error: "A valid published version and recording are required." },
            400,
          );
        // Recheck current visibility and urgent revocation for every byte request.
        const asset = await deps.playbackAsset(versionId, assetId);
        if (!asset)
          return json(
            { error: "This published recording is unavailable or revoked." },
            404,
          );
        const bytes = await deps.download(asset.bucket, asset.path);
        if ((await audioSha256(bytes)) !== asset.checksum)
          return json(
            { error: "The published recording could not be verified." },
            503,
          );
        return new Response(bytes as BodyInit, {
          headers: {
            ...headers,
            "Content-Type": asset.mime_type,
            "Content-Length": String(bytes.byteLength),
            "Accept-Ranges": "none",
          },
        });
      }
      if (request.method !== "POST")
        return json({ error: "Method not allowed." }, 405);
      const token = request.headers
        .get("Authorization")
        ?.match(/^Bearer (.+)$/i)?.[1];
      if (!token)
        return json({ error: "Sign in as an authorized administrator." }, 401);
      if (!request.headers.get("Content-Type")?.startsWith("application/json"))
        return json({ error: "JSON required." }, 415);
      const raw = await request.text();
      if (raw.length > 8192) return json({ error: "Request too large." }, 413);
      let body: Record<string, unknown>;
      try {
        body = JSON.parse(raw);
      } catch {
        return json({ error: "Invalid JSON." }, 400);
      }
      if (!body || typeof body !== "object" || Array.isArray(body))
        return json({ error: "A JSON object is required." }, 400);
      if (body.action === "import-prepared") {
        if (typeof body.tourId !== "string" || !uuid.test(body.tourId))
          return json({ error: "A valid guided tour is required." }, 400);
        if (!deps.importPrepared)
          return json(
            { error: "Prepared narration import is not installed." },
            503,
          );
        return json(await deps.importPrepared(body.tourId, token));
      }
      if (body.action === "verify") {
        if (typeof body.assetId !== "string" || !uuid.test(body.assetId))
          return json({ error: "A valid narration asset is required." }, 400);
        const asset = await deps.authorizedAsset(body.assetId, token);
        if (!asset)
          return json({ error: "Building owner access is required." }, 403);
        const bytes = await deps.download(
          asset.storage_bucket,
          asset.storage_path,
        );
        const decoded = verifyAudio(bytes, asset.media_type);
        const checksum = await audioSha256(bytes);
        if (
          checksum !== asset.checksum ||
          Math.abs(decoded.durationMs - asset.duration_ms) > 20
        )
          return json(
            {
              error:
                "File bytes, format, duration, or checksum differ from the registered revision. Upload a replacement.",
            },
            422,
          );
        if (!verifyTimedCaptions(asset.captions, decoded.durationMs))
          return json(
            { error: "Valid reviewed timed captions are required." },
            422,
          );
        if (
          asset.license?.status !== "permitted" ||
          !asset.license.evidence?.trim() ||
          !asset.license.provider?.trim()
        )
          return json(
            {
              error:
                "Publication usage rights and voice provenance must be recorded.",
            },
            422,
          );
        const published = await deps.publishCopy(asset, bytes);
        const saved = await deps.record("media", {
          asset_id: asset.id,
          checksum,
          byte_length: decoded.byteLength,
          duration_ms: decoded.durationMs,
          mime_type: asset.media_type,
          playback_validated: true,
          verification_provider:
            decoded.mimeType === "audio/mpeg"
              ? "connectlabs-mp3-frames-v1"
              : "connectlabs-wav-decoder-v1",
          published_storage_bucket: published.bucket,
          published_storage_path: published.path,
        });
        if (
          !saved ||
          typeof saved !== "object" ||
          (saved as { id?: unknown }).id !== asset.id
        )
          throw new Error("Recording verification was not saved.");
        return json({
          verified: true,
          checksum,
          duration_ms: decoded.durationMs,
          byte_length: decoded.byteLength,
          approval_status: "draft",
        });
      }
      if (body.action === "speech-status") {
        if (typeof body.tourId !== "string" || !uuid.test(body.tourId))
          return json({ error: "A valid guided tour is required." }, 400);
        if (!deps.speechStatus)
          return json({ error: "Narration generation is not installed." }, 503);
        return json(await deps.speechStatus(body.tourId, token));
      }
      if (body.action === "generate") {
        if (
          !deps.generateNarration ||
          typeof body.tourId !== "string" ||
          !uuid.test(body.tourId) ||
          typeof body.stopId !== "string" ||
          body.stopId.length > 200 ||
          !body.stopId ||
          typeof body.language !== "string" ||
          typeof body.voice !== "string" ||
          typeof body.scriptHash !== "string" ||
          !/^[a-f0-9]{64}$/.test(body.scriptHash) ||
          typeof body.requestId !== "string" ||
          !uuid.test(body.requestId) ||
          typeof body.regenerate !== "boolean"
        )
          return json({ error: "Invalid narration generation request." }, 400);
        return json(
          await deps.generateNarration({
            tourId: body.tourId,
            stopId: body.stopId,
            language: body.language,
            voice: body.voice,
            scriptHash: body.scriptHash,
            requestId: body.requestId,
            regenerate: body.regenerate,
            token,
          }),
        );
      }
      if (body.action === "voice-preview") {
        if (
          !deps.previewVoice ||
          typeof body.tourId !== "string" ||
          !uuid.test(body.tourId) ||
          typeof body.language !== "string" ||
          typeof body.voice !== "string" ||
          typeof body.requestId !== "string" ||
          !uuid.test(body.requestId)
        )
          return json({ error: "Invalid Azure voice preview request." }, 400);
        return json(
          await deps.previewVoice({
            tourId: body.tourId,
            language: body.language,
            voice: body.voice,
            requestId: body.requestId,
            token,
          }),
        );
      }
      if (body.action === "verify-model") {
        if (
          typeof body.scanId !== "string" ||
          !uuid.test(body.scanId) ||
          typeof body.modelId !== "string" ||
          !/^[a-zA-Z0-9]{11}$/.test(body.modelId)
        )
          return json({ error: "A valid saved model is required." }, 400);
        if (!(await deps.authorizedScan(body.scanId, body.modelId, token)))
          return json({ error: "Building owner access is required." }, 403);
        const sweeps = await deps.verifyModel(body.scanId, body.modelId);
        if (!sweeps.length)
          return json(
            { error: "No enabled panoramas could be independently verified." },
            422,
          );
        const saved = await deps.record("sweeps", {
          scan_id: body.scanId,
          model_id: body.modelId,
          sweeps,
          provider: "matterport-model-api",
          verified_at: new Date().toISOString(),
        });
        if (
          !saved ||
          typeof saved !== "object" ||
          (saved as { scan_id?: unknown }).scan_id !== body.scanId ||
          (saved as { model_id?: unknown }).model_id !== body.modelId ||
          (saved as { count?: unknown }).count !== sweeps.length ||
          typeof (saved as { verified_at?: unknown }).verified_at !==
            "string" ||
          !Number.isFinite(
            Date.parse((saved as { verified_at: string }).verified_at),
          )
        )
          throw new Error("Matterport panorama verification was not saved.");
        return json({
          verified: true,
          scan_id: body.scanId,
          model_id: body.modelId,
          sweep_count: sweeps.length,
          verified_at: (saved as { verified_at: string }).verified_at,
        });
      }
      return json({ error: "Unknown narration action." }, 400);
    } catch (error) {
      if (
        error instanceof Error &&
        (error as Error & { safeNarrationError?: boolean })
          .safeNarrationError === true
      ) {
        const status = (error as Error & { status?: number }).status;
        if (status === 401 || status === 403 || status === 422)
          return json({ error: error.message.slice(0, 300) }, status);
      }
      // Only validation errors from our deterministic decoder are returned.
      const message =
        error instanceof Error &&
        (error.message.startsWith("Upload a complete") ||
          error.message.startsWith("Matterport verification") ||
          error.message.startsWith("Narration generation") ||
          error.message.startsWith("Azure Speech") ||
          error.message.startsWith("Daily narration") ||
          error.message.startsWith("Save the narration") ||
          error.message.startsWith("The saved narration") ||
          error.message.startsWith("Narration must") ||
          error.message.startsWith("Use no more") ||
          error.message.startsWith("This recording"))
          ? error.message
          : "Narration verification is unavailable. Check the reviewed backend configuration and retry.";
      return json({ error: message }, 503);
    }
  };
}
