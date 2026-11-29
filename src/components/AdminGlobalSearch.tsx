import { Search, Wrench, X } from "lucide-react";
import { t, useTranslation } from "../i18n";
import {
  spaceCompany,
  spaceStatus,
  spaceTypeLabel,
  type Data,
} from "../lib/data";
import {
  searchAdminCatalog,
  type AdminSearchResult,
} from "../lib/admin-catalog-search";
import { occupancyColors, occupancyStatusLabel } from "../lib/occupancy";
import { spaceAreaLabel, spaceAreaSquareFeet } from "../lib/space-area";
import { CompactSpaceRow } from "./CompactSpaceRow";
import "./ExperienceSearch.css";

export function AdminGlobalSearch({
  data,
  query,
  onQuery,
  onLocalQuery,
  onSelect,
  showResults = true,
}: {
  data: Data;
  query: string;
  onQuery: (query: string) => void;
  onLocalQuery?: (query: string) => void;
  onSelect: (result: AdminSearchResult) => void;
  showResults?: boolean;
}) {
  useTranslation();
  const results = searchAdminCatalog(data, query, (value) => t(value));
  return (
    <>
      <div
        className="discovery-search global-experience-search"
        role="search"
        aria-label={t("Global search")}
      >
        <Search size={17} aria-hidden="true" />
        <input
          data-global-search
          type="search"
          role="textbox"
          maxLength={300}
          enterKeyHint="search"
          aria-label={t("Search room, space or company")}
          placeholder={t("Search spaces, companies, amenities or equipment")}
          value={query}
          onChange={(event) => {
            onQuery(event.target.value);
            onLocalQuery?.(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        {query && (
          <button
            type="button"
            aria-label={t("Clear search")}
            onClick={() => {
              onQuery("");
              onLocalQuery?.("");
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {showResults && query.trim() && (
        <>
          <p className="global-search-summary" role="status">
            {t("All floors")} ·{" "}
            {t("{{value0}} results", { value0: results.length })}
          </p>
          <div
            className="global-search-results search-results-scroll"
            role="region"
            aria-label={t("Global search results")}
            tabIndex={0}
          >
            {!results.length && <p>{t("No matching spaces or equipment.")}</p>}
            {results.map((result) => {
              const status = spaceStatus(data, result.item);
              return (
                <button
                  type="button"
                  className={`global-search-result${result.kind === "space" ? " global-search-space" : ""}`}
                  key={result.id}
                  onClick={() => onSelect(result)}
                >
                  {result.kind === "equipment" && (
                    <Wrench size={18} aria-hidden="true" />
                  )}
                  <span>
                    {result.kind === "space" ? (
                      <>
                        <CompactSpaceRow
                          room={result.label}
                          company={spaceCompany(data, result.item)?.name}
                          area={
                            spaceAreaSquareFeet(result.item) === null
                              ? ""
                              : spaceAreaLabel(result.item)
                          }
                          color={occupancyColors[status]}
                          status={occupancyStatusLabel(status)}
                          alwaysShowStatus
                        />
                        {Boolean(result.item.type) && (
                          <span className="discovery-amenity-type">
                            {t(spaceTypeLabel(result.item.type))}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <strong>{result.label}</strong>
                        {Boolean(result.item.description) && (
                          <small>{t(String(result.item.description))}</small>
                        )}
                        {Boolean(
                          result.item.equipment_model || result.item.model,
                        ) && (
                          <small>
                            {t("Model")}:{" "}
                            {String(
                              result.item.equipment_model || result.item.model,
                            )}
                          </small>
                        )}
                      </>
                    )}
                    <small>{result.context}</small>
                  </span>
                  <small>
                    {t(result.kind === "space" ? "Space" : "Equipment")}
                  </small>
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
