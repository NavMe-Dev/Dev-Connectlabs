import { expect, test, type Page } from "@playwright/test";
import { openViewerTools } from "./fixtures/compact-viewer";
import source from "../src/lib/pearl-l7.json" with { type: "json" };
import { mockMatterport } from "./fixtures/matterport";

async function trackerFixture(page: Page) {
  const spaces = [
    {
      id: "room20",
      office_number: "L-20",
      category: "Lab",
      type: "Small Lab",
      published_status: "Available",
    },
    {
      id: "room18",
      office_number: "L-18",
      category: "Lab",
      type: "Small Lab",
      published_status: "Occupied",
    },
    {
      id: "amenity1",
      office_number: "C-1",
      category: "Common",
      type: "Meeting room",
      published_status: "Common",
    },
    {
      id: "amenity2",
      office_number: "C-2",
      category: "Common",
      type: "Meeting room",
      published_status: "Common",
    },
  ].map((room) => ({
    ...room,
    building_id: "b1",
    floor_id: "f7",
    name: room.office_number,
    description:
      "A comfortable space for shared work and collaboration. ".repeat(35),
    public_published: true,
    area: 20,
    photos: [],
  }));
  const scan = {
    id: "scan7",
    building_id: "b1",
    name: "ConnectLabs Tour",
    model_id: "dAEG5d4UhFo",
    original_url: "https://my.matterport.com/show/?m=dAEG5d4UhFo",
  };
  const polygons = ["L-20", "L-18"].map((number) => {
    const room = source.rooms.find(
      (candidate) => candidate.room_number === number,
    )!;
    return {
      id: `polygon-${number}`,
      blueprint_id: "plan7",
      building_id: "b1",
      source_room_key: room.key,
      room_number: number,
      points: room.points,
      space_id: number === "L-20" ? "room20" : "room18",
      approved: true,
      rentable: true,
    };
  });
  const data = {
    buildings: [{ id: "b1", name: "ConnectLabs", public_published: true }],
    floors: [
      {
        id: "f7",
        building_id: "b1",
        name: "Level 7",
        floor_number: 7,
        public_published: true,
      },
    ],
    scans: [scan],
    scan_floors: [{ scan_id: scan.id, building_id: "b1", floor_id: "f7" }],
    spaces,
    room_viewpoints: spaces.map((room) => ({
      id: `view-${room.id}`,
      building_id: "b1",
      scan_id: scan.id,
      model_id: scan.model_id,
      space_id: room.id,
      sweep_id: "sweep-1",
      position_x: 4,
      position_y: 5,
      position_z: 6,
      rotation_x: 10,
      rotation_y: 20,
    })),
    blueprints: [
      {
        id: "plan7",
        building_id: "b1",
        scan_id: scan.id,
        source_key: "pearl-l7",
        asset_path: "/blueprints/pearl-l7.webp",
        width: 3024,
        height: 2160,
      },
    ],
    polygons,
    equipment: [],
    markers: [],
    companies: [],
    occupancies: [],
    building_experiences: [],
  };
  const writes: string[] = [];
  await page.route("**/auth/v1/**", (route) => route.abort());
  await page.route("**/rest/v1/**", (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/rpc/spatial_public_experience"))
      return route.fulfill({ json: data });
    if (route.request().method() !== "GET") writes.push(path);
    return route.fulfill({ json: [] });
  });
  await mockMatterport(page);
  await page.goto("/experience?tourPreview=1");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  return { writes };
}

for (const width of [390, 1440]) {
  test(`TC-032 Back and Forward recover responsive 2D and 3D controls at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const { writes } = await trackerFixture(page);
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.locator(".public-floorplan-canvas")).toBeVisible();
    await page.getByRole("button", { name: "3D", exact: true }).click();
    const frame = page.locator(".viewer-frame iframe");
    await frame.evaluate((node) =>
      node.setAttribute("data-history-retained", "true"),
    );
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(frame).toHaveAttribute("data-history-retained", "true");
    await page.getByRole("link", { name: "Admin", exact: true }).click();
    await expect(
      page.getByRole("heading", {
        name: "Welcome to ConnectLabs",
        exact: true,
      }),
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/experience\?tourPreview=1$/);
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await page.goForward();
    await expect(page).toHaveURL(/\/editor$/);
    await expect(
      page.getByRole("heading", {
        name: "Welcome to ConnectLabs",
        exact: true,
      }),
    ).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.locator(".blueprint-room-label")).toHaveText([
      "L-20 · Available",
      "L-18 · Occupied",
    ]);
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await openViewerTools(page);
    await expect(
      page.getByRole("button", { name: "Guided tours", exact: true }),
    ).toBeEnabled();
    expect(writes).toEqual([]);
    await page.screenshot({
      path: `test-results/tracker-history-${width}.png`,
    });
  });

  test(`TC-036 2D labels and accessible room names survive multiple zoom levels at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const { writes } = await trackerFixture(page);
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const canvas = page.locator(".public-floorplan-canvas");
    const fitted = await canvas.getAttribute("viewBox");
    for (const [index, action] of [
      "Zoom 2D FloorPlan in",
      "Zoom 2D FloorPlan out",
      "Fit plan",
    ].entries()) {
      await page.getByRole("button", { name: action, exact: true }).click();
      await expect(canvas.locator(".blueprint-room-label")).toHaveText([
        "L-20 · Available",
        "L-18 · Occupied",
      ]);
      await expect(
        canvas.getByRole("button", {
          name: "Space L-20 · Available",
          exact: true,
        }),
      ).toHaveCount(1);
      const labels = await canvas
        .locator(".blueprint-room-label")
        .evaluateAll((nodes) =>
          nodes.map((node) => {
            const bounds = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            return {
              width: bounds.width,
              height: bounds.height,
              color: style.fill,
              outline: style.stroke,
            };
          }),
        );
      expect(
        labels.every(
          (label) =>
            label.width > 0 &&
            label.height > 0 &&
            label.color !== "none" &&
            label.outline !== "none",
        ),
      ).toBe(true);
      if (index === 0)
        await expect(canvas).not.toHaveAttribute("viewBox", fitted!);
      await page.screenshot({
        path: `test-results/tracker-labels-${width}-zoom-${index}.png`,
      });
    }
    expect(writes).toEqual([]);
  });
}

// Browser zoom changes the available CSS viewport. These cases exercise that
// responsive compression, not actual browser zoom or device-pixel scaling.
for (const percent of [150, 175, 250, 300]) {
  test(`TC-050/051 tour remains usable in the effective CSS viewport for ${percent}% desktop zoom`, async ({
    page,
  }, testInfo) => {
    const width = Math.round((1440 * 100) / percent);
    const height = Math.round((900 * 100) / percent);
    await page.setViewportSize({ width, height });
    testInfo.annotations.push({
      type: "coverage",
      description: `${width}×${height} CSS viewport compression; real browser zoom still requires manual verification.`,
    });
    const { writes } = await trackerFixture(page);
    await openViewerTools(page);
    const dock = page.locator(".viewer-control-dock");
    for (const button of await dock.getByRole("button").all()) {
      const bounds = await button.boundingBox();
      expect(bounds!.width).toBeGreaterThanOrEqual(44);
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
    }
    await page
      .getByRole("button", { name: "Guided tours", exact: true })
      .click();
    const guide = page.getByRole("dialog", {
      name: "Guided tours",
      exact: true,
    });
    await guide
      .getByRole("button", { name: "Start Tour", exact: true })
      .click();
    await expect(guide).toHaveAttribute("data-phase", "exploring");
    await guide
      .getByRole("button", { name: "Pause tour", exact: true })
      .click();
    await expect(
      guide.getByRole("group", { name: "Tour duration", exact: true }),
    ).toContainText(/0:\d\d\s*\/\s*\d+:\d{2} viewing time/);
    const bounds = (await guide.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(height);
    await expect(page.locator(".experience-header")).toBeHidden();
    await expect(dock).toBeHidden();
    await page.screenshot({
      path: `test-results/tracker-effective-zoom-${percent}-tour.png`,
    });
    await guide
      .getByRole("button", { name: "Tour details", exact: true })
      .click();
    const details = guide.locator(".tour-preview-details");
    await expect(details).toBeVisible();
    await details.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    expect(
      await details.evaluate(
        (node) =>
          node.scrollHeight <= node.clientHeight + 1 || node.scrollTop > 0,
      ),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/tracker-effective-zoom-${percent}-details.png`,
    });
    expect(writes).toEqual([]);
  });
}
