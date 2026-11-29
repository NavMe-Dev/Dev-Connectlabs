import { chromium, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const baseUrl = new URL(
  process.env.LAYOUT_BASE_URL || "https://connectlabs.navme.space",
);
if (!/^https?:$/.test(baseUrl.protocol) || baseUrl.username || baseUrl.password)
  throw new Error(
    "LAYOUT_BASE_URL must be an HTTP(S) URL without credentials.",
  );
const output = resolve(
  process.env.LAYOUT_OUTPUT_DIR ||
    `/tmp/connectlabs-mobile-layout-${new Date().toISOString().replace(/[:.]/g, "-")}`,
);
mkdirSync(output, { recursive: true });
const report = {
  date: new Date().toISOString(),
  origin: baseUrl.origin,
  physicalDevice: false,
  sdkConnectedByVerifier: false,
  publicationSubstituted: false,
  expectedCommit: process.env.LAYOUT_EXPECTED_COMMIT || null,
  publication: null,
  provider: {
    humanVerification: false,
    modelUnavailable: false,
    verification:
      "unverified: this smoke test checks the app layout, not SDK readiness or native navigation",
  },
  backendMutations: [],
  runtimeErrors: [],
  checks: [],
  verdict: "running",
};
const persist = () =>
  writeFileSync(
    `${output}/results.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
const safeError = (error) =>
  String(error?.message || error)
    .replace(/https?:\/\/[^\s)]+/g, (input) => {
      try {
        const url = new URL(input);
        return url.origin + url.pathname;
      } catch {
        return "[URL]";
      }
    })
    .replace(/applicationKey[=:]\s*\S+/gi, "applicationKey=[redacted]")
    .slice(0, 1200);
let browser;
let page;
const frameSelector = ".viewer-frame > iframe";
async function sameViewer() {
  const frame = page.locator(frameSelector);
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute(
    "data-production-layout-identity",
    "original",
  );
}
async function providerObservation() {
  for (const frame of page
    .frames()
    .filter((frame) => frame.url().startsWith("https://my.matterport.com/"))) {
    const body = await frame
      .locator("body")
      .innerText({ timeout: 1000 })
      .catch(() => "");
    report.provider.humanVerification ||=
      /security verification|verify (?:you are|that you are) (?:a )?human|captcha|checking your browser/i.test(
        body,
      );
    report.provider.modelUnavailable ||= /Oops, model not available/i.test(
      body,
    );
  }
}
async function check(name, work) {
  const item = { name, passed: false };
  report.checks.push(item);
  try {
    item.observations = await work();
    item.passed = true;
  } catch (error) {
    item.failure = safeError(error);
    await page
      ?.screenshot({ path: `${output}/${name}-failure.png`, timeout: 5000 })
      .catch(() => {});
  }
  await providerObservation().catch(() => {});
  persist();
}
async function capture(name) {
  await sameViewer();
  await page.screenshot({ path: `${output}/${name}.png` });
}
async function openPublishedFloorPlan() {
  const map = page.getByRole("button", {
    name: "View Floor Plan",
    exact: true,
  });
  if (!(await map.isVisible()))
    await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(map).toBeEnabled();
  await map.scrollIntoViewIfNeeded();
  await map.click();
  await expect(
    page.getByLabel("Published 2D FloorPlan", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "2D", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await sameViewer();
}
async function headerBackdrop() {
  const backdrop = page.getByTestId("viewer-header-backdrop");
  await expect(backdrop).toBeVisible({ timeout: 20_000 });
  const geometry = await backdrop.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const header = document
      .querySelector(".experience-header")
      ?.getBoundingClientRect();
    const style = getComputedStyle(element);
    const alpha = style.backgroundColor.startsWith("rgba(")
      ? Number(style.backgroundColor.slice(5, -1).split(",").at(-1))
      : style.backgroundColor === "transparent"
        ? 0
        : 1;
    return {
      bounds: rect.toJSON(),
      header: header?.toJSON(),
      opacity: Number(style.opacity),
      alpha,
      background: style.backgroundColor,
      viewport: { width: innerWidth, height: innerHeight },
    };
  });
  expect(geometry.header).toBeTruthy();
  expect(geometry.bounds.x).toBeLessThanOrEqual(1);
  expect(geometry.bounds.y).toBeLessThanOrEqual(1);
  expect(geometry.bounds.right).toBeGreaterThanOrEqual(
    geometry.viewport.width - 1,
  );
  expect(geometry.bounds.bottom).toBeGreaterThanOrEqual(
    geometry.header.bottom - 1,
  );
  expect(geometry.alpha).toBe(1);
  expect(geometry.opacity).toBe(1);
  await sameViewer();
  return geometry;
}
async function planGeometry() {
  return page.locator(".public-floorplan-canvas").evaluate((svg) => {
    const matrix = svg.getScreenCTM();
    const area = svg.getAttribute("data-fit-viewport")?.split(",").map(Number);
    if (!matrix || !area || area.length !== 4) return null;
    const [x, y, width, height] = area;
    const corners = [
      [110, 450],
      [2930, 1410],
    ].map(([px, py]) => new DOMPoint(px, py).matrixTransform(matrix));
    const filters = document
      .querySelector(".public-floorplan-footer .connect-bottom")
      ?.getBoundingClientRect();
    const canvas = svg.getBoundingClientRect();
    const [a, b] = corners;
    return {
      viewport: { width: innerWidth, height: innerHeight },
      canvas: canvas.toJSON(),
      usable: { x, y, width, height },
      fittedPlan: {
        left: a.x,
        top: a.y,
        right: b.x,
        bottom: b.y,
        width: b.x - a.x,
        height: b.y - a.y,
      },
      filters: filters?.toJSON(),
      allCornersFit: corners.every(
        (point) =>
          point.x >= x - 1 &&
          point.x <= x + width + 1 &&
          point.y >= y - 1 &&
          point.y <= y + height + 1,
      ),
      filtersOverlapCanvas:
        !!filters &&
        Math.min(canvas.right, filters.right) -
          Math.max(canvas.left, filters.left) >
          1 &&
        Math.min(canvas.bottom, filters.bottom) -
          Math.max(canvas.top, filters.top) >
          1,
      href: svg.querySelector("image")?.getAttribute("href"),
    };
  });
}
async function assertPlan(name) {
  const canvas = page.locator(".public-floorplan-canvas");
  await expect(canvas).toBeVisible({ timeout: 20_000 });
  await expect
    .poll(
      async () => {
        const geometry = await planGeometry();
        return Boolean(
          geometry?.allCornersFit &&
          Math.max(
            geometry.fittedPlan.width / geometry.usable.width,
            geometry.fittedPlan.height / geometry.usable.height,
          ) >= 0.8,
        );
      },
      { timeout: 10_000 },
    )
    .toBe(true);
  const geometry = await planGeometry();
  expect(geometry.usable.width).toBeGreaterThanOrEqual(180);
  expect(geometry.usable.height).toBeGreaterThanOrEqual(70);
  expect(geometry.filtersOverlapCanvas).toBe(false);
  expect(
    Math.max(
      geometry.fittedPlan.width / geometry.usable.width,
      geometry.fittedPlan.height / geometry.usable.height,
    ),
  ).toBeGreaterThanOrEqual(0.8);
  expect(geometry.canvas.x).toBeGreaterThanOrEqual(-1);
  expect(geometry.canvas.right).toBeLessThanOrEqual(
    geometry.viewport.width + 1,
  );
  expect(geometry.canvas.bottom).toBeLessThanOrEqual(
    geometry.viewport.height + 1,
  );
  for (const button of await page
    .locator(".public-floorplan-footer .connect-bottom button")
    .all()) {
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(-1);
    expect(box.y).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width).toBeLessThanOrEqual(geometry.viewport.width + 1);
    expect(box.y + box.height).toBeLessThanOrEqual(
      geometry.viewport.height + 1,
    );
    expect(
      await button.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return element.contains(
          document.elementFromPoint(
            bounds.x + bounds.width / 2,
            bounds.y + bounds.height / 2,
          ),
        );
      }),
    ).toBe(true);
  }
  await capture(name);
  return geometry;
}
persist();
try {
  browser = await chromium.launch({ channel: "chrome", headless: false });
  report.browser = browser.version();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    reducedMotion: "no-preference",
    locale: "en-US",
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const backend =
      /\.supabase\.(co|in)$/.test(url.hostname) ||
      /^\/(rest|functions|storage|auth)\/v1\//.test(url.pathname);
    if (
      !backend ||
      ["GET", "HEAD", "OPTIONS"].includes(request.method()) ||
      (request.method() === "POST" &&
        (url.pathname === "/rest/v1/rpc/spatial_public_experience" ||
          url.pathname.startsWith("/storage/v1/object/sign/")))
    )
      return route.continue();
    report.backendMutations.push({
      method: request.method(),
      path: url.pathname,
    });
    return route.abort();
  });
  await context.addInitScript(() =>
    localStorage.setItem("connectlabs-arrival-v1", "1"),
  );
  page = await context.newPage();
  page.on("pageerror", (error) => report.runtimeErrors.push(safeError(error)));
  page.on("response", async (response) => {
    if (
      new URL(response.url()).pathname ===
      "/rest/v1/rpc/spatial_public_experience"
    ) {
      const data = await response.json().catch(() => null);
      if (data)
        report.publication = {
          status: response.status(),
          rooms: data.spaces?.length,
          models: data.scans?.map((scan) => scan.model_id),
        };
    }
  });
  const response = await page.goto(new URL("/experience", baseUrl).href, {
    waitUntil: "domcontentloaded",
    timeout: 60_000,
  });
  expect(response?.ok()).toBe(true);
  const frame = page.locator(frameSelector);
  await expect(frame).toHaveCount(1, { timeout: 30_000 });
  await frame.evaluate((element) =>
    element.setAttribute("data-production-layout-identity", "original"),
  );
  report.modelId = new URL(await frame.getAttribute("src")).searchParams.get(
    "m",
  );
  await check("portrait-3d-header", async () => {
    const observation = await headerBackdrop();
    await capture("portrait-3d-header");
    return observation;
  });
  await check("actual-app-fullscreen", async () => {
    const supported = await page.evaluate(
      () =>
        !!document.fullscreenEnabled &&
        typeof Element.prototype.requestFullscreen === "function",
    );
    if (!supported)
      return {
        supported: false,
        result: "unverified: browser does not support app fullscreen",
      };
    const open = page.getByRole("button", {
      name: "Open Full View",
      exact: true,
    });
    await open.scrollIntoViewIfNeeded();
    await open.click();
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document.fullscreenElement ===
              document.querySelector("main.experience"),
          ),
        { timeout: 10_000 },
      )
      .toBe(true);
    const header = await headerBackdrop();
    await capture("actual-app-fullscreen");
    await openPublishedFloorPlan();
    const fullscreenPlan = await assertPlan("actual-fullscreen-2d-map");
    const close = page.getByRole("button", {
      name: "Exit Full View",
      exact: true,
    });
    await close.scrollIntoViewIfNeeded();
    await close.click();
    await expect
      .poll(() => page.evaluate(() => document.fullscreenElement === null))
      .toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await sameViewer();
    return { supported: true, enteredAndExited: true, header, fullscreenPlan };
  });
  if (await page.evaluate(() => !!document.fullscreenElement))
    await page.evaluate(() => document.exitFullscreen());
  await check("portrait-2d", async () => {
    await openPublishedFloorPlan();
    return assertPlan("portrait-2d");
  });
  await page.setViewportSize({ width: 844, height: 330 });
  await check("landscape-2d", async () => {
    await openPublishedFloorPlan();
    return assertPlan("landscape-2d");
  });
  await check("landscape-search-reachable", async () => {
    const search = page.getByRole("button", {
      name: "Search spaces",
      exact: true,
    });
    await expect(search).toBeVisible();
    const box = await search.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(844);
    expect(box.y + box.height).toBeLessThanOrEqual(330);
    await search.click();
    const panel = page.getByRole("complementary", {
      name: "Published spaces",
      exact: true,
    });
    await expect(panel).toBeVisible();
    const input = panel.getByRole("searchbox");
    const close = panel.getByRole("button", {
      name: "Close spaces",
      exact: true,
    });
    const panelBox = await panel.boundingBox();
    const inputBox = await input.boundingBox();
    const closeBox = await close.boundingBox();
    for (const bounds of [panelBox, inputBox, closeBox]) {
      expect(bounds).toBeTruthy();
      expect(bounds.x).toBeGreaterThanOrEqual(-1);
      expect(bounds.y).toBeGreaterThanOrEqual(-1);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(845);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(331);
    }
    await expect(input).toBeVisible();
    await input.click();
    await expect(input).toBeFocused();
    await close.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(close).toBeFocused();
    await capture("landscape-search-open");
    await page.keyboard.press("Enter");
    await expect(panel).toBeHidden();
    const restoredPlan = await assertPlan("landscape-search-closed-plan");
    return {
      search: box,
      panel: panelBox,
      input: inputBox,
      close: closeBox,
      keyboardCloseReachable: true,
      restoredPlan,
    };
  });
  for (const [name, width, height] of [
    ["tablet", 768, 1024],
    ["laptop", 1440, 900],
    ["kiosk", 1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    await check(`${name}-floorplan-navigation`, async () => {
      await openPublishedFloorPlan();
      return assertPlan(`${name}-2d-map`);
    });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await check("portrait-2d-return", () => assertPlan("portrait-2d-return"));
  await check("read-only-session", async () => {
    expect(report.backendMutations).toEqual([]);
    expect(report.runtimeErrors).toEqual([]);
    expect(report.publication?.status).toBe(200);
    expect(report.publication?.models).toContain(report.modelId);
    await sameViewer();
    return {
      backendMutations: 0,
      viewerRetained: true,
      noSdkCreatedByVerifier: true,
    };
  });
} catch (error) {
  report.failure = safeError(error);
} finally {
  await providerObservation().catch(() => {});
  if (browser)
    await browser.close().catch((error) => {
      report.failure ||= safeError(error);
    });
  report.verdict =
    !report.failure &&
    report.checks.length === 10 &&
    report.checks.every((check) => check.passed) &&
    report.backendMutations.length === 0 &&
    report.runtimeErrors.length === 0
      ? "passed"
      : "failed";
  report.finishedAt = new Date().toISOString();
  persist();
  process.exitCode = report.verdict === "passed" ? 0 : 1;
  console.log(
    JSON.stringify({
      verdict: report.verdict,
      results: `${output}/results.json`,
      provider: report.provider,
      checks: report.checks.map(({ name, passed, failure }) => ({
        name,
        passed,
        failure,
      })),
    }),
  );
}
