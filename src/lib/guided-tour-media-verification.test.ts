import { describe, expect, it, vi } from "vitest";
import {
  audioSha256,
  verifyTimedCaptions,
  verifyWavAudio,
} from "../../supabase/functions/_shared/guided-tour-media-core";
import {
  createGuidedTourMediaHandler,
  type GuidedTourMediaDependencies,
} from "../../supabase/functions/_shared/guided-tour-media-handler";

function wave() {
  const bytes = new Uint8Array(16044);
  const view = new DataView(bytes.buffer);
  const write = (at: number, text: string) => {
    [...text].forEach((value, index) => {
      bytes[at + index] = value.charCodeAt(0);
    });
  };
  write(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, 16000, true);
  view.setInt16(44, 1000, true);
  return bytes;
}
const assetId = "11111111-1111-4111-8111-111111111111";
const versionId = "22222222-2222-4222-8222-222222222222";
async function fixture() {
  const bytes = wave();
  const checksum = await audioSha256(bytes);
  const record = vi.fn(
    async (kind: "media" | "sweeps", payload: Record<string, unknown>) =>
      kind === "media"
        ? { id: payload.asset_id }
        : {
            scan_id: payload.scan_id,
            model_id: payload.model_id,
            count: (payload.sweeps as unknown[]).length,
            verified_at: "2026-11-27T10:30:00Z",
          },
  );
  const deps: GuidedTourMediaDependencies = {
    allowedOrigins: ["https://connectlabs.navme.space"],
    authorizedAsset: async () => ({
      id: assetId,
      tour_id: "tour",
      storage_bucket: "guided-tour-drafts",
      storage_path: "building/tour/audio.wav",
      checksum,
      duration_ms: 1000,
      media_type: "audio/wav",
      captions: [{ startMs: 0, endMs: 1000, text: "Welcome" }],
      license: {
        status: "permitted",
        evidence: "Permission",
        provider: "Owner",
      },
    }),
    authorizedScan: async () => true,
    download: async () => bytes,
    publishCopy: async () => ({
      bucket: "guided-tour-published",
      path: "immutable.wav",
    }),
    record,
    playbackAsset: async () => ({
      bucket: "guided-tour-published",
      path: "immutable.wav",
      checksum,
      mime_type: "audio/wav",
    }),
    verifyModel: async () => [{ id: "real-sweep", enabled: true }],
  };
  return { deps, record, handler: createGuidedTourMediaHandler(deps) };
}
const request = (body: unknown) =>
  new Request("https://project.supabase.co/functions/v1/guided-tour-media", {
    method: "POST",
    headers: {
      Origin: "https://connectlabs.navme.space",
      Authorization: "Bearer valid-user-token",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

describe("private narration byte verification", () => {
  it("decodes actual WAV frame duration rather than accepting client metadata", () =>
    expect(verifyWavAudio(wave())).toEqual({
      durationMs: 1000,
      mimeType: "audio/wav",
      byteLength: 16044,
    }));
  it("rejects compressed, truncated, silent, and inconsistent audio", () => {
    expect(() =>
      verifyWavAudio(new TextEncoder().encode("fake mp3")),
    ).toThrow();
    expect(() => verifyWavAudio(wave().subarray(0, 50))).toThrow();
    const silent = wave();
    silent[44] = silent[45] = 0;
    expect(() => verifyWavAudio(silent)).toThrow();
    const invalid = wave();
    new DataView(invalid.buffer).setUint32(28, 1, true);
    expect(() => verifyWavAudio(invalid)).toThrow();
  });
  it("rejects unordered, missing, and out-of-duration captions", () => {
    expect(verifyTimedCaptions([], 1000)).toBe(false);
    expect(
      verifyTimedCaptions([{ startMs: 0, endMs: 1001, text: "Welcome" }], 1000),
    ).toBe(false);
    expect(
      verifyTimedCaptions(
        [
          { startMs: 0, endMs: 700, text: "One" },
          { startMs: 600, endMs: 900, text: "Two" },
        ],
        1000,
      ),
    ).toBe(false);
  });
  it("writes a service verification receipt only after byte decoding and private publication copy", async () => {
    const { handler, record } = await fixture();
    const response = await handler(request({ action: "verify", assetId }));
    expect(response.status).toBe(200);
    expect(record).toHaveBeenCalledWith(
      "media",
      expect.objectContaining({
        asset_id: assetId,
        byte_length: 16044,
        duration_ms: 1000,
        published_storage_bucket: "guided-tour-published",
        playback_validated: true,
      }),
    );
    expect((await response.json()).approval_status).toBe("draft");
  });
  it("does not report panorama verification when the database does not confirm the catalog", async () => {
    const { deps } = await fixture();
    deps.record = async () => null;
    const response = await createGuidedTourMediaHandler(deps)(
      request({
        action: "verify-model",
        scanId: "33333333-3333-4333-8333-333333333333",
        modelId: "msie3zFeryv",
      }),
    );
    expect(response.status).not.toBe(200);
  });
  it("returns the saved model ID, panorama count, and verification time", async () => {
    const { handler, record } = await fixture();
    const response = await handler(
      request({
        action: "verify-model",
        scanId: "33333333-3333-4333-8333-333333333333",
        modelId: "msie3zFeryv",
      }),
    );
    expect(response.status).toBe(200);
    expect(record).toHaveBeenCalledWith(
      "sweeps",
      expect.objectContaining({ model_id: "msie3zFeryv" }),
    );
    expect(await response.json()).toMatchObject({
      verified: true,
      model_id: "msie3zFeryv",
      sweep_count: 1,
      verified_at: "2026-11-27T10:30:00Z",
    });
  });
  it("denies another administrator and never issues a receipt", async () => {
    const { deps, record } = await fixture();
    deps.authorizedAsset = async () => null;
    expect(
      (
        await createGuidedTourMediaHandler(deps)(
          request({ action: "verify", assetId }),
        )
      ).status,
    ).toBe(403);
    expect(record).not.toHaveBeenCalled();
  });
  it("does not trust an owner-supplied file checksum or sweep list", async () => {
    const { deps, record } = await fixture();
    const original = deps.authorizedAsset;
    deps.authorizedAsset = async (...args) => {
      const previous = await original(...args);
      return previous ? { ...previous, checksum: "f".repeat(64) } : null;
    };
    const response = await createGuidedTourMediaHandler(deps)(
      request({
        action: "verify",
        assetId,
        checksum: "f".repeat(64),
        playback_validated: true,
      }),
    );
    expect(response.status).toBe(422);
    expect(record).not.toHaveBeenCalled();
  });
  it("gates every public byte request, disables caching, and immediately denies a revoked version", async () => {
    const { handler, deps } = await fixture();
    const make = () =>
      new Request(
        `https://project.supabase.co/functions/v1/guided-tour-media?version=${versionId}&asset=${assetId}`,
      );
    const response = await handler(make());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(wave());
    deps.playbackAsset = async () => null;
    expect((await createGuidedTourMediaHandler(deps)(make())).status).toBe(404);
  });
  it("rejects anonymous verification and unapproved origins", async () => {
    const { handler } = await fixture();
    expect(
      (
        await handler(
          new Request("https://project/function", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          }),
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await handler(
          new Request("https://project/function", {
            headers: { Origin: "https://evil.example" },
          }),
        )
      ).status,
    ).toBe(403);
  });
  it("requires an authenticated, strictly shaped generation request", async () => {
    const { deps } = await fixture();
    const generate = vi.fn(async () => ({
      asset_id: assetId,
      approval_status: "draft",
    }));
    deps.generateNarration = generate;
    const handler = createGuidedTourMediaHandler(deps);
    const input = {
      action: "generate",
      tourId: versionId,
      stopId: "stop-1",
      language: "en-US",
      voice: "female",
      scriptHash: "a".repeat(64),
      requestId: assetId,
      regenerate: false,
    };
    expect(
      (await handler(request({ ...input, scriptHash: "bad" }))).status,
    ).toBe(400);
    expect(generate).not.toHaveBeenCalled();
    const response = await handler(request(input));
    expect(response.status).toBe(200);
    expect(generate).toHaveBeenCalledWith(
      expect.objectContaining({
        tourId: versionId,
        stopId: "stop-1",
        token: "valid-user-token",
      }),
    );
  });
});
