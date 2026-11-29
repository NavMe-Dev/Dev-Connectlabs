import { t, useTranslation } from "../i18n";
import { occupancyColors, occupancyStatusLabel } from "../lib/occupancy";
export function OccupancyLegend({
  unspecified = false,
}: {
  unspecified?: boolean;
}) {
  useTranslation();
  return (
    <div
      className="space-occupancy-legend"
      role="note"
      aria-label={t("Space availability legend")}
    >
      {Object.entries(occupancyColors).map(([label, color]) => (
        <span key={label}>
          <i style={{ background: color }} aria-hidden="true" />
          {t(occupancyStatusLabel(label))}
        </span>
      ))}
      {unspecified && (
        <span>
          <i style={{ background: "#64748B" }} aria-hidden="true" />
          {t("Not specified")}
        </span>
      )}
    </div>
  );
}
