import { describe, expect, it } from "vitest";
import {
  cinematicFacing,
  nearestCinematicRotation,
  planCinematicJourney,
  planCinematicLeg,
  shortestYawDelta,
  type CinematicSweep,
} from "./cinematic-camera";

function point(
  id: string,
  x: number,
  neighbors: string[] = [],
): CinematicSweep {
  return {
    id,
    sid: `legacy-${id}`,
    uuid: `uuid-${id}`,
    enabled: true,
    position: { x, y: 1.6, z: 0 },
    neighbors,
    alignmentType: "aligned",
    floorInfo: { id: "floor-1", sequence: 0 },
  } as CinematicSweep;
}
const heading = { x: 0, y: -90 };
const chain = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    point(String(index), index, index + 1 < count ? [String(index + 1)] : []),
  );

describe("native cinematic journey planning", () => {
  it("preserves exact pitch and chooses the nearest legal equivalent yaw across the seam", () => {
    expect(shortestYawDelta(179, -179)).toBe(2);
    expect(shortestYawDelta(-179, 179)).toBe(-2);
    expect(
      nearestCinematicRotation({ x: -41.12, y: -179 }, { x: 0, y: 179 }),
    ).toEqual({ x: -41.12, y: 181 });
    expect(
      nearestCinematicRotation({ x: 12, y: 179 }, { x: 0, y: -179 }),
    ).toEqual({ x: 12, y: -181 });
    // A half-turn has no unique shortest direction; preserve the authored sign.
    expect(nearestCinematicRotation({ x: 0, y: 90 }, heading)?.y).toBe(90);
    expect(nearestCinematicRotation({ x: 0, y: 1 }, { x: 0, y: 359 })?.y).toBe(
      1,
    );
  });

  it("uses distance and angular change to pace native flight in documented milliseconds", () => {
    const from = point("a", 0, ["b"]),
      destination = point("b", 3.6);
    expect(
      planCinematicLeg({
        from,
        point: destination,
        currentRotation: heading,
        targetRotation: heading,
      }),
    ).toMatchObject({
      transition: "fly",
      transitionTimeMs: 2000,
      reason: "connected",
    });
    expect(
      planCinematicLeg({
        from,
        point: destination,
        currentRotation: heading,
        targetRotation: heading,
        final: true,
      }).transitionTimeMs,
    ).toBe(2300);
    expect(
      planCinematicLeg({
        from,
        point: point("b", 0),
        currentRotation: { x: 0, y: 0 },
        targetRotation: { x: 0, y: 110 },
        final: true,
      }).transitionTimeMs,
    ).toBe(2300);
  });

  it("bounds travel pacing and allows a small native same-point heading change", () => {
    const from = point("a", 0, ["b"]);
    expect(
      planCinematicLeg({
        from,
        point: from,
        currentRotation: heading,
        targetRotation: { x: 8, y: -82 },
      }),
    ).toMatchObject({ transition: "fly", transitionTimeMs: 1100 });
    expect(
      planCinematicLeg({
        from,
        point: from,
        currentRotation: heading,
        targetRotation: { x: 8, y: -82 },
        final: true,
      }).transitionTimeMs,
    ).toBe(1265);
    expect(
      planCinematicLeg({
        from,
        point: point("b", 4.5),
        targetRotation: heading,
        final: true,
      }),
    ).toMatchObject({ transition: "fly", transitionTimeMs: 2400 });
  });

  it.each([
    ["floor-change", { floorInfo: { id: "floor-2", sequence: 1 } }],
    ["unaligned", { alignmentType: "unaligned" }],
    ["long-gap", { position: { x: 4.5001, y: 1.6, z: 0 } }],
  ] as const)(
    "cuts a known %s with the provider fade instead of flying through it",
    (reason, changes) => {
      const from = point("a", 0, ["b"]);
      const destination = { ...point("b", 1), ...changes } as CinematicSweep;
      expect(
        planCinematicLeg({
          from,
          point: destination,
          currentRotation: heading,
          targetRotation: heading,
        }),
      ).toMatchObject({
        point: destination,
        transition: "fade",
        transitionTimeMs: 650,
        reason,
      });
    },
  );

  it("cuts a sharp turn but treats a wraparound near ±180 as a small angle", () => {
    const from = point("a", 0, ["b"]),
      destination = point("b", 1);
    expect(
      planCinematicLeg({
        from,
        point: destination,
        currentRotation: { x: 0, y: 0 },
        targetRotation: { x: 0, y: 110.001 },
      }),
    ).toMatchObject({ transition: "fade", reason: "sharp-turn" });
    expect(
      planCinematicLeg({
        from,
        point: destination,
        currentRotation: { x: 0, y: 179 },
        targetRotation: { x: -38.55, y: -179 },
      }),
    ).toMatchObject({ transition: "fly", rotation: { x: -38.55, y: 181 } });
  });

  it("does not invent floor metadata or treat an unaligned source as reconstructed travel", () => {
    const from = point("a", 0, ["b"]),
      destination = point("b", 1);
    expect(
      planCinematicLeg({
        from: { ...from, floorInfo: { id: undefined, sequence: undefined } },
        point: destination,
        targetRotation: heading,
      }).transition,
    ).toBe("fly");
    expect(
      planCinematicLeg({
        from: { ...from, alignmentType: "unaligned" } as CinematicSweep,
        point: destination,
        targetRotation: heading,
      }).reason,
    ).toBe("unaligned");
  });

  it("uses one real destination for unknown or disconnected sources", () => {
    const sweeps = [point("a", 0), point("b", 1)];
    for (const from of [undefined, "missing", "a"]) {
      const journey = planCinematicJourney(sweeps, from, "b", heading, {
        x: 12,
        y: 20,
      });
      expect(journey.legs.map((leg) => leg.point.id)).toEqual(["b"]);
      expect(journey).toMatchObject({ connected: false, totalDurationMs: 650 });
      expect(journey.legs[0]).toMatchObject({
        transition: "fade",
        reason: from === "a" ? "disconnected" : "unknown-source",
        rotation: { x: 12, y: 20 },
      });
    }
  });

  it("follows only enabled directed neighbors, facing the next capture then the exact authored destination", () => {
    const sweeps = chain(4),
      before = structuredClone(sweeps),
      target = { x: 12.25, y: -75.5 };
    const journey = planCinematicJourney(
      sweeps,
      "legacy-0",
      "uuid-3",
      heading,
      target,
    );
    expect(journey.legs.map((leg) => leg.point.id)).toEqual(["1", "2", "3"]);
    expect(journey.legs.map((leg) => leg.transition)).toEqual([
      "fly",
      "fly",
      "fly",
    ]);
    expect(journey.legs[0].rotation).toEqual({ x: 0, y: -90 });
    expect(journey.legs.at(-1)?.rotation).toEqual(target);
    expect(sweeps).toEqual(before);
    expect(
      planCinematicJourney(sweeps, "3", "0", heading, target).legs,
    ).toHaveLength(1);
  });

  it("cuts once at the last unsafe capture, then preserves the safe final native approach", () => {
    const sweeps = [
      point("a", 0, ["b"]),
      point("b", 6, ["c"]),
      point("c", 7, ["d"]),
      point("d", 13, ["e"]),
      point("e", 14),
    ];
    const journey = planCinematicJourney(sweeps, "a", "e", heading, heading);
    expect(journey.connected).toBe(true);
    expect(
      journey.legs.map((leg) => [leg.point.id, leg.transition, leg.reason]),
    ).toEqual([
      ["d", "fade", "long-gap"],
      ["e", "fly", "connected"],
    ]);
  });

  it("cuts an over-budget POI journey while a tour retains the same real route", () => {
    const sweeps = chain(11);
    const poi = planCinematicJourney(sweeps, "0", "10", heading, heading, {
      purpose: "poi",
    });
    const tour = planCinematicJourney(sweeps, "0", "10", heading, heading, {
      purpose: "tour",
    });
    expect(poi).toMatchObject({
      connected: true,
      budgetMs: 10_000,
      totalDurationMs: 9615,
    });
    expect(poi.legs).toHaveLength(9);
    expect(poi.legs[0]).toMatchObject({
      point: sweeps[2],
      transition: "fade",
      reason: "budget",
      rotation: heading,
    });
    expect(poi.legs.slice(1).every((leg) => leg.transition === "fly")).toBe(
      true,
    );
    expect(poi.legs.at(-1)?.point.id).toBe("10");
    expect(tour).toMatchObject({ budgetMs: 18_000, totalDurationMs: 11_165 });
    expect(tour.legs).toHaveLength(10);
  });

  it("also bounds the total tour duration and retains its longest safe final approach", () => {
    const sweeps = chain(18);
    const journey = planCinematicJourney(sweeps, "0", "17", heading, heading);
    expect(journey).toMatchObject({
      connected: true,
      totalDurationMs: 17_315,
      budgetMs: 18_000,
    });
    expect(journey.legs[0]).toMatchObject({
      point: sweeps[2],
      reason: "budget",
      transition: "fade",
    });
    expect(journey.legs).toHaveLength(16);
    expect(journey.legs.slice(1).every((leg) => leg.transition === "fly")).toBe(
      true,
    );
    expect(journey.legs.at(-1)?.rotation).toEqual(heading);
  });

  it("uses a single instant destination for reduced motion, preserving the saved view", () => {
    const sweeps = chain(5);
    const journey = planCinematicJourney(
      sweeps,
      "0",
      "4",
      heading,
      { x: -41.12, y: -179.4753 },
      { reducedMotion: true, purpose: "poi" },
    );
    expect(journey.legs).toHaveLength(1);
    expect(journey.legs[0]).toMatchObject({
      point: sweeps[4],
      transition: "instant",
      transitionTimeMs: 0,
      reason: "reduced-motion",
      rotation: { x: -41.12, y: -179.4753 },
    });
    expect(journey.totalDurationMs).toBe(0);
  });

  it("refuses unavailable targets and invalid saved angles", () => {
    const sweeps = chain(2);
    for (const rotation of [
      { x: NaN, y: 0 },
      { x: 91, y: 0 },
      { x: 0, y: 361 },
    ])
      expect(
        planCinematicJourney(sweeps, "0", "1", heading, rotation).legs,
      ).toEqual([]);
    expect(
      planCinematicJourney(sweeps, "0", "missing", heading, heading).legs,
    ).toEqual([]);
    expect(
      planCinematicJourney(
        [sweeps[0], { ...sweeps[1], enabled: false }],
        "0",
        "1",
        heading,
        heading,
      ).legs,
    ).toEqual([]);
    expect(
      cinematicFacing(sweeps[0].position, sweeps[0].position),
    ).toBeUndefined();
  });

  it("can avoid mesh travel with one dissolve directly to the exact final panorama while retaining the default graph planner", () => {
    const sweeps = chain(4),
      final = { x: 12.25, y: -80.5 };
    const native = planCinematicJourney(sweeps, "0", "3", heading, final);
    const safe = planCinematicJourney(
      sweeps,
      "legacy-0",
      "uuid-3",
      heading,
      final,
      { avoidMeshTravel: true },
    );
    expect(native.legs.map((leg) => leg.point.id)).toEqual(["1", "2", "3"]);
    expect(native.legs.every((leg) => leg.transition === "fly")).toBe(true);
    expect(safe).toMatchObject({ connected: true, totalDurationMs: 650 });
    expect(safe.legs).toHaveLength(1);
    expect(safe.legs[0]).toMatchObject({
      point: sweeps[3],
      rotation: final,
      transition: "fade",
      transitionTimeMs: 650,
      reason: "panorama-dissolve",
    });
  });

  it("dissolves directly from an unknown source and permits only safe in-place native heading changes", () => {
    const sweeps = chain(3);
    expect(
      planCinematicJourney(sweeps, undefined, "2", heading, heading, {
        avoidMeshTravel: true,
      }).legs,
    ).toEqual([
      expect.objectContaining({
        point: sweeps[2],
        transition: "fade",
        reason: "panorama-dissolve",
      }),
    ]);
    const same = planCinematicJourney(
      sweeps,
      "uuid-2",
      "legacy-2",
      { x: 0, y: 179 },
      { x: 8, y: -179 },
      { avoidMeshTravel: true },
    );
    expect(same.legs).toHaveLength(1);
    expect(same.legs[0]).toMatchObject({
      point: sweeps[2],
      rotation: { x: 8, y: 181 },
      transition: "fly",
      transitionTimeMs: 1265,
    });
    expect(
      planCinematicJourney(
        sweeps,
        "2",
        "2",
        heading,
        { x: 0, y: 90 },
        { avoidMeshTravel: true },
      ).legs[0],
    ).toMatchObject({ transition: "fade", reason: "sharp-turn" });
  });

  it("keeps mesh avoidance instant under reduced motion without intermediate scan points", () => {
    const sweeps = chain(4);
    const journey = planCinematicJourney(
      sweeps,
      "0",
      "3",
      heading,
      { x: -41.12, y: -179.4753 },
      { avoidMeshTravel: true, reducedMotion: true },
    );
    expect(journey.legs).toHaveLength(1);
    expect(journey.legs[0]).toMatchObject({
      point: sweeps[3],
      transition: "instant",
      transitionTimeMs: 0,
      reason: "reduced-motion",
      rotation: { x: -41.12, y: -179.4753 },
    });
  });
});
