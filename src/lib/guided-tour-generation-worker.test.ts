import { describe, expect, it, vi } from "vitest";
import toneDataUrl from "../../tests/fixtures/narration-tone.mp3?inline";
import {
  runGenerationUnit,
  type GenerationJob,
  type GenerationWorkerDependencies,
} from "../../supabase/functions/_shared/guided-tour-generation-worker";
import {
  translateNarration,
  translationCharacters,
  TRANSLATION_TARGETS,
  type TranslationTrack,
} from "../../supabase/functions/_shared/guided-tour-translation";
import {
  createGenerationHandler,
  type GenerationHandlerDependencies,
} from "../../supabase/functions/_shared/guided-tour-generation-handler";

const tone = Uint8Array.from(atob(toneDataUrl.split(",")[1]), (value) =>
  value.charCodeAt(0),
);
const tourId = "11111111-1111-4111-8111-111111111111";
const jobId = "22222222-2222-4222-8222-222222222222";
const requestId = "33333333-3333-4333-8333-333333333333";
const source: TranslationTrack = {
  title: "C-3",
  description: "An office",
  narration: "Welcome to C-3.",
  audioDescription: "A bright room",
};
const localized = Object.fromEntries([
  ["en-US", source],
  ...Object.keys(TRANSLATION_TARGETS).map((language) => [
    language,
    { ...source, narration: `${language} narration.` },
  ]),
]);

function workerFixture(translated = false) {
  const state: GenerationJob & { provider_started: boolean } = {
    id: jobId,
    tour_id: tourId,
    actor_id: "owner",
    stop_id: "C-3",
    source_hash: "a".repeat(64),
    source_track: source,
    expected_tracks: {},
    voices: ["female", "male"],
    translated,
    assets: {},
    lease_token: "lease",
    status: "queued",
    provider_started: false,
  };
  const registrations: Record<string, unknown>[] = [];
  const receipts: Record<string, unknown>[] = [];
  const rpc = vi.fn(
    async (action: string, payload: Record<string, unknown> = {}) => {
      if (action === "claim") {
        if (state.status !== "queued") return null;
        state.status = "running";
        return { ...state, assets: { ...state.assets } };
      }
      if (action === "start") {
        state.provider_started = true;
        return { status: "reserved" };
      }
      if (action === "translations") {
        state.translated = true;
        state.provider_started = false;
        state.status = "queued";
        return { status: "saved" };
      }
      if (action === "register") {
        registrations.push(payload.asset as Record<string, unknown>);
        return { id: `asset-${registrations.length}` };
      }
      if (action === "asset" || action === "reuse") {
        receipts.push(payload);
        state.assets[`${payload.language}:${payload.voice}`] =
          action === "reuse"
            ? String(payload.asset_id)
            : String(
                (payload.verification as Record<string, unknown>).asset_id,
              );
        state.provider_started = false;
        state.status =
          Object.keys(state.assets).length === 14 ? "completed" : "queued";
        return { status: "saved" };
      }
      if (action === "fail") {
        state.status = state.provider_started ? "needs_attention" : "failed";
        return { status: state.status };
      }
      throw new Error(`Unexpected action ${action}`);
    },
  );
  const deps: GenerationWorkerDependencies = {
    enabled: vi.fn(() => true),
    rpc,
    current: vi.fn(async () => ({ buildingId: "building", tracks: localized })),
    translate: vi.fn(async () => localized),
    synthesize: vi.fn(async (script) => ({
      audio: tone,
      captions: [{ startMs: 0, endMs: 288, text: script }],
      durationMs: 288,
      voiceName: "fixed-Neural",
    })),
    existing: vi.fn(async () => null),
    upload: vi.fn(async () => {}),
    speechLimit: 10000,
    translationLimit: 100000,
  };
  return { deps, rpc, state, registrations, receipts };
}

describe("persistent multilingual generation worker", () => {
  it("rechecks the worker gate and lease after translation before persisting scripts", async () => {
    const { deps, rpc, state } = workerFixture();
    deps.checkpoint = vi.fn(async () => {
      throw new Error("Local generation was disabled.");
    });
    await runGenerationUnit(deps);
    expect(deps.translate).toHaveBeenCalledTimes(1);
    expect(deps.checkpoint).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls.some(([action]) => action === "translations")).toBe(
      false,
    );
    expect(deps.synthesize).not.toHaveBeenCalled();
    expect(state.status).toBe("needs_attention");
  });
  it("does no database, provider or storage work while disabled", async () => {
    const { deps, rpc } = workerFixture();
    deps.enabled = () => false;
    expect(await runGenerationUnit(deps)).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
    expect(deps.translate).not.toHaveBeenCalled();
    expect(deps.synthesize).not.toHaveBeenCalled();
    expect(deps.upload).not.toHaveBeenCalled();
  });

  it("rejects an English script exceeding the sentence limit before reserving or paying for translation", async () => {
    const { deps, rpc, state } = workerFixture();
    state.source_track = { ...source, narration: "Sentence. ".repeat(9) };
    expect(await runGenerationUnit(deps)).toBe(true);
    expect(state.status).toBe("failed");
    expect(state.provider_started).toBe(false);
    expect(rpc.mock.calls.some(([action]) => action === "start")).toBe(false);
    expect(deps.translate).not.toHaveBeenCalled();
    expect(deps.synthesize).not.toHaveBeenCalled();
    expect(deps.upload).not.toHaveBeenCalled();
  });

  it("holds unusable translated output for attention without persisting an incomplete localized draft", async () => {
    const { deps, rpc, state } = workerFixture();
    deps.translate = vi.fn(async () => ({
      ...localized,
      "ja-JP": { ...source, narration: "x".repeat(2401) },
    }));
    expect(await runGenerationUnit(deps)).toBe(true);
    expect(deps.translate).toHaveBeenCalledTimes(1);
    expect(state.status).toBe("needs_attention");
    expect(state.provider_started).toBe(true);
    expect(rpc.mock.calls.some(([action]) => action === "start")).toBe(true);
    expect(rpc.mock.calls.some(([action]) => action === "translations")).toBe(
      false,
    );
    expect(deps.synthesize).not.toHaveBeenCalled();
    expect(deps.upload).not.toHaveBeenCalled();
  });

  it("translates once, then automatically stores and verifies fourteen MP3 variants across independent invocations", async () => {
    const { deps, rpc, state, registrations, receipts } = workerFixture();
    for (let unit = 0; unit < 15; unit++)
      expect(await runGenerationUnit(deps)).toBe(true);
    expect(state.status).toBe("completed");
    expect(await runGenerationUnit(deps)).toBe(false);
    expect(deps.translate).toHaveBeenCalledExactlyOnceWith(source);
    expect(deps.synthesize).toHaveBeenCalledTimes(14);
    expect(
      new Set(
        vi
          .mocked(deps.synthesize)
          .mock.calls.map(([, language, voice]) => `${language}:${voice}`),
      ).size,
    ).toBe(14);
    expect(registrations).toHaveLength(14);
    expect(receipts).toHaveLength(14);
    expect(Object.keys(state.assets)).toHaveLength(14);
    expect(deps.upload).toHaveBeenCalledTimes(42);
    for (const asset of registrations) {
      expect(asset).toMatchObject({
        mime_type: "audio/mpeg",
        storage_bucket: "guided-tour-drafts",
        duration_ms: 288,
      });
      expect(asset.storage_path).toMatch(/\.mp3$/);
      expect(asset).not.toHaveProperty("approval_status");
      expect(asset.license).toMatchObject({
        captions_storage_path: expect.stringMatching(/\.captions\.json$/),
      });
    }
    for (const receipt of receipts)
      expect(receipt.verification).toMatchObject({
        verification_provider: "connectlabs-mp3-frames-v1",
        playback_validated: true,
        published_storage_bucket: "guided-tour-published",
        duration_ms: 288,
      });
    expect(
      rpc.mock.calls.filter(([action]) => action === "start"),
    ).toHaveLength(15);
    expect(
      rpc.mock.calls.some(([action]) => /publish|approve|review/.test(action)),
    ).toBe(false);
  });

  it("reserves provider usage before translation or speech and never retries an ambiguous provider failure", async () => {
    const { deps, rpc, state } = workerFixture(true);
    deps.synthesize = vi.fn(async () => {
      throw new Error("Response lost after provider accepted speech");
    });
    expect(await runGenerationUnit(deps)).toBe(true);
    expect(state.status).toBe("needs_attention");
    expect(await runGenerationUnit(deps)).toBe(false);
    expect(deps.synthesize).toHaveBeenCalledTimes(1);
    expect(deps.upload).not.toHaveBeenCalled();
    const reservation = rpc.mock.calls.find(([action]) => action === "start");
    expect(reservation?.[1]).toMatchObject({
      unit: "en-US:female",
      daily_limit: 10000,
    });
    expect(
      rpc.mock.invocationCallOrder[
        rpc.mock.calls.findIndex(([action]) => action === "start")
      ],
    ).toBeLessThan(vi.mocked(deps.synthesize).mock.invocationCallOrder[0]);
  });

  it("does not contact a provider after a denied or stale reservation", async () => {
    const { deps, rpc } = workerFixture();
    deps.rpc = vi.fn(async (action, payload) =>
      action === "start" ? { status: "stale" } : rpc(action, payload),
    );
    expect(await runGenerationUnit(deps)).toBe(true);
    expect(deps.translate).not.toHaveBeenCalled();
    expect(deps.synthesize).not.toHaveBeenCalled();
    const second = workerFixture(true);
    second.deps.rpc = vi.fn(async (action, payload) => {
      if (action === "start")
        throw new Error("Daily generation character limit reached.");
      return second.rpc(action, payload);
    });
    await runGenerationUnit(second.deps);
    expect(second.state.status).toBe("failed");
    expect(second.deps.synthesize).not.toHaveBeenCalled();
  });

  it("reuses an existing matching asset without synthesis or provider reservation", async () => {
    const { deps, rpc, state } = workerFixture(true);
    deps.existing = vi.fn(async () => ({ id: "verified-existing-asset" }));
    await runGenerationUnit(deps);
    expect(state.assets["en-US:female"]).toBe("verified-existing-asset");
    expect(deps.synthesize).not.toHaveBeenCalled();
    expect(deps.upload).not.toHaveBeenCalled();
    expect(rpc.mock.calls.some(([action]) => action === "start")).toBe(false);
  });

  it("never registers mismatched captions and never completes an upload failure", async () => {
    const { deps, state, registrations } = workerFixture(true);
    deps.synthesize = vi.fn(async () => ({
      audio: tone,
      captions: [{ startMs: 0, endMs: 5000, text: "bad" }],
      durationMs: 288,
      voiceName: "Neural",
    }));
    await runGenerationUnit(deps);
    expect(state.status).toBe("needs_attention");
    expect(deps.upload).not.toHaveBeenCalled();
    expect(registrations).toHaveLength(0);
    const storage = workerFixture(true);
    storage.deps.upload = vi.fn(async () => {
      throw new Error("Storage unavailable");
    });
    await runGenerationUnit(storage.deps);
    expect(storage.state.status).toBe("needs_attention");
    expect(storage.registrations).toHaveLength(0);
    expect(storage.receipts).toHaveLength(0);
  });
});

describe("separate Azure translation provider", () => {
  const responseRows = () =>
    Object.values(source).map((text) => ({
      translations: Object.values(TRANSLATION_TARGETS).map((to) => ({
        to,
        text: `${to}: ${text}`,
      })),
    }));

  it("requests exactly six translation targets once and retains the original English track", async () => {
    const fetcher = vi.fn(
      async (_url: URL | RequestInfo, _init?: RequestInit) =>
        new Response(JSON.stringify(responseRows())),
    );
    const result = await translateNarration({
      source,
      key: "test-key",
      region: "eastus",
      fetcher: fetcher as typeof fetch,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, request] = fetcher.mock.calls[0];
    expect(new URL(String(url)).searchParams.getAll("to")).toEqual([
      "es",
      "fr",
      "ar",
      "zh-Hans",
      "ja",
      "pt",
    ]);
    expect(new URL(String(url)).searchParams.get("from")).toBe("en");
    expect(new URL(String(url)).searchParams.get("textType")).toBe("plain");
    expect(JSON.parse(String(request?.body))).toHaveLength(4);
    expect(Object.keys(result)).toHaveLength(7);
    expect(result["en-US"]).toBe(source);
    expect(result["es-US"].narration).toBe(`es: ${source.narration}`);
    expect(translationCharacters(source)).toBe(
      Object.values(source).join("").length * 6,
    );
  });

  it("rejects missing or duplicate target output without inventing translations", async () => {
    const missing = responseRows();
    missing[0].translations.pop();
    await expect(
      translateNarration({
        source,
        key: "key",
        region: "eastus",
        fetcher: vi.fn(
          async () => new Response(JSON.stringify(missing)),
        ) as typeof fetch,
      }),
    ).rejects.toThrow(/omitted/);
    const duplicate = responseRows();
    duplicate[0].translations.push(duplicate[0].translations[0]);
    await expect(
      translateNarration({
        source,
        key: "key",
        region: "eastus",
        fetcher: vi.fn(
          async () => new Response(JSON.stringify(duplicate)),
        ) as typeof fetch,
      }),
    ).rejects.toThrow(/omitted/);
  });

  it("rejects unconfigured credentials without requests and does not retry upstream failure", async () => {
    const fetcher = vi.fn(async () => new Response("no", { status: 429 }));
    await expect(
      translateNarration({ source, key: "", region: "eastus", fetcher }),
    ).rejects.toThrow(/credentials/);
    expect(fetcher).not.toHaveBeenCalled();
    await expect(
      translateNarration({ source, key: "key", region: "eastus", fetcher }),
    ).rejects.toThrow(/HTTP 429/);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

function handlerFixture() {
  const deps: GenerationHandlerDependencies = {
    allowedOrigins: ["https://connectlabs.navme.space"],
    enabled: () => true,
    configured: () => true,
    workerSecret: "s".repeat(40),
    authorize: vi.fn(async () => "owner"),
    rpc: vi.fn(async (_action, _payload) => ({
      job: {
        id: jobId,
        status: "queued",
        lease_token: "secret-lease",
        source_track: source,
      },
      reused: false,
    })),
    process: vi.fn(async () => true),
    wake: vi.fn(),
    control: vi.fn(async () => ({
      job: {
        id: jobId,
        status: "queued",
        lease_token: "secret-lease",
        source_track: source,
      },
      reused: false,
    })),
  };
  return { deps, handler: createGenerationHandler(deps) };
}
const enqueue = {
  action: "enqueue",
  tourId,
  stopId: "C-3",
  sourceHash: "a".repeat(64),
  requestId,
  voices: ["male", "female"],
};
const regenerate = {
  action: "regenerate",
  tourId,
  stopId: "C-3",
  sourceHash: "a".repeat(64),
  requestId,
  language: "en-US",
  voice: "female",
};
function request(
  body: unknown,
  headers: Record<string, string> = { Authorization: "Bearer owner-token" },
) {
  return new Request(
    "https://project.test/functions/v1/guided-tour-generation",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    },
  );
}

describe("generation HTTP authorization and disabled gates", () => {
  it("reports the authenticated local worker gate without claiming work or invoking any provider", async () => {
    const { deps } = handlerFixture();
    deps.provider = "local-chatterbox";
    deps.enabled = () => false;
    const handler = createGenerationHandler(deps);
    expect((await handler(request({ action: "worker-gate" }))).status).toBe(
      403,
    );
    const response = await handler(
      request(
        { action: "worker-gate" },
        { "x-guided-tour-worker": deps.workerSecret },
      ),
    );
    expect(await response.json()).toEqual({
      enabled: false,
      provider: "local-chatterbox",
    });
    expect(deps.process).not.toHaveBeenCalled();
    expect(deps.rpc).not.toHaveBeenCalled();
  });
  it("requires owner authentication and never enqueues anonymous or unauthorized requests", async () => {
    const { deps, handler } = handlerFixture();
    expect((await handler(request(enqueue, {}))).status).toBe(401);
    deps.authorize = vi.fn(async () => null);
    expect((await handler(request(regenerate))).status).toBe(403);
    expect(deps.rpc).not.toHaveBeenCalled();
    expect(deps.wake).not.toHaveBeenCalled();
  });

  it("keeps generation disabled even for an owner or valid worker secret", async () => {
    const { deps, handler } = handlerFixture();
    deps.enabled = () => false;
    expect((await handler(request(regenerate))).status).toBe(403);
    const worker = await handler(
      request(
        { action: "process" },
        { "x-guided-tour-worker": deps.workerSecret },
      ),
    );
    expect(await worker.json()).toEqual({ processed: false, enabled: false });
    expect(deps.process).not.toHaveBeenCalled();
    expect(deps.rpc).not.toHaveBeenCalled();
  });

  it("accepts only a strong exact worker secret; owners cannot invoke the worker endpoint", async () => {
    const { deps, handler } = handlerFixture();
    expect((await handler(request({ action: "process" }))).status).toBe(403);
    expect(
      (
        await handler(
          request({ action: "process" }, { "x-guided-tour-worker": "bad" }),
        )
      ).status,
    ).toBe(403);
    expect(deps.process).not.toHaveBeenCalled();
    expect(
      (
        await handler(
          request(
            { action: "process" },
            { "x-guided-tour-worker": deps.workerSecret },
          ),
        )
      ).status,
    ).toBe(200);
    expect(deps.process).toHaveBeenCalledTimes(1);
  });

  it("rejects multilingual generation, then accepts only English female regeneration", async () => {
    const { deps, handler } = handlerFixture();
    expect((await handler(request(enqueue))).status).toBe(409);
    expect(
      (await handler(request({ ...regenerate, voice: "male" })))
        .status,
    ).toBe(400);
    expect(
      (await handler(request({ ...regenerate, sourceHash: "invalid" }))).status,
    ).toBe(400);
    expect(deps.control).not.toHaveBeenCalled();
    const response = await handler(request(regenerate));
    expect(response.status).toBe(202);
    const body = await response.json();
    expect(body.job.id).toBe(jobId);
    expect(body.job).not.toHaveProperty("lease_token");
    expect(body.job).not.toHaveProperty("source_track");
    expect(deps.control).toHaveBeenCalledWith(
      "regenerate",
      expect.objectContaining({
        actor_id: "owner",
        language: "en-US",
        voice: "female",
      }),
    );
    expect(deps.wake).toHaveBeenCalledTimes(1);
  });

  it("reports disabled when the additive migration is unavailable and rejects unapproved origins", async () => {
    const { deps, handler } = handlerFixture();
    deps.rpc = vi.fn(async () => {
      throw new Error("Missing RPC");
    });
    const response = await handler(request({ action: "status", tourId }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      enabled: false,
      configured: false,
      jobs: [],
    });
    const denied = await handler(
      request(enqueue, {
        Origin: "https://evil.example",
        Authorization: "Bearer owner-token",
      }),
    );
    expect(denied.status).toBe(403);
    expect(deps.wake).not.toHaveBeenCalled();
  });
});
