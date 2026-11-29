import { expect, test, type Page } from "@playwright/test";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";
import { mockMatterport, readLookAroundCalls } from "./fixtures/matterport";

test.use({
  launchOptions: {
    channel: "chrome",
    args: ["--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"],
  },
});

const ACCESSIBILITY_KEY = "connectlabs-accessibility-v1";
const LANGUAGE_KEY = "connectlabs-language";
const spaceId = "session-space";
const published = {
  buildings: [{ id: PEARL_BUILDING_ID, name: "ConnectLabs" }],
  floors: [
    {
      id: "f7",
      building_id: PEARL_BUILDING_ID,
      name: "Level 7",
      floor_number: 7,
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
  scan_floors: [{ id: "sf7", scan_id: "scan7", floor_id: "f7" }],
  spaces: [
    {
      id: spaceId,
      building_id: PEARL_BUILDING_ID,
      floor_id: "f7",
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
  markers: [],
  blueprints: [],
  polygons: [],
  equipment: [],
  building_experiences: [],
};

async function setup(page: Page, shared = false) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await mockMatterport(page);
  await page.addInitScript(() => {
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
  await page.goto(shared ? "/experience?category=L-3" : "/experience");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
}

const preferences = (page: Page) =>
  page.evaluate(
    (key) => JSON.parse(sessionStorage.getItem(key) || "null"),
    ACCESSIBILITY_KEY,
  );

async function openAccessibility(page: Page) {
  const home = page.locator(".reception-home");
  if (await home.isVisible())
    await home
      .getByRole("button", { name: "Explore the 3D Space", exact: true })
      .click();
  await page
    .getByRole("button", { name: "Accessibility", exact: true })
    .click();
  return page.getByRole("dialog", {
    name: "Accessibility Center",
    exact: true,
  });
}

async function expectArrived(page: Page) {
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expect(
    page.getByLabel("Details for L-3", { exact: true }),
  ).toBeVisible();
}

const rotations = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __testRotations: { rotation: { x: number; y: number } }[];
        }
      ).__testRotations,
  );

test("accessibility selections survive reload only in the current tab session", async ({
  page,
}) => {
  await setup(page);
  const dialog = await openAccessibility(page);
  for (const name of [
    "Bigger Text",
    "Contrast",
    "Highlight Links",
    "Text Spacing",
    "Pause Animations",
    "Hide Images",
    "Dyslexia Friendly",
    "Cursor",
    "Line Height",
    "Text Align",
    "Saturation",
  ]) {
    await dialog.getByRole("button", { name, exact: true }).click();
  }
  await dialog.getByRole("switch", { name: "Oversized Widget" }).click();
  const selected = await preferences(page);
  expect(selected).toMatchObject({
    scale: 1.25,
    contrastMode: "invert",
    underlineLinks: true,
    textSpacing: 1,
    motion: "reduce",
    hideImages: true,
    dyslexia: "friendly",
    cursor: "large",
    lineHeight: 1,
    textAlign: "left",
    saturation: "low",
    oversized: true,
  });
  expect(
    await page.evaluate((key) => localStorage.getItem(key), ACCESSIBILITY_KEY),
  ).toBeNull();
  await dialog
    .locator("summary")
    .filter({ hasText: "Audio and Language" })
    .click();
  await dialog.locator(".language-selector select").selectOption("es");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), LANGUAGE_KEY),
  ).toBe("es");
  expect(
    await page.evaluate((key) => localStorage.getItem(key), LANGUAGE_KEY),
  ).toBeNull();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "true",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-scaled",
    "true",
  );
  expect(await preferences(page)).toEqual(selected);
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  expect(
    await page.evaluate((key) => localStorage.getItem(key), ACCESSIBILITY_KEY),
  ).toBeNull();
});

test("a new tab starts with defaults and ignores persistent choices from older versions", async ({
  page,
  context,
}) => {
  await page.addInitScript(
    ({ key, languageKey }) => {
      localStorage.setItem(
        key,
        JSON.stringify({ scale: 2, motion: "reduce", hideImages: true }),
      );
      localStorage.setItem(languageKey, "fr");
    },
    { key: ACCESSIBILITY_KEY, languageKey: LANGUAGE_KEY },
  );
  await setup(page);
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "false",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-scaled",
    "false",
  );
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  const dialog = await openAccessibility(page);
  await dialog
    .getByRole("button", { name: "Bigger Text", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Pause Animations", exact: true })
    .click();
  expect(await preferences(page)).toMatchObject({
    scale: 1.25,
    motion: "reduce",
  });
  await dialog
    .locator("summary")
    .filter({ hasText: "Audio and Language" })
    .click();
  await dialog.locator(".language-selector select").selectOption("es");

  const newTab = await context.newPage();
  await setup(newTab);
  await expect(newTab.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "false",
  );
  await expect(newTab.locator("html")).toHaveAttribute(
    "data-a11y-scaled",
    "false",
  );
  expect(await preferences(newTab)).toMatchObject({
    scale: 1,
    motion: "system",
    hideImages: false,
  });
  await expect(newTab.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "true",
  );
  await newTab.evaluate((key) => {
    window.dispatchEvent(
      new StorageEvent("storage", {
        key,
        newValue: JSON.stringify({ scale: 2, motion: "reduce" }),
        storageArea: localStorage,
      }),
    );
  }, ACCESSIBILITY_KEY);
  await expect(newTab.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "false",
  );
  await newTab.close();
});

test("blocked preference storage keeps controls usable in memory", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
  });
  await setup(page);
  const dialog = await openAccessibility(page);
  await dialog
    .getByRole("button", { name: "Bigger Text", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Pause Animations", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "true",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-scaled",
    "true",
  );
  await dialog
    .getByRole("button", { name: "Reset to Defaults", exact: true })
    .click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "false",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-scaled",
    "false",
  );
  expect(errors).toEqual([]);
});

test("Reduce motion ends automatic arrival but Replay Intro permits one run without changing preferences", async ({
  page,
}) => {
  await setup(page, true);
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "globe",
  );
  await page
    .getByRole("button", { name: "Reduce motion", exact: true })
    .click();
  await expectArrived(page);
  const reduced = await preferences(page);
  expect(reduced.motion).toBe("reduce");
  await page.getByRole("button", { name: "Replay Intro", exact: true }).click();
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "globe",
  );
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-playback-requested",
    "true",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "true",
  );
  expect(await preferences(page)).toEqual(reduced);
  await page.getByRole("button", { name: "Skip Intro", exact: true }).click();
  await expectArrived(page);
  await expect(page.locator("main")).toHaveAttribute(
    "data-intro-playback-requested",
    "false",
  );
  expect(await preferences(page)).toEqual(reduced);
  await page.reload();
  await expectArrived(page);
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "true",
  );
});

test("an explicitly replayed reduced-motion intro pans the room and restores reduced motion after completion", async ({
  page,
}) => {
  await page.clock.install();
  await page.addInitScript(() => {
    (window as any).__testEnableCameraRotate = true;
  });
  await setup(page, true);
  await page
    .getByRole("button", { name: "Reduce motion", exact: true })
    .click();
  await expectArrived(page);
  await page.getByRole("button", { name: "Replay Intro", exact: true }).click();
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "globe",
  );
  await page.clock.runFor(17_000);
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "matterport",
  );
  await page.clock.runFor(13_000);
  await expectArrived(page);
  await page.clock.runFor(4_000);
  const midTour = await readLookAroundCalls(page);
  expect(midTour.length).toBeGreaterThan(5);
  await expect(page.locator("main")).toHaveAttribute(
    "data-intro-playback-requested",
    "false",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "true",
  );
  expect((await preferences(page)).motion).toBe("reduce");
  await page.clock.runFor(35_000);
  const endedCount = (await readLookAroundCalls(page)).length;
  await page.clock.runFor(1_000);
  expect((await readLookAroundCalls(page)).length).toBe(endedCount);
});

test("device reduced motion skips automatic arrival while explicit Replay Intro can animate", async ({
  page,
}) => {
  await setup(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/experience?category=L-3");
  await expectArrived(page);
  expect((await preferences(page)).motion).toBe("system");
  await page.getByRole("button", { name: "Replay Intro", exact: true }).click();
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "globe",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "true",
  );
  await page.keyboard.press("Escape");
  await expectArrived(page);
  await expect(page.locator("main")).toHaveAttribute(
    "data-intro-playback-requested",
    "false",
  );
  expect((await preferences(page)).motion).toBe("system");
  await page.reload();
  await expectArrived(page);
});

test("Reduce motion during an explicit replay revokes playback permission immediately", async ({
  page,
}) => {
  await setup(page, true);
  await page.getByRole("button", { name: "Skip Intro", exact: true }).click();
  await expectArrived(page);
  await page.getByRole("button", { name: "Replay Intro", exact: true }).click();
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-playback-requested",
    "true",
  );
  await page
    .getByRole("button", { name: "Reduce motion", exact: true })
    .click();
  await expectArrived(page);
  await expect(page.locator("main")).toHaveAttribute(
    "data-intro-playback-requested",
    "false",
  );
  await expect(page.locator("html")).toHaveAttribute(
    "data-a11y-motion",
    "true",
  );
  expect((await preferences(page)).motion).toBe("reduce");
});
