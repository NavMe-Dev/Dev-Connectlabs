import { useId, useMemo, useState, type ReactNode } from "react";
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowUpRight,
  Armchair,
  Building2,
  ChartColumnIncreasing,
  Check,
  CircleCheck,
  Eye,
  FlaskConical,
  Globe2,
  Info,
  Languages,
  Mail,
  MessageSquare,
  Navigation,
  Radio,
  Users,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
import { Modal } from "./Dialog";
import {
  DEMO_PROPERTIES,
  DEMO_REPORTING_AT,
  deriveDemoAnalytics,
} from "../lib/demo-analytics";
import "./DemoAnalytics.css";
import i18n, { languages, t, useTranslation } from "../i18n";
import { reportingTimestamp } from "../lib/reporting-time";

type Demo = ReturnType<typeof deriveDemoAnalytics>;
type Metric = "inspections" | "arrivals" | "enquiries";
const measures = [
  { key: "inspections", label: "Space selections", noun: "space selections" },
  {
    key: "arrivals",
    label: "Virtual-tour arrivals",
    noun: "Virtual-tour arrivals",
  },
  {
    key: "enquiries",
    label: "Inquiry submissions",
    noun: "inquiry submissions",
  },
] as const;
const inventoryKeys = [
  "occupied",
  "available",
  "reserved",
  "common",
  "unknown",
] as const;
const inventoryLabels = {
  occupied: "Occupied",
  available: "Available",
  reserved: "Reserved",
  common: "Common",
  unknown: "Unknown",
};
const number = (value: number) =>
  new Intl.NumberFormat(i18n.resolvedLanguage, {
    maximumFractionDigits: 0,
  }).format(value);
const percent = (value: number | null) =>
  value === null
    ? "—"
    : new Intl.NumberFormat(i18n.resolvedLanguage, {
        style: "percent",
        maximumFractionDigits: 0,
      }).format(value / 100);
const dateLabel = (value: string) =>
  new Date(value).toLocaleDateString(i18n.resolvedLanguage, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

function Panel({
  title,
  icon: Icon,
  meta,
  children,
  className = "",
}: {
  title: string;
  icon: LucideIcon;
  meta?: string;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section
      className={`demo-analytics-panel ${className}`}
      aria-labelledby={id}
    >
      <div className="demo-analytics-panel-heading">
        <h3 id={id}>
          <Icon size={18} aria-hidden="true" />
          {t(title)}
        </h3>
        {meta && <span>{t(meta)}</span>}
      </div>
      {children}
    </section>
  );
}
function FigureTable({
  label,
  caption,
  headers,
  rows,
  note,
}: {
  label: string;
  caption: string;
  headers: string[];
  rows: (string | number)[][];
  note?: string;
}) {
  return (
    <details className="demo-analytics-figures">
      <summary>{t(label)}</summary>
      {note && <p>{t(note)}</p>}
      <div
        className="demo-analytics-table-scroll"
        tabIndex={0}
        role="region"
        aria-label={t(caption)}
      >
        <table>
          <caption className="demo-analytics-sr-only">{t(caption)}</caption>
          <thead>
            <tr>
              {headers.map((header) => (
                <th key={header} scope="col">
                  {t(header)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {row.map((value, cell) =>
                  cell === 0 ? (
                    <th key={cell} scope="row">
                      {typeof value === "number" ? number(value) : t(value)}
                    </th>
                  ) : (
                    <td key={cell}>
                      {typeof value === "number" ? number(value) : t(value)}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
function Takeaway({ children }: { children: ReactNode }) {
  return (
    <p className="demo-analytics-takeaway">
      <Info size={14} aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(1, ...values),
    min = Math.min(...values);
  const points = values
    .map(
      (value, i) =>
        `${2 + (i / Math.max(1, values.length - 1)) * 72},${30 - ((value - min) / Math.max(1, max - min)) * 26}`,
    )
    .join(" ");
  return (
    <svg
      viewBox="0 0 76 34"
      aria-hidden="true"
      className="demo-analytics-sparkline"
    >
      <polyline points={points} />
    </svg>
  );
}
function MetricTile({
  label,
  value,
  detail,
  icon: Icon,
  color,
  values,
  share,
}: {
  label: string;
  value: number;
  detail: string;
  icon: LucideIcon;
  color: string;
  values?: number[];
  share?: number;
}) {
  return (
    <article className={`demo-analytics-metric is-${color}`}>
      <div className="demo-analytics-metric-icon">
        <Icon size={21} aria-hidden="true" />
      </div>
      <div>
        <span>{t(label)}</span>
        <strong>{number(value)}</strong>
        <small>{t(detail)}</small>
      </div>
      {values ? (
        <Sparkline values={values} />
      ) : (
        <span
          className="demo-analytics-space-grid"
          aria-hidden="true"
          style={{
            background: `conic-gradient(var(--demo-teal) ${(share || 0) * 100}%, var(--border-subtle) 0)`,
          }}
        />
      )}
    </article>
  );
}

function ActivityChart({ data, metric }: { data: Demo; metric: Metric }) {
  const id = useId();
  const bucketSize = data.period.days === 7 ? 1 : data.period.days / 10;
  const buckets = Array.from(
    { length: data.daily.length / bucketSize },
    (_, index) => {
      const first = index * bucketSize,
        last = first + bucketSize - 1;
      return {
        start: data.daily[first].date,
        end: data.daily[last].date,
        count: data.daily
          .slice(first, last + 1)
          .reduce((sum, row) => sum + row[metric], 0),
        previousStart: data.previousDaily[first].date,
        previousEnd: data.previousDaily[last].date,
        previous: data.previousDaily
          .slice(first, last + 1)
          .reduce((sum, row) => sum + row[metric], 0),
      };
    },
  );
  const selected = buckets.reduce((sum, bucket) => sum + bucket.count, 0),
    previous = buckets.reduce((sum, bucket) => sum + bucket.previous, 0);
  const change = previous ? ((selected - previous) / previous) * 100 : null;
  const maximum = Math.max(
    1,
    ...buckets.flatMap((bucket) => [bucket.count, bucket.previous]),
  );
  const scale =
    Math.ceil(maximum / (maximum > 100 ? 100 : maximum > 10 ? 10 : 1)) *
    (maximum > 100 ? 100 : maximum > 10 ? 10 : 1);
  const peak = buckets.reduce(
    (best, bucket) => (bucket.count > best.count ? bucket : best),
    buckets[0],
  );
  const width = 800,
    height = 182,
    group = width / buckets.length;
  const barWidth = Math.min(26, group * 0.29);
  const noun = measures.find((measure) => measure.key === metric)!.noun;
  return (
    <>
      <div className="demo-analytics-trend-context">
        <span>
          {bucketSize === 1
            ? t("Daily totals")
            : t("{{count}}-day totals", { count: bucketSize })}
        </span>
        {change !== null && (
          <b data-direction={change < 0 ? "down" : "up"}>
            {change < 0 ? (
              <ArrowDownRight size={15} aria-hidden="true" />
            ) : change > 0 ? (
              <ArrowUpRight size={15} aria-hidden="true" />
            ) : null}
            {new Intl.NumberFormat(i18n.resolvedLanguage, {
              style: "percent",
              maximumFractionDigits: 1,
              signDisplay: "exceptZero",
            }).format(change / 100)}
            <small>
              {t("vs previous {{count}} days", { count: data.period.days })}
            </small>
          </b>
        )}
      </div>
      <div className="demo-analytics-chart-key">
        <span>
          <i className="is-current" />
          {t("Selected period")}
        </span>
        <span>
          <i className="is-previous" />
          {t("Previous period")}
        </span>
      </div>
      <div className="demo-analytics-plot">
        <div className="demo-analytics-y-axis" aria-hidden="true">
          <span>{number(scale)}</span>
          <span>
            {new Intl.NumberFormat(i18n.resolvedLanguage, {
              maximumFractionDigits: 1,
            }).format(scale / 2)}
          </span>
          <span>0</span>
        </div>
        <svg
          className="demo-analytics-line-chart"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          role="img"
          aria-labelledby={`${id}-title ${id}-desc`}
        >
          <title id={`${id}-title`}>
            {t("Demo activity trend: {{count}} {{measure}}", {
              count: number(selected),
              measure: t(noun),
            })}
          </title>
          <desc id={`${id}-desc`}>
            {t(
              "Activity totals for {{days}} days. Selected period {{selected}}, previous equal period {{previous}}. Equal time buckets align the periods; exact dates and values are below.",
              {
                days: number(data.period.days),
                selected: number(selected),
                previous: number(previous),
              },
            )}
          </desc>
          {[0, 0.5, 1].map((fraction) => (
            <line
              key={fraction}
              x1={0}
              x2={width}
              y1={height * fraction}
              y2={height * fraction}
              className="demo-analytics-gridline"
            />
          ))}
          {buckets.map((bucket, i) => {
            const center = group * (i + 0.5),
              currentHeight = (bucket.count / scale) * height,
              previousHeight = (bucket.previous / scale) * height;
            return (
              <g key={bucket.start}>
                <rect
                  x={center - barWidth - 3}
                  y={height - previousHeight}
                  width={barWidth}
                  height={previousHeight}
                  rx="4"
                  className="demo-analytics-column-previous"
                >
                  <title>
                    {dateLabel(bucket.previousStart)}–
                    {dateLabel(bucket.previousEnd)}: {number(bucket.previous)}
                  </title>
                </rect>
                <rect
                  x={center + 3}
                  y={height - currentHeight}
                  width={barWidth}
                  height={currentHeight}
                  rx="4"
                  className="demo-analytics-column-current"
                >
                  <title>
                    {dateLabel(bucket.start)}–{dateLabel(bucket.end)}:{" "}
                    {number(bucket.count)}
                  </title>
                </rect>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="demo-analytics-date-axis">
        <span>{dateLabel(data.daily[0].date)}</span>
        <span>
          {dateLabel(data.daily[Math.floor(data.daily.length / 2)].date)}
        </span>
        <span>{dateLabel(data.daily.at(-1)!.date)}</span>
      </div>
      <Takeaway>
        {t("Peak {{measure}}:", { measure: t(noun) })}{" "}
        <strong>
          {dateLabel(peak.start)}
          {peak.start !== peak.end && `–${dateLabel(peak.end)}`}
        </strong>{" "}
        · {t("{{count}} recorded.", { count: number(peak.count) })}
      </Takeaway>
      <FigureTable
        label="View activity figures"
        caption="Synthetic activity, selected and previous periods"
        headers={[
          "Selected start (UTC)",
          "Selected end (UTC)",
          "Selected count",
          "Previous start (UTC)",
          "Previous end (UTC)",
          "Previous count",
        ]}
        rows={buckets.map((bucket) => [
          bucket.start,
          bucket.end,
          bucket.count,
          bucket.previousStart,
          bucket.previousEnd,
          bucket.previous,
        ])}
        note="Comparison bars align equal time buckets. These are separate recorded events, not unique people or a conversion funnel."
      />
    </>
  );
}

function InventoryDonut({ data }: { data: Demo }) {
  const id = useId(),
    keys = ["occupied", "available", "reserved"] as const;
  const circumference = 2 * Math.PI * 76;
  let offset = 0;
  return (
    <>
      <div className="demo-analytics-inventory-visual">
        <div className="demo-analytics-donut">
          <svg
            viewBox="0 0 200 200"
            role="img"
            aria-labelledby={`${id}-title ${id}-desc`}
          >
            <title id={`${id}-title`}>{t("Demo occupied space share")}</title>
            <desc id={`${id}-desc`}>
              {t(
                "{{occupied}} occupied of {{assignable}} classified space records: {{rate}} by count. {{available}} available, {{reserved}} reserved. Common and unknown records are separate.",
                {
                  occupied: number(data.inventory.occupied),
                  assignable: number(data.inventory.assignable),
                  rate: percent(data.inventory.occupiedSpaceShare),
                  available: number(data.inventory.available),
                  reserved: number(data.inventory.reserved),
                },
              )}
            </desc>
            <circle
              cx="100"
              cy="100"
              r="76"
              fill="none"
              strokeWidth="22"
              className="demo-analytics-donut-track"
            />
            {keys.map((key) => {
              const length =
                  (data.inventory[key] /
                    Math.max(1, data.inventory.assignable)) *
                  circumference,
                start = offset;
              offset += length;
              return (
                <circle
                  key={key}
                  cx="100"
                  cy="100"
                  r="76"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="22"
                  strokeDasharray={`${length} ${circumference - length}`}
                  strokeDashoffset={-start}
                  transform="rotate(-90 100 100)"
                  className={`demo-analytics-color-${key}`}
                />
              );
            })}
          </svg>
          <div>
            <strong>{percent(data.inventory.occupiedSpaceShare)}</strong>
            <span>{t("Occupied")}</span>
          </div>
        </div>
        <ul className="demo-analytics-status-key">
          {keys.map((key) => (
            <li key={key}>
              <i className={`demo-analytics-bg-${key}`} />
              <span>{t(inventoryLabels[key])}</span>
              <strong>{number(data.inventory[key])}</strong>
            </li>
          ))}
        </ul>
      </div>
      <div className="demo-analytics-excluded">
        <span>
          <i className="demo-analytics-bg-common" />
          {t("Common")} <strong>{number(data.inventory.common)}</strong>
        </span>
        <span>
          <i className="demo-analytics-bg-unknown" />
          {t("Unknown")} <strong>{number(data.inventory.unknown)}</strong>
        </span>
        <small>{t("Excluded from count share")}</small>
      </div>
      <Takeaway>
        {t(
          "{{available}} records marked available · {{occupied}} / {{assignable}} classified records marked occupied.",
          {
            available: number(data.inventory.available),
            occupied: number(data.inventory.occupied),
            assignable: number(data.inventory.assignable),
          },
        )}
      </Takeaway>
      <FigureTable
        label="View inventory figures"
        caption="Synthetic current inventory"
        headers={["Status", "Spaces"]}
        rows={inventoryKeys.map((key) => [
          inventoryLabels[key],
          data.inventory[key],
        ])}
        note="Count-based share: occupied ÷ (occupied + available + reserved). Common and unknown records are excluded; this is not an area-based occupancy rate."
      />
    </>
  );
}

const categoryIcons: Record<string, LucideIcon> = {
  Labs: FlaskConical,
  Offices: Building2,
  "Shared workspaces": Users,
  Amenities: Armchair,
  "Support / circulation": Waypoints,
};
function CategoryChart({ data }: { data: Demo }) {
  const maximum = Math.max(1, ...data.categories.map((row) => row.total));
  const leading = data.categories.reduce(
    (best, row) => (row.available > best.available ? row : best),
    data.categories[0],
  );
  return (
    <>
      <div className="demo-analytics-mini-key">
        {inventoryKeys.map((key) => (
          <span key={key}>
            <i className={`demo-analytics-bg-${key}`} />
            {t(inventoryLabels[key])}
          </span>
        ))}
      </div>
      <div className="demo-analytics-category-bars">
        {data.categories.map((row) => {
          const Icon = categoryIcons[row.name] || Building2;
          return (
            <div key={row.name} className="demo-analytics-category-row">
              <span className="demo-analytics-category-icon">
                <Icon size={19} aria-hidden="true" />
              </span>
              <div>
                <div className="demo-analytics-bar-caption">
                  <strong>{t(row.name)}</strong>
                  <span>
                    <b>{number(row.available)}</b> {t("available")}
                  </span>
                </div>
                <div
                  className="demo-analytics-category-track"
                  role="img"
                  aria-label={`${t(row.name)}: ${inventoryKeys.map((key) => `${number(row[key])} ${t(inventoryLabels[key])}`).join(", ")}`}
                >
                  <div style={{ width: `${(row.total / maximum) * 100}%` }}>
                    {inventoryKeys.map((key) => (
                      <span
                        key={key}
                        className={`demo-analytics-bg-${key}`}
                        style={{
                          width: `${row.total ? (row[key] / row.total) * 100 : 0}%`,
                        }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <Takeaway>
        {t("Most available spaces:")} <strong>{t(leading.name)}</strong> ·{" "}
        {number(leading.available)}.
      </Takeaway>
      <FigureTable
        label="View category figures"
        caption="Synthetic inventory by category"
        headers={[
          "Category",
          "Occupied",
          "Available",
          "Reserved",
          "Common",
          "Unknown",
        ]}
        rows={data.categories.map((row) => [
          row.name,
          row.occupied,
          row.available,
          row.reserved,
          row.common,
          row.unknown,
        ])}
      />
    </>
  );
}

function EnquiryChart({ data }: { data: Demo }) {
  const stages = [
    { key: "new", label: "New", Icon: Mail },
    { key: "contacted", label: "Contacted", Icon: MessageSquare },
    { key: "closed", label: "Closed", Icon: CircleCheck },
  ] as const;
  const backlog = data.enquiries.newBacklog;
  return (
    <>
      <p className="demo-analytics-context">
        {t("{{count}} submissions in the selected period", {
          count: number(data.enquiries.total),
        })}
      </p>
      <div
        className="demo-analytics-status-strip"
        role="img"
        aria-label={stages
          .map(
            (stage) =>
              `${t(stage.label)}: ${number(data.enquiries[stage.key])}`,
          )
          .join(", ")}
      >
        {stages.map((stage) => (
          <span
            key={stage.key}
            className={`is-${stage.key}`}
            style={{
              width: `${data.enquiries.total ? (data.enquiries[stage.key] / data.enquiries.total) * 100 : 0}%`,
            }}
          />
        ))}
      </div>
      <div className="demo-analytics-stage-cards">
        {stages.map(({ key, label, Icon }) => (
          <div key={key} className={`is-${key}`}>
            <Icon size={18} aria-hidden="true" />
            <strong>{number(data.enquiries[key])}</strong>
            <span>{t(label)}</span>
          </div>
        ))}
      </div>
      <div className="demo-analytics-age-heading">
        <span>{t("New backlog · all dates")}</span>
        <strong>{number(backlog)}</strong>
      </div>
      <div
        className="demo-analytics-aging"
        role="img"
        aria-label={data.enquiries.aging
          .map((row) => `${t(row.label)}: ${number(row.count)}`)
          .join(", ")}
      >
        {data.enquiries.aging.map((row, index) => (
          <span
            className={`is-age-${index}`}
            key={row.label}
            style={{ width: `${backlog ? (row.count / backlog) * 100 : 0}%` }}
          />
        ))}
      </div>
      <div className="demo-analytics-aging-key">
        {data.enquiries.aging.map((row, index) => (
          <span key={row.label}>
            <i className={`is-age-${index}`} />
            {t(row.label)}
            <b>{number(row.count)}</b>
          </span>
        ))}
      </div>
      <Takeaway>
        {t("{{count}} New inquiries are more than 7 days old.", {
          count: number(data.enquiries.newOlder7d),
        })}
      </Takeaway>
      <FigureTable
        label="View inquiry figures"
        caption="Synthetic inquiry status and backlog aging"
        headers={["Measure", "Inquiries"]}
        rows={[
          ["Submitted in period · currently New", data.enquiries.new],
          [
            "Submitted in period · currently Contacted",
            data.enquiries.contacted,
          ],
          ["Submitted in period · currently Closed", data.enquiries.closed],
          ...data.enquiries.aging.map(
            (row) =>
              [t("New backlog: {{age}}", { age: t(row.label) }), row.count] as (
                string | number
              )[],
          ),
        ]}
        note="Current status of submissions received in the period. Backlog covers all dates; Closed is not a signed lease or conversion."
      />
    </>
  );
}

function ProgressRing({
  label,
  value,
  total,
  icon: Icon,
  color,
}: {
  label: string;
  value: number;
  total: number;
  icon: LucideIcon;
  color: string;
}) {
  const percentage = total ? (value / total) * 100 : 0,
    circumference = 2 * Math.PI * 43;
  return (
    <div className={`demo-analytics-progress-ring is-${color}`}>
      <div>
        <svg
          viewBox="0 0 110 110"
          role="img"
          aria-label={`${t(label)}: ${number(value)} / ${number(total)}, ${percent(total ? percentage : null)}`}
        >
          <circle
            cx="55"
            cy="55"
            r="43"
            fill="none"
            strokeWidth="8"
            className="demo-analytics-donut-track"
          />
          <circle
            cx="55"
            cy="55"
            r="43"
            fill="none"
            strokeWidth="8"
            stroke="currentColor"
            strokeDasharray={`${(circumference * percentage) / 100} ${circumference}`}
            transform="rotate(-90 55 55)"
            strokeLinecap="round"
          />
        </svg>
        <strong>{percent(total ? percentage : null)}</strong>
      </div>
      <span>
        <Icon size={16} aria-hidden="true" />
        {t(label)}
      </span>
      <small>
        {number(value)} / {number(total)} {t("Spaces")}
      </small>
    </div>
  );
}
function ReadinessChart({ data }: { data: Demo }) {
  const r = data.readiness;
  return (
    <>
      <div className="demo-analytics-readiness-rings">
        <ProgressRing
          label="Published"
          value={r.published}
          total={r.total}
          icon={Radio}
          color="blue"
        />
        <ProgressRing
          label="3D destinations"
          value={r.destinationSaved}
          total={r.total}
          icon={Navigation}
          color="teal"
        />
      </div>
      <div className="demo-analytics-ready-callout">
        <span>
          <Check size={19} aria-hidden="true" />
        </span>
        <div>
          <strong>
            {t("{{count}} spaces have both", { count: number(r.ready) })}
          </strong>
          <small>{t("Published with a saved 3D destination")}</small>
        </div>
        <b>{percent(r.total ? (r.ready / r.total) * 100 : null)}</b>
      </div>
      <Takeaway>
        {t("{{count}} published spaces still need a saved destination.", {
          count: number(r.publishedWithoutDestination),
        })}
      </Takeaway>
      <FigureTable
        label="View readiness figures"
        caption="Synthetic publication and navigation readiness"
        headers={["Measure", "Spaces"]}
        rows={[
          ["Total inventory", r.total],
          ["Published", r.published],
          ["Unpublished", r.unpublished],
          ["Saved destination", r.destinationSaved],
          ["Missing destination", r.destinationMissing],
          ["Published with saved destination", r.ready],
          ["Published without destination", r.publishedWithoutDestination],
        ]}
        note="Publication and saved destinations are independent settings. Only the combined count includes spaces with both; a saved target is not a live tour test."
      />
    </>
  );
}

function audienceName(
  row: Demo["countries"][number],
  type: "region" | "language",
) {
  if (!row.code || row.code === "other")
    return t(row.code === "other" ? "Other" : "Unknown");
  try {
    return (
      new Intl.DisplayNames(i18n.resolvedLanguage, { type }).of(row.code) ||
      row.label
    );
  } catch {
    return row.label;
  }
}
function AudienceBars({
  title,
  icon: Icon,
  rows,
  type,
}: {
  type: "region" | "language";
  title: string;
  icon: LucideIcon;
  rows: Demo["countries"];
}) {
  const recordedRows =
    type === "language"
      ? rows.filter((row) => languages.some(({ code }) => code === row.code))
      : rows;
  const total = recordedRows.reduce((sum, row) => sum + row.count, 0),
    visible = recordedRows.slice(0, 3),
    remainder = recordedRows.slice(3).reduce((sum, row) => sum + row.count, 0);
  const ranked = [
    ...visible,
    ...(remainder ? [{ code: "other", label: "Other", count: remainder }] : []),
  ];
  return (
    <div className="demo-analytics-audience">
      <h4>
        <Icon size={16} aria-hidden="true" />
        {t(title)}
      </h4>
      <p className="demo-analytics-context">
        {t(
          type === "language"
            ? "Language shares: recorded languages only"
            : "Country shares: all selection events",
        )}
      </p>
      <ol>
        {ranked.map((row) => (
          <li key={row.code ?? "unknown"}>
            <div>
              <span>{audienceName(row, type)}</span>
              <strong>
                {percent(total ? (row.count / total) * 100 : null)}
              </strong>
            </div>
            <div className="demo-analytics-horizontal-track">
              <span
                style={{ width: `${total ? (row.count / total) * 100 : 0}%` }}
              />
            </div>
          </li>
        ))}
      </ol>
      {type === "language" && recordedRows.length !== rows.length && (
        <p className="demo-analytics-context">
          {t("Unknown language selections excluded: {{count}}", {
            count: number(
              rows.reduce((sum, row) => sum + row.count, 0) - total,
            ),
          })}
        </p>
      )}
    </div>
  );
}

export default function DemoAnalytics({ onClose }: { onClose: () => void }) {
  useTranslation();
  const [propertyId, setPropertyId] = useState("all"),
    [days, setDays] = useState<7 | 30 | 90>(30),
    [metric, setMetric] = useState<Metric>("inspections");
  const id = useId();
  const data = useMemo(
    () => deriveDemoAnalytics({ days, propertyId }),
    [days, propertyId],
  );
  const country = data.countries[0],
    language = data.languages[0];
  return (
    <Modal
      title="Demo analytics"
      onClose={onClose}
      className="demo-analytics-dialog"
      overlayClassName="demo-analytics-overlay"
    >
      <div className="demo-analytics">
        <div className="demo-analytics-banner">
          <span>
            <FlaskConical size={16} aria-hidden="true" />
            <strong>{t("Sample data only")}</strong>
            <small>{t("Fictional properties")}</small>
          </span>
          <span className="demo-analytics-report-date">
            {t("Sample date")} ·{" "}
            {new Date(DEMO_REPORTING_AT).toLocaleDateString(
              i18n.resolvedLanguage,
              {
                month: "short",
                day: "numeric",
                year: "numeric",
                timeZone: "UTC",
              },
            )}
          </span>
          <button type="button" onClick={onClose}>
            <ArrowLeft size={15} aria-hidden="true" />
            {t("Back to live insights")}
          </button>
        </div>
        <div className="demo-analytics-body">
          <div className="demo-analytics-intro">
            <div>
              <h3>{t("Platform overview")}</h3>
            </div>
            <div className="demo-analytics-controls">
              <label htmlFor={`${id}-property`}>
                <span id={`${id}-property-label`}>{t("Demo property")}</span>
                <select
                  id={`${id}-property`}
                  value={propertyId}
                  onChange={(event) => setPropertyId(event.target.value)}
                  aria-labelledby={`${id}-property-label`}
                  aria-describedby={`${id}-property-help`}
                >
                  <option value="all">{t("All fictional properties")}</option>
                  {DEMO_PROPERTIES.map((property) => (
                    <option key={property.id} value={property.id}>
                      {property.name}
                    </option>
                  ))}
                </select>
                <span
                  className="demo-analytics-sr-only"
                  id={`${id}-property-help`}
                >
                  {t(
                    "Changes all sample charts. Live property filters stay unchanged.",
                  )}
                </span>
              </label>
              <label htmlFor={`${id}-period`}>
                <span id={`${id}-period-label`}>
                  {t("Demo activity period")}
                </span>
                <select
                  id={`${id}-period`}
                  value={days}
                  onChange={(event) =>
                    setDays(Number(event.target.value) as 7 | 30 | 90)
                  }
                  aria-labelledby={`${id}-period-label`}
                  aria-describedby={`${id}-period-help`}
                >
                  {[7, 30, 90].map((period) => (
                    <option key={period} value={period}>
                      {t("Last {{value0}} days", { value0: number(period) })}
                    </option>
                  ))}
                </select>
                <span
                  className="demo-analytics-sr-only"
                  id={`${id}-period-help`}
                >
                  {t(
                    "Changes sample activity. Inventory and backlog stay a current sample snapshot.",
                  )}
                </span>
              </label>
            </div>
          </div>
          <p className="demo-analytics-context">
            {t(
              "Sample activity window (UTC, end exclusive): {{start}} to {{end}}",
              {
                start: reportingTimestamp(data.period.since),
                end: reportingTimestamp(data.period.until),
              },
            )}
          </p>
          <div
            className="demo-analytics-summary"
            aria-label={t("Demo analytics summary")}
          >
            <MetricTile
              label="Space selections"
              value={data.totals.inspections}
              detail={t("selections in {{count}} days", { count: days })}
              icon={Eye}
              color="orange"
              values={data.daily.map((row) => row.inspections)}
            />
            <MetricTile
              label="Virtual-tour arrivals"
              value={data.totals.arrivals}
              detail={t("recorded in {{count}} days", { count: days })}
              icon={Navigation}
              color="blue"
              values={data.daily.map((row) => row.arrivals)}
            />
            <MetricTile
              label="Inquiry submissions"
              value={data.totals.enquiries}
              detail={t("submitted in {{count}} days", { count: days })}
              icon={Mail}
              color="purple"
              values={data.daily.map((row) => row.enquiries)}
            />
            <MetricTile
              label="Available spaces"
              value={data.inventory.available}
              detail={t("of {{count}} classified spaces", {
                count: number(data.inventory.assignable),
              })}
              icon={Building2}
              color="teal"
              share={
                data.inventory.assignable
                  ? data.inventory.available / data.inventory.assignable
                  : 0
              }
            />
          </div>
          <div className="demo-analytics-primary-grid">
            <Panel
              title="Digital engagement over time"
              icon={ChartColumnIncreasing}
              className="demo-analytics-trend"
            >
              <div
                className="demo-analytics-measures"
                role="group"
                aria-label={t("Demo activity measure")}
              >
                {measures.map((measure) => (
                  <button
                    key={measure.key}
                    type="button"
                    aria-pressed={metric === measure.key}
                    onClick={() => setMetric(measure.key)}
                  >
                    {t(measure.label)}
                  </button>
                ))}
              </div>
              <ActivityChart data={data} metric={metric} />
            </Panel>
            <Panel
              title="Occupied space share"
              icon={Building2}
              meta="Current snapshot"
            >
              <InventoryDonut data={data} />
            </Panel>
          </div>
          <div className="demo-analytics-grid">
            <Panel
              title="Space records by category"
              icon={FlaskConical}
              meta="Current snapshot"
            >
              <CategoryChart data={data} />
            </Panel>
            <Panel
              title="Inquiry follow-up"
              icon={MessageSquare}
              meta={t("Last {{value0}} days", { value0: number(days) })}
            >
              <EnquiryChart data={data} />
            </Panel>
            <Panel
              title="Public experience configuration"
              icon={Navigation}
              meta="Current snapshot"
            >
              <ReadinessChart data={data} />
            </Panel>
            <Panel
              title="Selection locations and languages"
              icon={Globe2}
              meta="Share of recorded selections"
            >
              <div className="demo-analytics-audience-grid">
                <AudienceBars
                  title="Countries"
                  icon={Globe2}
                  rows={data.countries}
                  type="region"
                />
                <AudienceBars
                  title="Viewing languages"
                  icon={Languages}
                  rows={data.languages}
                  type="language"
                />
              </div>
              <Takeaway>
                {t(
                  "{{country}} leads sample interest · {{language}} is the most selected language.",
                  {
                    country: audienceName(country, "region"),
                    language: audienceName(language, "language"),
                  },
                )}
              </Takeaway>
              <FigureTable
                label="View audience figures"
                caption="Synthetic selection locations and languages"
                headers={["Dimension", "Label", "Selections"]}
                rows={[
                  ...data.countries.map((row) => [
                    "Country",
                    audienceName(row, "region"),
                    row.count,
                  ]),
                  ...data.languages.map((row) => [
                    "Viewing language",
                    audienceName(row, "language"),
                    row.count,
                  ]),
                ]}
                note="Selection events, not people. Country shares include unknown locations; language shares exclude missing language values."
              />
            </Panel>
          </div>
          <footer className="demo-analytics-footer">
            <span>
              {t("Fictional data. Your live reports stay unchanged.")}
            </span>
            <button
              className="button secondary"
              type="button"
              onClick={onClose}
            >
              <ArrowLeft size={15} aria-hidden="true" />
              {t("Back to live insights")}
            </button>
          </footer>
        </div>
      </div>
    </Modal>
  );
}
