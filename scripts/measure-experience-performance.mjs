import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, devices } from "@playwright/test";

const origin = new URL(
  process.env.EXPERIENCE_ORIGIN || "https://connectlabs.navme.space",
).origin;
const profiles = {
  desktop: { viewport: { width: 1440, height: 900 } },
  tablet: devices["iPad (gen 7)"],
  phone: devices["Pixel 7"],
};
const extended = process.argv.includes("--extended");
const resourceDetails = process.argv.includes("--resources");
const screenshots = process.env.EXPERIENCE_SCREENSHOTS;
if (screenshots) await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const mb = (bytes) => Math.round(bytes / 1e4) / 100;

async function measure(device, flow, cache = "cold", connection = "default") {
  const { defaultBrowserType, ...profile } = profiles[device];
  const context = await browser.newContext(profile);
  try {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "doNotTrack", { get: () => "1" });
      sessionStorage.setItem("connectlabs-language", "en");
      const vitals = {
        lcpMs: null,
        cls: 0,
        longestInteractionMs: null,
        longTaskMs: 0,
      };
      window.experienceLab = vitals;
      function observe(type, read, options = {}) {
        if (!PerformanceObserver.supportedEntryTypes.includes(type)) return;
        new PerformanceObserver((list) =>
          list.getEntries().forEach(read),
        ).observe({ type, buffered: true, ...options });
      }
      observe("largest-contentful-paint", (entry) => {
        vitals.lcpMs = entry.startTime;
      });
      let shiftStart = 0,
        previousShift = 0,
        windowScore = 0;
      observe("layout-shift", (entry) => {
        if (entry.hadRecentInput) return;
        if (
          entry.startTime - previousShift >= 1000 ||
          entry.startTime - shiftStart >= 5000
        ) {
          shiftStart = entry.startTime;
          windowScore = 0;
        }
        previousShift = entry.startTime;
        windowScore += entry.value;
        vitals.cls = Math.max(vitals.cls, windowScore);
      });
      observe(
        "event",
        (entry) => {
          if (entry.interactionId)
            vitals.longestInteractionMs = Math.max(
              vitals.longestInteractionMs || 0,
              entry.duration,
            );
        },
        { durationThreshold: 16 },
      );
      observe("longtask", (entry) => {
        vitals.longTaskMs += entry.duration;
      });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(90000);
    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    const networkDetails = new Map();
    if (resourceDetails || connection === "4g")
      await cdp.send("Network.enable");
    if (resourceDetails)
      cdp.on("Network.requestWillBeSent", ({ request, initiator }) => {
        networkDetails.set(request.url, {
          initiator: initiator.type,
          priority: request.initialPriority,
        });
      });
    if (connection === "4g") {
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 150,
        downloadThroughput: 4e6 / 8,
        uploadThroughput: 1e6 / 8,
        connectionType: "cellular4g",
      });
    }
    const intro = page.locator(".cinematic-arrival");
    async function skip() {
      await page
        .getByRole("button", { name: "Skip Intro", exact: true })
        .click();
      await intro.waitFor({ state: "detached" });
    }
    async function usableViewer() {
      await page
        .getByTestId("matterport-connection")
        .filter({ hasText: "SDK connected" })
        .waitFor({ state: "attached" });
      await page
        .locator(".viewer-presentation-cover")
        .waitFor({ state: "detached" });
      await page
        .locator(".viewer-frame > iframe")
        .waitFor({ state: "visible" });
    }
    if (cache === "warm") {
      await page.goto(origin + "/experience", {
        waitUntil: "domcontentloaded",
      });
      await skip();
      await usableViewer();
    }
    const prefix = `${device}-${flow}-${cache}-${connection}`;
    const transfers = [],
      pending = [];
    let failedRequests = 0,
      consoleErrors = 0,
      applicationErrors = 0;
    page.on("requestfailed", () => {
      failedRequests++;
    });
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors++;
    });
    page.on("pageerror", () => {
      applicationErrors++;
    });
    page.on("requestfinished", (request) => {
      const done = performance.now();
      pending.push(
        (async () => {
          const response = await request.response();
          const url = new URL(request.url());
          const headers = response?.headers() || {};
          const size = await request.sizes();
          const timing = request.timing();
          transfers.push({
            done,
            host: url.hostname,
            resource: url.pathname.split("/").at(-1),
            type: request.resourceType(),
            contentType: headers["content-type"],
            cache: headers["cf-cache-status"],
            durationMs:
              timing.responseEnd >= 0 ? timing.responseEnd : undefined,
            bytes: Math.max(0, size.responseBodySize),
            ...networkDetails.get(request.url()),
          });
        })().catch(() => {}),
      );
    });
    const start = performance.now();
    const stages = {};
    await page.goto(
      origin + "/experience" + (flow === "room" ? "?category=L-2" : ""),
      { waitUntil: "domcontentloaded" },
    );
    if (cache === "cold") {
      await intro.waitFor();
      stages.introVisible = performance.now();
      if (flow === "skip") await skip();
      else if (flow === "intro") {
        if (screenshots)
          await page.screenshot({
            path: join(screenshots, `${prefix}-globe.png`),
          });
        await page
          .locator('.cinematic-arrival[data-scene="complete"]')
          .getByRole("button", { name: "Explore the 3D Space" })
          .click();
      }
      await intro.waitFor({ state: "detached" });
    }
    await usableViewer();
    stages.usable3D = performance.now();
    if (screenshots)
      await page.screenshot({ path: join(screenshots, `${prefix}-3d.png`) });
    await page.waitForTimeout(15000);
    stages.after15Seconds = performance.now();
    await page.waitForTimeout(15000);
    stages.after30Seconds = performance.now();
    if (process.argv.includes("--long-room") && flow === "room") {
      await page.waitForTimeout(270000);
      stages.afterFiveMinutes = performance.now();
    }
    const metrics = Object.fromEntries(
      (await cdp.send("Performance.getMetrics")).metrics.map(
        ({ name, value }) => [name, value],
      ),
    );
    const pageMetrics = await page.evaluate(() => ({
      ...window.experienceLab,
      firstContentfulPaintMs: performance.getEntriesByName(
        "first-contentful-paint",
      )[0]?.startTime,
      decodedMainDocumentResourceBytes: performance
        .getEntriesByType("resource")
        .reduce((sum, entry) => sum + entry.decodedBodySize, 0),
    }));
    await Promise.allSettled([...pending]);
    const source = (host) =>
      host === new URL(origin).hostname
        ? "ConnectLabs"
        : /matterport/i.test(host)
          ? "Matterport"
          : /openfree|openstreet|googleapis|gstatic/i.test(host)
            ? "Maps"
            : "Other";
    const totals = Object.fromEntries(
      Object.entries(stages).map(([label, time]) => {
        const measured = transfers.filter((row) => row.done <= time);
        const bySource = {};
        for (const row of measured)
          bySource[source(row.host)] =
            (bySource[source(row.host)] || 0) + row.bytes;
        return [
          label,
          {
            elapsedMs: Math.round(time - start),
            transferredMB: mb(
              measured.reduce((sum, row) => sum + row.bytes, 0),
            ),
            bySourceMB: Object.fromEntries(
              Object.entries(bySource).map(([key, bytes]) => [key, mb(bytes)]),
            ),
          },
        ];
      }),
    );
    console.log(
      JSON.stringify({
        device,
        viewport: profile.viewport,
        flow,
        cache,
        connection,
        totals,
        pageMetrics,
        scriptDurationSeconds: metrics.ScriptDuration,
        jsHeapUsedBytes: metrics.JSHeapUsedSize,
        failedRequests,
        consoleErrors,
        applicationErrors,
        resources: resourceDetails
          ? transfers.map(({ done, ...details }) => details)
          : undefined,
      }),
    );
  } finally {
    await context.close();
  }
}

try {
  const selected = process.env.EXPERIENCE_CASE;
  if (selected) {
    const [device, flow] = selected.split(":");
    if (!(device in profiles) || !["intro", "skip", "room"].includes(flow))
      throw new Error("Use a case such as phone:skip or phone:room.");
    await measure(device, flow);
  } else {
    for (const flow of ["intro", "skip"])
      await Promise.all(
        Object.keys(profiles).map((device) => measure(device, flow)),
      );
    await measure("phone", "room");
    if (extended) {
      await measure("phone", "skip", "warm");
      await measure("phone", "skip", "cold", "4g");
    }
  }
} finally {
  await browser.close();
}
