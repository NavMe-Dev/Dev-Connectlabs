import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { chromium } from "@playwright/test";

const options = new Map(
  process.argv.slice(2).map((argument) => {
    const [key, ...value] = argument.replace(/^--/, "").split("=");
    return [key, value.join("=") || "true"];
  }),
);
const origin = new URL(options.get("origin") || "http://127.0.0.1:5187").origin;
const samples = Number(options.get("samples") || 3);
const budgetMs = Number(options.get("budget-ms") || 2000);
if (
  !Number.isInteger(samples) ||
  samples < 1 ||
  samples > 20 ||
  !Number.isFinite(budgetMs) ||
  budgetMs <= 0
)
  throw new Error("Use --samples=1..20 and a positive --budget-ms.");
const profiles = [
  { name: "desktop", width: 1440, height: 900, dpr: 1, mbps: 10, latency: 100 },
  { name: "phone", width: 390, height: 844, dpr: 3, mbps: 10, latency: 100 },
  { name: "phone-4g", width: 390, height: 844, dpr: 3, mbps: 4, latency: 150 },
];
const browser = await chromium.launch({ channel: "chrome" });
const runs = [];
try {
  for (const profile of profiles) {
    for (let sample = 1; sample <= samples; sample++) {
      // A new context gives every run a cold cache while still allowing the
      // browser to reuse a single downloaded image across React handoffs.
      const context = await browser.newContext({
        viewport: { width: profile.width, height: profile.height },
        deviceScaleFactor: profile.dpr,
      });
      try {
        await context.addInitScript(() => {
          Object.defineProperty(navigator, "doNotTrack", { get: () => "1" });
          window.homepageLab = { receptionPaintMs: null, headerPaintMs: null };
          function markImages() {
            document
              .querySelectorAll("img[src*='reception']")
              .forEach((image) =>
                image.setAttribute("elementtiming", "homepage-reception"),
              );
            document
              .querySelectorAll(".experience-header .connectlabs-logo")
              .forEach((image) =>
                image.setAttribute("elementtiming", "homepage-header"),
              );
          }
          new MutationObserver(markImages).observe(document, {
            childList: true,
            subtree: true,
          });
          if (PerformanceObserver.supportedEntryTypes.includes("element"))
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                // Load time alone does not establish that a scene was painted.
                if (!entry.renderTime) continue;
                if (entry.identifier === "homepage-reception")
                  window.homepageLab.receptionPaintMs ??= entry.renderTime;
                if (entry.identifier === "homepage-header")
                  window.homepageLab.headerPaintMs ??= entry.renderTime;
              }
            }).observe({ type: "element", buffered: true });
        });
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.name));
        const cdp = await context.newCDPSession(page);
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: profile.latency,
          downloadThroughput: (profile.mbps * 1e6) / 8,
          uploadThroughput: 1e6 / 8,
          connectionType: "cellular4g",
        });
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        await page.goto(origin + "/experience", { waitUntil: "commit" });
        await page.waitForFunction(
          () =>
            window.homepageLab.receptionPaintMs &&
            window.homepageLab.headerPaintMs,
          undefined,
          { timeout: 20_000 },
        );
        const measured = await page.evaluate(() => ({
          ...window.homepageLab,
          firstContentfulPaintMs: performance.getEntriesByName(
            "first-contentful-paint",
          )[0]?.startTime,
          receptionTransfers: performance
            .getEntriesByType("resource")
            .filter((entry) => /\/reception-[^/]+\.webp/.test(entry.name))
            .map((entry) => ({
              resource: new URL(entry.name).pathname,
              bytes: entry.transferSize,
              completedMs: entry.responseEnd,
            })),
          visibleLoadingPercent: [
            ...document.querySelectorAll(".viewer-preparation-progress"),
          ].some((element) => element.getBoundingClientRect().width > 0),
          threeDStatus:
            document.querySelector('[data-testid="matterport-connection"]')
              ?.textContent || "Not connected yet",
        }));
        const homepageReadyMs = Math.max(
          measured.receptionPaintMs,
          measured.headerPaintMs,
        );
        const row = {
          profile: profile.name,
          sample,
          networkMbps: profile.mbps,
          latencyMs: profile.latency,
          cpuSlowdown: 4,
          ...measured,
          homepageReadyMs,
          withinBudget:
            homepageReadyMs <= budgetMs &&
            !measured.visibleLoadingPercent &&
            !errors.length,
          runtimeErrors: errors,
        };
        runs.push(row);
        console.log(JSON.stringify(row));
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
const summaries = profiles.map(({ name }) => {
  const sorted = runs
    .filter((run) => run.profile === name)
    .map((run) => run.homepageReadyMs)
    .sort((a, b) => a - b);
  return {
    profile: name,
    samples: sorted.length,
    p75Ms: sorted[Math.ceil(sorted.length * 0.75) - 1],
    maxMs: sorted.at(-1),
    budgetMs,
    allWithinBudget: runs
      .filter((run) => run.profile === name)
      .every((run) => run.withinBudget),
  };
});
const report = {
  origin,
  timestamp: new Date().toISOString(),
  browser: browser.version(),
  measurement:
    "Reception image and header painted; does not mean the provider's interactive 3D scene is ready.",
  summaries,
  runs,
};
console.log(JSON.stringify({ summaries }));
if (options.has("output")) {
  const path = options.get("output");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(report, null, 2) + "\n");
}
if (options.has("enforce") && runs.some((run) => !run.withinBudget))
  process.exitCode = 1;
