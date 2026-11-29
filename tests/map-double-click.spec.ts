import { test, expect } from "@playwright/test";
import { adminFixture } from "./fixtures/admin";

test("admin 2D double-click navigates without changing room data", async ({
  page,
}) => {
  const { data, frame, mutations } = await adminFixture(page);
  const room = await page.evaluate(async () => {
    const path = "/src/lib/blueprint.ts";
    const { pearlPlan } = await import(path);
    return pearlPlan.rooms.find((room: any) => room.room_number === "L-30");
  });
  data.room_polygons.push({
    id: "polygon30",
    blueprint_id: "plan7",
    space_id: data.spaces[0].id,
    source_room_key: room.key,
    points: room.points,
    approved: true,
    rentable: true,
  });
  data.room_viewpoints[0].sweep_id = "sweep-2";
  await page.addInitScript(() => {
    (window as any).__testSweeps = ["sweep-1", "sweep-2"].map((id) => ({
      id,
      sid: id,
      enabled: true,
      position: { x: 4, y: 5, z: 6 },
    }));
  });
  await page.reload();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await frame.evaluate((node) =>
    node.setAttribute("data-double-click-retained", "true"),
  );
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await page.locator(`[data-room-key="${room.key}"]`).dblclick();
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBe(1);
  expect(await page.evaluate(() => (window as any).__testMoves[0].id)).toBe(
    "sweep-2",
  );
  await expect(frame).toHaveAttribute("data-double-click-retained", "true");
  expect(mutations).toEqual([]);
});
