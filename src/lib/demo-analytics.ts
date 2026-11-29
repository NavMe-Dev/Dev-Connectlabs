// Presentation-only example data. This module intentionally has no client,
// storage, network, analytics tracker, clock or production-data dependency.
export type DemoDays = 7 | 30 | 90;
export type DemoDaily = {
  date: string;
  inspections: number;
  arrivals: number;
  enquiries: number;
};
export type DemoCategory = {
  name: string;
  occupied: number;
  available: number;
  reserved: number;
  common: number;
  unknown: number;
  total: number;
};
export type DemoInventory = Omit<DemoCategory, "name"> & {
  assignable: number;
  occupiedSpaceShare: number | null;
};
export type DemoAudience = {
  code: string | null;
  label: string;
  count: number;
};
export const DEMO_REPORTING_AT = "2026-11-23T00:00:00.000Z";
export const DEMO_PROPERTIES = Object.freeze([
  Object.freeze({ id: "demo-harbor", name: "Harbor Research Campus" }),
  Object.freeze({ id: "demo-juniper", name: "Juniper Innovation Centre" }),
  Object.freeze({ id: "demo-cedar", name: "Cedar Life Sciences Hub" }),
]);

const dayMs = 86_400_000;
const until = Date.parse(DEMO_REPORTING_AT);
const categoryNames = [
  "Labs",
  "Offices",
  "Shared workspaces",
  "Amenities",
  "Support / circulation",
];
// Each category tuple: occupied, available, reserved, common, unknown.
const propertyDefinitions = [
  {
    ...DEMO_PROPERTIES[0],
    base: 54,
    growth: 43,
    seed: 2,
    categories: [
      [24, 10, 5, 0, 1],
      [18, 4, 2, 0, 0],
      [3, 3, 1, 0, 0],
      [0, 0, 0, 14, 0],
      [0, 0, 0, 9, 1],
    ],
    published: 82,
    destinationSaved: 79,
    ready: 70,
    countryWeights: [48, 18, 11, 8, 6, 9],
    languageWeights: [60, 15, 8, 6, 5, 6],
  },
  {
    ...DEMO_PROPERTIES[1],
    base: 41,
    growth: 31,
    seed: 5,
    categories: [
      [16, 7, 3, 0, 1],
      [22, 5, 1, 0, 0],
      [4, 8, 2, 0, 0],
      [0, 0, 0, 10, 0],
      [0, 0, 0, 8, 2],
    ],
    published: 75,
    destinationSaved: 68,
    ready: 61,
    countryWeights: [34, 27, 12, 9, 8, 10],
    languageWeights: [51, 20, 9, 7, 6, 7],
  },
  {
    ...DEMO_PROPERTIES[2],
    base: 28,
    growth: 21,
    seed: 8,
    categories: [
      [12, 3, 2, 0, 0],
      [9, 5, 1, 0, 0],
      [5, 7, 2, 0, 0],
      [0, 0, 0, 7, 0],
      [0, 0, 0, 6, 1],
    ],
    published: 49,
    destinationSaved: 48,
    ready: 43,
    countryWeights: [51, 15, 8, 7, 7, 12],
    languageWeights: [65, 11, 7, 5, 4, 8],
  },
];
const countries = [
  { code: "US", label: "United States" },
  { code: "IN", label: "India" },
  { code: "GB", label: "United Kingdom" },
  { code: "DE", label: "Germany" },
  { code: "CA", label: "Canada" },
  { code: null, label: "Unknown" },
];
const languages = [
  { code: "en", label: "English" },
  { code: "es", label: "Spanish" },
  { code: "fr", label: "French" },
  { code: "pt", label: "Portuguese" },
  { code: "zh-CN", label: "Chinese (Simplified)" },
  { code: null, label: "Unknown" },
];
type PeriodDay = DemoDaily & {
  new: number;
  contacted: number;
  closed: number;
  ageDays: number;
};
function timeline(property: (typeof propertyDefinitions)[number]): PeriodDay[] {
  return Array.from({ length: 180 }, (_, index) => {
    const at = until - (180 - index) * dayMs;
    const weekday = new Date(at).getUTCDay();
    const weekly = [0.49, 1.08, 1.18, 1.12, 1.16, 0.93, 0.57][weekday];
    const seasonal = ((index * 7 + property.seed) % 17) - 8;
    const campaign = index >= 150 && index <= 162 ? 19 : 0;
    const inspections = Math.max(
      1,
      Math.round(
        (property.base +
          (index * property.growth) / 180 +
          seasonal +
          campaign) *
          weekly,
      ),
    );
    // Independently illustrated event streams. These are not linked people or
    // a conversion funnel, even when some values happen to correlate.
    const arrivals = Math.max(
      1,
      Math.round(inspections * 0.46 + ((index + property.seed) % 9) - 4),
    );
    const enquiries = Math.max(
      0,
      Math.floor(inspections / 28) + (index % 11 === property.seed ? 2 : 0),
    );
    const ageDays = 179 - index;
    const newCount =
      ageDays < 4
        ? Math.ceil(enquiries / 2)
        : ageDays % (17 + property.seed) === 8 && enquiries
          ? 1
          : 0;
    const contacted =
      ageDays < 35 ? Math.ceil((enquiries - newCount) * 0.67) : 0;
    return {
      date: new Date(at).toISOString().slice(0, 10),
      inspections,
      arrivals,
      enquiries,
      new: newCount,
      contacted,
      closed: enquiries - newCount - contacted,
      ageDays,
    };
  });
}
function categoryRows(
  definition: (typeof propertyDefinitions)[number],
): DemoCategory[] {
  return definition.categories.map(
    ([occupied, available, reserved, common, unknown], index) => ({
      name: categoryNames[index],
      occupied,
      available,
      reserved,
      common,
      unknown,
      total: occupied + available + reserved + common + unknown,
    }),
  );
}
function inventory(rows: DemoCategory[]): DemoInventory {
  const totals = rows.reduce(
    (sum, row) => ({
      occupied: sum.occupied + row.occupied,
      available: sum.available + row.available,
      reserved: sum.reserved + row.reserved,
      common: sum.common + row.common,
      unknown: sum.unknown + row.unknown,
      total: sum.total + row.total,
    }),
    { occupied: 0, available: 0, reserved: 0, common: 0, unknown: 0, total: 0 },
  );
  const assignable = totals.occupied + totals.available + totals.reserved;
  return {
    ...totals,
    assignable,
    occupiedSpaceShare: assignable
      ? (totals.occupied / assignable) * 100
      : null,
  };
}
function total(
  rows: DemoDaily[],
  key: "inspections" | "arrivals" | "enquiries",
) {
  return rows.reduce((sum, row) => sum + row[key], 0);
}
function allocateAudience(
  count: number,
  labels: typeof countries,
  weights: number[],
): DemoAudience[] {
  const weight = weights.reduce((sum, value) => sum + value, 0);
  const raw = weights.map((value) => (count * value) / weight);
  const buckets = raw.map(Math.floor);
  const remaining = count - buckets.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, remainder: value - buckets[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let index = 0; index < remaining; index++) buckets[order[index].index]++;
  return labels.map((label, index) => ({ ...label, count: buckets[index] }));
}
function mergeDaily(rows: PeriodDay[][]): DemoDaily[] {
  const result = new Map<string, DemoDaily>();
  for (const day of rows.flat()) {
    const current = result.get(day.date) || {
      date: day.date,
      inspections: 0,
      arrivals: 0,
      enquiries: 0,
    };
    current.inspections += day.inspections;
    current.arrivals += day.arrivals;
    current.enquiries += day.enquiries;
    result.set(day.date, current);
  }
  return [...result.values()].sort((a, b) => a.date.localeCompare(b.date));
}
function mergeAudience(rows: DemoAudience[][]): DemoAudience[] {
  const result = new Map<string | null, DemoAudience>();
  for (const row of rows.flat()) {
    const current = result.get(row.code) || { ...row, count: 0 };
    current.count += row.count;
    result.set(row.code, current);
  }
  return [...result.values()].sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label),
  );
}

export function deriveDemoAnalytics({
  days = 30,
  propertyId = "all",
}: { days?: DemoDays; propertyId?: string } = {}) {
  if (![7, 30, 90].includes(days))
    throw new Error("Choose a 7, 30 or 90 day demonstration period.");
  if (
    propertyId !== "all" &&
    !DEMO_PROPERTIES.some((property) => property.id === propertyId)
  )
    throw new Error("Choose a demonstration property.");
  const selected = propertyDefinitions
    .filter((property) => propertyId === "all" || property.id === propertyId)
    .map((property) => {
      const history = timeline(property),
        current = history.slice(-days),
        previous = history.slice(-days * 2, -days);
      const categories = categoryRows(property);
      return {
        ...property,
        categories,
        inventory: inventory(categories),
        history,
        current,
        previous,
        inspections: total(current, "inspections"),
        arrivals: total(current, "arrivals"),
        enquiries: total(current, "enquiries"),
      };
    });
  const daily = mergeDaily(selected.map((property) => property.current));
  const previousDaily = mergeDaily(
    selected.map((property) => property.previous),
  );
  const categories = categoryNames.map((name) => {
    const matching = selected.flatMap((property) =>
      property.categories.filter((row) => row.name === name),
    );
    const {
      assignable: _assignable,
      occupiedSpaceShare: _rate,
      ...counts
    } = inventory(matching);
    return { name, ...counts };
  });
  const current = selected.flatMap((property) => property.current),
    all = selected.flatMap((property) => property.history);
  const newRows = all.filter((row) => row.new > 0);
  const aging = [
    {
      label: "0–7 days",
      count: newRows
        .filter((row) => row.ageDays <= 7)
        .reduce((sum, row) => sum + row.new, 0),
    },
    {
      label: "8–14 days",
      count: newRows
        .filter((row) => row.ageDays > 7 && row.ageDays <= 14)
        .reduce((sum, row) => sum + row.new, 0),
    },
    {
      label: "15–30 days",
      count: newRows
        .filter((row) => row.ageDays > 14 && row.ageDays <= 30)
        .reduce((sum, row) => sum + row.new, 0),
    },
    {
      label: "31+ days",
      count: newRows
        .filter((row) => row.ageDays > 30)
        .reduce((sum, row) => sum + row.new, 0),
    },
  ];
  const previousInspections = total(previousDaily, "inspections"),
    inspections = total(daily, "inspections");
  const resultInventory = inventory(categories);
  const published = selected.reduce(
      (sum, property) => sum + property.published,
      0,
    ),
    destinationSaved = selected.reduce(
      (sum, property) => sum + property.destinationSaved,
      0,
    ),
    ready = selected.reduce((sum, property) => sum + property.ready, 0);
  return {
    reportingAt: DEMO_REPORTING_AT,
    period: {
      days,
      since: new Date(until - days * dayMs).toISOString(),
      until: DEMO_REPORTING_AT,
      previousSince: new Date(until - days * 2 * dayMs).toISOString(),
    },
    totals: {
      inspections,
      arrivals: total(daily, "arrivals"),
      enquiries: total(daily, "enquiries"),
      previousInspections,
      previousArrivals: total(previousDaily, "arrivals"),
      previousEnquiries: total(previousDaily, "enquiries"),
      inspectionChangePct: previousInspections
        ? ((inspections - previousInspections) / previousInspections) * 100
        : null,
    },
    inventory: resultInventory,
    categories,
    daily,
    previousDaily,
    enquiries: {
      new: current.reduce((sum, row) => sum + row.new, 0),
      contacted: current.reduce((sum, row) => sum + row.contacted, 0),
      closed: current.reduce((sum, row) => sum + row.closed, 0),
      total: total(daily, "enquiries"),
      newBacklog: aging.reduce((sum, row) => sum + row.count, 0),
      newOlder7d: aging.slice(1).reduce((sum, row) => sum + row.count, 0),
      aging,
    },
    readiness: {
      total: resultInventory.total,
      published,
      unpublished: resultInventory.total - published,
      destinationSaved,
      destinationMissing: resultInventory.total - destinationSaved,
      ready,
      publishedWithoutDestination: published - ready,
    },
    countries: mergeAudience(
      selected.map((property) =>
        allocateAudience(
          property.inspections,
          countries,
          property.countryWeights,
        ),
      ),
    ),
    languages: mergeAudience(
      selected.map((property) =>
        allocateAudience(
          property.inspections,
          languages,
          property.languageWeights,
        ),
      ),
    ),
    properties: selected.map((property) => ({
      id: property.id,
      name: property.name,
      inspections: property.inspections,
      arrivals: property.arrivals,
      enquiries: property.enquiries,
      inventory: property.inventory,
    })),
  };
}
export type DemoAnalytics = ReturnType<typeof deriveDemoAnalytics>;
