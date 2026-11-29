import { it, expect } from "vitest";
import { pearlPlan, polygonError, blueprintRoomCoverage } from "./blueprint";
import { emptyData } from "./data";
it("uses the actual PDF inventory and separates missing geometry from drafts", () => {
  expect(pearlPlan.sha256).toBe(
    "978fc33f677a708964198d5615e5047a71acba031738c5079d6417e87d25fe39",
  );
  expect(pearlPlan.rooms).toHaveLength(74);
  expect(new Set(pearlPlan.rooms.map((r) => r.key)).size).toBe(74);
  expect(pearlPlan.rooms.find((r) => r.room_number === "L-30")).toMatchObject({
    area_sf: 485,
    room_type: "Small Lab",
  });
  expect(pearlPlan.rooms.some((r) => r.room_number === "L-31")).toBe(false);
  for (const r of pearlPlan.rooms) {
    if (r.points.length) expect(polygonError(r.points), r.room_number).toBe("");
    if (r.room_number.startsWith("R")) expect(r.rentable).toBe(false);
  }
});
it("rejects self intersections, degeneracy and out of bounds geometry", () => {
  expect(
    polygonError([
      [1, 1],
      [10, 10],
      [1, 10],
      [10, 1],
    ]),
  ).toMatch(/crosses/);
  expect(
    polygonError([
      [1, 1],
      [2, 2],
    ]),
  ).toMatch(/three/);
  expect(
    polygonError([
      [1, 1],
      [4000, 1],
      [100, 100],
    ]),
  ).toMatch(/within/);
  expect(
    polygonError([
      [1, 1],
      [1, 1],
      [10, 10],
    ]),
  ).toMatch(/duplicate/);
});

it("counts only approved, rentable, room-number-matched polygon links", () => {
  const spaces = [
    { id: "l27", office_number: "L-27", status: "Occupied" },
    { id: "l30", office_number: "L-30", status: "Occupied" },
  ];
  const base = {
    id: "polygon",
    approved: true,
    rentable: true,
    points: [
      [1, 1],
      [10, 1],
      [10, 10],
    ],
  };
  const coverage = blueprintRoomCoverage(
    emptyData,
    spaces,
    [
      {
        ...base,
        space_id: "l30",
        source_room_key: "pearl-l7-l-30",
        room_number: "L-30",
      },
      {
        ...base,
        id: "wrong-room",
        space_id: "l27",
        source_room_key: "pearl-l7-l-27",
        room_number: "L-30",
      },
    ],
    "Occupied",
  );
  expect(coverage.registered.map((space) => space.id)).toEqual(["l27", "l30"]);
  expect(coverage.mapped.map((space) => space.id)).toEqual(["l30"]);
  expect(coverage.unmapped.map((space) => space.id)).toEqual(["l27"]);
});
