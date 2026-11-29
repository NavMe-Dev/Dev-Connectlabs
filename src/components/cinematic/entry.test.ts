import { describe, expect, it } from "vitest";
import { PEARL_BUILDING_ID, publishedArrivalEntry } from "./entry";
const data = {
  buildings: [{ id: PEARL_BUILDING_ID, name: "905 Pearl Park" }],
  floors: [{ id: "level7", building_id: PEARL_BUILDING_ID, floor_number: 7 }],
  scans: [
    {
      id: "published-scan",
      building_id: PEARL_BUILDING_ID,
      model_id: "dAEG5d4UhFo",
    },
  ],
  scan_floors: [{ id: "link", scan_id: "published-scan", floor_id: "level7" }],
};
describe("published building cinematic eligibility", () => {
  it("uses the existing published scan without rewriting any data", () => {
    const before = JSON.stringify(data);
    expect(publishedArrivalEntry(data, PEARL_BUILDING_ID)).toEqual({
      buildingId: PEARL_BUILDING_ID,
      floorId: "level7",
      scanId: "published-scan",
    });
    expect(JSON.stringify(data)).toBe(before);
  });
  it("does not depend on the Matterport model ID", () => {
    for (const model_id of [
      "dAEG5d4UhFo",
      "3fQTGVuERsL",
      "another-public-model",
    ]) {
      expect(
        publishedArrivalEntry(
          { ...data, scans: [{ ...data.scans[0], model_id }] },
          PEARL_BUILDING_ID,
        )?.scanId,
      ).toBe("published-scan");
    }
  });
  it("does not run for another building, owner preview, or missing published associations", () => {
    expect(
      publishedArrivalEntry(data, PEARL_BUILDING_ID, true),
    ).toBeUndefined();
    expect(publishedArrivalEntry(data, "other-building")).toBeUndefined();
    expect(
      publishedArrivalEntry({ ...data, buildings: [] }, PEARL_BUILDING_ID),
    ).toBeUndefined();
    expect(
      publishedArrivalEntry({ ...data, scan_floors: [] }, PEARL_BUILDING_ID),
    ).toBeUndefined();
    expect(
      publishedArrivalEntry(
        { ...data, floors: [{ ...data.floors[0], floor_number: 8 }] },
        PEARL_BUILDING_ID,
      ),
    ).toBeUndefined();
    expect(
      publishedArrivalEntry(
        { ...data, scans: [{ ...data.scans[0], building_id: "other" }] },
        PEARL_BUILDING_ID,
      ),
    ).toBeUndefined();
  });
  it("uses the normal published scan order and ignores links on other floors", () => {
    expect(
      publishedArrivalEntry(
        {
          ...data,
          scans: [
            {
              id: "other-floor",
              building_id: PEARL_BUILDING_ID,
              model_id: "another",
            },
            ...data.scans,
            { ...data.scans[0], id: "later-scan" },
          ],
          scan_floors: [
            ...data.scan_floors,
            { id: "later-link", scan_id: "later-scan", floor_id: "level7" },
          ],
        },
        PEARL_BUILDING_ID,
      )?.scanId,
    ).toBe("published-scan");
  });
});
