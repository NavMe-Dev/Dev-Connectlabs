import { expect, it } from "vitest";
import { publicFloorplanForFloor } from "./public-floorplan";

it("selects the current floor rather than the first drawing on a shared scan", () => {
  const plans = [
    { id: "lower", scan_id: "scan", floor_id: "lower" },
    { id: "upper", scan_id: "scan", floor_id: "upper" },
  ];
  expect(publicFloorplanForFloor(plans, [], "scan", "upper")?.id).toBe("upper");
  expect(publicFloorplanForFloor(plans, [], "scan", "missing")).toBeUndefined();
});

it("uses an unassigned legacy drawing only for an unambiguous single-floor scan", () => {
  const plans = [{ id: "legacy", scan_id: "scan", floor_id: null }];
  const lower = { scan_id: "scan", floor_id: "lower" };
  const upper = { scan_id: "scan", floor_id: "upper" };
  expect(
    publicFloorplanForFloor(plans, [lower, lower], "scan", "lower")?.id,
  ).toBe("legacy");
  expect(
    publicFloorplanForFloor(plans, [lower, upper], "scan", "lower"),
  ).toBeUndefined();
  expect(
    publicFloorplanForFloor(plans, [lower], "scan", "upper"),
  ).toBeUndefined();
  expect(publicFloorplanForFloor(plans, [], "scan", "lower")).toBeUndefined();
});

it("never borrows a drawing from another scan or an absent floor", () => {
  const plans = [{ id: "foreign", scan_id: "other", floor_id: "lower" }];
  expect(publicFloorplanForFloor(plans, [], "scan", "lower")).toBeUndefined();
  expect(
    publicFloorplanForFloor(plans, [], "other", undefined),
  ).toBeUndefined();
});
