import type { PublishedGuidedTourOption } from "../lib/published-guided-tour";
import { t } from "../i18n";

export function PublishedTourSelector({
  options,
  value,
  onChange,
  language = "en",
}: {
  options: PublishedGuidedTourOption[];
  value: string;
  onChange: (id: string) => void;
  language?: string;
}) {
  if (options.length < 2) return null;
  return (
    <select
      className="published-guided-tour-selector"
      aria-label={t("Guided tour")}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.tourId} value={option.tourId}>
          {language === "en" || t(option.title) !== option.title
            ? t(option.title)
            : t("Guided tour")}{" "}
          ({t("{{count}} stops", { count: option.stopCount })})
        </option>
      ))}
    </select>
  );
}
