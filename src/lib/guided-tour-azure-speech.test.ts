import { describe, expect, it, vi } from "vitest";
import {
  SPEECH_VOICES,
  billableSpeechCharacters,
  narrationSentences,
  speechVoice,
  synthesizeAzureNarration,
} from "../../supabase/functions/_shared/guided-tour-azure-speech";
import { verifyWavAudio } from "../../supabase/functions/_shared/guided-tour-media-core";

function wave24k(milliseconds = 250) {
  const frames = milliseconds * 24;
  const bytes = new Uint8Array(44 + frames * 2);
  const view = new DataView(bytes.buffer);
  const label = (at: number, text: string) =>
    [...text].forEach((c, i) => {
      bytes[at + i] = c.charCodeAt(0);
    });
  label(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  label(8, "WAVE");
  label(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++)
    view.setInt16(44 + i * 2, i % 2 ? 900 : -900, true);
  return bytes;
}

describe("Azure narration synthesis", () => {
  it("provides fixed male and female voices for every supported language", () => {
    expect(Object.keys(SPEECH_VOICES)).toHaveLength(7);
    for (const language of Object.keys(SPEECH_VOICES)) {
      expect(speechVoice(language, "female")).toMatch(/Neural$/);
      expect(speechVoice(language, "male")).toMatch(/Neural$/);
    }
    expect(speechVoice("other", "female")).toBeNull();
  });
  it("counts Han characters for estimates and caps provider text", () => {
    expect(billableSpeechCharacters("A中B")).toBe(4);
    expect(narrationSentences("Welcome. Come inside!")).toEqual([
      "Welcome.",
      "Come inside!",
    ]);
    expect(() => narrationSentences("x".repeat(2401))).toThrow();
  });
  it("joins measured WAV frames and creates aligned sentence captions", async () => {
    const requests: string[] = [];
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      requests.push(String(init.body));
      return new Response(wave24k(), { status: 200 });
    });
    const result = await synthesizeAzureNarration({
      script: "Welcome <friends>. Come inside!",
      language: "en-US",
      voice: "female",
      region: "eastus",
      key: "test-secret",
      fetcher: fetcher as unknown as typeof fetch,
    });
    expect(requests).toHaveLength(2);
    expect(requests[0]).toContain("&lt;friends&gt;");
    expect(result.captions).toEqual([
      { startMs: 0, endMs: 250, text: "Welcome <friends>." },
      { startMs: 250, endMs: 500, text: "Come inside!" },
    ]);
    expect(verifyWavAudio(result.audio).durationMs).toBe(500);
  });
  it("rejects an upstream failure without returning audio or captions", async () => {
    await expect(
      synthesizeAzureNarration({
        script: "Welcome.",
        language: "en-US",
        voice: "male",
        region: "eastus",
        key: "test-secret",
        fetcher: vi.fn(
          async () => new Response("no", { status: 429 }),
        ) as typeof fetch,
      }),
    ).rejects.toThrow(/HTTP 429/);
  });
});
