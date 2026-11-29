import { expect, test, type Page } from "@playwright/test";
import { openSpaceDetailsIfCollapsed } from "./fixtures/compact-viewer";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";
import { mockMatterport } from "./fixtures/matterport";

test.use({
  launchOptions: {
    channel: "chrome",
    args: ["--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"],
  },
});

const spaceId = "intro-space";
const published = {
  buildings: [{ id: PEARL_BUILDING_ID, name: "ConnectLabs" }],
  floors: [
    {
      id: "floor7",
      building_id: PEARL_BUILDING_ID,
      floor_number: 7,
      name: "Level 7",
    },
  ],
  scans: [
    {
      id: "scan7",
      building_id: PEARL_BUILDING_ID,
      model_id: "dAEG5d4UhFo",
      original_url: "https://my.matterport.com/show/?m=dAEG5d4UhFo",
    },
  ],
  scan_floors: [{ id: "sf7", scan_id: "scan7", floor_id: "floor7" }],
  spaces: [
    {
      id: spaceId,
      building_id: PEARL_BUILDING_ID,
      floor_id: "floor7",
      office_number: "L-3",
      type: "Medium Lab",
      category: "Lab",
      published_status: "Available",
      photos: [],
    },
  ],
  room_viewpoints: [
    {
      id: "view3",
      building_id: PEARL_BUILDING_ID,
      scan_id: "scan7",
      model_id: "dAEG5d4UhFo",
      space_id: spaceId,
      sweep_id: "sweep-1",
      position_x: 4,
      position_y: 5,
      position_z: 6,
      rotation_x: 10,
      rotation_y: 20,
    },
  ],
  blueprints: [],
  polygons: [],
  markers: [],
  equipment: [],
  building_experiences: [],
};

async function setup(page: Page) {
  await mockMatterport(page);
  await page.addInitScript(() => {
    sessionStorage.setItem(
      "connectlabs-accessibility-v1",
      JSON.stringify({ tooltips: true }),
    );
    localStorage.setItem("connectlabs-arrival-v1", "1");
  });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {},
        layers: [
          {
            id: "background",
            type: "background",
            paint: { "background-color": "#d5dce0" },
          },
        ],
      },
    }),
  );
  await page.goto("/experience?room=L-3");
}

async function expectSeparateTooltip(page: Page) {
  const skip = page.getByRole("button", { name: "Skip Intro", exact: true });
  const tooltip = page.getByRole("tooltip");
  await expect(tooltip).toBeVisible();
  await expect
    .poll(async () => {
      const button = await skip.boundingBox();
      const box = await tooltip.boundingBox();
      if (!button || !box) return false;
      return (
        box.x + box.width <= button.x ||
        button.x + button.width <= box.x ||
        box.y + box.height <= button.y ||
        button.y + button.height <= box.y
      );
    })
    .toBe(true);
  const box = (await tooltip.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(7);
  expect(box.y).toBeGreaterThanOrEqual(7);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - 7);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - 7);
}

for (const [width, height] of [
  [1440, 900],
  [390, 844],
]) {
  test(`Skip Intro tooltip stays outside the focused button at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await setup(page);
    const skip = page.getByRole("button", { name: "Skip Intro", exact: true });
    await expect(skip).toBeFocused();
    await expect(page.getByRole("tooltip")).toHaveText("Skip Intro");
    await expectSeparateTooltip(page);
    const panel = await page.locator(".arrival-panel").boundingBox();
    const tip = await page.getByRole("tooltip").boundingBox();
    expect(tip!.y + tip!.height).toBeLessThanOrEqual(panel!.y - 7);
    await page.keyboard.press("Shift+Tab");
    await expect(
      page.getByRole("button", { name: "Pause Animation", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(skip).toBeFocused();
    await expectSeparateTooltip(page);
    expect(
      await skip.evaluate((element) => getComputedStyle(element).boxShadow),
    ).toContain("inset");
    await expect(page).toHaveURL(/\?category=L-3$/);
    await page.keyboard.press("Enter");
    await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
    await openSpaceDetailsIfCollapsed(page, "L-3");
    await expect(
      page.getByLabel("Details for L-3", { exact: true }),
    ).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              window as unknown as { __testMoves?: { id: string }[] }
            ).__testMoves?.at(-1)?.id,
        ),
      )
      .toBe("sweep-1");
  });
}

test("tooltip measures wrapped content and repositions after viewport resize", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page);
  const skip = page
    .locator(".cinematic-arrival")
    .getByRole("button", { name: "Skip Intro", exact: true });
  await skip.evaluate((element) => {
    element.setAttribute(
      "title",
      "Skip this introduction and open the selected L-3 location directly in the interactive walkthrough.",
    );
    element.blur();
    element.focus({ preventScroll: true });
  });
  await expect(page.getByRole("tooltip")).toContainText(
    "Skip this introduction",
  );
  await expectSeparateTooltip(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await expectSeparateTooltip(page);
});
