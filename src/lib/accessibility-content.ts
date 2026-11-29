import type { Row } from "./types";
// Only explicit translated content is used; never translate identifiers or
// pretend an untranslated description was localized. No data is written.
export function accessibleDescription(row: Row | undefined, language: string) {
  const translations = row?.description_translations;
  const localized =
    translations && typeof translations === "object"
      ? (translations as Record<string, unknown>)[language]
      : undefined;
  if (typeof localized === "string" && localized.trim())
    return { text: localized.trim(), translated: true };
  return {
    text: typeof row?.description === "string" ? row.description.trim() : "",
    translated: false,
  };
}
