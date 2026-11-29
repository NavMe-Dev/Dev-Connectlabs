import { describe, expect, it } from "vitest";
import { emptyData } from "./data";
import { spaceLifecycleSummary } from "./space-lifecycle";

describe("space lifecycle summary", () => {
  it("reports linked visuals and confirmed company history", () => {
    const data = {
      ...emptyData,
      spaces: [{ id: "room", status: "Occupied" }],
      markers: [{ id: "marker", space_id: "room" }],
      room_viewpoints: [{ id: "viewpoint", space_id: "room" }],
      companies: [{ id: "company", name: "Confirmed Tenant" }],
      occupancies: [
        {
          id: "assignment",
          space_id: "room",
          company_id: "company",
          starts_on: "2026-01-01",
        },
      ],
    };
    expect(spaceLifecycleSummary(data, data.spaces[0])).toMatchObject({
      status: "Occupied",
      currentCompany: "Confirmed Tenant",
      companyNames: ["Confirmed Tenant"],
      historyCount: 1,
      hasHistory: true,
      hasMarker: true,
      hasViewpoint: true,
    });
  });

  it("maps a legacy unresolved room to Reserved", () => {
    const room = { id: "clean", status: "Inactive" };
    expect(
      spaceLifecycleSummary({ ...emptyData, spaces: [room] }, room),
    ).toMatchObject({
      status: "Reserved",
      historyCount: 0,
      hasHistory: false,
      hasMarker: false,
      hasViewpoint: false,
    });
  });
});
