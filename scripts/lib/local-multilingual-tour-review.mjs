import { createHash } from "node:crypto";

const extraLanguages = ["es-US", "fr-FR", "ar", "zh-CN", "ja-JP", "pt-BR"];
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

/** Overlay review-only text onto an immutable, English-only browser-speech manifest. */
export function localMultilingualTourManifest(manifest, candidates) {
  if (
    !manifest ||
    !candidates?.stops ||
    manifest.playbackMode !== "browser-speech"
  )
    return manifest;
  const stops = candidates.stops.filter(
    (candidate) => candidate.publishedVersionId === manifest.versionId,
  );
  if (!stops.length) return manifest;
  if (
    manifest.variants.length !== 1 ||
    manifest.variants[0].language !== "en-US" ||
    manifest.variants[0].voice !== "female" ||
    manifest.stops.length !== stops.length
  )
    throw new Error(
      "The review tour no longer matches its English publication.",
    );

  const byId = new Map(stops.map((stop) => [stop.stableStopId, stop]));
  const result = structuredClone(manifest);
  for (const stop of result.stops) {
    const candidate = byId.get(stop.id);
    const english = stop.variants?.["en-US"]?.female;
    if (
      !candidate ||
      !english ||
      candidate.status !== "review-required" ||
      candidate.englishScriptSha256 !== sha256(english.narration) ||
      candidate.source.title !== english.title ||
      candidate.source.description !== english.description ||
      candidate.source.narration !== english.narration
    )
      throw new Error(
        `Review content no longer matches the published stop ${stop.id}.`,
      );
    for (const language of extraLanguages) {
      const translation = candidate.tracks?.[language];
      if (
        !translation ||
        !translation.narration?.trim() ||
        translation.description !== translation.narration ||
        translation.title !== english.title
      )
        throw new Error(
          `Review content is incomplete for ${stop.id} (${language}).`,
        );
      stop.variants[language] = {
        female: {
          ...english,
          title: translation.title,
          description: translation.description,
          narration: translation.narration,
          audioDescription: translation.audioDescription,
          scriptHash: sha256(translation.narration),
        },
      };
    }
  }
  result.variants.push(
    ...extraLanguages.map((language) => ({ language, voice: "female" })),
  );
  return result;
}
