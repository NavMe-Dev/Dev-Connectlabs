import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { createLocalNarrationSpeech } from "./lib/local-narration-speech.mjs";

const directory = path.resolve("artifacts/guided-tour-local-narration");
const manifest = JSON.parse(
  await readFile(path.join(directory, "c3-translations.json"), "utf8"),
);
const speech = await createLocalNarrationSpeech({
  allowUnreviewedDraftVoices: true,
});
const qa = {
  startedAt: new Date().toISOString(),
  reason:
    "Targeted recovery of ASR screening flags only; no native quality or rights approval.",
  baseSamplesUnchanged: true,
  maximumCandidatesPerVariant: 2,
  candidates: [],
};
try {
  for (const [language, voice] of [
    ["ja-JP", "female"],
    ["zh-CN", "male"],
  ]) {
    for (const index of [1, 2]) {
      const regenerateKey = `c3-quality-v1:${language}:${voice}:${index}`;
      const started = Date.now();
      const generated = await speech.synthesize(
        manifest.tracks[language].narration,
        language,
        voice,
        { regenerateKey },
      );
      const target = path.join(directory, "quality-candidates", language);
      await mkdir(target, { recursive: true });
      const basename = `${voice}-candidate${index}`;
      await writeFile(path.join(target, `${basename}.mp3`), generated.audio);
      await writeFile(path.join(target, `${basename}.vtt`), generated.webvtt);
      await writeFile(
        path.join(target, `${basename}.json`),
        JSON.stringify(
          {
            language,
            voice,
            narration: manifest.tracks[language].narration,
            durationMs: generated.durationMs,
            captions: generated.captions,
            provider: generated.provider,
            license: generated.license,
            metadata: generated.metadata,
          },
          null,
          2,
        ) + "\n",
      );
      const result = {
        language,
        voice,
        candidate: index,
        regenerateKey,
        elapsedSeconds: (Date.now() - started) / 1000,
        sha256: createHash("sha256").update(generated.audio).digest("hex"),
        bytes: generated.audio.length,
        durationMs: generated.durationMs,
        inferenceRun: generated.metadata.inferenceRun,
        path: path.relative(
          process.cwd(),
          path.join(target, `${basename}.mp3`),
        ),
      };
      qa.candidates.push(result);
      await writeFile(
        path.join(directory, "c3-audio-quality-generation-qa.json"),
        JSON.stringify(qa, null, 2) + "\n",
      );
      console.log(JSON.stringify(result));
    }
  }
  qa.completedAt = new Date().toISOString();
  qa.modelLoads = speech.status().modelLoads;
  await writeFile(
    path.join(directory, "c3-audio-quality-generation-qa.json"),
    JSON.stringify(qa, null, 2) + "\n",
  );
} finally {
  await speech.close();
}
