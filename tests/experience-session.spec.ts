import { expect, test } from "@playwright/test";
import { mockMatterport } from "./fixtures/matterport";

const publication = {
  buildings: [{ id: "b1", name: "ConnectLabs" }],
  floors: [{ id: "f1", building_id: "b1", name: "Level 7", floor_number: 7 }],
  scans: [
    {
      id: "s1",
      building_id: "b1",
      name: "Tour",
      model_id: "3fQTGVuERsL",
      original_url: "https://my.matterport.com/show/?m=3fQTGVuERsL",
    },
  ],
  scan_floors: [
    { id: "sf1", building_id: "b1", scan_id: "s1", floor_id: "f1" },
  ],
  spaces: [],
  markers: [],
  room_viewpoints: [],
  blueprints: [],
  polygons: [],
  building_experiences: [],
};

test("five-minute visitor expiry releases the viewer and the next action starts fresh", async ({
  page,
}) => {
  await page.clock.install();
  await page.addInitScript(() => {
    localStorage.setItem("connectlabs-arrival-v1", "1");
    sessionStorage.setItem("connectlabs-language", "es");
  });
  let reads = 0;
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) => {
    reads++;
    return route.fulfill({ json: publication });
  });
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await mockMatterport(page);
  await page.goto("/experience");
  await expect(page.locator("main.experience")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as any).__testConnections))
    .toBeGreaterThan(0);
  await expect(page.locator(".experience-3d-view")).toHaveAttribute(
    "data-background-loading",
    "false",
  );
  await expect(page.locator('[data-panorama-transition="idle"]')).toHaveCount(
    1,
  );
  await page.clock.fastForward(299_000);
  await expect(page.locator("main.experience")).toBeVisible();
  await page.clock.fastForward(1_000);
  await expect(page.locator("main.experience")).toHaveCount(0);
  await expect(page.locator(".experience-bootstrap")).toBeVisible();
  expect(
    await page.evaluate(() =>
      (window as any).__testLifecycle.includes("disconnect"),
    ),
  ).toBe(true);
  const before = reads;
  await page.mouse.click(500, 500);
  await expect(page.locator("main.experience")).toBeVisible();
  await expect.poll(() => reads).toBeGreaterThan(before);
  await expect(page.locator(".viewer-frame iframe")).toHaveCount(1);
  await expect
    .poll(() => page.evaluate(() => (window as any).__testConnections))
    .toBeGreaterThan(1);
  expect(
    await page.evaluate(() => sessionStorage.getItem("connectlabs-language")),
  ).toBe("es");
});

test("refresh preserves the shared URL and language while refetching publication", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    sessionStorage.setItem("connectlabs-language", "es");
    localStorage.setItem("connectlabs-arrival-v1", "1");
  });
  let reads = 0;
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) => {
    reads++;
    return route.fulfill({ json: publication });
  });
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await mockMatterport(page);
  await page.goto("/experience?category=room-1");
  await expect(page.locator("main.experience")).toBeVisible();
  const before = reads;
  await page.reload();
  await expect(page).toHaveURL(/\/experience\?category=room-1/);
  await expect(page.locator("main.experience")).toBeVisible();
  await expect.poll(() => reads).toBeGreaterThan(before);
  expect(
    await page.evaluate(() => sessionStorage.getItem("connectlabs-language")),
  ).toBe("es");
});

test("kiosk uses five-minute expiration without a background reload", async ({
  page,
}) => {
  await page.clock.install();
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: publication }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await mockMatterport(page);
  let navigations = 0;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) navigations++;
  });
  await page.goto("/experience?kiosk=1");
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-kiosk-mode",
    "true",
  );
  const initialNavigations = navigations;
  await page.clock.fastForward(299_000);
  await expect(page.locator("main.experience")).toBeVisible();
  await page.clock.fastForward(1_000);
  await expect(page.locator("main.experience")).toHaveCount(0);
  expect(navigations).toBe(initialNavigations);
  await page.mouse.click(500, 500);
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-kiosk-mode",
    "true",
  );
  await expect(page).toHaveURL(/\/experience\?kiosk=1$/);
});

test.describe("mobile touch renewal", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });

  test("one returning tap creates a fresh public experience", async ({
    page,
  }) => {
    await page.clock.install();
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: { ...publication, scans: [], scan_floors: [] } }),
    );
    await page.route("**/rest/v1/spatial_equipment*", (route) =>
      route.fulfill({ json: [] }),
    );
    await page.goto("/experience");
    await expect(page.locator("main.experience")).toBeVisible();
    await page.clock.fastForward(300_000);
    await expect(page.locator(".experience-bootstrap")).toBeVisible();
    await page.touchscreen.tap(180, 400);
    await expect(page.locator("main.experience")).toBeVisible();
    await expect(page.locator(".experience-bootstrap")).toHaveCount(0);
  });
});

test("returning from a throttled background tab detects elapsed inactivity", async ({
  page,
}) => {
  await page.clock.install();
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: { ...publication, scans: [], scan_floors: [] } }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.goto("/experience");
  await expect(page.locator("main.experience")).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(300_001);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator(".experience-bootstrap")).toBeVisible();
  await page.mouse.click(500, 500);
  await expect(page.locator("main.experience")).toBeVisible();
});

test("real browser clock expires an untouched visitor session", async ({
  page,
}) => {
  test.skip(
    !process.env.REAL_TIME_SESSION_TEST,
    "Run explicitly for release validation.",
  );
  const idleMs = Number(process.env.REAL_TIME_SESSION_MS) || 300_000;
  test.setTimeout(idleMs + 30_000);
  page.on("console", (message) => {
    if (message.text().includes("connectlabs.experience"))
      console.log("SESSION_DIAGNOSTIC", message.text());
  });
  await page.addInitScript(() =>
    localStorage.setItem("connectlabs-arrival-v1", "1"),
  );
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: { ...publication, scans: [], scan_floors: [] } }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.goto("/experience");
  await expect(page.locator("main.experience")).toBeVisible();
  await page.waitForTimeout(idleMs + 500);
  await expect(page.locator("main.experience")).toHaveCount(0);
  await expect(page.locator(".experience-bootstrap")).toBeVisible();
});
