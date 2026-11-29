import { t, useTranslation } from "../i18n";
import {
  occupancyColors,
  occupancyStatusLabel,
  type OccupancyStatus,
} from "../lib/occupancy";
import "./OccupancyFilterFooter.css";

const filters = ["All", "Occupied", "Available", "Reserved", "Common"] as const;
const rentalFilters = ["All", "Occupied", "Available", "Reserved"] as const;

export function OccupancyFilterFooter({
  value,
  onChange,
  publicMode = false,
  floating = false,
  floorplan = false,
}: {
  value: string | readonly string[];
  onChange: (value: string) => void;
  publicMode?: boolean;
  floating?: boolean;
  floorplan?: boolean;
}) {
  useTranslation();
  return (
    <nav
      className={`connect-bottom${floating ? " connect-bottom-floating" : ""}${floorplan ? " connect-bottom-floorplan" : ""}`}
      aria-label={t("Occupancy filters")}
    >
      <div className="connect-filters">
        {(publicMode && !floorplan ? rentalFilters : filters).map((item) => {
          const label =
            item === "All"
              ? publicMode && !floorplan
                ? "All"
                : "All Spaces"
              : occupancyStatusLabel(item);
          return (
            <button
              key={item}
              type="button"
              aria-label={
                publicMode
                  ? t("Filter visible spaces: {{value0}}", { value0: t(label) })
                  : t(label)
              }
              aria-pressed={
                Array.isArray(value) ? value.includes(item) : value === item
              }
              className={
                (Array.isArray(value) ? value.includes(item) : value === item)
                  ? "active"
                  : ""
              }
              style={
                item === "All"
                  ? undefined
                  : {
                      borderBottom: `2px solid ${occupancyColors[item as OccupancyStatus]}`,
                    }
              }
              onClick={() =>
                onChange(!Array.isArray(value) && value === item ? "All" : item)
              }
            >
              {floorplan && item !== "All" && (
                <i
                  className="connect-filter-color"
                  style={{
                    background: occupancyColors[item as OccupancyStatus],
                  }}
                  aria-hidden="true"
                />
              )}
              {t(label)}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
