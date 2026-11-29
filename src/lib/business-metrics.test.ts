import { describe, expect, it } from "vitest";
import {
  analyticsSpaceStatus,
  occupiedSpaceShare,
  recordedAreaMetrics,
} from "./business-metrics";

describe("business inventory measures", () => {
  it("keeps unsupported legacy statuses Unknown and matches dated analytics allocation rules", () => {
    const space = { id: "room", status: "Inactive" };
    const today = "2026-11-25";
    const assignment = {
      id: "assignment",
      space_id: "room",
      starts_on: "2026-11-24",
      ends_on: null,
      ended_at: null,
    };
    expect(analyticsSpaceStatus(space, [], today)).toBe("Unknown");
    expect(analyticsSpaceStatus({ id: "room" }, [], today)).toBe("Unknown");
    expect(analyticsSpaceStatus(space, [assignment], today)).toBe("Occupied");
    expect(
      analyticsSpaceStatus(
        space,
        [{ ...assignment, starts_on: "2026-11-26" }],
        today,
      ),
    ).toBe("Reserved");
    expect(
      analyticsSpaceStatus(space, [{ ...assignment, ends_on: today }], today),
    ).toBe("Available");
    expect(
      analyticsSpaceStatus(
        space,
        [{ ...assignment, ended_at: "2026-11-25T00:00:00Z" }],
        today,
      ),
    ).toBe("Available");
    expect(
      analyticsSpaceStatus(
        space,
        [{ ...assignment, space_id: "other" }],
        today,
      ),
    ).toBe("Unknown");
    for (const status of ["Occupied", "Available", "Reserved", "Common"])
      expect(analyticsSpaceStatus({ id: "room", status }, [], today)).toBe(
        status,
      );
  });

  it("honors approved projections and inventory overrides before assignment-derived states", () => {
    const assignment = {
      id: "assignment",
      space_id: "room",
      starts_on: "2026-11-24",
      ends_on: null,
    };
    const today = "2026-11-25";
    expect(
      analyticsSpaceStatus(
        { id: "room", status: "Occupied", published_status: "Unknown" },
        [assignment],
        today,
      ),
    ).toBe("Unknown");
    expect(
      analyticsSpaceStatus(
        { id: "room", status: "Occupied", published_status: "Available" },
        [assignment],
        today,
      ),
    ).toBe("Available");
    expect(
      analyticsSpaceStatus(
        { id: "room", status: "Available", occupancy_source: "inventory" },
        [assignment],
        today,
      ),
    ).toBe("Available");
    expect(
      analyticsSpaceStatus(
        { id: "room", status: "Inactive", occupancy_source: "inventory" },
        [assignment],
        today,
      ),
    ).toBe("Unknown");
    expect(
      analyticsSpaceStatus(
        { id: "room", status: "Common" },
        [assignment],
        today,
      ),
    ).toBe("Common");
  });
  it("weights recorded-area share by square feet instead of room count", () => {
    const spaces = [
      { status: "Occupied", area_sf: 900 },
      { status: "Available", area_sf: 50 },
      { status: "Reserved", area_sf: 50 },
      { status: "Common", area_sf: 9000 },
    ];
    expect(occupiedSpaceShare(1, 3)).toBeCloseTo(33.333, 3);
    expect(recordedAreaMetrics(spaces)).toEqual({
      occupiedSf: 900,
      availableSf: 50,
      reservedSf: 50,
      classifiedSf: 1000,
      knownAreaSpaces: 3,
      missingAreaSpaces: 0,
      unknownStatusSpaces: 0,
      occupiedShare: 90,
    });
  });

  it("withholds area share for missing area or unknown status while retaining valid totals", () => {
    const spaces = [
      { status: "Occupied", area_sf: 900 },
      { status: "Available", area_sf: null },
      { status: "Unknown", area_sf: 700 },
      { status: "Common", area_sf: null },
    ];
    expect(recordedAreaMetrics(spaces)).toEqual({
      occupiedSf: 900,
      availableSf: 0,
      reservedSf: 0,
      classifiedSf: 900,
      knownAreaSpaces: 1,
      missingAreaSpaces: 1,
      unknownStatusSpaces: 1,
      occupiedShare: null,
    });
  });

  it("distinguishes unavailable denominators from a measured zero occupied share", () => {
    expect(occupiedSpaceShare(0, 0)).toBeNull();
    expect(recordedAreaMetrics([]).occupiedShare).toBeNull();
    expect(
      recordedAreaMetrics([{ status: "Common", area_sf: 100 }]).occupiedShare,
    ).toBeNull();
    expect(
      recordedAreaMetrics([{ status: "Available", area_sf: 100 }])
        .occupiedShare,
    ).toBe(0);
    for (const area_sf of [0, -1, NaN, Infinity])
      expect(
        recordedAreaMetrics([{ status: "Occupied", area_sf }]),
      ).toMatchObject({
        missingAreaSpaces: 1,
        occupiedShare: null,
      });
  });
});
