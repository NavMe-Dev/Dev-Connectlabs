import { expect, test } from "@playwright/test";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";

const emptyPublished = {
  buildings: [],
  floors: [],
  scans: [],
  scan_floors: [],
  spaces: [],
  markers: [],
  blueprints: [],
  room_viewpoints: [],
  polygons: [],
  equipment: [],
  desks: [],
  companies: [],
  occupancies: [],
  building_experiences: [],
};

test("reload keeps the first-paint reception until the full-width viewer is ready", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  let release!: () => void;
  const publishedGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/rest/v1/rpc/spatial_public_experience",
    async (route) => {
      await publishedGate;
      await route.fulfill({
        json: {
          ...emptyPublished,
          buildings: [
            { id: PEARL_BUILDING_ID, name: "Connect Labs by Wexford" },
          ],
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
            },
          ],
          scan_floors: [
            {
              id: "sf7",
              building_id: PEARL_BUILDING_ID,
              scan_id: "scan7",
              floor_id: "f7",
            },
          ],
        },
      });
    },
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  try {
    await page.goto("/experience", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".experience-header")).toBeAttached();
    await expect(page.locator("#experience-boot")).toBeVisible();
    release();
    await expect(page.locator(".reception-home")).toBeVisible();
    await expect(page.locator("#experience-boot")).toHaveCount(0);
    const header = await page.locator(".experience-header").boundingBox();
    expect(header?.x).toBeLessThan(40);
    expect(header?.width).toBeGreaterThan(1800);
  } finally {
    release();
  }
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1920, height: 1080 },
]) {
  test(`reception paints before application JavaScript at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    let release!: () => void;
    const application = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/src/main.tsx", async (route) => {
      await application;
      await route.continue().catch(() => {});
    });
    await page.route("**/rest/v1/**", (route) =>
      route.fulfill({
        json: route.request().url().includes("/rpc/spatial_public_experience")
          ? emptyPublished
          : [],
      }),
    );
    try {
      await page.goto("/experience", { waitUntil: "commit" });
      const reception = page.locator("#experience-boot img");
      await expect(reception).toBeVisible();
      await expect
        .poll(() =>
          reception.evaluate(
            (image) =>
              image instanceof HTMLImageElement &&
              image.complete &&
              image.naturalHeight > 0,
          ),
        )
        .toBe(true);
      await expect(page.locator("#root")).toBeEmpty();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      release();
      await expect(page.locator("#experience-boot")).toHaveCount(0);
    } finally {
      release();
    }
  });
}

test("admin documents do not request or display the reception bootstrap", async ({
  page,
}) => {
  const receptionRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/images/responsive/reception-"))
      receptionRequests.push(request.url());
  });
  await page.route("**/src/main.tsx", (route) => route.abort());
  await page.goto("/editor", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#experience-boot")).toHaveCount(0);
  expect(receptionRequests).toEqual([]);
});

test("leaving the experience retires its boot image even before the next animation frame", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => 1;
    window.cancelAnimationFrame = () => {};
  });
  await page.route("**/rest/v1/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/rpc/spatial_public_experience")
        ? emptyPublished
        : [],
    }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await page.goto("/experience");
  await expect(page.locator("#experience-boot")).toBeVisible();
  await page.evaluate(() => {
    history.pushState({}, "", "/editor");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page).toHaveURL(/\/editor$/);
  await expect(page.locator("#experience-boot")).toHaveCount(0);
});

test("a failed experience render exposes workspace recovery above the boot image", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => 1;
    window.cancelAnimationFrame = () => {};
  });
  await page.route(
    /\/src\/components\/PublicExperience\.tsx(?:\?.*)?$/,
    (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: 'export default function BrokenExperience() { throw new Error("Fixture rendering failure"); }',
      }),
  );
  await page.goto("/experience");
  await expect(
    page.getByRole("heading", { name: "Something interrupted your workspace" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Reload workspace", exact: true }),
  ).toBeVisible();
  await expect(page.locator("#experience-boot")).toHaveCount(0);
});
