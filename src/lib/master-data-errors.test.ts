import { afterEach, expect, it } from "vitest";
import i18n from "../i18n";
import { masterValues, type MasterField } from "./master-data";
import { masterDataErrorText } from "./master-data-errors";

afterEach(async () => {
  await i18n.changeLanguage("en");
});

it("translates real validation failures and their field labels again after a language switch", async () => {
  const field = (name: string, type: string): MasterField => ({
    name,
    type,
    editable: true,
    required: true,
    nullable: false,
    default: null,
  });
  const cases = [
    {
      field: field("name", "text"),
      raw: "",
      spanish: "Nombre es obligatorio.",
      arabic: "الاسم مطلوب.",
    },
    {
      field: field("capacity", "integer"),
      raw: "invalid",
      spanish: "Capacidad debe ser un número válido.",
      arabic: "يجب أن يكون السعة رقمًا صالحًا.",
    },
    {
      field: field("amenities", "ARRAY"),
      raw: "invalid",
      spanish: "Servicios debe contener JSON válido.",
      arabic: "يجب أن يحتوي المرافق على JSON صالح.",
    },
    {
      field: field("amenities", "ARRAY"),
      raw: "{}",
      spanish: "Servicios debe ser una matriz JSON.",
      arabic: "يجب أن يكون المرافق مصفوفة JSON.",
    },
  ];
  for (const entry of cases) {
    let stored = "";
    try {
      masterValues([entry.field], { [entry.field.name]: entry.raw }, false);
    } catch (error) {
      stored = (error as Error).message;
    }
    expect(stored).not.toBe("");
    await i18n.changeLanguage("es");
    expect(masterDataErrorText(stored)).toBe(entry.spanish);
    await i18n.changeLanguage("ar");
    expect(masterDataErrorText(stored)).toBe(entry.arabic);
    await i18n.changeLanguage("en");
    expect(masterDataErrorText(stored)).toBe(stored);
  }
  expect(masterDataErrorText("Opaque server response 42")).toBe(
    "Opaque server response 42",
  );
});
