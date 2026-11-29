import inventory from "../../data/pearl-workbook-inventory.json";
import equipmentSource from "../../scripts/fixtures/matterport-equipment-dAEG5d4UhFo.json";
import { filterNativeEquipment } from "../lib/equipment";
import { afterEach, describe, expect, it } from "vitest";
import i18n, { languages, t } from "./index";
import { occupancyColors } from "../lib/occupancy";

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("local interface translations", () => {
  it("loads the same keys in all seven catalogs on demand and retains the English pastel palette", async () => {
    expect(languages.map((language) => language.code)).toEqual([
      "en",
      "es",
      "fr",
      "ar",
      "zh-CN",
      "ja",
      "pt",
    ]);
    expect(i18n.hasResourceBundle("fr", "translation")).toBe(false);
    await i18n.loadLanguages(languages.map(({ code }) => code));
    const keys = Object.keys(
      i18n.getResourceBundle("en", "translation"),
    ).sort();
    for (const { code } of languages)
      expect(
        Object.keys(i18n.getResourceBundle(code, "translation")).sort(),
      ).toEqual(keys);
    expect(occupancyColors).toEqual({
      Occupied: "#C4B5D4",
      Available: "#B8C9B1",
      Reserved: "#E8D59E",
      Common: "#ADC7D5",
    });
  });
  it("supports interpolation, English plurals, and Arabic plural forms", async () => {
    await i18n.changeLanguage("en");
    expect(t("spaceMatches", { count: 1, total: 44 })).toBe(
      "1 of 44 registered space",
    );
    expect(t("spaceMatches", { count: 2, total: 44 })).toBe(
      "2 of 44 registered spaces",
    );
    await i18n.changeLanguage("ar");
    expect(t("spaceMatches", { count: 2, total: 44 })).toBe(
      "مساحتان مسجلتان من 44",
    );
    expect(t("Room {{value0}}", { value0: "L-30" })).toBe("الغرفة L-30");
  });
  it("translates stored workflow messages without changing opaque data", async () => {
    await i18n.changeLanguage("es");
    expect(t("Remove Trac Bio from this room?")).toBe(
      "¿Quitar Trac Bio de esta sala?",
    );
    expect(t("Trac Bio")).toBe("Trac Bio");
    expect(t("dAEG5d4UhFo")).toBe("dAEG5d4UhFo");
    expect(t("Private office")).toBe("Oficina privada");
    expect(t("A new server error")).toBe("A new server error");
  });
});

it("translates current inventory data in every language while retaining brand and model identifiers", async () => {
  const descriptions = equipmentSource.tags
    .map((tag) => tag.description)
    .filter(Boolean);
  for (const { code } of languages) {
    await i18n.changeLanguage(code);
    for (const phrase of [
      ...inventory.equipment.map((item) => item.name),
      ...inventory.spaces.map((space) => space.type),
      ...descriptions,
    ]) {
      expect(i18n.exists(phrase)).toBe(true);
    }
    if (code !== "en") {
      for (const phrase of [
        ...inventory.equipment.map((item) => item.name),
        ...descriptions,
        "Core Lab",
      ])
        expect(t(phrase)).not.toBe(phrase);
    }
    for (const value of [
      "NavMe",
      "MetaDigi Labs INC.",
      "Tract Bio",
      "Bambu",
      "H2D",
      "L-15",
    ])
      expect(t(value)).toBe(value);
    expect(
      filterNativeEquipment(
        [{ id: "printer", name: "Bambu 3D Printer", model: "H2D" }],
        t("Bambu 3D Printer"),
      ),
    ).toHaveLength(1);
    expect(t(descriptions[2].replace(/\n/g, "\n\n"))).toBe(t(descriptions[2]));
  }
});
