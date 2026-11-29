import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mockMatterport } from "./fixtures/matterport";

async function publishedViewer(page: Page, preview = true) {
  const data: Record<string, unknown[]> = {
    buildings: [
      { id: "building", name: "ConnectLabs", public_published: true },
    ],
    floors: [
      {
        id: "floor",
        building_id: "building",
        name: "Level 7",
        floor_number: 7,
        public_published: true,
      },
    ],
    scans: [
      {
        id: "scan",
        building_id: "building",
        model_id: "model123456",
        name: "ConnectLabs",
        original_url: "https://my.matterport.com/show/?m=model123456",
      },
    ],
    scan_floors: [
      { scan_id: "scan", floor_id: "floor", building_id: "building" },
    ],
    spaces: [
      {
        id: "lounge",
        building_id: "building",
        floor_id: "floor",
        office_number: "C-1",
        name: "Lounge",
        category: "Amenities",
        type: "Lounge",
        status: "Common",
        published_status: "Common",
        public_published: true,
        public_occupancy: true,
      },
    ],
    room_viewpoints: [
      {
        id: "lounge-view",
        building_id: "building",
        scan_id: "scan",
        model_id: "model123456",
        space_id: "lounge",
        sweep_id: "sweep-1",
        position_x: 4,
        position_y: 5,
        position_z: 6,
        rotation_x: 0,
        rotation_y: 20,
      },
    ],
    blueprints: [
      {
        id: "plan",
        building_id: "building",
        floor_id: "floor",
        scan_id: "scan",
        asset_path: "/blueprints/pearl-l7.webp",
        width: 3024,
        height: 2160,
      },
    ],
  };
  await page.addInitScript(() =>
    localStorage.setItem("connectlabs-arrival-v1", "1"),
  );
  await page.route("**/rest/v1/**", (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const key = new URL(route.request().url()).pathname
      .split("/")
      .pop()!
      .replace("spatial_", "");
    if (key === "public_experience") return route.fulfill({ json: data });
    if (route.request().method() !== "GET")
      return route.fulfill({ status: 403, json: { message: "Read-only QA" } });
    return route.fulfill({ json: data[key] || [] });
  });
  await mockMatterport(page);
  if (process.env.MOBILE_VIEWER_ARTIFACTS) {
    const reception = readFileSync(
      new URL(
        "../public/images/responsive/reception-1440.webp",
        import.meta.url,
      ),
    ).toString("base64");
    await page.route("https://my.matterport.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<html style="background:url(data:image/webp;base64,${reception}) center/cover fixed"></html>`,
      }),
    );
  }
  await page.goto(preview ? "/experience" : "/experience?tourPreview=0");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
}

for (const profile of [
  { name: "laptop", width: 1365, height: 900 },
  { name: "tablet", width: 1024, height: 768 },
  { name: "kiosk", width: 1920, height: 1080 },
]) {
  test(`${profile.name} preview exposes icon names on hover and keyboard focus`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(profile);
    await publishedViewer(page);
    const dock = page.locator(".viewer-control-dock:visible");
    await expect(page.locator(".mobile-viewer-tools")).toHaveCount(0);
    await expect(
      page.locator(".experience-header").getByLabel("Platform credit"),
    ).toBeHidden();
    await expect(
      page.locator(".viewer-workspace").getByLabel("Platform credit"),
    ).toBeVisible();
    await expect(dock).toHaveAttribute("data-icon-controls", "true");
    await expect(page.locator(".experience")).toHaveAttribute(
      "data-device-layout",
      profile.name,
    );
    for (const button of await dock.getByRole("button").all()) {
      const bounds = await button.boundingBox();
      expect(bounds!.width).toBeGreaterThanOrEqual(44);
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      await expect(button.locator(".viewer-control-label")).toBeHidden();
      await expect(button).toHaveAccessibleName(/\S/);
    }
    const floorPlan = dock.getByRole("button", { name: "View Floor Plan" });
    await expect(floorPlan).toBeEnabled();
    await floorPlan.hover();
    const tooltip = page.getByRole("tooltip");
    await expect(tooltip).toHaveText("View Floor Plan");
    await expect(floorPlan).toHaveAccessibleDescription("View Floor Plan");
    await expect(floorPlan).not.toHaveAttribute("title");
    const tooltipBounds = await tooltip.boundingBox();
    const controlBounds = await floorPlan.boundingBox();
    expect(tooltipBounds!.y + tooltipBounds!.height).toBeLessThan(
      controlBounds!.y,
    );
    await tooltip.hover();
    await expect(tooltip).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath(`${profile.name}-icon-hover.png`),
    });
    await page.keyboard.press("Escape");
    await expect(tooltip).toBeHidden();
    await expect(floorPlan).not.toHaveAttribute("title");
    await page.mouse.move(400, 200);
    await floorPlan.focus();
    await page.keyboard.press("Tab");
    const accessibility = dock.getByRole("button", { name: "Accessibility" });
    await expect(accessibility).toBeFocused();
    await expect(tooltip).toHaveText("Accessibility");
    await page.keyboard.press("Escape");
    await expect(tooltip).toBeHidden();
    await expect(accessibility).toBeFocused();
    await expect(accessibility).not.toHaveAttribute("aria-describedby", /.+/);
  });
}

test("touch phone keeps names off the canvas and masks the rail during playback", async ({
  browser,
}, testInfo) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 740 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  await publishedViewer(page);
  await page
    .getByRole("button", { name: "Open viewer tools", exact: true })
    .tap();
  const dock = page.locator(".viewer-control-dock:visible");
  const bounds = await dock.boundingBox();
  expect(bounds!.width).toBeLessThanOrEqual(62);
  expect(bounds!.x + bounds!.width).toBeGreaterThanOrEqual(374);
  await dock.getByRole("button", { name: "Walkthrough" }).tap();
  await expect(page.getByRole("tooltip")).toBeHidden();
  await dock.getByRole("button", { name: "Guided tours" }).tap();
  await page.getByRole("button", { name: "Start Tour", exact: true }).tap();
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-tour-focused",
    "true",
  );
  await expect(page.locator(".viewer-control-dock")).toBeHidden();
  await expect(page.getByRole("tooltip")).toBeHidden();
  await page.screenshot({
    path: testInfo.outputPath("phone-focused-tour.png"),
  });
  await context.close();
});

test("legacy opt-out labels and production header anchors and palette remain unchanged", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await publishedViewer(page, false);
  const dock = page.locator(".viewer-control-dock:visible");
  const header = page.locator(".experience-header");
  const output = process.env.MOBILE_VIEWER_ARTIFACTS;
  await expect(page.locator(".mobile-viewer-tools")).toHaveCount(0);
  await expect(header.getByLabel("Platform credit")).toBeHidden();
  await expect(
    page.locator(".viewer-workspace").getByLabel("Platform credit"),
  ).toBeVisible();
  if (output)
    await page.screenshot({
      path: join(output, "desktop-standard-toolbar.png"),
    });
  await expect(dock.locator(".viewer-control-label").first()).toBeVisible();
  await expect(dock.getByRole("button", { name: "Dollhouse" })).toHaveAttribute(
    "title",
    "Dollhouse",
  );
  const production = {
    header: await header.boundingBox(),
    dock: await dock.boundingBox(),
    palette: await dock.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.backgroundColor, style.color, style.borderColor];
    }),
  };
  await page.goto("/experience?tourPreview=1");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect(dock.locator(".viewer-control-label").first()).toBeHidden();
  if (output) {
    await expect(page.locator(".viewer-presentation-cover")).toBeHidden();
    await page.screenshot({ path: join(output, "desktop-icon-toolbar.png") });
  }
  expect(await header.boundingBox()).toEqual(production.header);
  const previewDock = (await dock.boundingBox())!;
  expect(previewDock.x).toBe(production.dock!.x);
  expect(previewDock.y + previewDock.height).toBe(
    production.dock!.y + production.dock!.height,
  );
  expect(previewDock.width).toBeLessThan(production.dock!.width);
  expect(
    await dock.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.backgroundColor, style.color, style.borderColor];
    }),
  ).toEqual(production.palette);
});
