import "./AmenityFields.css";
import { useState } from "react";
import { t, useTranslation } from "../i18n";
import type { Row } from "../lib/types";
export function parseAmenityForm(form: FormData) {
  const value = String(form.get("amenities") || "");
  if (form.get("amenities_format") === "json") {
    const array: unknown = JSON.parse(value);
    if (!Array.isArray(array) || array.some((item) => typeof item !== "string"))
      throw new Error("Invalid amenities selection.");
    return array;
  }
  return value
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}
export function AmenityFields({
  options,
  initial = [],
}: {
  options: Row[];
  initial?: string[];
}) {
  useTranslation();
  const [selected, setSelected] = useState(initial);
  const names = [
    ...new Set([
      ...options
        .filter((o) => o.is_active !== false)
        .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0))
        .map((o) => String(o.name)),
      ...initial,
    ]),
  ];
  return (
    <fieldset className="master-amenities">
      <legend>{t("Amenities")}</legend>
      <input type="hidden" name="amenities_format" value="json" />
      <input type="hidden" name="amenities" value={JSON.stringify(selected)} />
      {names.map((name) => (
        <label key={name}>
          <input
            type="checkbox"
            checked={selected.includes(name)}
            onChange={(e) =>
              setSelected((v) =>
                e.target.checked
                  ? [...v, name]
                  : v.filter((item) => item !== name),
              )
            }
          />
          {t(name)}
        </label>
      ))}
      {!names.length && (
        <p className="muted">
          {t("Add amenities in Master Data to offer them here.")}
        </p>
      )}
    </fieldset>
  );
}
