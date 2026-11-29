import { expect, it } from "vitest";
import inventory from "../../data/pearl-workbook-inventory.json";
import { sharedDeskCounts } from "./shared-desks";
import type { Row } from "./types";

it("reconciles the workbook desk ranges with company assignments", () => {
  const desks = inventory.desks.map((d, i) => ({
    id: String(i),
    ...d,
  })) as Row[];
  expect(sharedDeskCounts(desks)).toEqual({
    total: 44,
    Available: 29,
    Occupied: 15,
    Reserved: 0,
    Unconfirmed: 0,
  });
  expect(sharedDeskCounts(desks.filter((d) => d.space === "R717"))).toEqual({
    total: 26,
    Available: 19,
    Occupied: 7,
    Reserved: 0,
    Unconfirmed: 0,
  });
  expect(sharedDeskCounts(desks.filter((d) => d.space === "R721"))).toEqual({
    total: 18,
    Available: 10,
    Occupied: 8,
    Reserved: 0,
    Unconfirmed: 0,
  });
  expect(new Set(desks.map((d) => `${d.space}:${d.number}`)).size).toBe(44);
});
it("keeps unrelated unconfirmed desks separate and includes reservations", () => {
  expect(
    sharedDeskCounts([
      { id: "a", status: "Available", availability_verified: false },
      { id: "b", status: "Reserved", availability_verified: true },
      { id: "c", availability_verified: false },
    ]),
  ).toEqual({
    total: 3,
    Available: 0,
    Occupied: 0,
    Reserved: 1,
    Unconfirmed: 2,
  });
});
