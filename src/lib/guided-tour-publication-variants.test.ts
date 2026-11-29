import { describe, expect, it } from "vitest";
import {
  guidedTourPublicationVariants,
  requireValidatedPublicationVariants,
} from "./guided-tour-publication-variants";
import type { GuidedTourServerDocument } from "./guided-tour-readiness";
import { TOUR_LANGUAGES } from "./narrated-tour";

const document = (mode: "browser-speech" | "recorded", translated: boolean) =>
  ({
    draft: { playbackMode: mode },
    resolved_stops: [
      {
        tracks: {
          "en-US": { narration: "English" },
          ...(translated ? { "es-US": { narration: "Español" } } : {}),
        },
      },
    ],
  }) as GuidedTourServerDocument;

describe("guidedTourPublicationVariants", () => {
  it("preserves English-only publication for existing English and recorded drafts", () => {
    expect(
      guidedTourPublicationVariants(document("browser-speech", false)),
    ).toEqual([{ language: "en-US", voice: "female" }]);
    expect(guidedTourPublicationVariants(document("recorded", true))).toEqual([
      { language: "en-US", voice: "female" },
    ]);
  });

  it("requests all seven when translation begins so missing scripts block publication", () => {
    expect(
      guidedTourPublicationVariants(document("browser-speech", true)),
    ).toEqual(
      TOUR_LANGUAGES.map((language) => ({ language, voice: "female" })),
    );
  });

  it("keeps seven variants on republication even if translated drafts regress", () => {
    expect(
      guidedTourPublicationVariants(document("browser-speech", false), [
        { language: "en-US", voice: "female" },
        { language: "ja-JP", voice: "female" },
      ]),
    ).toEqual(
      TOUR_LANGUAGES.map((language) => ({ language, voice: "female" })),
    );
  });

  it("refuses multilingual publication when the old server reports no validation count", () => {
    const variants = guidedTourPublicationVariants(
      document("browser-speech", true),
    );
    expect(() =>
      requireValidatedPublicationVariants(variants, undefined),
    ).toThrow("approved database migration");
    expect(() => requireValidatedPublicationVariants(variants, 1)).toThrow(
      "approved database migration",
    );
    expect(() =>
      requireValidatedPublicationVariants(variants, 7),
    ).not.toThrow();
    expect(() =>
      requireValidatedPublicationVariants(
        guidedTourPublicationVariants(document("browser-speech", false)),
        undefined,
      ),
    ).not.toThrow();
  });
});
