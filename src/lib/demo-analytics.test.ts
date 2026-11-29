import { describe, expect, it } from "vitest";
import {
  DEMO_PROPERTIES,
  DEMO_REPORTING_AT,
  deriveDemoAnalytics,
  type DemoDays,
} from "./demo-analytics";

const dayMs = 86_400_000;
describe("isolated demonstration analytics", () => {
  it("uses reproducible fictional properties with no dependence on the current clock", () => {
    const first = deriveDemoAnalytics();
    expect(deriveDemoAnalytics()).toEqual(first);
    expect(first.reportingAt).toBe(DEMO_REPORTING_AT);
    expect(first.properties.map(({ id, name }) => ({ id, name }))).toEqual(
      DEMO_PROPERTIES,
    );
    expect(
      first.properties.every((property) => property.id.startsWith("demo-")),
    ).toBe(true);
    expect(first.inventory).toMatchObject({
      total: 244,
      occupied: 113,
      available: 52,
      reserved: 19,
      common: 54,
      unknown: 6,
      assignable: 184,
    });
    expect(first.inventory.occupiedSpaceShare).toBeCloseTo((113 / 184) * 100);
  });

  for (const days of [7, 30, 90] as const) {
    it(`keeps ${days} complete UTC days separate from an equally sized preceding period`, () => {
      const result = deriveDemoAnalytics({ days });
      expect(result.daily).toHaveLength(days);
      expect(result.previousDaily).toHaveLength(days);
      expect(
        Date.parse(result.period.until) - Date.parse(result.period.since),
      ).toBe(days * dayMs);
      expect(
        Date.parse(result.period.since) -
          Date.parse(result.period.previousSince),
      ).toBe(days * dayMs);
      expect(result.daily[0].date).toBe(result.period.since.slice(0, 10));
      expect(Date.parse(result.daily.at(-1)!.date) + dayMs).toBe(
        Date.parse(result.period.until),
      );
      expect(Date.parse(result.previousDaily.at(-1)!.date) + dayMs).toBe(
        Date.parse(result.period.since),
      );
      const dates = [...result.previousDaily, ...result.daily].map(
        (row) => row.date,
      );
      expect(new Set(dates).size).toBe(days * 2);
      for (const metric of ["inspections", "arrivals", "enquiries"] as const) {
        expect(result.daily.reduce((sum, row) => sum + row[metric], 0)).toBe(
          result.totals[metric],
        );
      }
      expect(
        result.previousDaily.reduce((sum, row) => sum + row.inspections, 0),
      ).toBe(result.totals.previousInspections);
      expect(
        result.previousDaily.reduce((sum, row) => sum + row.arrivals, 0),
      ).toBe(result.totals.previousArrivals);
      expect(
        result.previousDaily.reduce((sum, row) => sum + row.enquiries, 0),
      ).toBe(result.totals.previousEnquiries);
      expect(result.totals.inspectionChangePct).toBeCloseTo(
        ((result.totals.inspections - result.totals.previousInspections) /
          result.totals.previousInspections) *
          100,
      );
    });

    it(`reconciles all ${days}-day charts and property filters to the same totals`, () => {
      const result = deriveDemoAnalytics({ days });
      const propertyResults = DEMO_PROPERTIES.map((property) =>
        deriveDemoAnalytics({ days, propertyId: property.id }),
      );
      for (const metric of ["inspections", "arrivals", "enquiries"] as const) {
        expect(
          propertyResults.reduce((sum, row) => sum + row.totals[metric], 0),
        ).toBe(result.totals[metric]);
        expect(
          result.properties.reduce((sum, row) => sum + row[metric], 0),
        ).toBe(result.totals[metric]);
      }
      for (const audience of ["countries", "languages"] as const) {
        expect(result[audience].reduce((sum, row) => sum + row.count, 0)).toBe(
          result.totals.inspections,
        );
        for (const bucket of result[audience])
          expect(
            propertyResults.reduce(
              (sum, row) =>
                sum +
                (row[audience].find((value) => value.code === bucket.code)
                  ?.count || 0),
              0,
            ),
          ).toBe(bucket.count);
      }
      for (const report of [result, ...propertyResults]) {
        for (const row of report.categories)
          expect(row.total).toBe(
            row.occupied +
              row.available +
              row.reserved +
              row.common +
              row.unknown,
          );
        expect(report.categories.reduce((sum, row) => sum + row.total, 0)).toBe(
          report.inventory.total,
        );
        expect(report.readiness.published + report.readiness.unpublished).toBe(
          report.inventory.total,
        );
        expect(
          report.readiness.destinationSaved +
            report.readiness.destinationMissing,
        ).toBe(report.inventory.total);
        expect(
          report.readiness.ready + report.readiness.publishedWithoutDestination,
        ).toBe(report.readiness.published);
        expect(report.readiness.ready).toBeLessThanOrEqual(
          report.readiness.destinationSaved,
        );
        expect(
          report.enquiries.new +
            report.enquiries.contacted +
            report.enquiries.closed,
        ).toBe(report.enquiries.total);
        expect(report.enquiries.total).toBe(report.totals.enquiries);
        expect(
          report.enquiries.aging.reduce((sum, row) => sum + row.count, 0),
        ).toBe(report.enquiries.newBacklog);
        expect(report.enquiries.newOlder7d).toBeLessThanOrEqual(
          report.enquiries.newBacklog,
        );
      }
    });
  }

  it("keeps current capacity, readiness and backlog unchanged when the event period changes", () => {
    const week = deriveDemoAnalytics({ days: 7 }),
      month = deriveDemoAnalytics({ days: 30 }),
      quarter = deriveDemoAnalytics({ days: 90 });
    for (const report of [month, quarter]) {
      expect(report.inventory).toEqual(week.inventory);
      expect(report.readiness).toEqual(week.readiness);
      expect(report.enquiries.newBacklog).toBe(week.enquiries.newBacklog);
      expect(report.enquiries.newOlder7d).toBe(week.enquiries.newOlder7d);
      expect(report.enquiries.aging).toEqual(week.enquiries.aging);
    }
    expect(week.totals.inspections).toBeLessThan(month.totals.inspections);
    expect(month.totals.inspections).toBeLessThan(quarter.totals.inspections);
    expect(week.enquiries.new).toBeLessThanOrEqual(week.enquiries.newBacklog);
    expect(week.enquiries.newOlder7d).toBeGreaterThan(0);
  });

  it("returns independent values and rejects properties outside the demonstration catalogue", () => {
    const original = deriveDemoAnalytics();
    const altered = deriveDemoAnalytics();
    altered.daily[0].inspections = -100;
    altered.inventory.occupied = -100;
    altered.categories[0].occupied = -100;
    altered.countries[0].count = -100;
    altered.properties[0].name = DEMO_PROPERTIES[1].name;
    expect(deriveDemoAnalytics()).toEqual(original);
    expect(() => deriveDemoAnalytics({ days: 1 as DemoDays })).toThrow(
      /demonstration period/,
    );
    expect(() =>
      deriveDemoAnalytics({ propertyId: "real-production-property-id" }),
    ).toThrow(/demonstration property/);
  });
});
