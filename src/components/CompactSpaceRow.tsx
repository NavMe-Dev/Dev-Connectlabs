import type { ReactNode } from "react";
import { t, useTranslation } from "../i18n";
import { useAccessibility } from "../lib/accessibility";

export function CompactSpaceRow({
  room,
  company,
  area,
  color,
  trailing,
  status,
  alwaysShowStatus = false,
}: {
  room: string;
  company?: string;
  area: string;
  color: string;
  trailing?: ReactNode;
  status?: string;
  alwaysShowStatus?: boolean;
}) {
  useTranslation();
  const { preferences } = useAccessibility();
  const areaMatch = /^(.*) sq ft$/.exec(area);
  return (
    <span className="compact-space-row">
      <span
        className="compact-space-row-dot"
        style={{ background: color }}
        aria-hidden="true"
      />
      <strong className="compact-space-row-room">
        <bdi>{room}</bdi>
      </strong>
      {status && (alwaysShowStatus || preferences.occupancyLabels) && (
        <span className="occupancy-text-label">{t(status)}</span>
      )}
      {company && (
        <span className="compact-space-row-company" title={company}>
          {company}
        </span>
      )}
      {area && (
        <span className="compact-space-row-area">
          {areaMatch
            ? t("{{value0}} sq ft", { value0: areaMatch[1] })
            : t(area)}
        </span>
      )}
      {trailing && (
        <span className="compact-space-row-trailing">{trailing}</span>
      )}
    </span>
  );
}
