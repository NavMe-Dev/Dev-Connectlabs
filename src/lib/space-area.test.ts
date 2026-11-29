import { afterEach, describe, expect, it } from "vitest";
import i18n from "../i18n";
import { spaceAreaLabel, spaceAreaSquareFeet } from "./space-area";

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("space square-foot labels", () => {
  it("uses the selected language for units, separators, and missing areas", async () => {
    await i18n.changeLanguage("pt");
    const space = { id: "custom", area_sf: 1250 };
    expect(spaceAreaLabel(space)).toBe("1.250 pés²");
    expect(spaceAreaLabel({ id: "missing" })).toBe("Área indisponível");
    await i18n.changeLanguage("ja");
    expect(spaceAreaLabel(space)).toBe("1,250平方フィート");
    expect(spaceAreaLabel({ id: "missing" })).toBe("面積情報なし");
    expect(space.area_sf).toBe(1250);
  });

  it("uses the reviewed inventory with normalized room numbers", () => {
    expect(
      spaceAreaSquareFeet({ id: "l30", office_number: "  l-30  ", area: 0 }),
    ).toBe(485);
    expect(spaceAreaLabel({ id: "r727", office_number: "R727" })).toBe(
      "775 sq ft",
    );
  });

  it("uses an explicit square-foot value when no inventory room exists", () => {
    expect(
      spaceAreaLabel({
        id: "custom",
        office_number: "CUSTOM-1",
        area_sf: "1250",
      }),
    ).toBe("1,250 sq ft");
  });

  it("converts a positive square-metre value from the saved admin record", () => {
    expect(
      spaceAreaLabel({ id: "custom", office_number: "CUSTOM-2", area: 10 }),
    ).toBe("108 sq ft");
  });

  it("reflects admin size edits even for inventory rooms", () => {
    expect(
      spaceAreaSquareFeet({ id: "l30", office_number: "L-30", area: 100 }),
    ).toBe(1076);
  });

  it("does not invent an area when the reviewed inventory omits it", () => {
    expect(
      spaceAreaSquareFeet({ id: "l22", office_number: "L-22" }),
    ).toBeNull();
    expect(spaceAreaLabel({ id: "l22", office_number: "L-22", area: 0 })).toBe(
      "Size not available",
    );
  });
});
