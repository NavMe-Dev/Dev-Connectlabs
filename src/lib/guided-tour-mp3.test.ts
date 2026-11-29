import { describe, expect, it, vi } from "vitest";
import toneDataUrl from "../../tests/fixtures/narration-tone.mp3?inline";
import {
  audioSha256,
  mp3AudioFrames,
  verifyAudio,
  verifyMp3Audio,
  verifyTimedCaptions,
} from "../../supabase/functions/_shared/guided-tour-media-core";
import { synthesizeAzureMp3Narration } from "../../supabase/functions/_shared/guided-tour-azure-speech";
import {
  createGuidedTourMediaHandler,
  type GuidedTourMediaDependencies,
} from "../../supabase/functions/_shared/guided-tour-media-handler";

// A generated 440 Hz tone, not a recording of a person. 24 kHz / 48 kbps mono,
// encoded with libmp3lame; twelve real MPEG-2 Layer III frames, 288 ms total.
const tone = Uint8Array.from(atob(toneDataUrl.split(",")[1]), (value) =>
  value.charCodeAt(0),
);
const input = {
  script: "Welcome <friends>. Come inside!",
  language: "en-US" as const,
  voice: "female" as const,
  region: "eastus",
  key: "test-secret",
};

describe("compressed narration assets", () => {
  it("measures a real MP3 from sample counts", () => {
    expect(verifyMp3Audio(tone)).toEqual({
      durationMs: 288,
      mimeType: "audio/mpeg",
      byteLength: 1728,
    });
    expect(mp3AudioFrames(tone)).toMatchObject({
      sampleRate: 24000,
      channels: 1,
      samples: 6912,
    });
    expect(verifyAudio(tone, "audio/mpeg").durationMs).toBe(288);
    expect(() => verifyAudio(tone, "audio/wav")).toThrow();
  });

  it("rejects fake, truncated, free-format, inconsistent, and orphaned-reservoir streams", () => {
    expect(() =>
      verifyMp3Audio(new TextEncoder().encode("fake.mp3")),
    ).toThrow();
    expect(() => verifyMp3Audio(tone.subarray(0, tone.length - 1))).toThrow();
    const invalid = tone.slice();
    invalid[2] &= 15;
    expect(() => verifyMp3Audio(invalid)).toThrow();
    const wrongRate = tone.slice();
    wrongRate[146] = (wrongRate[146] & 243) | 8;
    expect(() => verifyMp3Audio(wrongRate)).toThrow();
    const reservoir = tone.slice();
    reservoir[4] = 1;
    expect(() => verifyMp3Audio(reservoir)).toThrow();
  });

  it("normalizes ID3 metadata and rejects invalid metadata sizes", () => {
    const tagged = new Uint8Array(tone.length + 10);
    tagged.set([73, 68, 51, 4, 0, 0, 0, 0, 0, 0]);
    tagged.set(tone, 10);
    expect(mp3AudioFrames(tagged).audio).toEqual(tone);
    tagged[9] = 255;
    expect(() => mp3AudioFrames(tagged)).toThrow();
  });

  it("removes an encoder duration frame before joining independent streams", () => {
    const withInfo = new Uint8Array(tone.length + 144);
    withInfo.set(tone.subarray(0, 144));
    withInfo.set(new TextEncoder().encode("Info"), 13);
    withInfo.set(tone, 144);
    expect(mp3AudioFrames(withInfo).audio).toEqual(tone);
    expect(mp3AudioFrames(withInfo).durationMs).toBe(288);
  });

  it("requests MP3 once per sentence and creates captions from measured sample boundaries", async () => {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.headers).toMatchObject({
        "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
      });
      return new Response(tone);
    });
    const result = await synthesizeAzureMp3Narration({
      ...input,
      fetcher: fetcher as unknown as typeof fetch,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls[0][1].body)).toContain("&lt;friends&gt;");
    expect(result.captions).toEqual([
      { startMs: 0, endMs: 288, text: "Welcome <friends>." },
      { startMs: 288, endMs: 576, text: "Come inside!" },
    ]);
    expect(result.mimeType).toBe("audio/mpeg");
    expect(result.durationMs).toBe(576);
    expect(verifyTimedCaptions(result.captions, result.durationMs)).toBe(true);
    expect(verifyMp3Audio(result.audio).durationMs).toBe(576);
    expect(result.audio.length).toBe(3456);
    // Equivalent PCM data alone is 27,648 bytes for this measured duration.
    expect(result.audio.length).toBeLessThan((result.durationMs * 48) / 7);
  });

  it("never retries an upstream rejection or returns partially synthesized audio", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(tone))
      .mockResolvedValueOnce(new Response("quota", { status: 429 }));
    await expect(
      synthesizeAzureMp3Narration({ ...input, fetcher }),
    ).rejects.toThrow(/HTTP 429/);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("validates all language and voice inputs before contacting the provider", async () => {
    const fetcher = vi.fn();
    await expect(
      synthesizeAzureMp3Narration({
        ...input,
        language: "xx" as "en-US",
        fetcher,
      }),
    ).rejects.toThrow(/Unsupported/);
    await expect(
      synthesizeAzureMp3Narration({
        ...input,
        region: "evil.example/path",
        fetcher,
      }),
    ).rejects.toThrow(/region/);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("verifies MP3 media through the existing handler while leaving approval draft", async () => {
    const checksum = await audioSha256(tone);
    const assetId = "11111111-1111-4111-8111-111111111111";
    const record = vi.fn(async () => ({ id: assetId }));
    const deps: GuidedTourMediaDependencies = {
      allowedOrigins: [],
      authorizedAsset: async () => ({
        id: assetId,
        checksum,
        storage_bucket: "guided-tour-drafts",
        storage_path: "test/audio.mp3",
        duration_ms: 288,
        media_type: "audio/mpeg",
        captions: [{ startMs: 0, endMs: 288, text: "Welcome" }],
        license: {
          status: "permitted",
          evidence: "test",
          provider: "Azure AI Speech",
        },
      }),
      download: async () => tone,
      publishCopy: async () => ({
        bucket: "guided-tour-published",
        path: "test/audio.mp3",
      }),
      record,
      authorizedScan: async () => false,
      playbackAsset: async () => null,
      verifyModel: async () => [],
    };
    const response = await createGuidedTourMediaHandler(deps)(
      new Request("https://test.invalid", {
        method: "POST",
        headers: {
          Authorization: "Bearer test-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "verify", assetId }),
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      verified: true,
      approval_status: "draft",
    });
    expect(record).toHaveBeenCalledWith(
      "media",
      expect.objectContaining({
        mime_type: "audio/mpeg",
        verification_provider: "connectlabs-mp3-frames-v1",
        duration_ms: 288,
      }),
    );
  });
});
