export type GenerationHandlerDependencies = {
  allowedOrigins: string[];
  enabled: () => boolean;
  configured: () => boolean;
  provider?: string;
  workerSecret: string;
  authorize: (tourId: string, token: string) => Promise<string | null>;
  rpc: (action: string, payload: Record<string, unknown>) => Promise<any>;
  process: () => Promise<unknown>;
  wake: () => void;
  workerStatus?: () =>
    | Promise<{
        online: boolean;
        lastSeenAt: string | null;
        provider: string;
      }>
    | {
        online: boolean;
        lastSeenAt: string | null;
        provider: string;
      };
  disabledReason?: () => string;
  control?: (action: string, payload: Record<string, unknown>) => Promise<any>;
  workerCall?: (method: string, payload: Record<string, any>) => Promise<any>;
};
const uuid =
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function secretEquals(a: string, b: string): boolean {
  if (b.length < 32 || a.length !== b.length) return false;
  let different = 0;
  for (let i = 0; i < a.length; i++)
    different |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return different === 0;
}
const publicJob = (value: Record<string, unknown>) =>
  Object.fromEntries(
    [
      "id",
      "tour_id",
      "stop_id",
      "source_hash",
      "status",
      "completed_units",
      "total_units",
      "error",
      "created_at",
      "updated_at",
      "voices",
      "cancelled",
      "retryable",
      "selection",
    ].map((key) => [key, value[key]]),
  );
export function createGenerationHandler(deps: GenerationHandlerDependencies) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get("Origin") || "";
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
      ...(deps.allowedOrigins.includes(origin)
        ? { "Access-Control-Allow-Origin": origin }
        : {}),
    };
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers });
    if (origin && !deps.allowedOrigins.includes(origin))
      return json({ error: "Origin not allowed." }, 403);
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers":
            "authorization, apikey, content-type, x-client-info",
        },
      });
    if (request.method !== "POST")
      return json({ error: "Method not allowed." }, 405);
    if (!request.headers.get("Content-Type")?.startsWith("application/json"))
      return json({ error: "JSON required." }, 415);
    const raw = await request.text();
    const trustedWorker =
      !origin &&
      deps.allowedOrigins.length === 0 &&
      secretEquals(
        request.headers.get("x-guided-tour-worker") || "",
        deps.workerSecret,
      );
    if (raw.length > (trustedWorker ? 131072 : 8192))
      return json({ error: "Request too large." }, 413);
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: "Invalid JSON." }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body))
      return json({ error: "JSON object required." }, 400);
    try {
      if (body.action === "worker-call") {
        if (!trustedWorker)
          return json({ error: "Worker authorization required." }, 403);
        if (!deps.enabled() || !deps.workerCall)
          return json({ error: "Narration worker is disabled." }, 409);
        if (
          typeof body.method !== "string" ||
          !body.payload ||
          typeof body.payload !== "object" ||
          Array.isArray(body.payload)
        )
          return json(
            { error: "A worker method and payload are required." },
            400,
          );
        return json({
          result: await deps.workerCall(body.method, body.payload),
        });
      }
      if (body.action === "process" || body.action === "worker-gate") {
        if (
          !secretEquals(
            request.headers.get("x-guided-tour-worker") || "",
            deps.workerSecret,
          )
        )
          return json({ error: "Worker authorization required." }, 403);
        if (body.action === "worker-gate")
          return json({
            enabled: deps.enabled(),
            provider: deps.provider || "azure-ai-speech",
          });
        if (!deps.enabled()) return json({ processed: false, enabled: false });
        return json({ processed: await deps.process(), enabled: true });
      }
      const token = request.headers
        .get("Authorization")
        ?.match(/^Bearer (.+)$/i)?.[1];
      if (!token)
        return json({ error: "Sign in as an authorized administrator." }, 401);
      if (
        ![
          "enqueue",
          "status",
          "cancel",
          "retry",
          "generate",
          "regenerate",
        ].includes(String(body.action)) ||
        typeof body.tourId !== "string" ||
        !uuid.test(body.tourId)
      )
        return json(
          { error: "A valid tour and generation action are required." },
          400,
        );
      const actor = await deps.authorize(body.tourId, token);
      if (!actor)
        return json({ error: "Building permission is required." }, 403);
      if (body.action === "status") {
        try {
          const jobs = await deps.rpc("status", {
            tour_id: body.tourId,
            actor_id: actor,
          });
          return json({
            enabled: deps.enabled(),
            configured: deps.configured(),
            jobs: jobs.map(publicJob),
            ...(deps.workerStatus ? { worker: await deps.workerStatus() } : {}),
            ...(!deps.enabled()
              ? {
                  reason:
                    deps.disabledReason?.() ||
                    "Generation is disabled until the configured provider and usage terms are approved.",
                }
              : {}),
          });
        } catch {
          return json({
            enabled: false,
            configured: false,
            jobs: [],
            reason:
              "Saved generation status is unavailable. Existing queued work has been retained.",
          });
        }
      }
      if (body.action === "enqueue")
        return json(
          {
            error:
              "Batch and multilingual narration generation are disabled for this release. Generate English female audio for one stop.",
          },
          409,
        );
      if (body.action === "cancel" || body.action === "retry") {
        if (!deps.control)
          return json(
            { error: "Local worker controls are not configured." },
            409,
          );
        if (typeof body.jobId !== "string" || !uuid.test(body.jobId))
          return json({ error: "A valid job is required." }, 400);
        const result = await deps.control(body.action, {
          tour_id: body.tourId,
          actor_id: actor,
          job_id: body.jobId,
        });
        deps.wake();
        return json({ ...result, job: publicJob(result.job) });
      }
      if (!deps.enabled())
        return json(
          {
            error:
              deps.disabledReason?.() ||
              "Generation is disabled until the configured provider and usage terms are approved.",
          },
          403,
        );
      if (body.action === "regenerate" || body.action === "generate") {
        if (!deps.control)
          return json({ error: "Local regeneration is not configured." }, 409);
        if (
          typeof body.stopId !== "string" ||
          !body.stopId ||
          body.stopId.length > 200 ||
          typeof body.sourceHash !== "string" ||
          !/^[a-f0-9]{64}$/.test(body.sourceHash) ||
          typeof body.requestId !== "string" ||
          !uuid.test(body.requestId) ||
          body.language !== "en-US" ||
          body.voice !== "female"
        )
          return json(
            { error: "Only the saved English female track can be generated." },
            400,
          );
        const result = await deps.control(body.action, {
          tour_id: body.tourId,
          actor_id: actor,
          stop_id: body.stopId,
          source_hash: body.sourceHash,
          language: body.language,
          voice: body.voice,
          request_id: body.requestId,
        });
        deps.wake();
        return json({ ...result, job: publicJob(result.job) }, 202);
      }
      return json({ error: "Unsupported generation action." }, 400);
    } catch (error) {
      // Never return raw SDK objects, headers, keys, or upstream response bodies.
      const message =
        error instanceof Error
          ? error.message
          : "Generation service unavailable.";
      return json({ error: message }, 422);
    }
  };
}
