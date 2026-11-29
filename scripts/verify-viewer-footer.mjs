import { chromium, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

// Real publication and SDK. Read-only backend traffic; no challenge automation.
const origin = process.env.CHECK_ORIGIN || "http://127.0.0.1:5173";
const output = "/private/tmp/connectlabs-footer";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: false });
const deadline = setTimeout(() => browser.close(), 120000);
const results = [];
try {
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
  });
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
  const iframe = page.locator(".viewer-frame > iframe");
  await iframe.evaluate((el) => el.setAttribute("data-footer-retained", "yes"));
  for (const name of [
    "Dollhouse",
    "Walkthrough",
    "View Floor Plan",
    "Walkthrough",
  ]) {
    const button = page.getByRole("button", { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true", {
      timeout: 15000,
    });
    await expect(button).toHaveAttribute("aria-busy", "false");
    await page.waitForTimeout(1500);
  }
  const native = page
    .frames()
    .find((frame) => frame.url().includes("my.matterport.com/show/"));
  if (!native) throw new Error("Matterport frame missing");
  for (const [width, height] of [
    [3840, 2160],
    [2560, 1440],
    [1920, 1080],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 740],
  ]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    const footer = await page.locator(".viewer-footer-surface").boundingBox();
    expect(footer.width).toBe(width);
    await expect(page.locator(".viewer-footer-surface")).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
    await expect(iframe).not.toHaveCSS("mask-image", "none");
    expect(await iframe.boundingBox()).toEqual({ x: 0, y: 0, width, height });
    await expect(iframe).toHaveAttribute("data-footer-retained", "yes");
    const cornerButtons = await native
      .locator('button,[role="button"]')
      .evaluateAll((nodes) =>
        nodes
          .filter(
            (el) =>
              /^(View Dollhouse|View Floor Plan|Explore 3D Space|Hide Furniture|Share this Space|Menu)/.test(
                el.getAttribute("aria-label") || "",
              ) && el.getBoundingClientRect().width > 0,
          )
          .map((el) => ({
            label: el.getAttribute("aria-label"),
            top: el.getBoundingClientRect().top,
          })),
      );
    for (const button of cornerButtons)
      expect(button.top).toBeGreaterThanOrEqual(footer.y);
    expect(
      await page.evaluate(
        ({ width, height }) =>
          [1, width / 2, width - 1].every((x) =>
            document
              .elementFromPoint(x, height - 2)
              ?.classList.contains("viewer-footer-surface"),
          ),
        { width, height },
      ),
    ).toBe(true);
    results.push({
      width,
      height,
      nativeCornersClipped: cornerButtons.length,
      retainedViewer: true,
      sdk: "connected",
    });
    if ([3840, 1920, 390].includes(width))
      await page.screenshot({ path: `${output}/footer-${width}.png` });
  }
  await page.getByRole("button", { name: "Ask Craig", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Ask Craig", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  for (const theme of ["light", "dark"]) {
    if ((await page.locator("html").getAttribute("data-theme")) !== theme) {
      await page
        .getByRole("button", { name: `Switch to ${theme} mode`, exact: true })
        .click();
    }
    for (const [width, height] of [
      [1920, 1080],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(400);
      await page.screenshot({
        path: `${output}/floating-${theme}-${width}.png`,
      });
    }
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
