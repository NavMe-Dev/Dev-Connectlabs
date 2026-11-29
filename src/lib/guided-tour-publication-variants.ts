import type { GuidedTourServerDocument } from "./guided-tour-readiness";
import { TOUR_LANGUAGES } from "./narrated-tour";

export type PublicationVariant = {
  language: (typeof TOUR_LANGUAGES)[number];
  voice: "female";
};

const ENGLISH: PublicationVariant[] = [{ language: "en-US", voice: "female" }];

/** Preserve the existing English path until a browser-speech draft contains
 * translated narration. Once multilingual, never silently republish English-only.
 * The server validates every requested track and remains the publication gate.
 */
export function guidedTourPublicationVariants(
  document: GuidedTourServerDocument,
  publishedVariants: readonly { language: string; voice: string }[] = [],
): PublicationVariant[] {
  if (document.draft.playbackMode === "recorded") return ENGLISH;
  const hadMultilingualPublication = publishedVariants.some(
    (variant) => variant.language !== "en-US",
  );
  const hasTranslatedNarration = document.resolved_stops.some((stop) =>
    TOUR_LANGUAGES.slice(1).some((language) =>
      Boolean(stop.tracks[language]?.narration?.trim()),
    ),
  );
  return hadMultilingualPublication || hasTranslatedNarration
    ? TOUR_LANGUAGES.map((language) => ({ language, voice: "female" }))
    : ENGLISH;
}

/** An older server validates only English browser speech even when seven
 * variants are requested, so require the migrated validator's receipt.
 */
export function requireValidatedPublicationVariants(
  variants: readonly PublicationVariant[],
  validatedVariantCount: number | undefined,
): void {
  if (variants.length > 1 && validatedVariantCount !== variants.length)
    throw new Error(
      "Multilingual publication requires the approved database migration before this tour can be published.",
    );
}
