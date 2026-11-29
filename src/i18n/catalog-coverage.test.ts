import { describe, expect, it } from "vitest";
import en from "./locales/en.json";
import { masterFieldLabels, masterTables } from "../lib/master-data";

const sources = import.meta.glob<string>(["../**/*.ts", "../**/*.tsx"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const catalogs = import.meta.glob<Record<string, string>>("./locales/*.json", {
  import: "default",
  eager: true,
});
const normalize = (value: string) =>
  value.trim().replace(/\s+/g, " ").toLowerCase();
const englishKeys = new Set(Object.keys(en).map(normalize));
const hasKey = (key: string) =>
  englishKeys.has(normalize(key)) ||
  Object.keys(en).some(
    (candidate) =>
      candidate.startsWith(`${key}_`) &&
      /_(zero|one|two|few|many|other)$/.test(candidate),
  );

describe("interface catalog coverage", () => {
  it("registers dynamic management labels and workflow statuses", () => {
    const keys = [
      ...Object.values(masterTables),
      ...Object.values(masterFieldLabels),
      "New",
      "Contacted",
      "Closed",
      "Uncategorised",
      "Unclassified",
    ];
    expect(keys.filter((key) => !hasKey(key))).toEqual([]);
  });
  it("registers literal translation calls across admin and visitor screens", () => {
    const missing: string[] = [];
    for (const [file, source] of Object.entries(sources)) {
      if (file.includes(".test.")) continue;
      for (const match of source.matchAll(/\bt\(\s*("(?:[^"\\]|\\.)*")/g)) {
        const key = JSON.parse(match[1]) as string;
        if (!hasKey(key)) missing.push(`${file}: ${key}`);
      }
      // Both branches are UI copy even though neither is a literal first argument.
      for (const match of source.matchAll(
        /\bt\(\s*[^?"\n]+\?\s*("(?:[^"\\]|\\.)*")\s*:\s*("(?:[^"\\]|\\.)*")/g,
      )) {
        for (const literal of match.slice(1)) {
          const key = JSON.parse(literal) as string;
          if (key && !hasKey(key)) missing.push(`${file}: ${key}`);
        }
      }
    }
    expect(missing, "New screen copy needs entries in every language").toEqual(
      [],
    );
  });

  it("ships nonempty entries and valid interpolation names in every catalog", () => {
    const keys = Object.keys(en).sort();
    const placeholders = (value: string) =>
      [...value.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
    for (const [file, catalog] of Object.entries(catalogs)) {
      expect(Object.keys(catalog).sort(), file).toEqual(keys);
      for (const [key, value] of Object.entries(catalog)) {
        expect(value.trim().length, `${file}: ${key}`).toBeGreaterThan(0);
        const allowed = placeholders(en[key as keyof typeof en]);
        expect(
          placeholders(value).filter((name) => !allowed.includes(name)),
          `${file}: ${key}`,
        ).toEqual([]);
      }
    }
  });
});
