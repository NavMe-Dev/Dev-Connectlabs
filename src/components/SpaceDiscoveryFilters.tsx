import { t, useTranslation } from "../i18n";
import type { Row } from "../lib/types";
import { ALL_CATEGORIES } from "../lib/space-categories";
import {
  discoveryCategories,
  discoveryCategoryLabel,
  filterSpaceDiscovery,
} from "../lib/space-discovery";
import { occupancyStatusLabel } from "../lib/occupancy";

type Options = Parameters<typeof filterSpaceDiscovery>[1];
export function SpaceDiscoveryFilters({
  spaces,
  options,
  onStatus,
  onCategory,
  mode,
  onMode,
}: {
  spaces: Row[];
  options: Options;
  onStatus: (value: string) => void;
  onCategory: (value: string) => void;
  mode: "occupancy" | "type";
  onMode: (value: "occupancy" | "type") => void;
}) {
  useTranslation();
  return (
    <div className="discovery-filter-levels discovery-compact-filters">
      <div
        className="discovery-filter-mode"
        role="group"
        aria-label={t("Filter by")}
      >
        <button
          type="button"
          aria-pressed={mode === "occupancy"}
          onClick={() => onMode("occupancy")}
        >
          {t("Occupancy")}
        </button>
        <button
          type="button"
          aria-pressed={mode === "type"}
          onClick={() => onMode("type")}
        >
          {t("Space type")}
        </button>
      </div>
      {mode === "occupancy" ? (
        <label className="discovery-filter-field">
          <span className="sr-only">{t("Occupancy status")}</span>
          <div className="discovery-status-select">
            <select
              aria-label={t("Published occupancy filters")}
              value={options.status}
              onChange={(e) => onStatus(e.target.value)}
            >
              {[
                "All",
                "Available",
                "Occupied",
                "Reserved",
                ...(spaces.some(
                  (space) => options.getStatus(space) === "Unknown",
                )
                  ? ["Unknown"]
                  : []),
              ].map((status) => (
                <option key={status} value={status}>
                  {t(
                    status === "All"
                      ? "All Spaces"
                      : occupancyStatusLabel(status),
                  )}{" "}
                  ·{" "}
                  {
                    filterSpaceDiscovery(spaces, {
                      ...options,
                      status,
                      category: ALL_CATEGORIES,
                    }).length
                  }
                </option>
              ))}
            </select>
          </div>
        </label>
      ) : (
        <label className="discovery-filter-field">
          <span className="sr-only">{t("Space type")}</span>
          <select
            aria-label={t("Filter spaces by category")}
            value={options.category}
            onChange={(e) => onCategory(e.target.value)}
          >
            {[ALL_CATEGORIES, ...discoveryCategories(spaces)].map(
              (category) => (
                <option key={category} value={category}>
                  {t(
                    category === ALL_CATEGORIES
                      ? "All space types"
                      : category === "Equipment"
                        ? "Equipment spaces"
                        : discoveryCategoryLabel(category),
                  )}{" "}
                  ·{" "}
                  {
                    filterSpaceDiscovery(spaces, {
                      ...options,
                      category,
                      status: "All",
                    }).length
                  }
                </option>
              ),
            )}
          </select>
        </label>
      )}
    </div>
  );
}
