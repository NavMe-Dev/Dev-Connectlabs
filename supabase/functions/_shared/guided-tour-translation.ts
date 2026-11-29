// @ts-ignore Deno requires explicit extensions.
import type { SpeechLanguage } from "./guided-tour-azure-speech.ts";

export type TranslationTrack = {
  title: string;
  description: string;
  narration: string;
  audioDescription: string;
  [key: string]: unknown;
};
export const TRANSLATION_TARGETS = {
  "es-US": "es",
  "fr-FR": "fr",
  ar: "ar",
  "zh-CN": "zh-Hans",
  "ja-JP": "ja",
  "pt-BR": "pt",
} as const;
const fields = [
  "title",
  "description",
  "narration",
  "audioDescription",
] as const;
export function translationCharacters(source: TranslationTrack): number {
  return (
    fields.reduce(
      (sum, field) => sum + Array.from(source[field] || "").length,
      0,
    ) * 6
  );
}

/** One fixed Azure Translator request supplies six localized tracks; English is retained verbatim. */
export async function translateNarration(input: {
  source: TranslationTrack;
  key: string;
  region: string;
  fetcher?: typeof fetch;
}): Promise<Record<SpeechLanguage, TranslationTrack>> {
  if (!input.key || !/^[a-z0-9-]{1,64}$/.test(input.region))
    throw new Error("Translation credentials are not configured.");
  if (
    !input.source.title?.trim() ||
    !input.source.narration?.trim() ||
    translationCharacters(input.source) > 50000
  )
    throw new Error("English narration or translation size is invalid.");
  const included = fields.filter((field) =>
    Boolean(input.source[field]?.trim()),
  );
  const url = new URL(
    "https://api.cognitive.microsofttranslator.com/translate",
  );
  url.searchParams.set("api-version", "3.0");
  url.searchParams.set("from", "en");
  url.searchParams.set("textType", "plain");
  Object.values(TRANSLATION_TARGETS).forEach((lang) =>
    url.searchParams.append("to", lang),
  );
  const response = await (input.fetcher || fetch)(url, {
    method: "POST",
    signal: AbortSignal.timeout(30000),
    headers: {
      "Ocp-Apim-Subscription-Key": input.key,
      "Ocp-Apim-Subscription-Region": input.region,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(
      included.map((field) => ({ Text: input.source[field] })),
    ),
  });
  if (!response.ok)
    throw new Error(
      `Translation provider failed (HTTP ${response.status}); inspect usage before retrying.`,
    );
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || rows.length !== included.length)
    throw new Error("Translation provider returned incomplete content.");
  const result = { "en-US": input.source } as Record<
    SpeechLanguage,
    TranslationTrack
  >;
  for (const [language, target] of Object.entries(TRANSLATION_TARGETS)) {
    const track: TranslationTrack = {
      title: "",
      description: "",
      narration: "",
      audioDescription: "",
    };
    included.forEach((field, index) => {
      const values = rows[index]?.translations;
      const matches = Array.isArray(values)
        ? values.filter((value: { to?: string }) => value.to === target)
        : [];
      const value = matches[0]?.text;
      if (
        matches.length !== 1 ||
        typeof value !== "string" ||
        !value.trim() ||
        value.length > 10000
      )
        throw new Error(
          "Translation provider omitted a required language or field.",
        );
      track[field] = value;
    });
    result[language as SpeechLanguage] = track;
  }
  return result;
}
