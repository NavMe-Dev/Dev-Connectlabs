import { Fragment, useEffect, useId, useState } from "react";
import { ChevronDown, Eye, Layers, RefreshCw, Search } from "lucide-react";
import { languages, t, useTranslation } from "../i18n";
import {
  adminSpaceCategory,
  adminSpaceCategoryLabel,
  adminSpaceCategoryOptions,
  adminSpaceStatusLabel,
  adminSpaceStatusOptions,
} from "../lib/admin-space-filters";
import { client } from "../lib/client";
import { reportingTimestamp } from "../lib/reporting-time";
import type { Data } from "../lib/data";
import { analyticsSpaceStatus } from "../lib/business-metrics";
import { publishedOccupancyColors } from "../lib/occupancy";
import {
  filterAnalyticsSpaces,
  summarizeAnalytics,
  type SpaceVisits,
} from "../lib/space-analytics";
import { ALL_CATEGORIES, searchMatchesText } from "../lib/space-categories";
import { Modal } from "./Dialog";
import "./SpaceAnalytics.css";

const ranges = [7, 30, 90] as const;
type Range = (typeof ranges)[number];

type Report =
  | { status: "loading" }
  | {
      status: "ready";
      spaces: SpaceVisits[];
      since?: string;
      generatedAt?: string;
    }
  | { status: "error"; text: string };

export function SpaceAnalytics({
  buildingId,
  buildingName,
  data,
  onClose,
}: {
  buildingId: string;
  buildingName: string;
  data: Data;
  onClose: () => void;
}) {
  const { i18n } = useTranslation();
  const [range, setRange] = useState<Range>(30);
  const [query, setQuery] = useState("");
  const [country, setCountry] = useState("all");
  const [viewingLanguage, setViewingLanguage] = useState("all");
  const [category, setCategory] = useState(ALL_CATEGORIES);
  const [status, setStatus] = useState("All");
  const [showUninspected, setShowUninspected] = useState(false);
  const [expandedSpace, setExpandedSpace] = useState<string>();
  const [refresh, setRefresh] = useState(0);
  const [report, setReport] = useState<Report>({ status: "loading" });
  const id = useId();

  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      try {
        const { data: result, error } = await client()
          .rpc("spatial_space_visit_analytics", {
            p_building_id: buildingId,
            p_days: range,
          })
          .abortSignal(abort.signal);
        if (abort.signal.aborted) return;
        if (error) {
          const setupRequired = ["PGRST202", "42883"].includes(error.code);
          setReport({
            status: "error",
            text: setupRequired
              ? "Space analytics is waiting for its database setup."
              : "Could not load space analytics.",
          });
          return;
        }
        if (!Array.isArray(result?.spaces)) throw new Error();
        setReport({
          status: "ready",
          spaces: result.spaces,
          since:
            typeof result.since === "string" &&
            Number.isFinite(Date.parse(result.since))
              ? result.since
              : undefined,
          generatedAt:
            typeof result.generated_at === "string" &&
            Number.isFinite(Date.parse(result.generated_at))
              ? result.generated_at
              : undefined,
        });
      } catch {
        if (!abort.signal.aborted)
          setReport({
            status: "error",
            text: "Could not load space analytics.",
          });
      }
    }
    void load();
    return () => abort.abort();
  }, [buildingId, range, refresh]);

  const locale = i18n.resolvedLanguage;
  const number = new Intl.NumberFormat(locale);
  const roomOrder = new Intl.Collator(locale, { numeric: true });
  const regions =
    typeof Intl.DisplayNames === "function"
      ? new Intl.DisplayNames(locale, { type: "region" })
      : undefined;
  const spaces = report.status === "ready" ? report.spaces : [];
  const inventory = data.spaces.filter(
    (space) => space.building_id === buildingId && !space.archived_at,
  );
  const categories = adminSpaceCategoryOptions(inventory, data, buildingId);
  const metadata = new Map(
    inventory.map((space) => [
      space.id,
      {
        category: adminSpaceCategory(space),
        status: analyticsSpaceStatus(space, data.occupancies),
      },
    ]),
  );
  const matchingSpaces = spaces.filter((space) => {
    const details = metadata.get(space.space_id);
    return (
      (category === ALL_CATEGORIES || details?.category === category) &&
      (status === "All" || details?.status === status)
    );
  });
  const overview = summarizeAnalytics(matchingSpaces);
  const scopedSpaces = filterAnalyticsSpaces(matchingSpaces, {
    country,
    language: viewingLanguage,
    includeUninspected: showUninspected,
  });
  const hasVisitorFilters = country !== "all" || viewingLanguage !== "all";
  const summary = hasVisitorFilters
    ? summarizeAnalytics(scopedSpaces)
    : overview;
  const countryCounts =
    viewingLanguage === "all"
      ? overview.countries
      : summarizeAnalytics(
          filterAnalyticsSpaces(matchingSpaces, { language: viewingLanguage }),
        ).countries;
  const languageCounts =
    country === "all"
      ? overview.languages
      : summarizeAnalytics(filterAnalyticsSpaces(matchingSpaces, { country }))
          .languages;
  const rankedLanguages = languages
    .map(({ code }) => ({
      code,
      inspections:
        languageCounts.find((entry) => entry.language === code)?.inspections ??
        0,
    }))
    .sort((a, b) => b.inspections - a.inspections);
  const visible = scopedSpaces
    .filter(
      (space) =>
        (showUninspected || space.inspections > 0) &&
        searchMatchesText(
          `${space.office_number || ""} ${space.name || ""}`,
          query,
        ),
    )
    .sort(
      (a, b) =>
        b.inspections - a.inspections ||
        roomOrder.compare(
          a.office_number || a.name || "",
          b.office_number || b.name || "",
        ),
    );
  const emptyMessage = !spaces.length
    ? "No spaces are available for this property."
    : !matchingSpaces.length
      ? "No spaces match these filters."
      : !summary.activeSpaces && !showUninspected
        ? hasVisitorFilters
          ? "No space activity for these filters in this period."
          : "No selections in this period."
        : "No spaces match your search.";
  const metrics = [
    { label: "Selections", count: summary.inspections, Icon: Eye },
    { label: "Spaces selected", count: summary.activeSpaces, Icon: Layers },
  ];

  function countryName(code: string | null) {
    return code ? regions?.of(code) || code : t("Unknown");
  }

  function languageName(code: string | null) {
    const language = languages.find((language) => language.code === code);
    return language ? <bdi lang={language.code}>{language.name}</bdi> : "—";
  }

  const breakdowns = [
    {
      key: "country",
      title: "Selection countries",
      label: "Country",
      note: "Visitor countries are estimated from IP addresses and may reflect a VPN location.",
      counts: countryCounts.map(({ country: code, inspections }) => ({
        code,
        inspections,
      })),
      selected: country,
      name: countryName,
    },
    {
      key: "language",
      title: "Viewing languages",
      label: "Language",
      note: "Counts include selection events with a recorded interface language.",
      counts: rankedLanguages,
      selected: viewingLanguage,
      name: languageName,
    },
  ];

  function reload() {
    setReport({ status: "loading" });
    setRefresh((revision) => revision + 1);
  }

  return (
    <Modal
      title="Space analytics"
      drawer
      className="space-analytics-drawer"
      onClose={onClose}
    >
      <div className="space-analytics">
        <header className="space-analytics-heading">
          <h3>{buildingName}</h3>
          <div className="space-analytics-toolbar">
            <select
              aria-label={t("Date range")}
              value={range}
              onChange={(event) => {
                const next = Number(event.currentTarget.value) as Range;
                if (next === range) return;
                setReport({ status: "loading" });
                setRange(next);
              }}
            >
              {ranges.map((days) => (
                <option key={days} value={days}>
                  {t("Last {{value0}} days", { value0: number.format(days) })}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="icon-button"
              aria-label={t("Refresh")}
              title={t("Refresh")}
              disabled={report.status === "loading"}
              onClick={reload}
            >
              <RefreshCw aria-hidden="true" size={17} />
            </button>
          </div>
        </header>
        {report.status === "loading" && (
          <p role="status">{t("Loading space analytics…")}</p>
        )}
        {report.status === "error" && (
          <div className="space-analytics-error" role="alert">
            <p>{t(report.text)}</p>
            <button
              type="button"
              className="button secondary small"
              onClick={reload}
            >
              {t("Retry")}
            </button>
          </div>
        )}
        {report.status === "ready" && (
          <>
            <p className="space-analytics-geo-note">
              {t(
                "Legacy selection detail covers current space records only; archived-space activity may remain in overview totals.",
              )}
            </p>
            {report.since && report.generatedAt && (
              <p className="space-analytics-geo-note">
                {t("Activity window (UTC): {{start}} to {{end}}", {
                  start: reportingTimestamp(report.since),
                  end: reportingTimestamp(report.generatedAt),
                })}
              </p>
            )}
            <div className="space-analytics-filters">
              <label>
                <span>{t("Space type")}</span>
                <select
                  value={category}
                  onChange={(event) => {
                    setCategory(event.currentTarget.value);
                    setExpandedSpace(undefined);
                  }}
                >
                  {categories.map((value) => (
                    <option key={value} value={value}>
                      {t(adminSpaceCategoryLabel(value))}
                    </option>
                  ))}
                  {!categories.includes(category) && (
                    <option value={category}>
                      {t(adminSpaceCategoryLabel(category))}
                    </option>
                  )}
                </select>
              </label>
              <label>
                <span>{t("Status")}</span>
                <select
                  value={status}
                  onChange={(event) => {
                    setStatus(event.currentTarget.value);
                    setExpandedSpace(undefined);
                  }}
                >
                  {[...adminSpaceStatusOptions, "Unknown"].map((value) => (
                    <option key={value} value={value}>
                      {t(
                        value === "Unknown"
                          ? "Unknown"
                          : adminSpaceStatusLabel(value),
                      )}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t("Country")}</span>
                <select
                  value={country}
                  onChange={(event) => {
                    setCountry(event.currentTarget.value);
                    setExpandedSpace(undefined);
                  }}
                >
                  <option value="all">{t("All countries")}</option>
                  {overview.countries.map(({ country: code }) => (
                    <option key={code ?? "unknown"} value={code ?? "unknown"}>
                      {countryName(code)}
                    </option>
                  ))}
                  {country !== "all" &&
                    !overview.countries.some(
                      ({ country: code }) => (code ?? "unknown") === country,
                    ) && (
                      <option value={country}>
                        {countryName(country === "unknown" ? null : country)}
                      </option>
                    )}
                </select>
              </label>
              <label>
                <span>{t("Language")}</span>
                <select
                  value={viewingLanguage}
                  onChange={(event) => {
                    setViewingLanguage(event.currentTarget.value);
                    setExpandedSpace(undefined);
                  }}
                >
                  <option value="all">{t("All languages")}</option>
                  {languages.map(({ code, name }) => (
                    <option key={code} value={code} lang={code}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="space-analytics-overview">
              <dl className="space-analytics-kpis">
                {metrics.map(({ label, count, Icon }) => (
                  <div key={label}>
                    <Icon size={17} aria-hidden="true" />
                    <dt>{t(label)}</dt>
                    <dd>{number.format(count)}</dd>
                  </div>
                ))}
              </dl>
              <p className="muted">
                {t(
                  "Selections count each space once per browser-tab session, not people, on-site inspections, or Google Analytics sessions.",
                )}
              </p>
            </div>
            <div className="space-analytics-breakdowns">
              {breakdowns.map(
                ({ key, title, label, note, counts, selected, name }) => (
                  <section
                    key={key}
                    className="space-analytics-panel"
                    aria-labelledby={`${id}-${key}`}
                  >
                    <div className="space-analytics-panel-head">
                      <h4 id={`${id}-${key}`}>{t(title)}</h4>
                    </div>
                    {counts.length ? (
                      <table className="space-analytics-results space-analytics-breakdown">
                        <thead>
                          <tr>
                            <th scope="col">{t(label)}</th>
                            <th scope="col">{t("Selections")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {counts.map(({ code, inspections }) => (
                            <tr
                              key={code ?? "unknown"}
                              data-selected={
                                selected === (code ?? "unknown") || undefined
                              }
                            >
                              <th scope="row">{name(code)}</th>
                              <td>
                                <span className="space-analytics-meter">
                                  {inspections > 0 && (
                                    <span
                                      aria-hidden="true"
                                      className="space-analytics-track"
                                    >
                                      <span
                                        style={{
                                          inlineSize: `${(inspections / counts[0].inspections) * 100}%`,
                                        }}
                                      />
                                    </span>
                                  )}
                                  <span>{number.format(inspections)}</span>
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    ) : (
                      <p className="space-analytics-empty" role="status">
                        {t(
                          key === "language"
                            ? "No recorded language selections in this period."
                            : "No selection-country data in this period.",
                        )}
                      </p>
                    )}
                    <p className="space-analytics-geo-note">{t(note)}</p>
                  </section>
                ),
              )}
            </div>
            <section
              className="space-analytics-panel"
              aria-labelledby={`${id}-space-activity`}
            >
              <div className="space-analytics-panel-head space-analytics-list-head">
                <h4 id={`${id}-space-activity`}>{t("Space activity")}</h4>
                <label className="space-analytics-search">
                  <Search aria-hidden="true" size={16} />
                  <input
                    type="search"
                    aria-label={t("Search spaces")}
                    placeholder={t("Search spaces")}
                    value={query}
                    onChange={(event) => setQuery(event.currentTarget.value)}
                  />
                </label>
              </div>
              <label className="space-analytics-inspection-toggle">
                <input
                  type="checkbox"
                  checked={showUninspected}
                  onChange={(event) =>
                    setShowUninspected(event.currentTarget.checked)
                  }
                />
                <span>{t("Show spaces with no selections")}</span>
              </label>
              {!visible.length ? (
                <p className="space-analytics-empty" role="status">
                  {t(emptyMessage)}
                </p>
              ) : (
                <table className="space-analytics-results space-analytics-spaces">
                  <caption className="sr-only">{t("Space analytics")}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("Space")}</th>
                      <th scope="col">{t("Selections")}</th>
                      <th scope="col">{t("Top known country")}</th>
                      <th scope="col">{t("Top known language")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((space) => {
                      const room = space.office_number?.trim();
                      const name = space.name?.trim();
                      const label = (
                        <span>
                          {room || name || t("Space")}
                          {room && name && room !== name && (
                            <small>{name}</small>
                          )}
                        </span>
                      );
                      const details = metadata.get(space.space_id);
                      const spaceLanguages = summarizeAnalytics([
                        space,
                      ]).languages.filter(({ language }) =>
                        languages.some(({ code }) => code === language),
                      );
                      const leadingKnownCountry = space.countries.find(
                        (entry) => entry.country !== null,
                      );
                      const leading = leadingKnownCountry ?? space.countries[0];
                      const [leadingLanguage] = spaceLanguages;
                      const expanded = space.space_id === expandedSpace;
                      const breakdownId = `${id}-${space.space_id}`;
                      return (
                        <Fragment key={space.space_id}>
                          <tr
                            data-inspected={space.inspections > 0 || undefined}
                          >
                            <th scope="row">
                              {leading ? (
                                <button
                                  className="space-analytics-expand"
                                  type="button"
                                  aria-expanded={expanded}
                                  aria-controls={breakdownId}
                                  onClick={() =>
                                    setExpandedSpace(
                                      expanded ? undefined : space.space_id,
                                    )
                                  }
                                >
                                  {label}
                                  <ChevronDown aria-hidden="true" size={15} />
                                </button>
                              ) : (
                                label
                              )}
                              {details && (
                                <span className="space-analytics-room-meta">
                                  {details.category && (
                                    <span>
                                      {t(
                                        adminSpaceCategoryLabel(
                                          details.category,
                                        ),
                                      )}
                                    </span>
                                  )}
                                  <span className="space-analytics-room-status">
                                    <i
                                      aria-hidden="true"
                                      style={{
                                        backgroundColor:
                                          publishedOccupancyColors[
                                            details.status
                                          ],
                                      }}
                                    />
                                    {t(
                                      details.status === "Unknown"
                                        ? "Unknown"
                                        : adminSpaceStatusLabel(details.status),
                                    )}
                                  </span>
                                </span>
                              )}
                            </th>
                            <td>{number.format(space.inspections)}</td>
                            <td>
                              {leadingKnownCountry
                                ? countryName(leadingKnownCountry.country)
                                : "—"}
                            </td>
                            <td>
                              {leadingLanguage
                                ? languageName(leadingLanguage.language)
                                : "—"}
                            </td>
                          </tr>
                          {leading && (
                            <tr id={breakdownId} hidden={!expanded}>
                              <td
                                colSpan={4}
                                className="space-analytics-countries"
                              >
                                <div className="space-analytics-space-breakdowns">
                                  {breakdowns.map(
                                    ({ key, title, label, name }) => {
                                      const counts =
                                        key === "country"
                                          ? space.countries.map(
                                              ({
                                                country: code,
                                                inspections,
                                              }) => ({ code, inspections }),
                                            )
                                          : spaceLanguages.map(
                                              ({
                                                language: code,
                                                inspections,
                                              }) => ({ code, inspections }),
                                            );
                                      if (!counts.length) return null;
                                      return (
                                        <table
                                          key={key}
                                          className="space-analytics-results"
                                        >
                                          <caption>{t(title)}</caption>
                                          <thead>
                                            <tr>
                                              <th scope="col">{t(label)}</th>
                                              <th scope="col">
                                                {t("Selections")}
                                              </th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {counts.map(
                                              ({ code, inspections }) => (
                                                <tr key={code ?? "unknown"}>
                                                  <th scope="row">
                                                    {name(code)}
                                                  </th>
                                                  <td>
                                                    {number.format(inspections)}
                                                  </td>
                                                </tr>
                                              ),
                                            )}
                                          </tbody>
                                        </table>
                                      );
                                    },
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}
      </div>
    </Modal>
  );
}
