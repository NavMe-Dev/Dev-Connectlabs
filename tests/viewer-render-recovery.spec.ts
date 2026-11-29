import { expect, test, type Page } from "@playwright/test";
import { mockMatterport } from "./fixtures/matterport";

const published = {
  buildings: [{ id: "building", name: "Connect Labs" }],
  floors: [
    { id: "floor", building_id: "building", name: "Level 7", floor_number: 7 },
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
  spaces: [
    {
      id: "lab",
      building_id: "building",
      floor_id: "floor",
      office_number: "L-2",
      name: "Small Lab",
      type: "Lab",
      category: "Lab",
      published_status: "Reserved",
      photos: [],
    },
  ],
  room_viewpoints: [
    {
      id: "lab-view",
      building_id: "building",
      scan_id: "scan",
      model_id: "model123456",
      space_id: "lab",
      sweep_id: "sweep-1",
      position_x: 4,
      position_y: 5,
      position_z: 6,
      rotation_x: 10,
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
  polygons: [],
  equipment: [],
  markers: [],
  companies: [],
  occupancies: [],
  building_experiences: [],
};

async function image(page: Page, blank: boolean) {
  await page.evaluate((blank) => {
    const canvas = document.createElement("canvas");
    canvas.width = 192;
    canvas.height = 108;
    const context = canvas.getContext("2d")!;
    context.fillStyle = blank ? "#171719" : "#e8e5da";
    context.fillRect(0, 0, 192, 108);
    if (!blank) {
      context.fillStyle = "#5a422d";
      context.fillRect(0, 0, 85, 75);
      context.fillStyle = "#e76b22";
      context.fillRect(95, 20, 85, 50);
    }
    (window as any).__testRenderHealthImage = canvas.toDataURL("image/png");
  }, blank);
}

async function setup(page: Page) {
  const writes: string[] = [];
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
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/rpc/spatial_public_experience"))
      return route.fulfill({ json: published });
    if (route.request().method() !== "GET") {
      writes.push(path);
      return route.abort();
    }
    return route.fulfill({ json: [] });
  });
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience?tourPreview=1");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await image(page, true);
  return writes;
}

for (const [width, height] of [
  [390, 844],
  [844, 330],
  [768, 1024],
  [1440, 900],
  [1920, 1080],
]) {
  test(`blank renderer offers an isolated reload and complete map at ${width}x${height}`, async ({
    page,
  }) => {
    test.setTimeout(35_000);
    await page.setViewportSize({ width, height });
    const writes = await setup(page);
    // First verify a genuine arrival; persistent blank output is introduced
    // afterwards. A blank arrival now intentionally stays behind its photo.
    await image(page, false);
    const frame = page.locator(".viewer-frame > iframe");
    await frame.evaluate((node) =>
      node.setAttribute("data-baseline-frame", "true"),
    );
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const directory = page.getByLabel("Published spaces", { exact: true });
    await directory
      .locator(".experience-space")
      .filter({ hasText: "L-2" })
      .click();
    const details = page.getByRole("region", {
      name: "Details for L-2",
      exact: true,
    });
    const openPhoneDetails = async () => {
      if (width === 390 || width === 844)
        await page
          .getByRole("button", {
            name: "L-2 · Space details",
            exact: true,
            expanded: false,
          })
          .click();
    };
    await openPhoneDetails();
    await expect(details).toBeVisible();
    await details
      .getByRole("button", { name: "Take Me There", exact: true })
      .click();
    await openPhoneDetails();
    await expect(
      details.getByRole("button", { name: "Share location", exact: true }),
    ).toBeVisible();
    await page.evaluate(() => ((window as any).__testRenderHealthCaptures = 0));
    await image(page, true);
    const alert = page.locator(".viewer-load-error");
    await expect(alert).toContainText("3D image could not load", {
      timeout: 15_000,
    });
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK unavailable",
    );
    expect(
      await page.evaluate(() => (window as any).__testRenderHealthCaptures),
    ).toBe(2);
    // No automatic reload loop, no losing the selected POI to a page refresh.
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    await expect(
      details.getByRole("button", { name: "Share location", exact: true }),
    ).toHaveCount(0);
    const movesAtFailure = await page.evaluate(
      () => (window as any).__testMoves.length,
    );
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(
      movesAtFailure,
    );
    const map = alert.getByRole("button", {
      name: "View Floor Plan",
      exact: true,
    });
    await expect(map).toBeInViewport();
    await page.screenshot({
      path: `/tmp/connectlabs-blank-ui/recovery-${width}x${height}.png`,
    });
    await expect(frame).toHaveAttribute("data-baseline-frame", "true");
    await image(page, false);
    await page
      .locator(".viewer-load-error")
      .getByRole("button", { name: "Retry experience", exact: true })
      .click();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await expect(page.locator(".viewer-load-error")).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      2,
    );
    await expect(frame).not.toHaveAttribute("data-baseline-frame", "true");
    if (!(await details.isVisible())) await openPhoneDetails();
    await expect(details).toBeVisible();
    if (width === 390) {
      await expect
        .poll(
          () => page.evaluate(() => (window as any).__testRenderHealthCaptures),
          { timeout: 12_000 },
        )
        .toBe(3);
      await expect(page.locator(".viewer-load-error")).toHaveCount(0);
      await page.screenshot({
        path: "/tmp/connectlabs-blank-ui/mobile-reloaded.png",
      });
    }
    await expect(page).toHaveURL(/tourPreview=1/);
    expect(writes).toEqual([]);
  });
}

test("the blank-image recovery opens the complete 2D map without reconnecting", async ({
  page,
}) => {
  await setup(page);
  const alert = page.locator(".viewer-load-error");
  await expect(alert).toContainText("3D image could not load", {
    timeout: 15_000,
  });
  await alert
    .getByRole("button", { name: "View Floor Plan", exact: true })
    .click();
  await expect(page.getByText("2D FloorPlan", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
});

test("a transient blank frame recovers without replacing the iframe", async ({
  page,
}) => {
  await setup(page);
  const frame = page.locator(".viewer-frame > iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-baseline-frame", "true"),
  );
  await expect
    .poll(
      () =>
        page.evaluate(() => (window as any).__testRenderHealthCaptures || 0),
      { timeout: 12_000 },
    )
    .toBe(1);
  await image(page, false);
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__testRenderHealthCaptures || 0),
    )
    .toBe(2);
  await expect(page.locator(".viewer-load-error")).toHaveCount(0);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect(frame).toHaveAttribute("data-baseline-frame", "true");
});

test("a late blank readback cannot fail the hidden 3D viewer after switching to 2D", async ({
  page,
}) => {
  await setup(page);
  await page.evaluate(() => ((window as any).__testRenderHealthHold = true));
  await expect
    .poll(
      () =>
        page.evaluate(() => typeof (window as any).__testResolveRenderHealth),
      { timeout: 12_000 },
    )
    .toBe("function");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await page.evaluate(() => (window as any).__testResolveRenderHealth());
  await expect(page.getByText("2D FloorPlan", { exact: true })).toBeVisible();
  await expect(page.locator(".viewer-frame")).not.toHaveAttribute(
    "data-render-health",
    "blank",
  );
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
});
