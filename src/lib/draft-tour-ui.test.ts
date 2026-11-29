import { describe, expect, it } from "vitest";
import { draftTourCopy } from "./draft-tour-ui";
import { TOUR_LANGUAGES } from "./narrated-tour";

describe("draft tour interface translations", () => {
  it("has a complete set of visible controls for every supported language", () => {
    const keys = Object.keys(draftTourCopy("en-US"));
    for (const language of TOUR_LANGUAGES) {
      const labels = draftTourCopy(language);
      expect(Object.keys(labels)).toEqual(keys);
      for (const text of Object.values(labels))
        expect(text.trim()).not.toBe("");
    }
    expect(draftTourCopy("ar").start).not.toBe(draftTourCopy("en-US").start);
  });
});
