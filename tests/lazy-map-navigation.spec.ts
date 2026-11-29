import { expect, test, type Page } from "@playwright/test";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";
import { mockMatterport } from "./fixtures/matterport";
import { openViewerTools } from "./fixtures/compact-viewer";

const publication = {
  buildings: [{ id: PEARL_BUILDING_ID, name: "Connect Labs" }],
  floors: [
    {
      id: "floor",
      building_id: PEARL_BUILDING_ID,
      name: "Level 7",
      floor_number: 7,
    },
  ],
  scans: [
    {
      id: "scan",
      building_id: PEARL_BUILDING_ID,
      name: "Connect Labs",
      model_id: "model123456",
      original_url: "https://my.matterport.com/show/?m=model123456",
    },
  ],
  scan_floors: [
    { scan_id: "scan", floor_id: "floor", building_id: PEARL_BUILDING_ID },
  ],
  spaces: [
    {
      id: "office",
      building_id: PEARL_BUILDING_ID,
      floor_id: "floor",
      office_number: "L-30",
      name: "L-30",
      type: "Private office",
      published_status: "Occupied",
      published_company: "Published Company",
    },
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
  polygons: [
    {
      id: "polygon",
      blueprint_id: "plan",
      space_id: "office",
      points: [
        [2326, 885],
        [2682, 885],
        [2739, 909],
        [2693, 1017],
        [2632, 989.52],
        [2326, 989.52],
      ],
    },
  ],
  room_viewpoints: [
    {
      id: "view-office",
      building_id: PEARL_BUILDING_ID,
      scan_id: "scan",
      model_id: "model123456",
      space_id: "office",
      sweep_id: "sweep-1",
      position_x: 4,
      position_y: 5,
      position_z: 6,
      rotation_x: 10,
      rotation_y: 20,
    },
  ],
  markers: [],
  equipment: [],
  building_experiences: [],
};

async function setup(page: Page, failSdk = false) {
  await page.addInitScript(
    ({ failSdk }) => {
      (window as any).__testDelaySdk = !failSdk;
      (window as any).__testFailSdk = failSdk;
    },
    { failSdk },
  );
  await page.route("**/rest/v1/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/rpc/spatial_public_experience")
        ? publication
        : [],
    }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience");
  await expect(
    page.getByRole("button", { name: "Explore the Space", exact: true }),
  ).toBeEnabled();
}

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1440, height: 900 },
]) {
  test.describe(`${viewport.width}px lazy map`, () => {
    test.use({
      viewport,
      isMobile: viewport.width < 900,
      hasTouch: viewport.width < 900,
    });
    test("Explore opens 3D first and delayed loading never blocks switching to 2D", async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await setup(page);
      await expect(page.locator(".viewer-frame iframe")).toHaveCount(0);
      expect(
        await page.evaluate(() => (window as any).__testConnections || 0),
      ).toBe(0);
      await page
        .getByRole("button", { name: "Explore the Space", exact: true })
        .click();
      await expect(page.locator("main.experience")).toHaveAttribute(
        "data-floor-view",
        "matterport",
      );
      await expect(
        page.getByRole("button", { name: "3D", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".viewer-frame iframe")).toHaveCount(1);
      await expect(page.locator(".public-floorplan-canvas")).not.toBeVisible();
      await page.getByRole("button", { name: "2D", exact: true }).click();
      await expect(page.locator(".public-floorplan-canvas")).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Admin", exact: true }),
      ).toHaveCount(0);
      const footerFilters = page.getByRole("navigation", {
        name: "Occupancy filters",
        exact: true,
      });
      await footerFilters
        .getByRole("button", {
          name: "Filter visible spaces: Available",
          exact: true,
        })
        .click();
      await expect(
        page.locator(".public-floorplan-canvas .blueprint-room"),
      ).toHaveCount(0);
      await footerFilters
        .getByRole("button", {
          name: "Filter visible spaces: All Spaces",
          exact: true,
        })
        .click();

      await expect(page.locator(".viewer-frame iframe")).toHaveCount(1);
      await expect(
        page.locator(".experience-footer-host .viewer-control-dock"),
      ).toHaveCount(1);
      await openViewerTools(page);
      const footer = page.locator(
        ".experience-footer-host .viewer-control-dock",
      );
      for (const name of [
        "Dollhouse",
        "Walkthrough",
        "View Floor Plan",
        "Accessibility",
        "Guided tours",
        "Reload 3D view",
        "Open Full View",
      ])
        await expect(
          footer.getByRole("button", { name, exact: true }),
        ).toBeVisible();
      const navigation = page.getByRole("group", {
        name: "Navigation and zoom",
      });
      const canvas = page.locator(".public-floorplan-canvas");
      if (viewport.width < 900) {
        await expect(navigation).toBeVisible();
        const fitted = await canvas.getAttribute("viewBox");
        await canvas.dispatchEvent("wheel", { deltaY: -100 });
        await expect(canvas).not.toHaveAttribute("viewBox", fitted!);
      } else {
        await expect(navigation).toBeVisible();
        expect(
          await navigation.evaluate(
            (el) => !!el.closest(".viewer-control-dock"),
          ),
        ).toBe(false);
        const pad = await navigation.boundingBox();
        expect(pad!.x).toBeGreaterThanOrEqual(0);
        expect(pad!.y).toBeGreaterThanOrEqual(0);
        expect(pad!.x + pad!.width).toBeLessThanOrEqual(viewport.width);
        expect(pad!.y + pad!.height).toBeLessThanOrEqual(viewport.height);
        for (const button of await navigation.getByRole("button").all()) {
          if (!(await button.isVisible())) continue;
          const bounds = await button.boundingBox();
          expect(bounds!.width).toBeGreaterThanOrEqual(44);
          expect(bounds!.height).toBeGreaterThanOrEqual(44);
        }
        const fitted = await canvas.getAttribute("viewBox");
        await navigation
          .getByRole("button", { name: "Zoom in", exact: true })
          .click();
        await expect(canvas).not.toHaveAttribute("viewBox", fitted!);
        const zoomed = await canvas.getAttribute("viewBox");
        await navigation
          .getByRole("button", { name: "Move right", exact: true })
          .click();
        await expect(canvas).not.toHaveAttribute("viewBox", zoomed!);
      }
      // Returning to 3D retains the frame requested by Explore.
      await footer
        .getByRole("button", { name: "Walkthrough", exact: true })
        .click();
      await expect(navigation).toHaveCount(0);
      await expect(page.locator(".viewer-frame iframe")).toHaveCount(1);
      await expect
        .poll(() =>
          page.evaluate(() => typeof (window as any).__testResolveSdk),
        )
        .toBe("function");
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "Connecting SDK…",
      );
      await page
        .locator(".viewer-frame iframe")
        .evaluate((el) => el.setAttribute("data-retained", "yes"));
      await footer
        .getByRole("button", { name: "View Floor Plan", exact: true })
        .click();
      await expect(page.locator("main.experience")).toHaveAttribute(
        "data-floor-view",
        "2d",
      );
      await expect(canvas).toBeVisible();
      await expect(page.locator(".experience-3d-view")).toHaveCSS(
        "visibility",
        "visible",
      );
      await expect(
        footer.getByRole("button", { name: "View Floor Plan", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
      const query = page.getByRole("searchbox", {
        name: "Search all spaces and equipment",
        exact: true,
      });
      await query.fill("L-30");
      await expect(query).toHaveValue("L-30");
      await expect(page.locator(".global-search-result")).toHaveCount(1);
      await page
        .getByRole("button", { name: "Close spaces", exact: true })
        .click();
      await page.getByRole("button", { name: "3D", exact: true }).click();
      await expect(navigation).toHaveCount(0);
      await page.getByRole("button", { name: "2D", exact: true }).click();
      await expect(page.locator(".viewer-frame iframe")).toHaveAttribute(
        "data-retained",
        "yes",
      );
      await page.evaluate(() => (window as any).__testResolveSdk());
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
      );
      await expect(canvas).toBeVisible();
      expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
        1,
      );
      expect(
        await page.evaluate(() => (window as any).__testModes),
      ).not.toContain("mode.floorplan");
      expect(errors).toEqual([]);
      await expect(
        page.locator(".public-floorplan-tools").getByRole("button", {
          name: /^(Fit plan|Zoom 2D FloorPlan in|Zoom 2D FloorPlan out)$/,
        }),
      ).toHaveCount(0);
      const room = canvas.getByRole("button", {
        name: "Space L-30 · Occupied",
        exact: true,
      });
      await room.focus();
      await room.press("Enter");
      await expect(room).toHaveAttribute("aria-pressed", "true");
      const selectedPolygon = room.locator("polygon");
      await expect(selectedPolygon).toHaveAttribute(
        "vector-effect",
        "non-scaling-stroke",
      );
      await expect(selectedPolygon).toHaveCSS("stroke", "rgb(200, 67, 0)");
      await expect(selectedPolygon).toHaveCSS("stroke-width", "3px");
      await page.screenshot({
        path: `test-results/lazy-map-${viewport.width}.png`,
      });
    });
  });
}

test("the footer floor plan remains available after a provider failure", async ({
  page,
}) => {
  await setup(page, true);
  await page
    .getByRole("button", { name: "Explore the Space", exact: true })
    .click();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK unavailable",
  );
  const footer = page.locator(".experience-footer-host .viewer-control-dock");
  await footer
    .getByRole("button", { name: "View Floor Plan", exact: true })
    .click();
  await expect(page.locator(".public-floorplan-canvas")).toBeVisible();
  await expect(
    footer.getByRole("button", { name: "View Floor Plan", exact: true }),
  ).toBeEnabled();
});

test("Available Spaces keeps 2D and the Available filter until 3D is explicitly selected", async ({
  page,
}) => {
  await setup(page);
  await page
    .getByRole("button", { name: "View Available Spaces", exact: true })
    .click();
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await expect(
    page.getByRole("combobox", { name: "Occupancy status", exact: true }),
  ).toHaveValue("Available");
  await page.getByRole("button", { name: "Close spaces", exact: true }).click();
  await expect(page.locator(".viewer-frame iframe")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as any).__testConnections || 0),
  ).toBe(0);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-floor-view",
    "matterport",
  );
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).__testResolveSdk))
    .toBe("function");
  await page.evaluate(() => (window as any).__testResolveSdk());
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
});
