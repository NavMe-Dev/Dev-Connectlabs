import { expect, test, type Page } from "@playwright/test";
import { pearlPlanBounds } from "../src/lib/pearl-plan-bounds";
import { mockMatterport } from "./fixtures/matterport";

const publication = {
  buildings: [{ id: "building", name: "Connect Labs" }],
  floors: [
    { id: "floor", building_id: "building", name: "Level 7", floor_number: 7 },
  ],
  scans: [
    {
      id: "scan",
      building_id: "building",
      name: "Connect Labs",
      model_id: "model123456",
      original_url: "https://my.matterport.com/show/?m=model123456",
    },
  ],
  scan_floors: [
    { scan_id: "scan", floor_id: "floor", building_id: "building" },
  ],
  spaces: [
    {
      id: "office",
      building_id: "building",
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
  room_viewpoints: [],
  markers: [],
  equipment: [],
  building_experiences: [],
};

async function setup(
  page: Page,
  options: { delaySdk?: boolean; failSdk?: boolean; noPlan?: boolean } = {},
) {
  await page.addInitScript(({ delaySdk, failSdk }) => {
    localStorage.setItem("connectlabs-arrival-v1", "1");
    let fullscreen: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => fullscreen,
    });
    Element.prototype.requestFullscreen = async function () {
      fullscreen = this;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
    document.exitFullscreen = async () => {
      fullscreen = null;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
    (window as any).__testDelaySdk = Boolean(delaySdk);
    (window as any).__testFailSdk = Boolean(failSdk);
  }, options);
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({
      json: options.noPlan
        ? { ...publication, blueprints: [], polygons: [] }
        : publication,
    }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience?tourPreview=1");
  const frame = page.locator(".viewer-frame > iframe");
  await expect(frame).toHaveCount(1);
  const source = await frame.getAttribute("src");
  await frame.evaluate((node) =>
    node.setAttribute("data-floorplan-retained", "true"),
  );
  return async (connections: number) => {
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute("data-floorplan-retained", "true");
    await expect(frame).toHaveAttribute("src", source!);
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      connections,
    );
    expect(
      await page.evaluate(() => (window as any).__testModes),
    ).not.toContain("mode.floorplan");
  };
}

async function expectCompletePlan(page: Page) {
  await expect(
    page.getByRole("button", { name: "2D", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  const canvas = page.locator(".public-floorplan-canvas");
  await expect(canvas).toBeVisible();
  await expect(canvas.locator("image")).toHaveAttribute(
    "clip-path",
    "url(#public-pearl-plan-crop)",
  );
  await expect
    .poll(() =>
      canvas.evaluate((node, bounds) => {
        const svg = node as SVGSVGElement;
        const matrix = svg.getScreenCTM();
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
        // Fit the complete drawing at its native aspect ratio. A wide drawing
        // need not fill the height of a tall phone viewport.
        const scale = Math.min(width / bounds.w, height / bounds.h);
        return (
          width > 0 &&
          height > 0 &&
          x >= 0 &&
          y >= 0 &&
          x + width <= innerWidth + 1 &&
          y + height <= (visualViewport?.height || innerHeight) + 1 &&
          a.x >= x - 1 &&
          a.y >= y - 1 &&
          b.x <= x + width + 1 &&
          b.y <= y + height + 1 &&
          Math.abs(b.x - a.x - bounds.w * scale) <= 2 &&
          Math.abs(b.y - a.y - bounds.h * scale) <= 2
        );
      }, pearlPlanBounds),
    )
    .toBe(true);
}

const drawingButton = (page: Page) =>
  page.getByRole("button", { name: "2D", exact: true });

for (const profile of [
  { name: "phone portrait", width: 390, height: 844 },
  { name: "phone landscape", width: 844, height: 330 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "laptop", width: 1440, height: 900 },
  { name: "kiosk", width: 1920, height: 1080 },
]) {
  test.describe(profile.name, () => {
    test.use({
      viewport: { width: profile.width, height: profile.height },
      isMobile: profile.name.startsWith("phone"),
      hasTouch: profile.name.startsWith("phone") || profile.name === "tablet",
    });
    test(`${profile.name} 2D tab opens the complete published drawing and retains filters`, async ({
      page,
    }) => {
      await page.setViewportSize(profile);
      const fullViewProfile =
        profile.name === "laptop" || profile.name === "phone portrait";
      const retained = await setup(page);
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
      );
      if (profile.name.startsWith("phone"))
        await page
          .getByRole("button", { name: "Open viewer tools", exact: true })
          .click();
      await expect(
        page.getByRole("button", { name: "Walkthrough", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      if (fullViewProfile) {
        await page
          .getByRole("button", { name: "Open Full View", exact: true })
          .click();
        await expect
          .poll(() =>
            page.evaluate(() =>
              document.fullscreenElement?.matches("main.experience"),
            ),
          )
          .toBe(true);
      }
      await drawingButton(page).click();
      await expectCompletePlan(page);
      if (fullViewProfile)
        expect(
          await page
            .locator(".public-floorplan-canvas")
            .evaluate((node) => document.fullscreenElement?.contains(node)),
        ).toBe(true);
      const openSearch = page.getByRole("button", {
        name: "Search spaces",
        exact: true,
      });
      const search = page.getByRole("group", {
        name: "Search spaces",
        exact: true,
      });
      const occupancy = search.getByRole("button", {
        name: /^Occupancy status\b/i,
      });
      const selectSearchStatus = async (name: string) => {
        await occupancy.click();
        const options = page.getByRole("dialog", { name: "Occupancy status" });
        await options.getByRole("checkbox", { name: "All statuses" }).check();
        await options.getByRole("checkbox", { name }).check();
        await options.getByRole("button", { name: "Close" }).last().click();
      };
      const closeSearch = page.getByRole("button", {
        name: "Close spaces",
        exact: true,
      });
      const mapFilters = page
        .locator(".public-floorplan-footer")
        .getByRole("navigation", { name: "Occupancy filters" });
      const mapFilter = (name: string) =>
        mapFilters.getByRole("button", {
          name: `Filter visible spaces: ${name}`,
          exact: true,
        });
      const tapMapFilter = async (name: string) => {
        const filter = mapFilter(name);
        if (profile.name === "tablet") await filter.tap();
        else await filter.click();
      };
      const mappedSpaces = page.locator(
        ".public-floorplan-canvas .blueprint-room",
      );
      await expect(mapFilters.getByRole("button")).toHaveText([
        "All Spaces",
        "Occupied",
        "Available",
        "Reserved",
      ]);
      await expect(mapFilters).toBeInViewport();
      await expect(search).toBeHidden();
      if (profile.name === "tablet") {
        for (const filter of await mapFilters.getByRole("button").all()) {
          const bounds = await filter.boundingBox();
          expect(bounds?.width).toBeGreaterThanOrEqual(44);
          expect(bounds?.height).toBeGreaterThanOrEqual(44);
          const hitTest = await filter.evaluate((button) => {
            const { x, y, width, height } = button.getBoundingClientRect();
            const target = document.elementFromPoint(
              x + width / 2,
              y + height / 2,
            );
            return {
              hit: target === button || button.contains(target),
              button: { x, y, width, height },
              target: target
                ? {
                    tag: target.tagName,
                    className: target.getAttribute("class"),
                    label: target.getAttribute("aria-label"),
                    bounds: (() => {
                      const rect = target.getBoundingClientRect();
                      return {
                        x: rect.x,
                        y: rect.y,
                        width: rect.width,
                        height: rect.height,
                      };
                    })(),
                  }
                : null,
            };
          });
          expect(hitTest.hit, JSON.stringify(hitTest)).toBe(true);
        }
      }
      await expect(mapFilter("All Spaces")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await tapMapFilter("Reserved");
      await expect(mappedSpaces).toHaveCount(0);
      await tapMapFilter("All Spaces");
      await expect(mappedSpaces).toHaveCount(1);
      await openSearch.click();
      await expect(mapFilters).toBeInViewport();
      await tapMapFilter("Occupied");
      await expect(occupancy).toContainText("Occupied");
      await expect(mappedSpaces).toHaveCount(1);
      await selectSearchStatus("Available");
      await expect(mapFilter("Available")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(mappedSpaces).toHaveCount(0);
      await closeSearch.click();
      await expect(mapFilter("Available")).toBeVisible();
      await page.getByRole("button", { name: "3D", exact: true }).click();
      await expect(mapFilters).toBeHidden();
      await drawingButton(page).click();
      await expectCompletePlan(page);
      await expect(mapFilter("Available")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(mappedSpaces).toHaveCount(0);
      await openSearch.click();
      await expect(occupancy).toContainText("Available");
      await page
        .getByLabel("Published spaces", { exact: true })
        .getByRole("button", { name: "Clear", exact: true })
        .click();
      await closeSearch.click();
      await page
        .getByRole("button", { name: "Space L-30 · Occupied", exact: true })
        .click();
      const mobileViewer =
        (await page
          .locator("main.experience")
          .getAttribute("data-mobile-viewer")) === "true";
      if (mobileViewer)
        await page
          .getByRole("button", { name: "L-30 · Space details", exact: true })
          .click();
      await expect(
        page.getByRole("region", { name: "Details for L-30", exact: true }),
      ).toBeVisible();
      await expect(mapFilters).toBeInViewport();
      await page.getByRole("button", { name: "3D", exact: true }).click();
      await drawingButton(page).click();
      await expectCompletePlan(page);
      await expect(
        page.getByRole("region", { name: "Details for L-30", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.locator(".public-floorplan-canvas .blueprint-room.selected"),
      ).toHaveCount(mobileViewer ? 1 : 0);
      await retained(1);
      await page.screenshot({
        path: `test-results/floorplan-navigation-${profile.width}x${profile.height}.png`,
      });
      if (fullViewProfile) {
        await page
          .getByRole("button", { name: "Exit Full View", exact: true })
          .click();
        await expect
          .poll(() => page.evaluate(() => document.fullscreenElement))
          .toBeNull();
        await expectCompletePlan(page);
      }
    });
  });
}

test("2D drawing is available while the 3D SDK is still connecting", async ({
  page,
}) => {
  const retained = await setup(page, { delaySdk: true });
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "Connecting SDK…",
  );
  await expect(drawingButton(page)).toBeEnabled();
  await drawingButton(page).click();
  await expectCompletePlan(page);
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).__testResolveSdk))
    .toBe("function");
  await retained(0);
  await page.evaluate(() => (window as any).__testResolveSdk());
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expectCompletePlan(page);
  await retained(1);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Walkthrough", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("2D drawing remains available when the 3D SDK cannot connect", async ({
  page,
}) => {
  const retained = await setup(page, { failSdk: true });
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK unavailable",
  );
  await expect(drawingButton(page)).toBeEnabled();
  await drawingButton(page).click();
  await expectCompletePlan(page);
  await retained(0);
});

test("the provider's native Floorplan event keeps the model and footer active", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const retained = await setup(page);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.evaluate(() => (window as any).__testEmitMode("mode.floorplan"));
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "View Floor Plan", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".viewer-control-dock")).toBeVisible();
  await expect(page.locator(".public-floorplan-canvas")).toHaveCount(0);
  await retained(1);
});

test("a floor without a published drawing still supports the native model floor plan", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const retained = await setup(page, { noPlan: true });
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect(drawingButton(page)).toBeDisabled();
  const native = page.getByRole("button", {
    name: "View Floor Plan",
    exact: true,
  });
  await expect(native).toBeEnabled();
  await native.click();
  await expect(native).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".public-floorplan-canvas")).toHaveCount(0);
  await expect(page.locator(".viewer-control-dock")).toBeVisible();
  await expect(page.locator(".viewer-frame > iframe")).toHaveAttribute(
    "data-floorplan-retained",
    "true",
  );
});
