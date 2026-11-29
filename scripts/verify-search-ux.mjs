import { chromium, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
const origin = process.env.CHECK_ORIGIN || "http://127.0.0.1:5173";
const output = "/private/tmp/connectlabs-search-ux";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: false });
const deadline = setTimeout(() => browser.close(), 120000);
const results = [];
try {
  const context = await browser.newContext();
  await context.route("**/*.supabase.co/**", (route) => {
    const request = route.request();
    return ["GET", "HEAD", "OPTIONS"].includes(request.method()) ||
      request.url().includes("/rpc/spatial_public_experience")
      ? route.continue()
      : route.abort();
  });
  await context.addInitScript(() =>
    localStorage.setItem("connectlabs-arrival-v1", "1"),
  );
  const page = await context.newPage();
  await page.goto(`${origin}/experience`);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
    { timeout: 35000 },
  );
  await page
    .locator(".viewer-frame > iframe")
    .evaluate((el) => el.setAttribute("data-search-retained", "yes"));
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const panel = page.locator(".experience-discovery");
  for (const [width, height, theme] of [
    [1920, 1080, "light"],
    [390, 844, "light"],
    [390, 844, "dark"],
  ]) {
    await page.setViewportSize({ width, height });
    if ((await page.locator("html").getAttribute("data-theme")) !== theme)
      await page
        .getByRole("button", { name: `Switch to ${theme} mode`, exact: true })
        .click();
    const counts = await panel
      .locator(".discovery-categories .discovery-count")
      .allTextContents();
    expect(counts.slice(1).reduce((sum, n) => sum + Number(n), 0)).toBe(
      Number(counts[0]),
    );
    await expect(
      panel.getByRole("button", { name: /^All Spaces|^All Categories/ }),
    ).toHaveCount(0);
    await expect(panel.locator(".experience-spaces-list")).toBeVisible();
    const bounds = await panel.boundingBox();
    for (const button of await panel
      .locator(
        ".discovery-categories button, .discovery-views button, .experience-status-filters button",
      )
      .all()) {
      const box = await button.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(bounds.x);
      expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
      expect(box.y + box.height).toBeLessThan(bounds.y + bounds.height);
    }
    await page.screenshot({ path: `${output}/spaces-${width}-${theme}.png` });
    await panel.locator('[data-category="Lab"]').click();
    await panel.locator('[data-status="available"]').click();
    const spaceCount = await panel.locator(".experience-space").count();
    await panel.locator('[data-content-filter="equipment"]').click();
    await expect(panel.locator(".discovery-categories")).toHaveCount(0);
    await expect(panel.locator(".experience-status-filters")).toHaveCount(0);
    const equipmentCount = await panel
      .locator(".native-equipment-select")
      .count();
    expect(equipmentCount).toBeGreaterThan(0);
    await page.screenshot({
      path: `${output}/equipment-${width}-${theme}.png`,
    });
    await panel.locator(".discovery-views button").first().click();
    await expect(panel.locator('[data-category="Lab"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(panel.locator('[data-status="available"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await panel
      .getByRole("button", { name: "Reset Filters", exact: true })
      .click();
    await expect(page.locator(".viewer-frame > iframe")).toHaveAttribute(
      "data-search-retained",
      "yes",
    );
    results.push({
      width,
      height,
      theme,
      spaces: Number(counts[0]),
      availableLabs: spaceCount,
      equipment: equipmentCount,
      sdk: "connected",
      retainedViewer: true,
    });
  }
  console.log(JSON.stringify(results));
} finally {
  writeFileSync(
    `${output}/results.json`,
    JSON.stringify({ origin, results }, null, 2),
  );
  clearTimeout(deadline);
  await browser.close();
}
