import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import {
  ArrowDownToLine,
  ArrowRight,
  Building2,
  ChartNoAxesCombined,
  CircleHelp,
  Clock3,
  Eye,
  LoaderCircle,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Link } from "react-router-dom";
import BrandLogo from "./BrandLogo";
import { Modal } from "./Dialog";
import { ThemeSwitcher } from "../theme";
import i18n, { languages, t, useTranslation } from "../i18n";
import { client, message } from "../lib/client";
import { reportingTimestamp } from "../lib/reporting-time";
import { useWorkspaceAccess } from "./WorkspaceAccessGate";
import {
  managedSections,
  managedSectionLabels,
  type ManagedSection,
} from "../lib/managed-workspace";
import {
  buildManagementCsv,
  deriveManagementSummary,
  loadManagementInsights,
  type InsightBuilding,
  type ManagementInsightsSnapshot,
} from "../lib/management-insights";
import "./ClientAnalytics.css";

const ClientVisitorAnalytics = lazy(() => import("./ClientVisitorAnalytics"));
const DemoAnalytics = lazy(() => import("./DemoAnalytics"));
class DemoAnalyticsBoundary extends Component<
  { children: ReactNode; onClose: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <Modal title="Demo analytics" onClose={this.props.onClose}>
        <p role="alert">
          {t(
            "The demo could not be loaded. Your live insights are still available.",
          )}
        </p>
        <button
          className="button secondary"
          type="button"
          onClick={this.props.onClose}
        >
          {t("Return to live insights")}
        </button>
      </Modal>
    ) : (
      this.props.children
    );
  }
}
type Summary = ReturnType<typeof deriveManagementSummary>;
type ActivityMetric = "inspections" | "arrivals" | "enquiries";
type Readiness = "all" | "unpublished" | "destination" | "uninspected";
const activityLabels: Record<ActivityMetric, string> = {
  inspections: "Space selections",
  arrivals: "Virtual-tour arrivals",
  enquiries: "Inquiry submissions",
};
const sectionHelp: Record<ManagedSection, string> = {
  spaces: "Review space details and allocations",
  companies: "Review occupiers and company records",
  equipment: "Review the equipment catalog",
  enquiries: "Review inquiries and follow-up",
};

function displayName(code: string | null, type: "region" | "language") {
  if (!code) return t("Unknown");
  try {
    return (
      new Intl.DisplayNames(i18n.resolvedLanguage || "en", { type }).of(code) ||
      code
    );
  } catch {
    return code;
  }
}
function shortDate(date: string) {
  return new Date(date).toLocaleDateString(i18n.resolvedLanguage || "en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
function CountBars({
  rows,
  type,
}: {
  rows: { code: string | null; count: number }[];
  type: "region" | "language";
}) {
  const recordedRows =
    type === "language"
      ? languages.map(({ code }) => ({
          code,
          count: rows.reduce(
            (sum, row) => sum + (row.code === code ? row.count : 0),
            0,
          ),
        }))
      : rows;
  const total = recordedRows.reduce((sum, row) => sum + row.count, 0);
  const ranked =
    type === "language"
      ? recordedRows
      : [...recordedRows].sort((a, b) => b.count - a.count);
  const visible = type === "language" ? ranked : ranked.slice(0, 5);
  const remaining =
    type === "language"
      ? 0
      : ranked.slice(5).reduce((sum, row) => sum + row.count, 0);
  return total || type === "language" ? (
    <>
      <ol className="client-analytics-bars">
        {visible.map((row) => (
          <li key={row.code ?? "unknown"}>
            <div>
              <span>
                {type === "language" ? (
                  <bdi lang={row.code || undefined}>
                    {languages.find(({ code }) => code === row.code)?.name}
                  </bdi>
                ) : (
                  displayName(row.code, type)
                )}
              </span>
              <strong>{row.count.toLocaleString(i18n.resolvedLanguage)}</strong>
              <small>
                {total
                  ? new Intl.NumberFormat(i18n.resolvedLanguage, {
                      style: "percent",
                      maximumFractionDigits: 0,
                    }).format(row.count / total)
                  : "—"}
              </small>
            </div>
            <span className="client-analytics-bar-track" aria-hidden="true">
              <span
                style={{ width: `${total ? (row.count / total) * 100 : 0}%` }}
              />
            </span>
          </li>
        ))}
        {remaining > 0 && (
          <li className="client-analytics-bars-other">
            {t("Other")}{" "}
            <strong>{remaining.toLocaleString(i18n.resolvedLanguage)}</strong>
          </li>
        )}
      </ol>
      {!total && (
        <p className="client-analytics-empty">
          {t("No recorded language selections in this period.")}
        </p>
      )}
      {type === "language" &&
        rows.some(
          (row) =>
            !languages.some(({ code }) => code === row.code) && row.count > 0,
        ) && (
          <p className="client-analytics-panel-note">
            {t("Unknown language selections excluded: {{count}}", {
              count: rows
                .filter(
                  (row) => !languages.some(({ code }) => code === row.code),
                )
                .reduce((sum, row) => sum + row.count, 0)
                .toLocaleString(i18n.resolvedLanguage),
            })}
          </p>
        )}
    </>
  ) : (
    <p className="client-analytics-empty">
      {t("No recorded selections in this period.")}
    </p>
  );
}
function DailyActivity({
  daily,
  metric,
  modules,
}: {
  daily: Summary["daily"];
  metric: ActivityMetric;
  modules: ManagementInsightsSnapshot["modules"];
}) {
  const width = 660,
    height = 160,
    left = 38,
    right = width - 16,
    top = 15,
    bottom = height - 30;
  const maximum = Math.max(1, ...daily.map((day) => day[metric]));
  const points = daily.map((day, index) => ({
    x: left + (index / Math.max(1, daily.length - 1)) * (right - left),
    y: bottom - (day[metric] / maximum) * (bottom - top),
  }));
  const line = points.map(({ x, y }) => `${x},${y}`).join(" ");
  const sum = daily.reduce((total, day) => total + day[metric], 0);
  return (
    <>
      <svg
        className="client-analytics-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${t(activityLabels[metric])}: ${sum.toLocaleString(i18n.resolvedLanguage)} ${t("recorded in the selected period")}`}
      >
        <title>{t(activityLabels[metric])}</title>
        <desc>
          {t(
            "Daily recorded events, using UTC dates. Open daily figures below for exact values.",
          )}
        </desc>
        {[0, 0.5, 1].map((fraction) => {
          const y = bottom - fraction * (bottom - top);
          return (
            <g key={fraction}>
              <line
                x1={left}
                x2={right}
                y1={y}
                y2={y}
                className="client-analytics-chart-grid"
              />
              <text x={left - 8} y={y + 4} textAnchor="end">
                {Math.round(maximum * fraction).toLocaleString(
                  i18n.resolvedLanguage,
                )}
              </text>
            </g>
          );
        })}
        {points.length > 0 && (
          <>
            <polygon
              points={`${left},${bottom} ${line} ${points[points.length - 1].x},${bottom}`}
              className="client-analytics-chart-area"
            />
            <polyline points={line} className="client-analytics-chart-line" />
            {points.length === 1 && (
              <circle
                cx={points[0].x}
                cy={points[0].y}
                r="3"
                className="client-analytics-chart-point"
              />
            )}
          </>
        )}
        {daily.length > 0 && (
          <>
            <text x={left} y={height - 6}>
              {shortDate(daily[0].date)}
            </text>
            {daily.length > 3 && (
              <text x={(left + right) / 2} y={height - 6} textAnchor="middle">
                {shortDate(daily[Math.floor(daily.length / 2)].date)}
              </text>
            )}
            {daily.length > 1 && (
              <text x={right} y={height - 6} textAnchor="end">
                {shortDate(daily[daily.length - 1].date)}
              </text>
            )}
          </>
        )}
      </svg>
      <details className="client-analytics-daily-data">
        <summary>{t("View daily figures")}</summary>
        <div
          className="client-analytics-table-scroll"
          tabIndex={0}
          role="region"
          aria-label={t("Daily activity figures")}
        >
          <table>
            <caption className="client-analytics-sr-only">
              {t("Recorded events by UTC date")}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t("Date (UTC)")}</th>
                <th scope="col">{t("Selections")}</th>
                <th scope="col">{t("Virtual-tour arrivals")}</th>
                <th scope="col">{t("Inquiries")}</th>
              </tr>
            </thead>
            <tbody>
              {daily.map((day) => (
                <tr key={day.date}>
                  <th scope="row">{day.date}</th>
                  <td>
                    {modules.visits
                      ? day.inspections.toLocaleString(i18n.resolvedLanguage)
                      : "—"}
                  </td>
                  <td>
                    {modules.visits
                      ? day.arrivals.toLocaleString(i18n.resolvedLanguage)
                      : "—"}
                  </td>
                  <td>
                    {modules.enquiries
                      ? day.enquiries.toLocaleString(i18n.resolvedLanguage)
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
const metricGuide = [
  [
    "Recorded-area occupied share",
    "Occupied recorded sq ft ÷ classified recorded sq ft; not certified rentable area.",
  ],
  [
    "Occupied space share",
    "Share of classified space records marked Occupied, by count. Common and unknown records are excluded; this is not a rentable-area occupancy rate.",
  ],
  [
    "Available space records",
    "Space records marked Available and their known recorded square feet. This is not a market vacancy or availability rate.",
  ],
  [
    "Reserved space records",
    "Reserved records are held for a reservation or future assignment. A reservation is not evidence of an executed lease or current use.",
  ],
  [
    "Space selections",
    "One selection per space per browser-tab session. These are not unique people, Google Analytics sessions, or on-site inspections; privacy settings and staff browsing affect counts.",
  ],
  [
    "Virtual-tour arrivals",
    "Recorded arrivals at a virtual-tour destination, once per space per browser-tab session. These are not physical visits or a verified conversion funnel.",
  ],
  [
    "New inquiries awaiting action",
    "All inquiry submissions still marked New, across all dates. Older than 7 days is a review threshold, not a response-time standard or service-level breach.",
  ],
  [
    "Activity period and comparison",
    "Rolling UTC activity windows are compared with the immediately preceding equal-length window. Percentage change is unavailable for a zero prior count or insufficient history; first activity does not prove tracking coverage.",
  ],
  [
    "Current records and tour configuration",
    "Recorded status, area, publication, and destinations describe the current inventory. A saved destination is configuration, not a successful live-tour test.",
  ],
  [
    "Inquiry status",
    "Status of inquiry submissions received in the selected period, not status changes during that period. Closed is not a lease, sale, or conversion.",
  ],
  [
    "Digital engagement by space",
    "Ranks current space records by selection events, virtual-tour arrivals, and inquiry submissions. These are digital engagement signals, not measured market demand.",
  ],
  [
    "Audience signals",
    "Countries are IP estimates and may reflect a VPN. Languages are interface choices at the first recorded selection; counts represent selection events, not people.",
  ],
  [
    "Access and export",
    "Reports and exports stay within authorized properties. Inquiry counts are aggregate; refresh retrieves the latest authorized snapshot.",
  ],
];

export default function ClientAnalytics({ session }: { session: Session }) {
  useTranslation();
  const access = useWorkspaceAccess();
  const [visitorBuilding, setVisitorBuilding] =
    useState<InsightBuilding | null>(null);
  const [snapshot, setSnapshot] = useState<ManagementInsightsSnapshot | null>(
    null,
  );
  const [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [buildingId, setBuildingId] = useState("all"),
    [days, setDays] = useState(30);
  const [status, setStatus] = useState("Available"),
    [readiness, setReadiness] = useState<Readiness>("all"),
    [search, setSearch] = useState("");
  const [metric, setMetric] = useState<ActivityMetric>("inspections");
  const [guideOpen, setGuideOpen] = useState(false),
    [signingOut, setSigningOut] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const request = useRef(0),
    demandRef = useRef<HTMLElement>(null),
    enquiriesRef = useRef<HTMLElement>(null);
  const filterId = useId();
  const refresh = useCallback(async () => {
    const run = ++request.current;
    setLoading(true);
    setError("");
    try {
      const next = await loadManagementInsights(days);
      if (request.current !== run) return;
      setSnapshot(next);
      setBuildingId((current) =>
        current === "all" || next.buildings.some((b) => b.id === current)
          ? current
          : "all",
      );
    } catch (failure) {
      if (request.current !== run) return;
      // Failed authorisation refresh removes previously authorised figures.
      setSnapshot(null);
      setError(message(failure));
    } finally {
      if (request.current === run) setLoading(false);
    }
  }, [days, session.user.id]);
  useEffect(() => {
    void refresh();
    const visibleRefresh = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(visibleRefresh, 60_000);
    window.addEventListener("focus", visibleRefresh);
    window.addEventListener("online", visibleRefresh);
    document.addEventListener("visibilitychange", visibleRefresh);
    return () => {
      request.current++;
      window.clearInterval(timer);
      window.removeEventListener("focus", visibleRefresh);
      window.removeEventListener("online", visibleRefresh);
      document.removeEventListener("visibilitychange", visibleRefresh);
    };
  }, [refresh]);
  useEffect(() => {
    if (
      visitorBuilding &&
      !snapshot?.buildings.some(
        (building) => building.id === visitorBuilding.id,
      )
    )
      setVisitorBuilding(null);
  }, [snapshot, visitorBuilding]);
  async function signOut() {
    setSigningOut(true);
    try {
      const { error: failure } = await client().auth.signOut();
      if (failure) throw failure;
    } catch (failure) {
      setError(message(failure));
      setSigningOut(false);
    }
  }
  const summary = useMemo(
    () => (snapshot ? deriveManagementSummary(snapshot, buildingId) : null),
    [snapshot, buildingId],
  );
  const owner = !access.managed_user && !access.analytics_only;
  const canViewDemo = access.sections.analytics === "view";
  useEffect(() => {
    if (!canViewDemo) setDemoOpen(false);
  }, [canViewDemo]);
  const otherSections = managedSections.filter(
    (section) => access.sections[section] !== "none",
  );
  const accessLabel = owner
    ? "Owner dashboard"
    : otherSections.length
      ? "Shared workspace"
      : "Analytics-only access";
  const sectionPath = (section: ManagedSection) =>
    owner || (access.managed_user && access.sections[section] !== "none")
      ? `/sections?section=${section}`
      : null;
  const number = (value: number) =>
    value.toLocaleString(i18n.resolvedLanguage || "en", {
      maximumFractionDigits: 0,
    });
  const rate = (value: number | null) =>
    value === null
      ? "—"
      : new Intl.NumberFormat(i18n.resolvedLanguage, {
          style: "percent",
          maximumFractionDigits: 0,
        }).format(value / 100);
  const period = snapshot?.days ?? days;
  const formattedTime = snapshot
    ? new Date(snapshot.generated_at).toLocaleString(
        i18n.resolvedLanguage || "en",
        { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" },
      ) + " UTC"
    : "";
  const rankedSpaces = useMemo(
    () =>
      summary
        ? [...summary.spaces]
            .filter((space) => {
              const query = search.trim().toLocaleLowerCase();
              return (
                (status === "all" || space.status === status) &&
                (readiness !== "unpublished" || !space.published) &&
                (readiness !== "destination" || !space.has_viewpoint) &&
                (readiness !== "uninspected" || space.inspections === 0) &&
                (!query ||
                  [
                    space.number,
                    space.name,
                    space.category,
                    t(space.category || ""),
                    space.type,
                    t(space.type || ""),
                    space.buildingName,
                  ].some((value) => value?.toLocaleLowerCase().includes(query)))
              );
            })
            .sort(
              (a, b) =>
                b.inspections - a.inspections ||
                b.arrivals - a.arrivals ||
                b.enquiries_period - a.enquiries_period ||
                (a.number || a.name || "").localeCompare(
                  b.number || b.name || "",
                  i18n.resolvedLanguage,
                  { numeric: true },
                ),
            )
        : [],
    [summary, search, status, readiness, i18n.resolvedLanguage],
  );
  function reviewSpaces(nextReadiness: Readiness = "all") {
    setStatus("Available");
    setReadiness(nextReadiness);
    setSearch("");
    demandRef.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
      block: "start",
    });
    demandRef.current?.focus({ preventScroll: true });
  }
  function exportCsv() {
    if (!summary || !snapshot || loading) return;
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", buildManagementCsv(summary, t)], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `connectlabs-management-insights-${snapshot.days}d-${snapshot.generated_at.slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return (
    <main className="client-analytics">
      <header className="client-analytics-header">
        <BrandLogo eager />
        <div className="client-analytics-account">
          <ThemeSwitcher />
          <span className="client-analytics-email">{session.user.email}</span>
          <button
            className="button secondary"
            type="button"
            onClick={() => void signOut()}
            disabled={signingOut}
          >
            <LogOut size={15} aria-hidden="true" />
            {t("Sign out")}
          </button>
        </div>
      </header>
      <div className="client-analytics-content">
        {(owner || (access.managed_user && otherSections.length > 0)) && (
          <nav
            className="client-analytics-navigation"
            aria-label={t("Workspace sections")}
          >
            {owner ? (
              <>
                <Link
                  to="/admin"
                  aria-label={t("Back to admin")}
                  aria-describedby={`${filterId}-admin-help`}
                >
                  {t("Back to admin")}
                  <small id={`${filterId}-admin-help`}>
                    {t("Manage properties and allocations")}
                  </small>
                </Link>
                <Link
                  to="/publishing"
                  aria-label={t("Publishing")}
                  aria-describedby={`${filterId}-publishing-help`}
                >
                  {t("Publishing")}
                  <small id={`${filterId}-publishing-help`}>
                    {t("Control the public tour's visibility")}
                  </small>
                </Link>
              </>
            ) : (
              otherSections.map((section) => (
                <Link
                  key={section}
                  to={`/sections?section=${section}`}
                  title={t(sectionHelp[section])}
                  aria-label={t(managedSectionLabels[section])}
                  aria-describedby={`${filterId}-${section}-help`}
                >
                  {t(managedSectionLabels[section])}
                  <small id={`${filterId}-${section}-help`}>
                    {t(sectionHelp[section])}
                  </small>
                </Link>
              ))
            )}
            <span aria-current="page">
              {t("Analytics")}
              <small>{t("Review performance and priorities")}</small>
            </span>
          </nav>
        )}
        <div className="client-analytics-heading">
          <div>
            <h1>{t("Management insights")}</h1>
            <p>
              {t("Where space, interest and follow-up need your attention.")}
            </p>
          </div>
          <div className="client-analytics-heading-actions">
            <div className="client-analytics-heading-meta">
              <span className="client-analytics-access">
                <ShieldCheck size={13} aria-hidden="true" />
                {t(accessLabel)}
              </span>
              {snapshot && (
                <span className="client-analytics-updated" role="status">
                  {t("Updated")}{" "}
                  <time dateTime={snapshot.generated_at}>{formattedTime}</time>
                </span>
              )}
            </div>
            {canViewDemo && (
              <div className="client-analytics-demo-launch">
                <button
                  className="button secondary"
                  type="button"
                  aria-haspopup="dialog"
                  aria-describedby={`${filterId}-demo-help`}
                  onClick={() => setDemoOpen(true)}
                >
                  <ChartNoAxesCombined size={16} aria-hidden="true" />
                  {t("Explore demo analytics")}
                </button>
                <small id={`${filterId}-demo-help`}>
                  {t("Visual tour with sample data")}
                </small>
              </div>
            )}
          </div>
        </div>
        <div className="client-analytics-toolbar">
          <div className="client-analytics-filter">
            <label htmlFor={`${filterId}-property`}>{t("Property")}</label>
            <select
              id={`${filterId}-property`}
              value={buildingId}
              onChange={(event) => setBuildingId(event.target.value)}
              aria-describedby={`${filterId}-property-help`}
              disabled={!snapshot}
            >
              <option value="all">
                {owner ? t("All properties") : t("All shared properties")}
              </option>
              {snapshot?.buildings.map((building) => (
                <option key={building.id} value={building.id}>
                  {building.name}
                </option>
              ))}
            </select>
            <small id={`${filterId}-property-help`}>
              {t("Sets the property scope for every figure and export.")}
            </small>
          </div>
          <div className="client-analytics-filter">
            <label htmlFor={`${filterId}-period`}>{t("Activity period")}</label>
            <select
              id={`${filterId}-period`}
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
              aria-describedby={`${filterId}-period-help`}
            >
              {[7, 30, 90].map((value) => (
                <option key={value} value={value}>
                  {t("Last {{value0}} days", { value0: number(value) })}
                </option>
              ))}
            </select>
            <small id={`${filterId}-period-help`}>
              {t("Changes activity and submissions; inventory stays current.")}
            </small>
          </div>
          <div className="client-analytics-toolbar-action">
            <button
              className="button secondary"
              type="button"
              onClick={() => void refresh()}
              disabled={loading}
              aria-label={t("Refresh analytics")}
              aria-describedby={`${filterId}-refresh-help`}
            >
              {loading ? (
                <LoaderCircle
                  size={15}
                  className="client-analytics-spinner"
                  aria-hidden="true"
                />
              ) : (
                <RefreshCw size={15} aria-hidden="true" />
              )}
              {t("Refresh")}
            </button>
            <small id={`${filterId}-refresh-help`}>
              {t("Retrieve the latest authorized figures.")}
            </small>
          </div>
          <div className="client-analytics-toolbar-action">
            <button
              className="button secondary"
              type="button"
              onClick={exportCsv}
              disabled={!summary || loading || !summary.buildings.length}
              aria-describedby={`${filterId}-export-help`}
            >
              <ArrowDownToLine size={15} aria-hidden="true" />
              {t("Export CSV")}
            </button>
            <small id={`${filterId}-export-help`}>
              {t("Download the selected properties and activity period.")}
            </small>
          </div>
          <div className="client-analytics-toolbar-action">
            <button
              className="button secondary"
              type="button"
              onClick={() => setGuideOpen((value) => !value)}
              aria-expanded={guideOpen}
              aria-controls={`${filterId}-guide`}
              aria-describedby={`${filterId}-guide-help`}
            >
              <CircleHelp size={15} aria-hidden="true" />
              {t("Metric guide")}
            </button>
            <small id={`${filterId}-guide-help`}>
              {t("Read definitions, decisions and data limits.")}
            </small>
          </div>
        </div>
        {guideOpen && (
          <section
            className="client-analytics-guide"
            id={`${filterId}-guide`}
            aria-label={t("Metric guide")}
          >
            <h2>{t("How to read this dashboard")}</h2>
            <dl>
              {metricGuide.map(([label, text]) => (
                <div key={label}>
                  <dt>{t(label)}</dt>
                  <dd>{t(text)}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
        {error && (
          <div className="client-analytics-notice" role="alert">
            <h2>{t("Analytics unavailable")}</h2>
            <p>{t(error)}</p>
            <button
              className="button secondary"
              type="button"
              onClick={() => void refresh()}
              disabled={loading}
            >
              {t("Retry")}
            </button>
          </div>
        )}
        {loading && !snapshot && !error && (
          <div className="client-analytics-notice" role="status">
            <LoaderCircle
              size={22}
              className="client-analytics-spinner"
              aria-hidden="true"
            />
            <p>{t("Loading analytics…")}</p>
          </div>
        )}
        {snapshot && !snapshot.buildings.length && (
          <section className="client-analytics-notice">
            <Building2 size={26} aria-hidden="true" />
            <h2>{t("No properties shared yet")}</h2>
            <p>
              {t("Ask your workspace owner to share analytics for a property.")}
            </p>
          </section>
        )}
        {snapshot && summary && summary.buildings.length > 0 && (
          <div aria-busy={loading}>
            <p className="client-analytics-scope-note">
              <Clock3 size={13} aria-hidden="true" />
              <span>
                {loading && days !== period
                  ? `${t("Updating selected period… Figures below cover the last")} ${period} ${t("days.")}`
                  : `${t("Activity and submissions:")} ${t("last")} ${period} ${t("days.")}`}{" "}
                <strong>
                  {t("Inventory and inquiry backlog: current snapshot.")}
                </strong>
              </span>
            </p>
            <section
              className="client-analytics-reporting-basis"
              aria-label={t("Reporting basis")}
            >
              <strong>{t("Reporting basis")}</strong>
              <p>
                {t(
                  "Count-based allocation and recorded-area metrics are not certified rentable-area occupancy, vacancy, or leased percentage. Lease and financial evidence are not available in this report.",
                )}
              </p>
              <p>
                {t("Activity window (UTC): {{start}} to {{end}}", {
                  start: reportingTimestamp(snapshot.since),
                  end: reportingTimestamp(snapshot.generated_at),
                })}
              </p>
              <small>
                {t(
                  "UTC window runs from the start through the snapshot; boundary dates may be partial.",
                )}
              </small>
              <p>
                {t("Current snapshot (UTC): {{time}}", {
                  time: reportingTimestamp(snapshot.generated_at),
                })}
              </p>
            </section>
            <section
              className="client-analytics-stats"
              aria-label={t("Management summary")}
            >
              <article
                className="client-analytics-stat"
                aria-label={t("Occupied space share")}
              >
                <span>
                  {t("Occupied space share")}
                  <ChartNoAxesCombined size={16} aria-hidden="true" />
                </span>
                <strong>{rate(summary.occupiedSpaceShare)}</strong>
                <b>
                  {number(summary.occupied)} {t("occupied")} /{" "}
                  {number(summary.assignable)} {t("classified spaces")}
                </b>
                <p>
                  {t("By count: occupied ÷ (occupied + available + reserved).")}{" "}
                  {number(summary.common)} {t("common")} +{" "}
                  {number(summary.unknown)} {t("unknown excluded.")}
                </p>
              </article>
              <article
                className="client-analytics-stat"
                aria-label={t("Recorded-area occupied share")}
              >
                <span>
                  {t("Recorded-area occupied share")}
                  <Building2 size={16} aria-hidden="true" />
                </span>
                <strong>{rate(summary.area.occupiedShare)}</strong>
                <b>
                  {t(
                    "Area coverage: {{known}} of {{total}} classified spaces",
                    {
                      known: number(summary.area.knownAreaSpaces),
                      total: number(summary.assignable),
                    },
                  )}
                </b>
                <p>
                  {t(
                    "Occupied recorded sq ft ÷ classified recorded sq ft; not certified rentable area.",
                  )}
                </p>
                {summary.area.occupiedShare === null && (
                  <p>
                    {t(
                      summary.assignable === 0 &&
                        summary.area.unknownStatusSpaces === 0
                        ? "No classified spaces"
                        : "Area-based share withheld: missing area or unknown status.",
                    )}
                  </p>
                )}
                {summary.area.unknownStatusSpaces > 0 && (
                  <p>
                    {t("Unknown-status records: {{count}}", {
                      count: number(summary.area.unknownStatusSpaces),
                    })}
                  </p>
                )}
              </article>
              <article
                className="client-analytics-stat"
                aria-label={t("Available space records")}
              >
                <span>
                  {t("Available space records")}
                  <Building2 size={16} aria-hidden="true" />
                </span>
                <strong>{number(summary.available)}</strong>
                <b>
                  {summary.availableAreaKnown
                    ? `${number(summary.availableAreaSf)} ${t("sq ft of known area")}`
                    : t("Area not recorded")}
                </b>
                <p>
                  {t("Area saved for")} {number(summary.availableAreaKnown)}{" "}
                  {t("of")} {number(summary.available)}{" "}
                  {t("available spaces; missing area excluded.")}
                </p>
              </article>
              <article
                className="client-analytics-stat"
                aria-label={t("Reserved space records")}
              >
                <span>
                  {t("Reserved space records")}
                  <Clock3 size={16} aria-hidden="true" />
                </span>
                <strong>{number(summary.reserved)}</strong>
                <b>
                  {summary.assignable
                    ? `${rate((summary.reserved / summary.assignable) * 100)} ${t("of classified spaces")}`
                    : t("No classified spaces")}
                </b>
                <p>
                  {t(
                    "Held for allocation; not counted as occupied. Review the underlying reservation.",
                  )}
                </p>
              </article>
              <article
                className="client-analytics-stat"
                aria-label={t("Space selections")}
              >
                <span>
                  {t("Space selections")}
                  <Eye size={16} aria-hidden="true" />
                </span>
                <strong>
                  {snapshot.modules.visits ? number(summary.inspections) : "—"}
                </strong>
                <b>
                  {snapshot.modules.visits
                    ? summary.baselineAvailable &&
                      summary.inspectionsChange !== null
                      ? `${summary.inspectionsChange > 0 ? "+" : ""}${rate(summary.inspectionsChange)} ${t("vs previous equal period")}`
                      : t("Change unavailable")
                    : t("Activity tracking not configured")}
                </b>
                <p>
                  {t(
                    "Once per space per browser-tab session; not unique people or on-site inspections.",
                  )}
                </p>
              </article>
              <article
                className="client-analytics-stat client-analytics-stat-action"
                aria-label={t("New inquiries awaiting action")}
              >
                <span>
                  {t("New inquiries awaiting action")}
                  <Clock3 size={16} aria-hidden="true" />
                </span>
                <strong>
                  {snapshot.modules.enquiries
                    ? number(summary.enquiries.new_backlog)
                    : "—"}
                </strong>
                <b>
                  {snapshot.modules.enquiries
                    ? `${number(summary.enquiries.new_older_7d)} ${t("older than 7 days")}`
                    : t("Inquiries not configured")}
                </b>
                <p>
                  {t(
                    "All-time submissions still marked New. The activity period does not limit this backlog.",
                  )}
                </p>
              </article>
            </section>
            <details className="client-analytics-reporting-basis">
              <summary>{t("Recorded area basis")}</summary>
              <dl className="client-analytics-area-values">
                {(
                  [
                    ["Recorded occupied area (sq ft)", summary.area.occupiedSf],
                    [
                      "Recorded available area (sq ft)",
                      summary.area.availableSf,
                    ],
                    ["Recorded reserved area (sq ft)", summary.area.reservedSf],
                    [
                      "Recorded classified area (sq ft)",
                      summary.area.classifiedSf,
                    ],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt>{t(label)}</dt>
                    <dd>{number(value)}</dd>
                  </div>
                ))}
              </dl>
            </details>
            <section
              className="client-analytics-attention"
              aria-labelledby={`${filterId}-attention`}
            >
              <div className="client-analytics-section-title">
                <h2 id={`${filterId}-attention`}>{t("Needs attention")}</h2>
                <span>{t("Priorities from the selected properties")}</span>
              </div>
              <div className="client-analytics-attention-grid">
                {snapshot.modules.enquiries && (
                  <article
                    className={`client-analytics-attention-card ${summary.enquiries.new_older_7d ? "is-priority" : ""}`}
                  >
                    <span className="client-analytics-eyebrow">
                      01 · {t("Follow-up")}
                    </span>
                    <h3>
                      {summary.enquiries.new_backlog
                        ? `${number(summary.enquiries.new_backlog)} ${t("new inquiries need review")}`
                        : t("No inquiries marked New")}
                    </h3>
                    <p>
                      {summary.enquiries.new_older_7d
                        ? `${number(summary.enquiries.new_older_7d)} ${t("were submitted more than 7 days ago. Check progress with the inquiry owner.")}`
                        : t(
                            "The current backlog has no submissions older than 7 days. This does not measure first-response time.",
                          )}
                    </p>
                    {sectionPath("enquiries") ? (
                      <Link to={sectionPath("enquiries")!}>
                        {t("Open inquiries")}
                        <ArrowRight size={13} aria-hidden="true" />
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          enquiriesRef.current?.scrollIntoView({
                            block: "start",
                          });
                          enquiriesRef.current?.focus({ preventScroll: true });
                        }}
                      >
                        {t("Review inquiry totals")}
                        <ArrowRight size={13} aria-hidden="true" />
                      </button>
                    )}
                  </article>
                )}
                <article className="client-analytics-attention-card">
                  <span className="client-analytics-eyebrow">
                    02 · {t("Visibility")}
                  </span>
                  <h3>
                    {number(summary.availableUnpublished)}{" "}
                    {t("available spaces unpublished")}
                  </h3>
                  <p>
                    {t(
                      "Available inventory without a fully published path. Review visibility before promoting it.",
                    )}
                  </p>
                  {owner ? (
                    <Link to="/publishing">
                      {t("Open publishing")}
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => reviewSpaces("unpublished")}
                    >
                      {t("Review unpublished availability")}
                      <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  )}
                </article>
                <article className="client-analytics-attention-card">
                  <span className="client-analytics-eyebrow">
                    03 · {t("Tour configuration")}
                  </span>
                  <h3>
                    {number(summary.availableNoViewpoint)}{" "}
                    {t("available without a saved destination")}
                  </h3>
                  <p>
                    {t(
                      "A navigation target is not saved for these spaces. A saved target still needs a live tour check.",
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => reviewSpaces("destination")}
                  >
                    {t("Review missing destinations")}
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                </article>
                <article className="client-analytics-attention-card">
                  <span className="client-analytics-eyebrow">
                    04 · {t("Digital engagement signals")}
                  </span>
                  <h3>
                    {snapshot.modules.visits
                      ? `${number(summary.availableInspections)} ${t("selections of available space records")}`
                      : t("Activity tracking not configured")}
                  </h3>
                  <p>
                    {snapshot.modules.visits
                      ? `${number(summary.availableNoInspections)} ${t("available space records have no selections in this period. Check publication and tracking before interpreting engagement.")}`
                      : t(
                          "Engagement tracking is unavailable. Recorded space status alone does not establish market demand.",
                        )}
                  </p>
                  <button type="button" onClick={() => reviewSpaces()}>
                    {t("Review available-space engagement")}
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                </article>
              </div>
            </section>
            <div className="client-analytics-overview-grid">
              <section
                className="client-analytics-panel"
                aria-labelledby={`${filterId}-availability`}
              >
                <div className="client-analytics-panel-heading">
                  <h2 id={`${filterId}-availability`}>
                    {t("Availability by category")}
                  </h2>
                  <span>
                    {number(summary.totalSpaces)} {t("current spaces")}
                  </span>
                </div>
                <p className="client-analytics-panel-note">
                  {t(
                    "Recorded allocation by category. Count-based shares exclude common and unknown records.",
                  )}
                </p>
                <div
                  className="client-analytics-distribution"
                  aria-hidden="true"
                >
                  {(
                    [
                      "occupied",
                      "available",
                      "reserved",
                      "common",
                      "unknown",
                    ] as const
                  ).map((key) => (
                    <span
                      key={key}
                      className={`client-analytics-status-${key}`}
                      style={{
                        width: `${summary.totalSpaces ? (summary[key] / summary.totalSpaces) * 100 : 0}%`,
                      }}
                    />
                  ))}
                </div>
                <div className="client-analytics-legend">
                  {(
                    [
                      "occupied",
                      "available",
                      "reserved",
                      "common",
                      "unknown",
                    ] as const
                  ).map((key) => (
                    <span key={key}>
                      <i
                        className={`client-analytics-status-${key}`}
                        aria-hidden="true"
                      />
                      {t(key.charAt(0).toUpperCase() + key.slice(1))}{" "}
                      <strong>{number(summary[key])}</strong>
                    </span>
                  ))}
                </div>
                <div
                  className="client-analytics-table-scroll"
                  tabIndex={0}
                  role="region"
                  aria-label={t("Availability by category table")}
                >
                  <table className="client-analytics-category-table">
                    <caption className="client-analytics-sr-only">
                      {t(
                        "Current records by category. Occupied share is by count; common and unknown records are excluded.",
                      )}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">{t("Category")}</th>
                        <th scope="col">{t("Occupied")}</th>
                        <th scope="col">{t("Available")}</th>
                        <th scope="col">{t("Reserved")}</th>
                        <th scope="col">{t("Occupied share by count")}</th>
                        <th scope="col">{t("Recorded-area occupied share")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.categories.map((category) => (
                        <tr key={category.category}>
                          <th scope="row">
                            {t(category.category)}
                            <small>
                              {category.common > 0 &&
                                `${number(category.common)} ${t("common")}`}
                              {category.common > 0 &&
                                category.unknown > 0 &&
                                " · "}
                              {category.unknown > 0 &&
                                `${number(category.unknown)} ${t("unknown")}`}
                            </small>
                          </th>
                          <td>{number(category.occupied)}</td>
                          <td
                            className={
                              category.available > 0
                                ? "client-analytics-available-value"
                                : ""
                            }
                          >
                            {number(category.available)}
                          </td>
                          <td>{number(category.reserved)}</td>
                          <td>{rate(category.occupiedSpaceShare)}</td>
                          <td>
                            {rate(category.area.occupiedShare)}
                            <small>
                              {t(
                                "Area coverage: {{known}} of {{total}} classified spaces",
                                {
                                  known: number(category.area.knownAreaSpaces),
                                  total: number(category.assignable),
                                },
                              )}
                            </small>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <th scope="row">{t("Total classified spaces")}</th>
                        <td>{number(summary.occupied)}</td>
                        <td>{number(summary.available)}</td>
                        <td>{number(summary.reserved)}</td>
                        <td>{rate(summary.occupiedSpaceShare)}</td>
                        <td>{rate(summary.area.occupiedShare)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </section>
              <section
                ref={enquiriesRef}
                tabIndex={-1}
                className="client-analytics-panel"
                aria-labelledby={`${filterId}-enquiries`}
              >
                <div className="client-analytics-panel-heading">
                  <h2 id={`${filterId}-enquiries`}>{t("Inquiry status")}</h2>
                  <span>
                    {t("Last {{value0}} days", { value0: number(period) })}
                  </span>
                </div>
                <p className="client-analytics-panel-note">
                  {t(
                    "Current status of inquiries submitted in the selected period. Backlog includes all dates; Closed does not mean a signed lease.",
                  )}
                </p>
                {!snapshot.modules.enquiries ? (
                  <p className="client-analytics-empty">
                    {t("Inquiries not configured")}
                  </p>
                ) : (
                  <>
                    <div className="client-analytics-enquiry-headline">
                      <strong>{number(summary.enquiries.current)}</strong>
                      <span>
                        {t("inquiry submissions")}
                        <small>
                          {number(summary.enquiries.previous)}{" "}
                          {t("in the previous equal period")}
                        </small>
                      </span>
                    </div>
                    <dl className="client-analytics-enquiry-statuses">
                      {(
                        [
                          ["current_new", "New"],
                          ["current_contacted", "Contacted"],
                          ["current_closed", "Closed"],
                        ] as const
                      ).map(([key, label]) => (
                        <div key={key}>
                          <dt>{t(label)}</dt>
                          <dd>{number(summary.enquiries[key])}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="client-analytics-enquiry-breakdown">
                      <h3>{t("Reported inquiry interests")}</h3>
                      {summary.enquiries.by_interest.length ? (
                        <ul>
                          {summary.enquiries.by_interest.map((row) => (
                            <li key={row.label}>
                              <span>{t(row.label || "Not specified")}</span>
                              <strong>{number(row.count)}</strong>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="client-analytics-empty">
                          {t("No submissions in this period.")}
                        </p>
                      )}
                    </div>
                    <div className="client-analytics-enquiry-breakdown">
                      <h3>{t("Reported inquiry referral sources")}</h3>
                      {summary.enquiries.by_referral.length ? (
                        <ul>
                          {summary.enquiries.by_referral.map((row) => (
                            <li key={row.label}>
                              <span>{t(row.label || "Not specified")}</span>
                              <strong>{number(row.count)}</strong>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="client-analytics-empty">
                          {t("No referral information in this period.")}
                        </p>
                      )}
                    </div>
                    <p className="client-analytics-panel-note client-analytics-note-bottom">
                      {t(
                        "Closed does not mean a signed lease. Contact details stay in the authorized Inquiries section.",
                      )}
                    </p>
                  </>
                )}
              </section>
            </div>
            <section
              ref={demandRef}
              tabIndex={-1}
              className="client-analytics-panel client-analytics-demand"
              aria-labelledby={`${filterId}-demand`}
            >
              <div className="client-analytics-panel-heading">
                <h2 id={`${filterId}-demand`}>
                  {t("Digital engagement by space")}
                </h2>
                <span>
                  {t(
                    "Ranked by selections, virtual-tour arrivals, then inquiries",
                  )}
                </span>
              </div>
              <p className="client-analytics-panel-note">
                {t(
                  "Current space records ranked by digital engagement in the selected period. This is not a market-demand ranking.",
                )}
              </p>
              <div className="client-analytics-demand-filters">
                <div className="client-analytics-filter">
                  <label htmlFor={`${filterId}-status`}>
                    {t("Space status")}
                  </label>
                  <select
                    id={`${filterId}-status`}
                    value={status}
                    onChange={(event) => setStatus(event.target.value)}
                    aria-describedby={`${filterId}-status-help`}
                  >
                    <option value="all">{t("All statuses")}</option>
                    {[
                      "Occupied",
                      "Available",
                      "Reserved",
                      "Common",
                      "Unknown",
                    ].map((value) => (
                      <option key={value} value={value}>
                        {t(value)}
                      </option>
                    ))}
                  </select>
                  <small id={`${filterId}-status-help`}>
                    {t(
                      "Focus on offerable space or compare current allocations.",
                    )}
                  </small>
                </div>
                <div className="client-analytics-filter">
                  <label htmlFor={`${filterId}-readiness`}>
                    {t("Tour configuration filter")}
                  </label>
                  <select
                    id={`${filterId}-readiness`}
                    value={readiness}
                    onChange={(event) =>
                      setReadiness(event.target.value as Readiness)
                    }
                    aria-describedby={`${filterId}-readiness-help`}
                  >
                    <option value="all">{t("All spaces")}</option>
                    <option value="unpublished">{t("Unpublished")}</option>
                    <option value="destination">
                      {t("No saved destination")}
                    </option>
                    <option
                      value="uninspected"
                      disabled={!snapshot.modules.visits}
                    >
                      {t("No recorded selections")}
                    </option>
                  </select>
                  <small id={`${filterId}-readiness-help`}>
                    {t(
                      "Find visibility, navigation or recorded-activity gaps.",
                    )}
                  </small>
                </div>
                <div className="client-analytics-filter client-analytics-search">
                  <label htmlFor={`${filterId}-search`}>
                    {t("Search spaces")}
                  </label>
                  <input
                    id={`${filterId}-search`}
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={t("Space number, name, category or property")}
                    aria-describedby={`${filterId}-search-help`}
                  />
                  <small id={`${filterId}-search-help`}>
                    {t(
                      "Narrows this table; summary figures keep the property scope.",
                    )}
                  </small>
                </div>
              </div>
              <div
                className="client-analytics-table-scroll client-analytics-demand-scroll"
                tabIndex={0}
                role="region"
                aria-label={t("Digital engagement by space table")}
              >
                <table
                  className="client-analytics-demand-table"
                  aria-label={t("Digital engagement by space")}
                >
                  <caption className="client-analytics-sr-only">
                    {t("Current spaces ranked by activity in the last")}{" "}
                    {period} {t("days")}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("Space / property")}</th>
                      <th scope="col">{t("Category")}</th>
                      <th scope="col">{t("Recorded status")}</th>
                      <th scope="col">{t("Area (sq ft)")}</th>
                      <th scope="col">{t("Selections")}</th>
                      <th scope="col">{t("Virtual-tour arrivals")}</th>
                      <th scope="col">{t("Inquiries")}</th>
                      <th scope="col">{t("Tour configuration")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankedSpaces.map((space) => (
                      <tr key={`${space.buildingId}-${space.id}`}>
                        <th scope="row">
                          {space.number || space.name || t("Unnamed space")}
                          <small>
                            {space.number &&
                            space.name &&
                            space.name !== space.number
                              ? `${space.name} · `
                              : ""}
                            {space.buildingName}
                          </small>
                        </th>
                        <td>
                          {t(space.category || space.type || "Uncategorised")}
                        </td>
                        <td>
                          <span
                            className={`client-analytics-status-pill is-${space.status.toLowerCase()}`}
                          >
                            {t(space.status)}
                          </span>
                        </td>
                        <td>
                          {space.area_sf === null ? "—" : number(space.area_sf)}
                        </td>
                        <td>
                          <strong>
                            {snapshot.modules.visits
                              ? number(space.inspections)
                              : "—"}
                          </strong>
                        </td>
                        <td>
                          {snapshot.modules.visits
                            ? number(space.arrivals)
                            : "—"}
                        </td>
                        <td>
                          {snapshot.modules.enquiries
                            ? number(space.enquiries_period)
                            : "—"}
                        </td>
                        <td>
                          <span>
                            {space.published
                              ? t("Published")
                              : t("Unpublished")}
                          </span>
                          <small>
                            {space.has_viewpoint
                              ? t("Destination saved")
                              : t("No saved destination")}
                          </small>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!rankedSpaces.length && (
                  <p className="client-analytics-empty">
                    {t("No spaces match these filters.")}
                  </p>
                )}
              </div>
              <div className="client-analytics-table-foot">
                <span>
                  {number(rankedSpaces.length)} {t("matching spaces")} /{" "}
                  {number(summary.totalSpaces)} {t("current spaces")}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setStatus("all");
                    setReadiness("all");
                    setSearch("");
                  }}
                >
                  {t("Reset table filters")}
                </button>
              </div>
              <p className="client-analytics-panel-note">
                {t(
                  "Selections, virtual-tour arrivals, and inquiries are separate recorded events, not a verified conversion funnel. Zero recorded events does not establish zero market demand.",
                )}
              </p>
            </section>
            <div className="client-analytics-bottom-grid">
              <section
                className="client-analytics-panel"
                aria-labelledby={`${filterId}-activity`}
              >
                <div className="client-analytics-panel-heading">
                  <h2 id={`${filterId}-activity`}>{t("Recorded activity")}</h2>
                  <div className="client-analytics-chart-select">
                    <label
                      className="client-analytics-sr-only"
                      htmlFor={`${filterId}-metric`}
                    >
                      {t("Activity metric")}
                    </label>
                    <select
                      id={`${filterId}-metric`}
                      value={metric}
                      onChange={(event) =>
                        setMetric(event.target.value as ActivityMetric)
                      }
                      aria-describedby={`${filterId}-metric-help`}
                    >
                      <option value="inspections">
                        {t("Space selections")}
                      </option>
                      <option value="arrivals">
                        {t("Virtual-tour arrivals")}
                      </option>
                      {snapshot.modules.enquiries && (
                        <option value="enquiries">
                          {t("Inquiry submissions")}
                        </option>
                      )}
                    </select>
                  </div>
                </div>
                <p
                  className="client-analytics-panel-note"
                  id={`${filterId}-metric-help`}
                >
                  {t(
                    "Choose the event to see its daily count. UTC dates; first and last days can be partial. No occupancy history is inferred.",
                  )}
                </p>
                {snapshot.modules.visits || metric === "enquiries" ? (
                  <DailyActivity
                    daily={summary.daily}
                    metric={metric}
                    modules={snapshot.modules}
                  />
                ) : (
                  <p className="client-analytics-empty">
                    {t("Activity tracking not configured")}
                  </p>
                )}
                <p className="client-analytics-coverage">
                  <CircleHelp size={14} aria-hidden="true" />
                  <span>
                    {summary.firstRecordedAt
                      ? `${t("First recorded activity:")} ${shortDate(summary.firstRecordedAt)}. `
                      : `${t("No visitor activity recorded yet.")} `}
                    {!summary.baselineAvailable &&
                      t(
                        "Percentage change unavailable: the prior count is zero or observation history is insufficient.",
                      )}{" "}
                    {t(
                      "First recorded activity is not proof of tracking start. Totals can include now-archived spaces.",
                    )}
                  </span>
                </p>
              </section>
              <section
                className="client-analytics-panel"
                aria-labelledby={`${filterId}-audience`}
              >
                <div className="client-analytics-panel-heading">
                  <h2 id={`${filterId}-audience`}>{t("Audience signals")}</h2>
                  <span>{t("Share of selection events")}</span>
                </div>
                <div className="client-analytics-audience-grid">
                  <div>
                    <h3>{t("Countries")}</h3>
                    <p className="client-analytics-panel-note">
                      {t("Country shares: all selection events")}
                    </p>
                    {snapshot.modules.visits ? (
                      <CountBars rows={summary.countries} type="region" />
                    ) : (
                      <p className="client-analytics-empty">
                        {t("Activity tracking not configured")}
                      </p>
                    )}
                  </div>
                  <div>
                    <h3>{t("Viewing languages")}</h3>
                    <p className="client-analytics-panel-note">
                      {t("Language shares: recorded languages only")}
                    </p>
                    {snapshot.modules.visits ? (
                      <CountBars rows={summary.languages} type="language" />
                    ) : (
                      <p className="client-analytics-empty">
                        {t("Activity tracking not configured")}
                      </p>
                    )}
                  </div>
                </div>
                <p className="client-analytics-panel-note client-analytics-note-bottom">
                  {t(
                    "Country shares include unknown locations. Language shares use recorded interface languages only and exclude missing values. Neither chart measures unique people or preferred contact language.",
                  )}
                </p>
              </section>
            </div>
            <section
              className="client-analytics-panel"
              aria-labelledby={`${filterId}-property-detail`}
            >
              <div className="client-analytics-panel-heading">
                <h2 id={`${filterId}-property-detail`}>
                  {t("Property detail")}
                </h2>
                <span>{t("Explore selections and current inventory")}</span>
              </div>
              <p className="client-analytics-panel-note">
                {t(
                  "Open selection analytics for current space records, countries, and interface languages. Desk and equipment figures are inventory counts, not utilization.",
                )}
              </p>
              <div className="client-analytics-properties">
                {summary.buildings.map((building) => (
                  <article
                    className="client-analytics-property"
                    key={building.id}
                  >
                    <h3>
                      <Building2 size={16} aria-hidden="true" />
                      {building.name}
                    </h3>
                    <div className="client-analytics-property-measures">
                      <span>
                        <strong>{number(building.spaces.length)}</strong>{" "}
                        {t("spaces")}
                      </span>
                      {snapshot.modules.desks && (
                        <span>
                          <strong>{number(building.desks.available)}</strong> /{" "}
                          {number(building.desks.total)} {t("desks available")}
                          {building.desks.unconfirmed > 0 && (
                            <small>
                              {number(building.desks.unconfirmed)}{" "}
                              {t("unconfirmed")}
                            </small>
                          )}
                        </span>
                      )}
                      {snapshot.modules.equipment && (
                        <span>
                          <strong>
                            {number(building.equipment.published)}
                          </strong>{" "}
                          / {number(building.equipment.total)}{" "}
                          {t("equipment published")}
                          <small>
                            {number(building.equipment.pending)}{" "}
                            {t("pending approval")}
                          </small>
                        </span>
                      )}
                    </div>
                    <button
                      className="button secondary"
                      type="button"
                      onClick={() => setVisitorBuilding(building)}
                      aria-label={`${t("View selection analytics for")} ${building.name}`}
                      aria-describedby={`${filterId}-visitor-help`}
                    >
                      <Eye size={15} aria-hidden="true" />
                      {t("View selection analytics")}
                    </button>
                  </article>
                ))}
              </div>
              <p
                className="client-analytics-panel-note"
                id={`${filterId}-visitor-help`}
              >
                {t(
                  "Detailed reports stay within authorized properties. Desk status and equipment publication do not establish utilization.",
                )}
              </p>
            </section>
            <p className="client-analytics-footnote">
              {t(
                "Property records and digital engagement are operational metrics. Rentable-area occupancy, vacancy, leased percentage, and financial performance require verified area, lease, and financial evidence.",
              )}
            </p>
          </div>
        )}
      </div>
      {demoOpen && canViewDemo && (
        <DemoAnalyticsBoundary onClose={() => setDemoOpen(false)}>
          <Suspense
            fallback={
              <div className="client-analytics-demo-loading" role="status">
                {t("Loading demo analytics…")}
              </div>
            }
          >
            <DemoAnalytics onClose={() => setDemoOpen(false)} />
          </Suspense>
        </DemoAnalyticsBoundary>
      )}
      {visitorBuilding && (
        <Suspense fallback={<div role="status">{t("Loading analytics…")}</div>}>
          <ClientVisitorAnalytics
            buildingId={visitorBuilding.id}
            buildingName={visitorBuilding.name}
            onClose={() => setVisitorBuilding(null)}
          />
        </Suspense>
      )}
    </main>
  );
}
