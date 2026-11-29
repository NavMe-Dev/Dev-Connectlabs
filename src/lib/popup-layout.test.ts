import { describe, it, expect } from "vitest";
import { placePopup, overlaps } from "./popup-layout";
import { occupancyText } from "./data";
describe("measured marker popup placement", () => {
  for (const point of [
    { x: 5, y: 5 },
    { x: 995, y: 5 },
    { x: 5, y: 695 },
    { x: 995, y: 695 },
    { x: 500, y: 350 },
  ])
    it(`keeps popup inside safe controls at ${point.x},${point.y}`, () => {
      const p = placePopup(
        { width: 1000, height: 700 },
        { width: 280, height: 220 },
        point,
      );
      expect(p).not.toBeNull();
      expect(p!.left).toBeGreaterThanOrEqual(12);
      expect(p!.top).toBeGreaterThanOrEqual(64);
      expect(p!.left + p!.width).toBeLessThanOrEqual(988);
      expect(p!.top + p!.height).toBeLessThanOrEqual(612);
    });
  it("centers above the marker when there is room", () => {
    const p = placePopup(
      { width: 1000, height: 700 },
      { width: 280, height: 220 },
      { x: 500, y: 350 },
    );
    expect(p?.side).toBe("above");
    expect(p?.left).toBe(360);
    expect(p!.top + p!.height).toBe(338);
  });
  it("keeps the popup above a marker near the right edge", () => {
    const p = placePopup(
      { width: 1000, height: 700 },
      { width: 280, height: 220 },
      { x: 940, y: 350 },
    );
    expect(p?.side).toBe("above");
    expect(p?.left).toBe(708);
  });
  it("places below a marker near the top edge when necessary", () =>
    expect(
      placePopup(
        { width: 1000, height: 700 },
        { width: 280, height: 220 },
        { x: 500, y: 20 },
      )?.side,
    ).toBe("below"));
  it("avoids a sidebar while preserving the marker connection", () => {
    const sidebar = { left: 0, top: 0, width: 460, height: 700 };
    const anchor = { x: 480, y: 350 };
    const p = placePopup(
      { width: 1000, height: 700 },
      { width: 280, height: 220 },
      anchor,
      [sidebar],
    );
    expect(p?.side).toBe("above");
    expect(overlaps(p!, sidebar)).toBe(false);
    expect(anchor.x).toBeGreaterThanOrEqual(p!.left);
    expect(anchor.x).toBeLessThanOrEqual(p!.left + p!.width);
  });
  it("avoids a management overlay", () => {
    const block = { left: 500, top: 150, width: 400, height: 400 };
    const p = placePopup(
      { width: 1000, height: 700 },
      { width: 280, height: 220 },
      { x: 480, y: 350 },
      [block],
    );
    expect(p).not.toBeNull();
    expect(overlaps(p!, block)).toBe(false);
  });
  it("keeps a mobile popup anchored below a top-edge marker when possible", () =>
    expect(
      placePopup(
        { width: 390, height: 600 },
        { width: 280, height: 230 },
        { x: 2, y: 2 },
        [],
        true,
      )?.side,
    ).toBe("below"));
  it("uses a compact sheet when no anchored mobile placement fits", () =>
    expect(
      placePopup(
        { width: 390, height: 600 },
        { width: 280, height: 160 },
        { x: 195, y: 320 },
        [
          { left: 12, top: 140, width: 366, height: 170 },
          { left: 12, top: 332, width: 366, height: 18 },
        ],
        true,
      )?.sheet,
    ).toBe(true));
  it("hides the popup when its marker is occluded", () =>
    expect(
      placePopup(
        { width: 1000, height: 700 },
        { width: 280, height: 220 },
        { x: 500, y: 350 },
        [{ left: 450, top: 300, width: 200, height: 100 }],
      ),
    ).toBeNull());
  it("does not cover controls when no safe region exists", () =>
    expect(
      placePopup(
        { width: 390, height: 600 },
        { width: 280, height: 230 },
        { x: 200, y: 200 },
        [{ left: 0, top: 0, width: 390, height: 600 }],
        true,
      ),
    ).toBeNull());
});
describe("consistent occupancy copy", () => {
  it("distinguishes confirmed occupancy from a missing company", () =>
    expect(occupancyText("Occupied")).toBe("Occupied — company not recorded"));
  it("shows the real assigned company", () =>
    expect(occupancyText("Occupied", "Actual company", true)).toBe(
      "Actual company",
    ));
  it("labels owner-confirmed vacancy", () =>
    expect(occupancyText("Available")).toContain("Vacant"));
  it("maps legacy unknown copy to Reserved", () =>
    expect(occupancyText("Unknown")).toBe("Reserved — company not recorded."));
});
