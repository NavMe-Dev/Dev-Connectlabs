import { equipmentLocation } from "../lib/equipment";
import { PublicSpaceSummary } from "./PublicSpaceSummary";
import { Search, X, Wrench } from "lucide-react";
import { t, useTranslation } from "../i18n";
import type { ExperienceData } from "../lib/experience";
import type { Row } from "../lib/types";
import {
  searchPublicCatalog,
  type PublicSearchResult,
} from "../lib/public-catalog-search";

export function GlobalExperienceSearch({
  data,
  equipment,
  query,
  onQuery,
  onSelect,
}: {
  data: ExperienceData;
  equipment: Row[];
  query: string;
  onQuery: (query: string) => void;
  onSelect: (result: PublicSearchResult) => void;
}) {
  useTranslation();
  const locationScopes = new Set(
    [...data.spaces, ...equipment]
      .filter((item) => item.public_published !== false)
      .flatMap((item) => {
        const floor =
          item.floor_id ||
          data.spaces.find((space) => space.id === item.space_id)?.floor_id;
        return floor ? [`${item.building_id}:${floor}`] : [];
      }),
  );
  const showLocationContext = locationScopes.size > 1;
  const results = searchPublicCatalog(data, query, equipment, (value) =>
    t(value),
  );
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
          maxLength={300}
          enterKeyHint="search"
          aria-label={t("Search all spaces and equipment")}
          placeholder={t("Search spaces, companies, amenities or equipment")}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
        {query && (
          <button
            type="button"
            aria-label={t("Clear search")}
            onClick={() => onQuery("")}
          >
            <X size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {query.trim() && (
        <>
          <p className="global-search-summary" role="status">
            {showLocationContext && <>{t("All published floors")} · </>}
            {t("{{value0}} results", { value0: results.length })}
          </p>
          <div
            className="global-search-results search-results-scroll"
            role="region"
            aria-label={t("Global search results")}
            tabIndex={0}
          >
            {!results.length && <p>{t("No matching spaces or equipment.")}</p>}
            {results.map((result) => (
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
                    <PublicSpaceSummary
                      space={result.item}
                      desks={data.desks || []}
                    />
                  ) : (
                    <>
                      <strong>{result.label}</strong>
                      {Boolean(result.item.description) && (
                        <small>{t(String(result.item.description))}</small>
                      )}
                      {Boolean(result.item.model) && (
                        <small>
                          {t("Model")}: {String(result.item.model)}
                        </small>
                      )}
                      <small>
                        {t("Location")}: {equipmentLocation(result.item, data)}
                      </small>
                    </>
                  )}
                  {showLocationContext && <small>{result.context}</small>}
                </span>
                <small>
                  {t(result.kind === "space" ? "Space" : "Equipment")}
                </small>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
