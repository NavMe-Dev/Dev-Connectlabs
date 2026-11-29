import { t, useTranslation } from "../i18n";
import type { Row } from "../lib/types";
import { sharedDeskCounts } from "../lib/shared-desks";

export function SharedDeskSummary({ desks }: { desks: Row[] }) {
  const { i18n } = useTranslation();
  const counts = sharedDeskCounts(desks);
  return (
    <p className="shared-desk-summary" aria-label={t("Desk totals")}>
      <span>
        {t("Total")}{" "}
        <strong>{counts.total.toLocaleString(i18n.language)}</strong>
      </span>
      <span>
        {t("Available")}{" "}
        <strong>{counts.Available.toLocaleString(i18n.language)}</strong>
      </span>
      <span>
        {t("Occupied")}{" "}
        <strong>{counts.Occupied.toLocaleString(i18n.language)}</strong>
      </span>
      {counts.Reserved > 0 && (
        <span>
          {t("Reserved")}{" "}
          <strong>{counts.Reserved.toLocaleString(i18n.language)}</strong>
        </span>
      )}
      {counts.Unconfirmed > 0 && (
        <span>
          {t("Awaiting confirmation")}{" "}
          <strong>{counts.Unconfirmed.toLocaleString(i18n.language)}</strong>
        </span>
      )}
    </p>
  );
}
