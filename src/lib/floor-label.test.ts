import { describe, expect, it } from "vitest";
import { floorDisplayName } from "./floor-label";

describe("floorDisplayName", () => {
  it("presents the ConnectLabs floor without repeating its stored level", () => {
    expect(floorDisplayName({ name: "Level 7", floor_number: 7 })).toBe(
      "ConnectLabs",
    );
    expect(floorDisplayName({ name: "LEVEL 07" })).toBe("ConnectLabs");
  });

  it("preserves unrelated floor names", () => {
    expect(floorDisplayName({ name: "Lobby", floor_number: 1 })).toBe("Lobby");
  });
});
