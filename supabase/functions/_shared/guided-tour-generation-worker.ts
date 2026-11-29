// @ts-ignore Deno requires explicit extensions.
import {
  audioSha256,
  verifyAudio,
  verifyTimedCaptions,
} from "./guided-tour-media-core.ts";
// @ts-ignore Deno requires explicit extensions.
import {
  billableSpeechCharacters,
  narrationSentences,
  type SpeechLanguage,
  type SpeechVoice,
} from "./guided-tour-azure-speech.ts";
// @ts-ignore Deno requires explicit extensions.
import {
  translationCharacters,
  type TranslationTrack,
} from "./guided-tour-translation.ts";

export type GenerationJob = {
  id: string;
  tour_id: string;
  actor_id: string;
  stop_id: string;
  source_hash: string;
  source_track: TranslationTrack;
  expected_tracks: Record<string, string>;
  voices: SpeechVoice[];
  translated: boolean;
  assets: Record<string, string>;
  lease_token: string;
  status: string;
  selection?: { language: SpeechLanguage; voice: SpeechVoice };
  force_regenerate?: boolean;
};
export type Generated = {
  audio: Uint8Array;
  captions: { startMs: number; endMs: number; text: string }[];
  durationMs: number;
  voiceName: string;
  provider?: string;
  license?: Record<string, unknown>;
  webvtt?: string;
};
export type GenerationWorkerDependencies = {
  enabled: () => boolean;
  rpc: (action: string, payload?: Record<string, unknown>) => Promise<any>;
  current: (job: GenerationJob) => Promise<{
    buildingId: string;
    tracks: Record<string, TranslationTrack>;
  }>;
  translate: (
    source: TranslationTrack,
  ) => Promise<Record<string, TranslationTrack>>;
  synthesize: (
    script: string,
    language: SpeechLanguage,
    voice: SpeechVoice,
  ) => Promise<Generated>;
  existing: (
    job: GenerationJob,
    language: SpeechLanguage,
    voice: SpeechVoice,
    hash: string,
  ) => Promise<{ id: string } | null>;
  upload: (
    bucket: string,
    path: string,
    bytes: Uint8Array,
    mime: string,
  ) => Promise<void>;
  speechLimit: number;
  translationLimit: number;
  validateScript?: (script: string) => unknown;
  speechCharacters?: (script: string) => number;
  checkpoint?: (job: GenerationJob) => Promise<void>;
};
const languages: SpeechLanguage[] = [
  "en-US",
  "es-US",
  "fr-FR",
  "ar",
  "zh-CN",
  "ja-JP",
  "pt-BR",
];
/** One durable provider unit per invocation. The database provides a global lease.
 * A started provider unit is never automatically replayed after an ambiguous failure. */
export async function runGenerationUnit(
  deps: GenerationWorkerDependencies,
): Promise<boolean> {
  if (!deps.enabled()) return false;
  const job: GenerationJob | null = await deps.rpc("claim");
  if (!job) return false;
  const lease = { job_id: job.id, lease_token: job.lease_token };
  const validate = deps.validateScript || narrationSentences;
  const speechCharacters = deps.speechCharacters || billableSpeechCharacters;
  try {
    if (!deps.enabled())
      throw new Error("Generation was disabled before processing.");
    if (!job.translated) {
      // Reject invalid source text before reserving or paying for translation.
      validate(job.source_track.narration);
      const started = await deps.rpc("start", {
        ...lease,
        unit: "translate",
        characters: translationCharacters(job.source_track),
        daily_limit: deps.translationLimit,
      });
      if (started.status !== "reserved") return true;
      const tracks = await deps.translate(job.source_track);
      // Translation expansion can exceed the speech adapter's limits. Keep
      // incomplete/unusable localized output out of the authoritative draft.
      for (const language of languages)
        validate(tracks[language]?.narration || "");
      await deps.checkpoint?.(job);
      await deps.rpc("translations", { ...lease, tracks });
      return true;
    }
    const requested = job.selection
      ? [job.selection]
      : languages.flatMap((language) =>
          job.voices.map((voice) => ({ language, voice })),
        );
    if (
      requested.some(
        ({ language, voice }) =>
          !languages.includes(language) || !job.voices.includes(voice),
      )
    )
      throw new Error("Invalid selected recording.");
    const variant = requested.find(
      ({ language, voice }) => !job.assets[`${language}:${voice}`],
    );
    if (!variant)
      throw new Error(
        "Generation progress is inconsistent; inspect the saved job.",
      );
    const { language, voice } = variant;
    const current = await deps.current(job);
    const script = current.tracks[language]?.narration || "";
    validate(script);
    const hash = await audioSha256(new TextEncoder().encode(script));
    const previous = job.force_regenerate
      ? null
      : await deps.existing(job, language, voice, hash);
    if (previous) {
      await deps.rpc("reuse", {
        ...lease,
        language,
        voice,
        asset_id: previous.id,
      });
      return true;
    }
    const started = await deps.rpc("start", {
      ...lease,
      unit: `${language}:${voice}`,
      characters: speechCharacters(script),
      daily_limit: deps.speechLimit,
    });
    if (started.status !== "reserved") return true;
    const generated = await deps.synthesize(script, language, voice);
    await deps.checkpoint?.(job);
    const measured = verifyAudio(generated.audio, "audio/mpeg");
    if (
      Math.abs(measured.durationMs - generated.durationMs) > 20 ||
      !verifyTimedCaptions(generated.captions, measured.durationMs)
    )
      throw new Error(
        "Generated audio and synchronized captions did not match.",
      );
    const checksum = await audioSha256(generated.audio);
    const path = `${current.buildingId}/${job.tour_id}/${job.id}/${language}/${voice}/${hash}.mp3`;
    const jsonCaptionsPath = path.replace(/\.mp3$/, ".captions.json");
    const captionsPath = generated.webvtt
      ? path.replace(/\.mp3$/, ".vtt")
      : jsonCaptionsPath;
    await deps.upload(
      "guided-tour-drafts",
      path,
      generated.audio,
      "audio/mpeg",
    );
    await deps.upload(
      "guided-tour-drafts",
      jsonCaptionsPath,
      new TextEncoder().encode(JSON.stringify(generated.captions)),
      "application/json",
    );
    if (generated.webvtt)
      await deps.upload(
        "guided-tour-drafts",
        captionsPath,
        new TextEncoder().encode(generated.webvtt),
        "text/vtt",
      );
    await deps.checkpoint?.(job);
    const asset = await deps.rpc("register", {
      ...lease,
      asset: {
        stop_id: job.stop_id,
        language,
        voice,
        storage_bucket: "guided-tour-drafts",
        storage_path: path,
        mime_type: "audio/mpeg",
        duration_ms: measured.durationMs,
        checksum,
        script_sha256: hash,
        captions: generated.captions,
        provider: generated.provider || "azure-ai-speech",
        license: {
          ...(generated.license || {
            status: "permitted",
            provider: "Azure AI Speech",
            evidence:
              "Azure standard neural voice. Owner must review account terms, publication rights, localized text and audio before approval.",
          }),
          voice: generated.voiceName,
          captions_storage_path: captionsPath,
          captions_json_storage_path: jsonCaptionsPath,
          generation_characters: speechCharacters(script),
          ...(generated.provider === "local-chatterbox"
            ? { api_cost_usd: 0 }
            : { billable_characters: speechCharacters(script) }),
        },
      },
    });
    if (!asset?.id)
      throw new Error("Generated asset registration was not confirmed.");
    const published = `${current.buildingId}/${job.tour_id}/${asset.id}/${checksum}.mp3`;
    await deps.upload(
      "guided-tour-published",
      published,
      generated.audio,
      "audio/mpeg",
    );
    await deps.rpc("asset", {
      ...lease,
      language,
      voice,
      verification: {
        asset_id: asset.id,
        checksum,
        byte_length: measured.byteLength,
        duration_ms: measured.durationMs,
        mime_type: "audio/mpeg",
        playback_validated: true,
        verification_provider: "connectlabs-mp3-frames-v1",
        published_storage_bucket: "guided-tour-published",
        published_storage_path: published,
      },
    });
  } catch (error) {
    try {
      await deps.rpc("fail", {
        ...lease,
        error: error instanceof Error ? error.message : "Generation failed.",
      });
    } catch (failure) {
      // Cancellation/recovery can intentionally revoke this worker's lease.
      // Other persistence failures must remain visible to the supervisor.
      if (
        !(failure instanceof Error) ||
        !/lease unavailable/i.test(failure.message)
      )
        throw failure;
    }
  }
  return true;
}
