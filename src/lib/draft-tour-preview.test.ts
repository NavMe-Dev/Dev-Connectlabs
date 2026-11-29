import { describe, expect, it } from "vitest";
import { draftTourPreviewEnabled } from "./draft-tour-preview";

describe("draft tour preview access", () => {
  it("keeps public production query strings from opening drafts", () => {
    expect(draftTourPreviewEnabled("?guidedTourPreview=1", false)).toBe(false);
  });

  it("allows an authorized admin to preview a device-local draft", () => {
    expect(draftTourPreviewEnabled("?guidedTourPreview=1", false, true)).toBe(
      true,
    );
    expect(draftTourPreviewEnabled("?guidedTourPreview=0", false, true)).toBe(
      false,
    );
  });
});
