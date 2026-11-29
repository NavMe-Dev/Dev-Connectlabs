import { expect, test } from "@playwright/test";
import { mockMatterport, readLookAroundCalls } from "./fixtures/matterport";
import { openViewerTools } from "./fixtures/compact-viewer";
const counts = [6, 6, 4, 6];
const sweeps = counts.map((_, i) => ({
  id: i === 0 ? "sweep-1" : `sweep-${i + 1}`,
  sid: i === 0 ? "sweep-1" : `sweep-${i + 1}`,
  enabled: true,
  position: { x: 4 + i * 10, y: 5, z: 6 },
  neighbors: [],
}));
const spaces = counts.map((_, i) => ({
  id: `lab-${i}`,
  building_id: "building",
  floor_id: "floor",
  office_number: ["L-1", "L-15", "L-35", "L-36"][i],
  name: `Laboratory ${i + 1}`,
  category: "Lab",
  type: "Lab",
  public_published: true,
  published_status: "Available",
}));
const equipment = counts.flatMap((count, i) =>
  Array.from({ length: count }, (_, n) => ({
    id: `instrument-${i}-${n}`,
    building_id: "building",
    floor_id: "floor",
    scan_id: "scan",
    model_id: "model123456",
    space_id: spaces[i].id,
    matterport_tag_id: `native-${i}-${n}`,
    name: `Instrument ${i + 1}.${n + 1}`,
    review_status: "Approved",
    public_published: true,
    visible: true,
    position_x: sweeps[i].position.x + n * 0.1,
    position_y: 5,
    position_z: 4,
  })),
);
const data = {
  buildings: [{ id: "building", name: "Connect Labs", public_published: true }],
  floors: [
    {
      id: "floor",
      building_id: "building",
      name: "Level 7",
      public_published: true,
    },
  ],
  scans: [
    {
      id: "scan",
      building_id: "building",
      model_id: "model123456",
      original_url: "https://my.matterport.com/show/?m=model123456",
    },
  ],
  scan_floors: [
    { building_id: "building", scan_id: "scan", floor_id: "floor" },
  ],
  spaces,
  equipment,
  room_viewpoints: spaces.map((room, i) => ({
    id: `view-${i}`,
    building_id: "building",
    scan_id: "scan",
    space_id: room.id,
    model_id: "model123456",
    sweep_id: sweeps[i].id,
    position_x: sweeps[i].position.x,
    position_y: 5,
    position_z: 6,
    rotation_x: 0,
    rotation_y: 0,
  })),
  markers: [],
  blueprints: [],
};
for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`22 instruments play as four room chapters with covered transitions at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript((sweeps) => {
      (window as any).__testSweeps = sweeps;
      (window as any).__testEnableCameraRotate = true;
    }, sweeps);
    const writes: string[] = [];
    await page.route("**/rest/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/rpc/spatial_public_experience"))
        return route.fulfill({ json: data });
      if (route.request().method() !== "GET") {
        writes.push(path);
        return route.abort();
      }
      return route.fulfill({
        json: path.endsWith("/spatial_equipment") ? equipment : [],
      });
    });
    await page.route("**/auth/v1/**", (route) => route.abort());
    await mockMatterport(page);
    await page.goto("/experience?tourPreview=1");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const frame = page.locator(".viewer-frame iframe");
    await frame.evaluate((el) =>
      el.setAttribute("data-chapter-frame", "retained"),
    );
    await openViewerTools(page);
    await page
      .getByRole("button", { name: "Guided tours", exact: true })
      .click();
    const player = page.getByRole("dialog", {
      name: "Guided tours",
      exact: true,
    });
    await player
      .getByRole("combobox", { name: "Tour type" })
      .selectOption("equipment");
    await expect(
      player.getByRole("option", {
        name: "Equipment Tour (4 stops)",
        exact: true,
      }),
    ).toHaveCount(1);
    await page.clock.install();
    await player
      .getByRole("button", { name: "Start Tour", exact: true })
      .click();
    await page.clock.runFor(1800);
    await expect(player).toHaveAttribute("data-phase", "exploring");
    await expect(player).toContainText("L-1");
    await expect(player).toContainText("6 instruments");
    await expect(player.locator(".tour-chapter-names strong")).toHaveCount(6);
    await expect(player.locator(".tour-chapter-names")).toBeVisible();
    await expect(
      page
        .locator(
          '.tour-equipment-indicator[data-chapter="true"] .tour-equipment-label strong',
        )
        .first(),
    ).toHaveText("Instrument 1.1");
    await player
      .getByRole("button", { name: "Pause tour", exact: true })
      .click();
    await player
      .getByRole("button", { name: "Tour details", exact: true })
      .click();
    await expect(player.locator(".equipment-chapter-items li")).toHaveCount(6);
    await expect(player.locator(".equipment-chapter-items")).toContainText(
      "Instrument 1.6",
    );
    await page.clock.runFor(600);
    const labels = await page
      .locator(
        '.tour-equipment-indicator[data-chapter="true"] .tour-equipment-label:visible',
      )
      .evaluateAll((elements) =>
        elements.map((element) => {
          const rect = element.getBoundingClientRect();
          return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
        }),
      );
    for (let i = 0; i < labels.length; i++)
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i],
          b = labels[j];
        expect(
          a.x < b.x + b.w &&
            a.x + a.w > b.x &&
            a.y < b.y + b.h &&
            a.y + a.h > b.y,
        ).toBe(false);
      }
    const before = (await readLookAroundCalls(page)).length;
    await page.clock.runFor(2000);
    expect((await readLookAroundCalls(page)).length).toBe(before);
    await player
      .getByRole("button", { name: "Next stop", exact: true })
      .click();
    await page.clock.runFor(2000);
    await expect(player).toContainText("L-15");
    await expect(player.locator(".tour-chapter-names")).toContainText(
      "Instrument 2.1",
    );
    await expect(player.locator(".tour-chapter-names")).not.toContainText(
      "Instrument 1.1",
    );
    await expect(player).toContainText("6 instruments");
    const moves = await page.evaluate(() => (window as any).__testMoves);
    expect(moves.map((move: any) => move.id)).toEqual(["sweep-1", "sweep-2"]);
    expect(
      moves.every((move: any) => move.options.transition === "instant"),
    ).toBe(true);
    await expect(frame).toHaveAttribute("data-chapter-frame", "retained");
    expect(writes).toEqual([]);
  });
}
