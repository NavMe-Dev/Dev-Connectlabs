import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { createLocalNarrationSpeech } from "./lib/local-narration-speech.mjs";

// Explicit local QA only: no hosted API, publication or approval requests.
const root = process.cwd();
const directory = path.join(root, "artifacts/guided-tour-local-narration");
const source = JSON.parse(
  await readFile(path.join(directory, "c3-source.json"), "utf8"),
);
const speech = await createLocalNarrationSpeech({
  root,
  allowUnreviewedDraftVoices: true,
  onStatus: (state) =>
    console.log(JSON.stringify({ event: "speech-status", state })),
});
const languages = ["en-US", "es-US", "fr-FR", "ar", "zh-CN", "ja-JP", "pt-BR"];
const qa = {
  startedAt: new Date().toISOString(),
  sourceHash: source.source_track.scriptHash,
  tourId: source.tour_id,
  stopId: source.stop_id,
  localOnly: true,
  newInference: false,
  translationAccuracyReviewed: false,
  nativeSpeakerListening: false,
  voiceUsageRightsApproved: false,
  productionWrites: 0,
  providerRequests: 0,
  recordings: [],
};
async function save() {
  qa.worker = speech.status();
  qa.updatedAt = new Date().toISOString();
  await writeFile(
    path.join(directory, "c3-audio-qa.json"),
    `${JSON.stringify(qa, null, 2)}\n`,
  );
}
async function generate(language, narration) {
  for (const voice of ["female", "male"]) {
    const started = Date.now();
    console.log(JSON.stringify({ event: "generating", language, voice }));
    const result = await speech.synthesize(narration, language, voice, {
      signal: controller.signal,
      regenerateKey: process.env.CONNECTLABS_C3_REGENERATE_KEY
        ? `${process.env.CONNECTLABS_C3_REGENERATE_KEY}:${language}:${voice}`
        : undefined,
    });
    const target = path.join(directory, "samples", language);
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, `${voice}.mp3`), result.audio);
    await writeFile(path.join(target, `${voice}.vtt`), result.webvtt);
    await writeFile(
      path.join(target, `${voice}.json`),
      `${JSON.stringify(
        {
          language,
          voice,
          narration,
          durationMs: result.durationMs,
          captions: result.captions,
          provider: result.provider,
          voiceName: result.voiceName,
          license: result.license,
          metadata: result.metadata,
        },
        null,
        2,
      )}\n`,
    );
    const entry = {
      language,
      voice,
      scriptSha256: createHash("sha256").update(narration).digest("hex"),
      elapsedSeconds: (Date.now() - started) / 1000,
      durationMs: result.durationMs,
      pcmDurationMs: result.metadata.durationMs,
      bytes: result.audio.length,
      sha256: createHash("sha256").update(result.audio).digest("hex"),
      captions: result.captions.length,
      captionEndMs: result.captions.at(-1).endMs,
      mp3GaplessDecodeVerified: result.metadata.encoding.gaplessDecodeVerified,
      snrDb: result.metadata.encoding.snrDb,
      modelRevision: result.metadata.modelRevision,
      backend: result.metadata.backend,
      watermarked: result.metadata.watermarked,
      inferenceRun: result.metadata.inferenceRun,
      reusedWav: result.metadata.reusedWav,
      licenseStatus: result.license.status,
      path: path.relative(root, path.join(target, `${voice}.mp3`)),
      sourceWav: result.metadata.wavPath,
    };
    qa.recordings.push(entry);
    qa.newInference ||= result.metadata.inferenceRun;
    await save();
    console.log(JSON.stringify({ event: "complete", ...entry }));
  }
}
const controller = new AbortController();
const interrupt = () => {
  controller.abort();
  speech.close();
};
process.on("SIGINT", interrupt);
process.on("SIGTERM", interrupt);
try {
  await generate("en-US", source.source_track.narration);
  const deadline = Date.now() + 30 * 60_000;
  let translations;
  while (!translations) {
    try {
      translations = JSON.parse(
        await readFile(path.join(directory, "c3-translations.json"), "utf8"),
      );
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      if (Date.now() > deadline || controller.signal.aborted)
        throw new Error(
          "Local translated scripts were not ready; English samples remain saved.",
        );
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  const tracks =
    translations.tracks || translations.translations || translations;
  qa.translationManifestSha256 = createHash("sha256")
    .update(JSON.stringify(translations))
    .digest("hex");
  if (tracks["en-US"]?.narration !== source.source_track.narration)
    throw new Error(
      "Translated manifest does not retain the exact C-3 English source.",
    );
  for (const language of languages.slice(1)) {
    const value = tracks[language];
    const narration = typeof value === "string" ? value : value?.narration;
    if (typeof narration !== "string" || !narration.trim())
      throw new Error(`Missing translated script for ${language}.`);
    await generate(language, narration);
  }
  qa.completedAt = new Date().toISOString();
  const currentTranslations = JSON.parse(
    await readFile(path.join(directory, "c3-translations.json"), "utf8"),
  );
  const currentTracks =
    currentTranslations.tracks ||
    currentTranslations.translations ||
    currentTranslations;
  qa.currentTranslationManifestSha256 = createHash("sha256")
    .update(JSON.stringify(currentTranslations))
    .digest("hex");
  qa.translationMetadataChangedDuringRun =
    qa.currentTranslationManifestSha256 !== qa.translationManifestSha256;
  if (
    !qa.recordings.every(
      (item) =>
        typeof currentTracks[item.language]?.narration === "string" &&
        createHash("sha256")
          .update(currentTracks[item.language].narration)
          .digest("hex") === item.scriptSha256,
    )
  )
    throw new Error(
      "Translated narration changed during local audio QA. Retained samples need comparison before acceptance.",
    );
  qa.currentNarrationHashesVerified = true;
  qa.generatedRecordings = qa.recordings.length;
  await save();
} catch (error) {
  qa.error = error.message;
  await save();
  throw error;
} finally {
  process.removeListener("SIGINT", interrupt);
  process.removeListener("SIGTERM", interrupt);
  await speech.close();
}
