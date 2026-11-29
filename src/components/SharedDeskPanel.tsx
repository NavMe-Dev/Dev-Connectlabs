import { useState } from "react";
import { t, useTranslation } from "../i18n";
import type { Row } from "../lib/types";
import { sharedDeskCounts, sharedDeskStatus } from "../lib/shared-desks";
import { SharedDeskSummary } from "./SharedDeskSummary";
import { CompanyBrand } from "./CompanyBrand";
export function SharedDeskPanel({
  desks,
  onEnquire,
  onNavigate,
  navigationAvailable,
}: {
  desks: Row[];
  onEnquire: (desk: Row) => void;
  onNavigate: () => void;
  navigationAvailable: boolean;
}) {
  useTranslation();
  const [filter, setFilter] = useState("All");
  const [query, setQuery] = useState("");
  const counts = sharedDeskCounts(desks);
  const visible = desks.filter(
    (d) =>
      (filter === "All" || sharedDeskStatus(d) === filter) &&
      `${d.desk_number} ${d.company || d.member_label || ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <section
      className="shared-desk-panel"
      aria-label={t("Shared desk availability")}
    >
      <h3>{t("Shared desks")}</h3>
      <SharedDeskSummary desks={desks} />
      <div
        className="shared-desk-filters"
        role="group"
        aria-label={t("Filter shared desks")}
      >
        {[
          "All",
          "Available",
          "Occupied",
          "Reserved",
          ...(counts.Unconfirmed ? ["Unconfirmed"] : []),
        ].map((value) => (
          <button
            className="button secondary small"
            key={value}
            aria-label={t(
              value === "Unconfirmed" ? "Awaiting confirmation" : value,
            )}
            aria-pressed={filter === value}
            onClick={() => setFilter(filter === value ? "All" : value)}
          >
            {t(value === "Unconfirmed" ? "Awaiting confirmation" : value)}{" "}
            <span aria-hidden="true">
              {value === "All"
                ? counts.total
                : counts[value as keyof typeof counts]}
            </span>
          </button>
        ))}
      </div>
      <input
        type="search"
        aria-label={t("Search desk number or company")}
        placeholder={t("Desk number or company")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!visible.length && (
        <p role="status">{t("No desks match these filters.")}</p>
      )}
      <div className="shared-desks-list">
        {visible.map((d) => {
          const status = sharedDeskStatus(d);
          const statusLabel = t(
            status === "Unconfirmed" ? "Awaiting confirmation" : status,
          );
          return (
            <article
              key={d.id}
              className="shared-desk-card"
              data-desk-id={d.id}
            >
              <h4>
                {filter === "All" && (
                  <span
                    className="shared-desk-status-dot"
                    data-status={status}
                    role="img"
                    aria-label={statusLabel}
                    title={statusLabel}
                  />
                )}
                <span>
                  {t("Desk")} {String(d.desk_number)}
                </span>
              </h4>
              <div className="shared-desk-identity">
                {d.company || d.member_label ? (
                  <CompanyBrand
                    compact
                    name={d.company || d.member_label}
                    logo={d.company_logo}
                    website={d.company_website}
                  />
                ) : ["Available", "Unconfirmed"].includes(status) ? (
                  <button
                    className="text-button shared-desk-enquire"
                    aria-label={t(
                      status === "Available"
                        ? "Ask Craig about this desk"
                        : "Ask Craig to confirm this desk",
                    )}
                    onClick={() => onEnquire(d)}
                  >
                    {t("Ask Craig")}
                  </button>
                ) : filter === "All" ? (
                  <span>{statusLabel}</span>
                ) : null}
              </div>
              <div className="shared-desk-actions">
                <button
                  className="button secondary small"
                  disabled={!navigationAvailable}
                  onClick={onNavigate}
                >
                  {t("Take Me There")}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
