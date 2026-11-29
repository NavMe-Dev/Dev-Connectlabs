import { describe, expect, it } from "vitest";
import {
  filterAnalyticsSpaces,
  summarizeAnalytics,
  type CountryVisits,
  type SpaceVisits,
} from "./space-analytics";

const spaces = [
  {
    space_id: "lab-7",
    office_number: "L-7",
    name: "Core Lab",
    inspections: 9,
    visits: 8,
    countries: [
      { country: null, inspections: 4, visits: 2 },
      { country: "US", inspections: 2, visits: 4 },
      { country: "IN", inspections: 2, visits: 1 },
      { country: "CA", inspections: 1, visits: 1 },
    ],
  },
  {
    space_id: "lab-3",
    office_number: "L-3",
    name: null,
    inspections: 4,
    visits: 3,
    countries: [
      { country: "US", inspections: 2, visits: 1 },
      { country: "GB", inspections: 2, visits: 1 },
      { country: "FR", inspections: 0, visits: 1 },
    ],
  },
  {
    space_id: "lab-4",
    office_number: "L-4",
    name: null,
    inspections: 0,
    visits: 3,
    countries: [
      { country: "US", inspections: 0, visits: 2 },
      { country: "FR", inspections: 0, visits: 1 },
    ],
  },
] satisfies (SpaceVisits & {
  visits: number;
  countries: (CountryVisits & { visits: number })[];
})[];

describe("space analytics dashboard data", () => {
  it("aggregates inspections across spaces and ranks ties by country code", () => {
    expect(summarizeAnalytics(spaces)).toEqual({
      inspections: 13,
      activeSpaces: 2,
      countries: [
        { country: "US", inspections: 4 },
        { country: null, inspections: 4 },
        { country: "GB", inspections: 2 },
        { country: "IN", inspections: 2 },
        { country: "CA", inspections: 1 },
      ],
      languages: [{ language: null, inspections: 13 }],
    });
    expect(spaces[0].countries[1].inspections).toBe(2);
  });

  it("filters by inspection origin and hides arrival-only countries from breakdowns", () => {
    const allSpaces = filterAnalyticsSpaces(spaces);
    expect(allSpaces.map((space) => space.space_id)).toEqual([
      "lab-7",
      "lab-3",
      "lab-4",
    ]);
    expect(
      allSpaces.map((space) => space.countries.map((entry) => entry.country)),
    ).toEqual([[null, "IN", "US", "CA"], ["GB", "US"], []]);
    expect(filterAnalyticsSpaces(spaces, { country: "FR" })).toEqual([]);
    expect(
      filterAnalyticsSpaces(spaces, { country: "US" }).map(
        (space) => space.space_id,
      ),
    ).toEqual(["lab-7", "lab-3"]);
    expect(
      summarizeAnalytics(filterAnalyticsSpaces(spaces, { country: "unknown" })),
    ).toEqual({
      inspections: 4,
      activeSpaces: 1,
      countries: [{ country: null, inspections: 4 }],
      languages: [{ language: null, inspections: 4 }],
    });
    expect(filterAnalyticsSpaces(spaces, { country: "DE" })).toEqual([]);
  });

  it("keeps zero-inspection spaces when requested without counting unrelated countries", () => {
    const filtered = filterAnalyticsSpaces(spaces, {
      country: "US",
      includeUninspected: true,
    });
    expect(
      filtered.map(({ space_id, inspections }) => [space_id, inspections]),
    ).toEqual([
      ["lab-7", 2],
      ["lab-3", 2],
      ["lab-4", 0],
    ]);
    expect(filtered[2].countries).toEqual([]);
    expect(summarizeAnalytics(filtered)).toEqual({
      inspections: 4,
      activeSpaces: 2,
      countries: [{ country: "US", inspections: 4 }],
      languages: [{ language: null, inspections: 4 }],
    });
  });

  it("ranks recorded languages first and filters the combined country and language buckets", () => {
    const room = {
      ...spaces[0],
      inspection_breakdown: [
        { country: "US", language: "en", inspections: 3 },
        { country: "US", language: "es", inspections: 2 },
        { country: "IN", language: "en", inspections: 2 },
        { country: null, language: null, inspections: 2 },
      ],
    };
    const report = [room, spaces[1]];
    expect(summarizeAnalytics(report).languages).toEqual([
      { language: "en", inspections: 5 },
      { language: "es", inspections: 2 },
      { language: null, inspections: 6 },
    ]);
    expect(
      filterAnalyticsSpaces(report, { country: "IN", language: "es" }),
    ).toEqual([]);
    expect(
      summarizeAnalytics(
        filterAnalyticsSpaces(report, { country: "US", language: "es" }),
      ),
    ).toEqual({
      inspections: 2,
      activeSpaces: 1,
      countries: [{ country: "US", inspections: 2 }],
      languages: [{ language: "es", inspections: 2 }],
    });
    expect(
      summarizeAnalytics(filterAnalyticsSpaces(report, { language: "unknown" }))
        .inspections,
    ).toBe(6);
  });
});
