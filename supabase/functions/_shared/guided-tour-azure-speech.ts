// @ts-ignore Deno requires the extension; browser test compilation uses Bundler resolution.
import * as mediaCore from "./guided-tour-media-core.ts";
const { mp3AudioFrames, verifyMp3Audio, verifyWavAudio } = mediaCore;

export const SPEECH_VOICES = {
  "en-US": { female: "en-US-JennyNeural", male: "en-US-GuyNeural" },
  "es-US": { female: "es-US-PalomaNeural", male: "es-US-AlonsoNeural" },
  "fr-FR": { female: "fr-FR-DeniseNeural", male: "fr-FR-HenriNeural" },
  ar: { female: "ar-AE-FatimaNeural", male: "ar-AE-HamdanNeural" },
  "zh-CN": { female: "zh-CN-XiaoxiaoNeural", male: "zh-CN-YunxiNeural" },
  "ja-JP": { female: "ja-JP-NanamiNeural", male: "ja-JP-KeitaNeural" },
  "pt-BR": { female: "pt-BR-FranciscaNeural", male: "pt-BR-AntonioNeural" },
} as const;
export type SpeechLanguage = keyof typeof SPEECH_VOICES;
export type SpeechVoice = "female" | "male";
export const VOICE_PREVIEW_TEXT: Record<SpeechLanguage, string> = {
  "en-US": "Welcome to Connect Labs.",
  "es-US": "Bienvenidos a Connect Labs.",
  "fr-FR": "Bienvenue à Connect Labs.",
  ar: "مرحباً بكم في كونكت لابز.",
  "zh-CN": "欢迎来到 Connect Labs。",
  "ja-JP": "Connect Labs へようこそ。",
  "pt-BR": "Bem-vindos ao Connect Labs.",
};

export function speechVoice(language: string, voice: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(SPEECH_VOICES, language))
    return null;
  if (voice !== "female" && voice !== "male") return null;
  return SPEECH_VOICES[language as SpeechLanguage][voice];
}

export function billableSpeechCharacters(script: string): number {
  // Azure bills CJK ideographs as two characters. SSML markup is not counted.
  return Array.from(script).reduce(
    (sum, char) => sum + (/\p{Script=Han}/u.test(char) ? 2 : 1),
    0,
  );
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function narrationSentences(script: string): string[] {
  const text = script.trim();
  if (!text || text.length > 2400)
    throw new Error("Narration must be 1–2,400 characters.");
  const sentences =
    text
      .match(/[^.!?。！？؟]+(?:[.!?。！？؟]+|$)/gu)
      ?.map((part) => part.trim())
      .filter(Boolean) || [];
  if (!sentences.length || sentences.length > 8)
    throw new Error("Use no more than 8 sentences per recording.");
  return sentences;
}

type WavFrames = {
  frames: Uint8Array;
  sampleRate: number;
  channels: number;
  bits: number;
};
function pcmFrames(wav: Uint8Array): WavFrames {
  verifyWavAudio(wav);
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let sampleRate = 0,
    channels = 0,
    bits = 0;
  let frames: Uint8Array | null = null;
  for (let offset = 12; offset + 8 <= wav.length;) {
    const name = String.fromCharCode(...wav.subarray(offset, offset + 4));
    const size = view.getUint32(offset + 4, true);
    if (name === "fmt ") {
      if (view.getUint16(offset + 8, true) !== 1)
        throw new Error("Azure returned unsupported audio.");
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bits = view.getUint16(offset + 22, true);
    }
    if (name === "data") frames = wav.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size + (size % 2);
  }
  if (!frames || sampleRate !== 24000 || channels !== 1 || bits !== 16)
    throw new Error("Azure returned an unexpected WAV format.");
  return { frames, sampleRate, channels, bits };
}

function joinPcm(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  if (total + 44 > 30_000_000)
    throw new Error("Generated narration exceeds the recording limit.");
  const wav = new Uint8Array(total + 44);
  const view = new DataView(wav.buffer);
  const label = (at: number, value: string) =>
    [...value].forEach((char, index) => {
      wav[at + index] = char.charCodeAt(0);
    });
  label(0, "RIFF");
  view.setUint32(4, total + 36, true);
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
  view.setUint32(40, total, true);
  let position = 44;
  for (const part of parts) {
    wav.set(part, position);
    position += part.length;
  }
  return wav;
}

export async function synthesizeAzureNarration(input: {
  script: string;
  language: SpeechLanguage;
  voice: SpeechVoice;
  region: string;
  key: string;
  fetcher?: typeof fetch;
}): Promise<{
  audio: Uint8Array;
  captions: { startMs: number; endMs: number; text: string }[];
  characters: number;
  voiceName: string;
}> {
  const voiceName = speechVoice(input.language, input.voice);
  if (!voiceName) throw new Error("Unsupported language or voice.");
  if (!/^[a-z0-9-]{2,40}$/.test(input.region))
    throw new Error("Azure Speech region is invalid.");
  const sentences = narrationSentences(input.script);
  const parts: Uint8Array[] = [];
  const captions: { startMs: number; endMs: number; text: string }[] = [];
  let frames = 0;
  for (const sentence of sentences) {
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${input.language === "ar" ? "ar-AE" : input.language}"><voice name="${voiceName}">${escapeXml(sentence)}</voice></speak>`;
    const response = await (input.fetcher || fetch)(
      `https://${input.region}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": input.key,
          "Content-Type": "application/ssml+xml",
          "X-Microsoft-OutputFormat": "riff-24khz-16bit-mono-pcm",
          "User-Agent": "ConnectLabsGuidedTour/1.0",
        },
        body: ssml,
        signal: AbortSignal.timeout(18000),
      },
    );
    if (!response.ok)
      throw new Error(
        `Azure Speech could not generate this recording (HTTP ${response.status}).`,
      );
    const audio = pcmFrames(new Uint8Array(await response.arrayBuffer()));
    const startMs = Math.round(frames / 24);
    frames += audio.frames.length / 2;
    const endMs = Math.round(frames / 24);
    captions.push({ startMs, endMs, text: sentence });
    parts.push(audio.frames);
  }
  const audio = joinPcm(parts);
  verifyWavAudio(audio);
  return {
    audio,
    captions,
    characters: billableSpeechCharacters(input.script),
    voiceName,
  };
}

/**
 * Compressed visitor asset. Azure REST does not return word-boundary events, so
 * synthesize complete sentences separately and time captions from the actual
 * encoded sample counts. Captions are sentence-level, including encoder padding
 * and pauses; they are never guessed from character count. Calls are sequential
 * inside one durable job to keep provider concurrency bounded.
 */
export async function synthesizeAzureMp3Narration(input: {
  script: string;
  language: SpeechLanguage;
  voice: SpeechVoice;
  region: string;
  key: string;
  fetcher?: typeof fetch;
}): Promise<{
  audio: Uint8Array;
  captions: { startMs: number; endMs: number; text: string }[];
  characters: number;
  voiceName: string;
  durationMs: number;
  mimeType: "audio/mpeg";
}> {
  const voiceName = speechVoice(input.language, input.voice);
  if (!voiceName) throw new Error("Unsupported language or voice.");
  if (!/^[a-z0-9-]{2,40}$/.test(input.region))
    throw new Error("Azure Speech region is invalid.");
  const sentences = narrationSentences(input.script);
  const parts: Uint8Array[] = [];
  const captions: { startMs: number; endMs: number; text: string }[] = [];
  let samples = 0,
    totalBytes = 0;
  for (const sentence of sentences) {
    const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${input.language === "ar" ? "ar-AE" : input.language}"><voice name="${voiceName}">${escapeXml(sentence)}</voice></speak>`;
    const response = await (input.fetcher || fetch)(
      `https://${input.region}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": input.key,
          "Content-Type": "application/ssml+xml",
          "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
          "User-Agent": "ConnectLabsGuidedTour/1.0",
        },
        body: ssml,
        signal: AbortSignal.timeout(18000),
      },
    );
    if (!response.ok)
      throw new Error(
        `Azure Speech could not generate this recording (HTTP ${response.status}).`,
      );
    const part = mp3AudioFrames(new Uint8Array(await response.arrayBuffer()));
    if (part.sampleRate !== 24000 || part.channels !== 1)
      throw new Error("Azure returned an unexpected MP3 format.");
    const startMs = Math.round(samples / 24);
    samples += part.samples;
    captions.push({ startMs, endMs: Math.round(samples / 24), text: sentence });
    parts.push(part.audio);
    totalBytes += part.audio.length;
    if (totalBytes > 30_000_000)
      throw new Error("Generated narration exceeds the recording limit.");
  }
  const audio = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of parts) {
    audio.set(part, offset);
    offset += part.length;
  }
  const measured = verifyMp3Audio(audio);
  return {
    audio,
    captions,
    characters: billableSpeechCharacters(input.script),
    voiceName,
    durationMs: measured.durationMs,
    mimeType: "audio/mpeg",
  };
}
