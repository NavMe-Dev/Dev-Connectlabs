import { expect, test, type Page } from "@playwright/test";
import { mockMatterport } from "./fixtures/matterport";
import { pearlPlanBounds } from "../src/lib/pearl-plan-bounds";

const published = {
  buildings: [{ id: "building", name: "Connect Labs" }],
  floors: [
    { id: "floor", building_id: "building", name: "Level 7", floor_number: 7 },
  ],
  scans: [
    {
      id: "scan",
      building_id: "building",
      name: "Level 7",
      model_id: "model123456",
      original_url: "https://my.matterport.com/show/?m=model123456",
    },
  ],
  scan_floors: [
    { scan_id: "scan", floor_id: "floor", building_id: "building" },
  ],
  blueprints: [
    {
      id: "plan",
      scan_id: "scan",
      asset_path: "/blueprints/pearl-l7.webp",
      width: 3024,
      height: 2160,
    },
  ],
  spaces: [
    {
      id: "room",
      building_id: "building",
      floor_id: "floor",
      office_number: "L-30",
      type: "Private office",
      published_status: "Occupied",
    },
  ],
  polygons: [],
  room_viewpoints: [],
  markers: [],
  equipment: [],
  building_experiences: [],
};

async function setup(page: Page, failSdk = false) {
  await page.addInitScript((failed) => {
    localStorage.setItem("connectlabs-arrival-v1", "1");
    (window as any).__testFailSdk = failed;
  }, failSdk);
  await page.route("**/rest/v1/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/rpc/spatial_public_experience")
        ? published
        : [],
    }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience");
  await expect(page.locator(".public-floorplan-canvas")).toBeVisible();
}

async function openControls(page: Page) {
  const controls = page.getByRole("group", {
    name: "Navigation and zoom",
    exact: true,
  });
  await expect(controls).toBeVisible();
  const toggle = controls.getByRole("button", {
    name: "Navigation and zoom",
    exact: true,
  });
  if (await toggle.isVisible()) await toggle.click();
  return controls;
}

async function viewBox(page: Page) {
  return page
    .locator(".public-floorplan-canvas")
    .evaluate((node) => node.getAttribute("viewBox")!.split(" ").map(Number));
}

for (const size of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
]) {
  test(`public 2D controller pans, zooms and fits before 3D loads at ${size.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await setup(page);
    const controls = await openControls(page);
    await expect(page.locator(".viewer-frame iframe")).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as any).__testConnections || 0),
    ).toBe(0);
    const canvas = page.locator(".public-floorplan-canvas");
    await expect(canvas).toHaveAttribute("data-fit-viewport", /.+/);
    for (const [name, axis, direction] of [
      ["Move left", 0, -1],
      ["Move right", 0, 1],
      ["Move forward", 1, -1],
      ["Move backward", 1, 1],
    ] as const) {
      const before = await viewBox(page);
      await controls.getByRole("button", { name, exact: true }).click();
      await expect
        .poll(
          async () => ((await viewBox(page))[axis] - before[axis]) * direction,
        )
        .toBeGreaterThan(0);
    }
    const beforeZoom = (await viewBox(page))[2];
    await controls
      .getByRole("button", { name: "Zoom in", exact: true })
      .click();
    await expect
      .poll(async () => (await viewBox(page))[2])
      .toBeLessThan(beforeZoom);
    const zoomed = (await viewBox(page))[2];
    await controls
      .getByRole("button", { name: "Zoom out", exact: true })
      .click();
    await expect
      .poll(async () => (await viewBox(page))[2])
      .toBeGreaterThan(zoomed);
    await controls
      .getByRole("button", { name: "Zoom in", exact: true })
      .click();
    await controls
      .getByRole("button", { name: "Move left", exact: true })
      .click();
    await controls
      .getByRole("button", { name: "Fit Plan", exact: true })
      .click();
    await expect
      .poll(() =>
        canvas.evaluate((node, bounds) => {
          const matrix = (node as SVGSVGElement).getScreenCTM();
          const area = node
            .getAttribute("data-fit-viewport")
            ?.split(",")
            .map(Number);
          if (!matrix || !area) return false;
          const [x, y, width, height] = area;
          const a = new DOMPoint(bounds.x, bounds.y).matrixTransform(matrix);
          const b = new DOMPoint(
            bounds.x + bounds.w,
            bounds.y + bounds.h,
          ).matrixTransform(matrix);
          const scale = Math.min(width / bounds.w, height / bounds.h);
          return (
            a.x >= x - 2 &&
            a.y >= y - 2 &&
            b.x <= x + width + 2 &&
            b.y <= y + height + 2 &&
            Math.abs(b.x - a.x - bounds.w * scale) < 3 &&
            Math.abs(b.y - a.y - bounds.h * scale) < 3
          );
        }, pearlPlanBounds),
      )
      .toBe(true);
    await expect(canvas).toBeVisible();
    const bounds = (await controls.boundingBox())!;
    expect(bounds.x + bounds.width / 2).toBeGreaterThan(size.width / 2);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(size.width);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(size.height);
    for (const button of await controls.getByRole("button").all()) {
      const box = (await button.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({
      path: `artifacts/public-plan-controls/controls-${size.width}.png`,
    });
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(controls).toBeHidden();
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await expect(controls).toBeVisible();
    await expect(page.locator(".viewer-frame iframe")).toHaveCount(0);
  });
}

for (const failSdk of [false, true]) {
  test(`public 2D controller remains independent after 3D ${failSdk ? "fails" : "loads"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setup(page, failSdk);
    await page.getByRole("button", { name: "3D", exact: true }).click();
    const frame = page.locator(".viewer-frame iframe");
    await expect(frame).toHaveCount(1);
    await frame.evaluate((node) =>
      node.setAttribute("data-plan-controls-retained", "true"),
    );
    if (!failSdk)
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
      );
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const controls = await openControls(page);
    await expect(controls).toHaveCount(1);
    const before = await viewBox(page);
    await controls
      .getByRole("button", { name: "Move right", exact: true })
      .click();
    await expect
      .poll(async () => (await viewBox(page))[0])
      .toBeGreaterThan(before[0]);
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(controls).toHaveCount(0);
    await expect(frame).toHaveAttribute("data-plan-controls-retained", "true");
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(controls).toHaveCount(1);
  });
}
