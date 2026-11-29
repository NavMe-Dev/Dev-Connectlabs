import { client } from "./client";
import {
  occupiedSpaceShare,
  recordedAreaMetrics,
  type RecordedAreaMetrics,
} from "./business-metrics";

export type InsightStatus =
  "Occupied" | "Available" | "Reserved" | "Common" | "Unknown";
export type InsightSpace = {
  id: string;
  number: string | null;
  name: string | null;
  category: string | null;
  type: string | null;
  status: InsightStatus;
  area_sf: number | null;
  published: boolean;
  has_viewpoint: boolean;
  inspections: number;
  previous_inspections: number;
  arrivals: number;
  previous_arrivals: number;
  enquiries_period: number;
};
export type InsightActivity = {
  inspections: number;
  previous_inspections: number;
  arrivals: number;
  previous_arrivals: number;
};
export type InsightLabelCount = { label: string; count: number };
export type InsightCodeCount = { code: string | null; count: number };
export type InsightDaily = {
  date: string;
  inspections: number;
  arrivals: number;
  enquiries: number;
};
export type InsightEnquiries = {
  current: number;
  previous: number;
  new_backlog: number;
  new_older_7d: number;
  oldest_new_at: string | null;
  current_new: number;
  current_contacted: number;
  current_closed: number;
  by_interest: InsightLabelCount[];
  by_referral: InsightLabelCount[];
};
export type InsightDesks = {
  total: number;
  occupied: number;
  available: number;
  reserved: number;
  unconfirmed: number;
};
export type InsightEquipment = {
  total: number;
  approved: number;
  published: number;
  pending: number;
};
export type InsightBuilding = {
  id: string;
  name: string;
  first_recorded_at: string | null;
  activity: InsightActivity;
  spaces: InsightSpace[];
  desks: InsightDesks;
  equipment: InsightEquipment;
  enquiries: InsightEnquiries;
  daily: InsightDaily[];
  countries: InsightCodeCount[];
  languages: InsightCodeCount[];
};
export type ManagementInsightsSnapshot = {
  generated_at: string;
  days: number;
  since: string;
  previous_since: string;
  first_recorded_at: string | null;
  modules: {
    equipment: boolean;
    desks: boolean;
    enquiries: boolean;
    visits: boolean;
  };
  buildings: InsightBuilding[];
};

function invalid(): never {
  throw new Error(
    "Management insights could not be verified. Refresh to retry.",
  );
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return invalid();
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  return typeof value === "string" ? value : invalid();
}
function nullableText(value: unknown): string | null {
  return value === null ? null : text(value);
}
function count(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : invalid();
}
function boolean(value: unknown): boolean {
  return typeof value === "boolean" ? value : invalid();
}
function timestamp(value: unknown): string {
  const v = text(value);
  return Number.isFinite(Date.parse(v)) ? v : invalid();
}
function nullableTimestamp(value: unknown): string | null {
  return value === null ? null : timestamp(value);
}
function list<T>(value: unknown, parse: (entry: unknown) => T): T[] {
  return Array.isArray(value) ? value.map(parse) : invalid();
}
function counts<K extends string>(
  value: unknown,
  keys: readonly K[],
): Record<K, number> {
  const row = object(value);
  return Object.fromEntries(
    keys.map((key) => [key, count(row[key])]),
  ) as Record<K, number>;
}
function parseLabels(value: unknown): InsightLabelCount[] {
  return list(value, (item) => {
    const row = object(item);
    return { label: text(row.label), count: count(row.count) };
  });
}
function parseCodes(value: unknown): InsightCodeCount[] {
  return list(value, (item) => {
    const row = object(item);
    return { code: nullableText(row.code), count: count(row.count) };
  });
}
function parseSpace(value: unknown): InsightSpace {
  const row = object(value);
  if (
    !["Occupied", "Available", "Reserved", "Common", "Unknown"].includes(
      String(row.status),
    )
  )
    return invalid();
  const area = row.area_sf;
  if (
    area !== null &&
    (typeof area !== "number" || !Number.isFinite(area) || area <= 0)
  )
    return invalid();
  return {
    id: text(row.id),
    number: nullableText(row.number),
    name: nullableText(row.name),
    category: nullableText(row.category),
    type: nullableText(row.type),
    status: row.status as InsightStatus,
    area_sf: area as number | null,
    published: boolean(row.published),
    has_viewpoint: boolean(row.has_viewpoint),
    ...counts(row, [
      "inspections",
      "previous_inspections",
      "arrivals",
      "previous_arrivals",
      "enquiries_period",
    ]),
  };
}
export function parseManagementInsights(
  value: unknown,
  expectedDays?: number,
): ManagementInsightsSnapshot {
  const row = object(value),
    modules = object(row.modules),
    days = count(row.days);
  if (
    ![7, 30, 90].includes(days) ||
    (expectedDays !== undefined && days !== expectedDays)
  )
    return invalid();
  const generatedAt = timestamp(row.generated_at);
  const since = timestamp(row.since);
  const previousSince = timestamp(row.previous_since);
  const duration = days * 24 * 60 * 60 * 1000;
  if (
    Date.parse(generatedAt) - Date.parse(since) !== duration ||
    Date.parse(since) - Date.parse(previousSince) !== duration
  )
    return invalid();
  return {
    generated_at: generatedAt,
    days,
    since,
    previous_since: previousSince,
    first_recorded_at: nullableTimestamp(row.first_recorded_at),
    modules: {
      equipment: boolean(modules.equipment),
      desks: boolean(modules.desks),
      enquiries: boolean(modules.enquiries),
      visits: boolean(modules.visits),
    },
    buildings: list(row.buildings, (item) => {
      const b = object(item),
        e = object(b.enquiries);
      return {
        id: text(b.id),
        name: text(b.name),
        first_recorded_at: nullableTimestamp(b.first_recorded_at),
        activity: counts(b.activity, [
          "inspections",
          "previous_inspections",
          "arrivals",
          "previous_arrivals",
        ]),
        spaces: list(b.spaces, parseSpace),
        desks: counts(b.desks, [
          "total",
          "occupied",
          "available",
          "reserved",
          "unconfirmed",
        ]),
        equipment: counts(b.equipment, [
          "total",
          "approved",
          "published",
          "pending",
        ]),
        enquiries: {
          ...counts(e, [
            "current",
            "previous",
            "new_backlog",
            "new_older_7d",
            "current_new",
            "current_contacted",
            "current_closed",
          ]),
          oldest_new_at: nullableTimestamp(e.oldest_new_at),
          by_interest: parseLabels(e.by_interest),
          by_referral: parseLabels(e.by_referral),
        },
        daily: list(b.daily, (item) => {
          const d = object(item),
            date = text(d.date);
          if (
            !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
            !Number.isFinite(Date.parse(date + "T00:00:00Z"))
          )
            return invalid();
          return {
            date,
            ...counts(d, ["inspections", "arrivals", "enquiries"]),
          };
        }),
        countries: parseCodes(b.countries),
        languages: parseCodes(b.languages),
      };
    }),
  };
}
export async function loadManagementInsights(
  days: number,
): Promise<ManagementInsightsSnapshot> {
  if (![7, 30, 90].includes(days))
    throw new Error("Choose a 7, 30 or 90 day period.");
  const { data, error } = await client().rpc(
    "spatial_management_insights",
    { p_days: days },
    { get: true },
  );
  if (error) throw error;
  return parseManagementInsights(data, days);
}

export type SummarySpace = InsightSpace & {
  buildingId: string;
  buildingName: string;
};
export type CategoryInsight = {
  category: string;
  total: number;
  occupied: number;
  available: number;
  reserved: number;
  common: number;
  unknown: number;
  assignable: number;
  occupiedSpaceShare: number | null;
  area: RecordedAreaMetrics;
  availableAreaSf: number;
};
function mergeLabels(rows: InsightLabelCount[]): InsightLabelCount[] {
  const totals = new Map<string, number>();
  for (const row of rows)
    totals.set(row.label, (totals.get(row.label) || 0) + row.count);
  return [...totals]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
function mergeCodes(rows: InsightCodeCount[]): InsightCodeCount[] {
  const totals = new Map<string | null, number>();
  for (const row of rows)
    totals.set(row.code, (totals.get(row.code) || 0) + row.count);
  return [...totals]
    .map(([code, count]) => ({ code, count }))
    .sort(
      (a, b) =>
        b.count - a.count || String(a.code).localeCompare(String(b.code)),
    );
}
function sumRecords<T>(
  rows: T[],
  keys: readonly (keyof T)[],
): Record<string, number> {
  return Object.fromEntries(
    keys.map((key) => [
      key,
      rows.reduce((sum, row) => sum + Number(row[key]), 0),
    ]),
  );
}

export function deriveManagementSummary(
  snapshot: ManagementInsightsSnapshot,
  buildingId = "all",
) {
  const buildings = snapshot.buildings.filter(
    (b) => buildingId === "all" || b.id === buildingId,
  );
  const spaces: SummarySpace[] = buildings.flatMap((b) =>
    b.spaces.map((s) => ({ ...s, buildingId: b.id, buildingName: b.name })),
  );
  const statusCount = (status: InsightStatus) =>
    spaces.filter((s) => s.status === status).length;
  const occupied = statusCount("Occupied"),
    available = statusCount("Available"),
    reserved = statusCount("Reserved"),
    common = statusCount("Common"),
    unknown = statusCount("Unknown");
  const assignable = occupied + available + reserved,
    availableRows = spaces.filter((s) => s.status === "Available");
  const activity = sumRecords(
    buildings.map((b) => b.activity),
    ["inspections", "previous_inspections", "arrivals", "previous_arrivals"],
  ) as InsightActivity;
  const firstRecordedAt =
    buildings
      .map((b) => b.first_recorded_at)
      .filter((s): s is string => !!s)
      .sort((a, b) => Date.parse(a) - Date.parse(b))[0] || null;
  // An absence of events before a recent first observation is not a reliable
  // historical baseline. Never show invented growth against that empty window.
  const baselineAvailable =
    !!firstRecordedAt &&
    Date.parse(firstRecordedAt) <= Date.parse(snapshot.previous_since) &&
    buildings.every(
      (b) =>
        b.first_recorded_at !== null &&
        Date.parse(b.first_recorded_at) <= Date.parse(snapshot.previous_since),
    );
  const enquiryCounts = sumRecords(
    buildings.map((b) => b.enquiries),
    [
      "current",
      "previous",
      "new_backlog",
      "new_older_7d",
      "current_new",
      "current_contacted",
      "current_closed",
    ],
  );
  const oldestNew =
    buildings
      .map((b) => b.enquiries.oldest_new_at)
      .filter((s): s is string => !!s)
      .sort((a, b) => Date.parse(a) - Date.parse(b))[0] || null;
  const enquiries: InsightEnquiries = {
    ...(enquiryCounts as Omit<
      InsightEnquiries,
      "oldest_new_at" | "by_interest" | "by_referral"
    >),
    oldest_new_at: oldestNew,
    by_interest: mergeLabels(buildings.flatMap((b) => b.enquiries.by_interest)),
    by_referral: mergeLabels(buildings.flatMap((b) => b.enquiries.by_referral)),
  };
  const categories = new Map<string, CategoryInsight>();
  for (const s of spaces) {
    const key = s.category?.trim() || "Unclassified";
    const row = categories.get(key) || {
      category: key,
      total: 0,
      occupied: 0,
      available: 0,
      reserved: 0,
      common: 0,
      unknown: 0,
      assignable: 0,
      occupiedSpaceShare: null,
      area: recordedAreaMetrics([]),
      availableAreaSf: 0,
    };
    row.total++;
    row[
      s.status.toLowerCase() as
        "occupied" | "available" | "reserved" | "common" | "unknown"
    ]++;
    if (s.status === "Available" && s.area_sf !== null)
      row.availableAreaSf += s.area_sf;
    categories.set(key, row);
  }
  const categoryRows = [...categories.values()]
    .map((row) => {
      row.assignable = row.occupied + row.available + row.reserved;
      row.occupiedSpaceShare = occupiedSpaceShare(row.occupied, row.assignable);
      row.area = recordedAreaMetrics(
        spaces.filter(
          (space) =>
            (space.category?.trim() || "Unclassified") === row.category,
        ),
      );
      return row;
    })
    .sort(
      (a, b) =>
        b.available - a.available ||
        b.total - a.total ||
        a.category.localeCompare(b.category),
    );
  const dailyMap = new Map<string, InsightDaily>();
  for (const d of buildings.flatMap((b) => b.daily)) {
    const current = dailyMap.get(d.date) || {
      date: d.date,
      inspections: 0,
      arrivals: 0,
      enquiries: 0,
    };
    current.inspections += d.inspections;
    current.arrivals += d.arrivals;
    current.enquiries += d.enquiries;
    dailyMap.set(d.date, current);
  }
  return {
    generatedAt: snapshot.generated_at,
    since: snapshot.since,
    days: snapshot.days,
    modules: snapshot.modules,
    buildings,
    spaces,
    totalSpaces: spaces.length,
    occupied,
    available,
    reserved,
    common,
    unknown,
    assignable,
    occupiedSpaceShare: occupiedSpaceShare(occupied, assignable),
    area: recordedAreaMetrics(spaces),
    availableAreaSf: availableRows.reduce(
      (sum, s) => sum + (s.area_sf || 0),
      0,
    ),
    availableAreaKnown: availableRows.filter((s) => s.area_sf !== null).length,
    ...activity,
    previousInspections: activity.previous_inspections,
    previousArrivals: activity.previous_arrivals,
    firstRecordedAt,
    baselineAvailable,
    inspectionsChange:
      baselineAvailable && activity.previous_inspections > 0
        ? ((activity.inspections - activity.previous_inspections) /
            activity.previous_inspections) *
          100
        : null,
    activeSpaces: spaces.filter((s) => s.inspections > 0).length,
    availableInspections: availableRows.reduce(
      (sum, s) => sum + s.inspections,
      0,
    ),
    availableUnpublished: availableRows.filter((s) => !s.published).length,
    availableNoViewpoint: availableRows.filter((s) => !s.has_viewpoint).length,
    availableNoInspections: availableRows.filter((s) => s.inspections === 0)
      .length,
    enquiries,
    desks: sumRecords(
      buildings.map((b) => b.desks),
      ["total", "occupied", "available", "reserved", "unconfirmed"],
    ) as InsightDesks,
    equipment: sumRecords(
      buildings.map((b) => b.equipment),
      ["total", "approved", "published", "pending"],
    ) as InsightEquipment,
    categories: categoryRows,
    daily: [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    countries: mergeCodes(buildings.flatMap((b) => b.countries)),
    languages: mergeCodes(buildings.flatMap((b) => b.languages)),
  };
}
export type ManagementSummary = ReturnType<typeof deriveManagementSummary>;

function csvCell(value: unknown): string {
  let cell = value === null || value === undefined ? "" : String(value);
  if (/^[\s\uFEFF]*[=+\-@]/.test(cell)) cell = "'" + cell;
  return '"' + cell.replaceAll('"', '""') + '"';
}
export function buildManagementCsv(
  summary: ManagementSummary,
  translate: (label: string) => string = (label) => label,
): string {
  const rows: unknown[][] = [
    [
      "Property",
      "Snapshot at (UTC)",
      "Period start (UTC)",
      "Period (days)",
      "Space number",
      "Space name",
      "Category",
      "Current status",
      "Recorded area (sq ft)",
      "Area measurement basis",
      "Space selections (selected period)",
      "Virtual-tour arrivals (selected period)",
      "Inquiry submissions (selected period)",
      "On public experience",
      "Saved destination",
    ].map(translate),
  ];
  for (const s of summary.spaces)
    rows.push([
      s.buildingName,
      new Date(summary.generatedAt).toISOString(),
      new Date(summary.since).toISOString(),
      summary.days,
      s.number,
      s.name,
      translate(s.category || ""),
      translate(s.status),
      s.area_sf,
      translate("Recorded room area; rentable basis unverified"),
      summary.modules.visits ? s.inspections : null,
      summary.modules.visits ? s.arrivals : null,
      summary.modules.enquiries ? s.enquiries_period : null,
      translate(s.published ? "Yes" : "No"),
      translate(s.has_viewpoint ? "Yes" : "No"),
    ]);
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
