import { describe, expect, it, vi } from "vitest";
vi.mock("./client", () => ({ client: vi.fn() }));
import {
  buildManagementCsv,
  deriveManagementSummary,
  parseManagementInsights,
  type InsightBuilding,
  type InsightSpace,
  type ManagementInsightsSnapshot,
} from "./management-insights";

function space(
  status: InsightSpace["status"],
  extra: Partial<InsightSpace> = {},
): InsightSpace {
  return {
    id: crypto.randomUUID(),
    number: "101",
    name: "Lab",
    category: "Lab",
    type: "Lab",
    status,
    area_sf: null,
    published: true,
    has_viewpoint: true,
    inspections: 0,
    previous_inspections: 0,
    arrivals: 0,
    previous_arrivals: 0,
    enquiries_period: 0,
    ...extra,
  };
}
function building(extra: Partial<InsightBuilding> = {}): InsightBuilding {
  return {
    id: "pearl",
    name: "Pearl",
    first_recorded_at: "2026-11-22T11:45:00Z",
    activity: {
      inspections: 12,
      previous_inspections: 0,
      arrivals: 3,
      previous_arrivals: 0,
    },
    spaces: [],
    desks: {
      total: 44,
      occupied: 15,
      available: 29,
      reserved: 0,
      unconfirmed: 0,
    },
    equipment: { total: 4, approved: 3, published: 2, pending: 1 },
    enquiries: {
      current: 0,
      previous: 2,
      new_backlog: 2,
      new_older_7d: 2,
      oldest_new_at: "2026-11-11T12:00:00Z",
      current_new: 0,
      current_contacted: 0,
      current_closed: 0,
      by_interest: [],
      by_referral: [],
    },
    daily: [{ date: "2026-11-23", inspections: 12, arrivals: 3, enquiries: 0 }],
    countries: [
      { code: "IN", count: 8 },
      { code: null, count: 4 },
    ],
    languages: [{ code: "en", count: 12 }],
    ...extra,
  };
}
function snapshot(buildings = [building()]): ManagementInsightsSnapshot {
  return {
    generated_at: "2026-11-23T14:00:00Z",
    days: 7,
    since: "2026-11-16T14:00:00Z",
    previous_since: "2026-11-09T14:00:00Z",
    first_recorded_at: "2026-11-22T11:45:00Z",
    modules: { equipment: true, desks: true, enquiries: true, visits: true },
    buildings,
  };
}

describe("management insights", () => {
  it("uses only assignable statuses in occupancy, preserving common and unknown counts", () => {
    const rooms = [
      ...Array.from({ length: 27 }, () => space("Occupied")),
      ...Array.from({ length: 13 }, () => space("Available")),
      ...Array.from({ length: 9 }, () => space("Reserved")),
      ...Array.from({ length: 27 }, () => space("Common")),
      space("Unknown"),
    ];
    const s = deriveManagementSummary(snapshot([building({ spaces: rooms })]));
    expect(s).toMatchObject({
      totalSpaces: 77,
      assignable: 49,
      occupied: 27,
      available: 13,
      reserved: 9,
      common: 27,
      unknown: 1,
    });
    expect(s.occupiedSpaceShare).toBeCloseTo(55.102, 3);
    expect(s.categories[0].occupiedSpaceShare).toBeCloseTo(55.102, 3);
    expect(
      deriveManagementSummary(
        snapshot([building({ spaces: [space("Common"), space("Unknown")] })]),
      ).occupiedSpaceShare,
    ).toBeNull();
  });

  it("keeps current backlog independent of period submissions and counts known area coverage", () => {
    const s = deriveManagementSummary(
      snapshot([
        building({
          spaces: [
            space("Available", { area_sf: 100, inspections: 8 }),
            space("Available", { published: false, has_viewpoint: false }),
            space("Occupied", { area_sf: 900 }),
          ],
        }),
      ]),
    );
    expect(s.enquiries).toMatchObject({
      current: 0,
      new_backlog: 2,
      new_older_7d: 2,
    });
    expect(s).toMatchObject({
      availableAreaSf: 100,
      availableAreaKnown: 1,
      availableInspections: 8,
      availableUnpublished: 1,
      availableNoViewpoint: 1,
      availableNoInspections: 1,
    });
    // Building events can include rooms archived since the event; do not discard them.
    expect(s.inspections).toBe(12);
    expect(s.spaces.reduce((n, r) => n + r.inspections, 0)).toBe(8);
  });

  it("aggregates recorded area by sums across unequal properties and categories", () => {
    const first = building({
      spaces: [
        space("Occupied", { area_sf: 900 }),
        space("Available", { area_sf: 100 }),
      ],
    });
    const second = building({
      id: "small",
      spaces: [
        space("Occupied", { area_sf: 10, category: "Office" }),
        space("Reserved", { area_sf: 90, category: "Office" }),
      ],
    });
    const report = deriveManagementSummary(snapshot([first, second]));
    expect(report.occupiedSpaceShare).toBe(50);
    expect(report.area).toMatchObject({
      occupiedSf: 910,
      availableSf: 100,
      reservedSf: 90,
      classifiedSf: 1100,
      knownAreaSpaces: 4,
      missingAreaSpaces: 0,
      unknownStatusSpaces: 0,
    });
    expect(report.area.occupiedShare).toBeCloseTo((910 / 1100) * 100);
    expect(
      report.categories.find((row) => row.category === "Lab")?.area
        .occupiedShare,
    ).toBe(90);
    expect(
      report.categories.find((row) => row.category === "Office")?.area
        .occupiedShare,
    ).toBe(10);
    expect(report).not.toHaveProperty("occupancyRate");
  });

  it("withholds area share when any non-common inventory has unknown status or missing area", () => {
    const report = deriveManagementSummary(
      snapshot([
        building({
          spaces: [
            space("Occupied", { area_sf: 900 }),
            space("Available"),
            space("Unknown", { area_sf: 500 }),
            space("Common"),
          ],
        }),
      ]),
    );
    expect(report.area).toMatchObject({
      knownAreaSpaces: 1,
      missingAreaSpaces: 1,
      unknownStatusSpaces: 1,
      occupiedShare: null,
    });
    expect(
      report.area.knownAreaSpaces +
        report.area.missingAreaSpaces +
        report.area.unknownStatusSpaces,
    ).toBe(report.totalSpaces - report.common);
    expect(report.categories[0].area.occupiedShare).toBeNull();
  });

  it("does not invent growth from a recent, empty, or mixed-property baseline", () => {
    expect(deriveManagementSummary(snapshot()).inspectionsChange).toBeNull();
    const old = building({
      first_recorded_at: "2026-08-01T00:00:00Z",
      activity: {
        inspections: 12,
        previous_inspections: 8,
        arrivals: 3,
        previous_arrivals: 2,
      },
    });
    expect(deriveManagementSummary(snapshot([old])).inspectionsChange).toBe(50);
    expect(deriveManagementSummary(snapshot([old])).previousInspections).toBe(
      8,
    );
    expect(
      deriveManagementSummary(snapshot([old, building({ id: "new" })]))
        .inspectionsChange,
    ).toBeNull();
    expect(
      deriveManagementSummary(
        snapshot([old, building({ id: "empty", first_recorded_at: null })]),
      ).inspectionsChange,
    ).toBeNull();
    old.activity.previous_inspections = 0;
    expect(
      deriveManagementSummary(snapshot([old])).inspectionsChange,
    ).toBeNull();
  });

  it("filters every aggregate by the selected property and merges dates and origins", () => {
    const a = building({
      spaces: [space("Available")],
      enquiries: {
        ...building().enquiries,
        by_interest: [{ label: "Lab", count: 2 }],
      },
    });
    const b = building({
      id: "other",
      name: "Other",
      spaces: [space("Occupied")],
      countries: [{ code: "IN", count: 2 }],
      enquiries: {
        ...building().enquiries,
        by_interest: [{ label: "Lab", count: 1 }],
        oldest_new_at: "2026-11-10T12:00:00Z",
      },
    });
    const all = deriveManagementSummary(snapshot([a, b]));
    expect(all.inspections).toBe(24);
    expect(all.daily).toEqual([
      { date: "2026-11-23", inspections: 24, arrivals: 6, enquiries: 0 },
    ]);
    expect(all.countries[0]).toEqual({ code: "IN", count: 10 });
    expect(all.enquiries.by_interest).toEqual([{ label: "Lab", count: 3 }]);
    expect(all.enquiries.oldest_new_at).toBe("2026-11-10T12:00:00Z");
    expect(deriveManagementSummary(snapshot([a, b]), "other")).toMatchObject({
      totalSpaces: 1,
      occupied: 1,
      available: 0,
      inspections: 12,
      desks: { available: 29 },
    });
    expect(deriveManagementSummary(snapshot([a, b]), "revoked")).toMatchObject({
      totalSpaces: 0,
      occupiedSpaceShare: null,
      inspections: 0,
      baselineAvailable: false,
    });
  });

  it("strictly verifies the selected range and rejects malformed counts rather than showing plausible totals", () => {
    expect(parseManagementInsights(snapshot(), 7)).toEqual(snapshot());
    expect(() => parseManagementInsights(snapshot(), 30)).toThrow(/verified/);
    for (const value of [-1, 1.5, "12", null, Number.MAX_SAFE_INTEGER + 1]) {
      const invalid = snapshot();
      (invalid.buildings[0].activity as Record<string, unknown>).inspections =
        value;
      expect(() => parseManagementInsights(invalid)).toThrow(/verified/);
    }
    const invalid = snapshot([
      building({ spaces: [space("Available", { area_sf: 0 })] }),
    ]);
    expect(() => parseManagementInsights(invalid)).toThrow(/verified/);
    expect(() =>
      parseManagementInsights({ ...snapshot(), generated_at: "yesterday" }),
    ).toThrow(/verified/);
    // The parser copies only approved projection fields.
    const raw = { ...snapshot(), contact_email: "private@example.com" };
    expect(parseManagementInsights(raw)).not.toHaveProperty("contact_email");
  });

  it("rejects inverted or unequal reporting periods instead of comparing mismatched windows", () => {
    for (const extra of [
      { since: "2026-11-24T14:00:00Z" },
      { since: "2026-11-16T13:00:00Z" },
      { previous_since: "2026-11-09T13:00:00Z" },
      { previous_since: "2026-11-17T14:00:00Z" },
      { generated_at: "2026-11-23T15:00:00Z" },
    ])
      expect(() =>
        parseManagementInsights({ ...snapshot(), ...extra }),
      ).toThrow(/verified/);
  });

  it("localizes CSV labels while preserving names, raw measures and spreadsheet escaping", () => {
    const report = deriveManagementSummary(
      snapshot([
        building({
          name: "Pearl",
          spaces: [
            space("Available", { name: "Private space", inspections: 1234 }),
          ],
        }),
      ]),
    );
    const labels: Record<string, string> = {
      Property: "العقار",
      Available: "متاح",
      Lab: "مختبر",
      Yes: "نعم",
    };
    const csv = buildManagementCsv(report, (label) => labels[label] || label);
    expect(csv.split("\r\n")[0]).toMatch(/^"العقار",/);
    expect(csv).toContain('"متاح"');
    expect(csv).toContain('"مختبر"');
    expect(csv).toContain('"نعم"');
    expect(csv).toContain('"Pearl"');
    expect(csv).toContain('"Private space"');
    expect(csv).toContain('"1234"');
    expect(csv).toContain('"Space selections (selected period)"');
    expect(csv).toContain('"Virtual-tour arrivals (selected period)"');
    expect(csv).toContain('"Inquiry submissions (selected period)"');
    expect(csv).toContain('"Recorded area (sq ft)"');
    expect(csv).toContain('"Recorded room area; rentable basis unverified"');
    expect(buildManagementCsv(report, () => "=formula")).toContain(
      '"\'=formula"',
    );
  });

  it("exports only selected-property space facts and neutralizes spreadsheet formulas", () => {
    const a = building({
      name: '=HYPERLINK("https://example.com")',
      spaces: [
        space("Available", {
          number: "\t+10",
          name: 'A, "B"\nC',
          category: "@formula",
        }),
      ],
    });
    const b = building({
      id: "other",
      name: "Hidden property",
      spaces: [space("Occupied")],
    });
    const csv = buildManagementCsv(
      deriveManagementSummary(snapshot([a, b]), "pearl"),
    );
    expect(csv).toContain('"\'=HYPERLINK(""https://example.com"")"');
    expect(csv).toContain('"\'\t+10"');
    expect(csv).toContain('"\'@formula"');
    expect(csv).toContain('"A, ""B""\nC"');
    expect(csv).not.toContain("Hidden property");
    expect(csv).not.toMatch(
      /contact_email|session_key|monthly_rent|private@example/,
    );
    expect(csv).toContain('"2026-11-23T14:00:00.000Z"');
    expect(csv).toContain('"2026-11-16T14:00:00.000Z"');
    const noModules = snapshot([
      building({
        spaces: [
          space("Available", {
            inspections: 88,
            arrivals: 77,
            enquiries_period: 66,
          }),
        ],
      }),
    ]);
    noModules.modules.visits = false;
    noModules.modules.enquiries = false;
    const unavailable = buildManagementCsv(deriveManagementSummary(noModules));
    expect(unavailable).not.toMatch(/"88"|"77"|"66"/);
  });
});
