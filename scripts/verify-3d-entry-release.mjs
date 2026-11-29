import { chromium, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

// Anonymous, read-only smoke check against the real publication and provider.
// No stored profile, API substitutions, SDK mocks, or challenge interaction.
const target = new URL(
  process.env.ENTRY_RELEASE_URL || "https://connectlabs.navme.space/experience",
);
if (
  !["http:", "https:"].includes(target.protocol) ||
  target.username ||
  target.password ||
  target.search ||
  target.hash
)
  throw new Error("ENTRY_RELEASE_URL must be a plain HTTP(S) experience URL.");
const output = resolve(
  process.env.ENTRY_RELEASE_OUTPUT ||
    `/tmp/connectlabs-3d-entry-${new Date().toISOString().replace(/[:.]/g, "-")}`,
);
await mkdir(output, { recursive: true });
const report = {
  checkedAt: new Date().toISOString(),
  target: target.href,
  localCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  expectedDeploymentCommit: process.env.ENTRY_RELEASE_COMMIT || null,
  anonymousContexts: true,
  trackingDisabled: true,
  applicationOrProviderResponsesMocked: false,
  physicalDevice: false,
  providerChallenge: null,
  profiles: [],
  verdict: "running",
};
const persist = () =>
  writeFile(`${output}/report.json`, JSON.stringify(report, null, 2) + "\n");
await persist();

const providerDocument = (request) => {
  const url = new URL(request.url());
  return (
    request.isNavigationRequest() &&
    request.resourceType() === "document" &&
    !request.redirectedFrom() &&
    url.hostname === "my.matterport.com" &&
    /^\/show\/?$/.test(url.pathname)
  );
};
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? undefined : "chrome",
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
  headless: process.env.ENTRY_RELEASE_HEADLESS !== "0",
});

async function freshPage(profile, flow) {
  const evidence = {
    flow,
    status: "running",
    checks: [],
    providerDocumentRequests: 0,
    blockedBackendWrites: [],
    errors: [],
    passed: false,
  };
  profile.flows.push(evidence);
  const context = await browser.newContext({
    viewport: profile.viewport,
    isMobile: profile.name === "phone",
    hasTouch: profile.name === "phone",
    locale: "en-US",
    extraHTTPHeaders: { DNT: "1", "Sec-GPC": "1" },
  });
  try {
    expect(await context.cookies()).toEqual([]);
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "doNotTrack", { get: () => "1" });
      Object.defineProperty(navigator, "globalPrivacyControl", {
        get: () => true,
      });
    });
    await context.route("**/*", (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const backend =
        /\.supabase\.(co|in)$/.test(url.hostname) ||
        (url.origin === target.origin &&
          /^\/(rest|functions|storage|auth)\/v1\//.test(url.pathname));
      const readRequest =
        ["GET", "HEAD", "OPTIONS"].includes(request.method()) ||
        (request.method() === "POST" &&
          (url.pathname === "/rest/v1/rpc/spatial_public_experience" ||
            url.pathname.startsWith("/storage/v1/object/sign/")));
      if (!backend || readRequest) return route.continue();
      evidence.blockedBackendWrites.push({
        method: request.method(),
        path: url.pathname,
      });
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(25_000);
    page.on("pageerror", (error) => evidence.errors.push(error.message));
    page.on("request", (request) => {
      if (providerDocument(request)) evidence.providerDocumentRequests++;
    });
    await page.goto(target.href, { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("button", { name: "Explore the Space", exact: true }),
    ).toBeEnabled();
    await expect(page.locator(".viewer-frame iframe")).toHaveCount(0);
    expect(evidence.providerDocumentRequests).toBe(0);
    evidence.checks.push("Reception makes no provider iframe request");
    evidence.moduleAssets = await page
      .locator('script[type="module"][src]')
      .evaluateAll((nodes) => nodes.map((node) => new URL(node.src).pathname));
    expect(await page.evaluate(() => navigator.doNotTrack)).toBe("1");
    return { page, context, evidence };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function inspectProvider(page, evidence) {
  const deadline = Date.now() + 40_000;
  evidence.provider = { status: "connecting", limitation: null };
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      if (!/^https:\/\/my\.matterport\.com\//.test(frame.url())) continue;
      const text = await frame
        .locator("body")
        .innerText({ timeout: 500 })
        .catch(() => "");
      if (
        /security verification|verify you are human|just a moment/i.test(text)
      ) {
        evidence.provider = {
          status: "human-verification",
          limitation:
            "Matterport requested human verification. No provider interaction, retry, or bypass was attempted.",
        };
        report.providerChallenge = {
          firstObservedIn: evidence.screenshotPrefix,
          limitation: evidence.provider.limitation,
        };
        await page.screenshot({
          path: `${output}/${evidence.screenshotPrefix}-provider-challenge.png`,
        });
        return;
      }
      if (/Oops, model not available|model is not available/i.test(text)) {
        evidence.provider = {
          status: "unavailable",
          limitation: "The real Matterport model was unavailable.",
        };
        return;
      }
    }
    const state = await page
      .getByTestId("matterport-connection")
      .textContent({ timeout: 500 })
      .catch(() => "");
    if (state === "SDK connected") {
      evidence.provider = { status: "connected", limitation: null };
      return;
    }
    if (state === "SDK unavailable") {
      evidence.provider = {
        status: "unavailable",
        limitation:
          "The real Matterport SDK reported an unavailable connection.",
      };
      return;
    }
    await page.waitForTimeout(250);
  }
  evidence.provider = {
    status: "timeout",
    limitation: "The real Matterport SDK did not connect within 40 seconds.",
  };
}

try {
  for (const [name, viewport] of [
    ["desktop", { width: 1440, height: 900 }],
    ["phone", { width: 390, height: 844 }],
  ]) {
    const profile = { name, viewport, flows: [] };
    report.profiles.push(profile);
    for (const flow of ["explore", "available"]) {
      if (flow === "explore" && report.providerChallenge) {
        profile.flows.push({
          flow,
          status: "skipped",
          passed: false,
          reason:
            "An earlier provider flow requested human verification. Further provider connection attempts were stopped; this profile's live Explore flow was not verified.",
          providerDocumentRequests: 0,
          checks: [],
        });
        await persist();
        continue;
      }
      let context;
      let page;
      try {
        const prepared = await freshPage(profile, flow);
        ({ context, page } = prepared);
        const { evidence } = prepared;
        evidence.screenshotPrefix = `${name}-${flow}`;
        const main = page.locator("main.experience");
        if (flow === "explore") {
          await page
            .getByRole("button", { name: "Explore the Space", exact: true })
            .click();
          await expect(main).toHaveAttribute("data-floor-view", "matterport");
          await expect(
            page.getByRole("button", { name: "3D", exact: true }),
          ).toHaveAttribute("aria-pressed", "true");
          await expect(
            page.locator(".public-floorplan-canvas"),
          ).not.toBeVisible();
          const iframe = page.locator(".viewer-frame iframe");
          await expect(iframe).toHaveCount(1);
          await expect.poll(() => evidence.providerDocumentRequests).toBe(1);
          const retainedFrame = await iframe.elementHandle();
          evidence.checks.push(
            "Explore enters 3D and requests one provider iframe",
          );
          await page.screenshot({ path: `${output}/${name}-explore-3d.png` });
          await inspectProvider(page, evidence);
          await page.getByRole("button", { name: "2D", exact: true }).click();
          await expect(main).toHaveAttribute("data-floor-view", "2d");
          await expect(page.locator(".public-floorplan-canvas")).toBeVisible();
          expect(await retainedFrame.evaluate((node) => node.isConnected)).toBe(
            true,
          );
          await expect(iframe).toHaveCount(1);
          expect(evidence.providerDocumentRequests).toBe(1);
          evidence.checks.push(
            "2D remains selectable with the original provider iframe retained",
          );
        } else {
          await page
            .getByRole("button", { name: "View Available Spaces", exact: true })
            .click();
          await expect(main).toHaveAttribute("data-floor-view", "2d");
          await expect(page.locator(".public-floorplan-canvas")).toBeVisible();
          await expect(
            page.getByRole("complementary", {
              name: "Published spaces",
              exact: true,
            }),
          ).toBeVisible();
          await expect(
            page.getByRole("button", {
              name: "Filter visible spaces: Available",
              exact: true,
            }),
          ).toHaveAttribute("aria-pressed", "true");
          await expect(page.locator(".viewer-frame iframe")).toHaveCount(0);
          expect(evidence.providerDocumentRequests).toBe(0);
          evidence.checks.push(
            "Available Spaces keeps the filtered directory in 2D without a provider request",
          );
        }
        await page.screenshot({ path: `${output}/${name}-${flow}-2d.png` });
        expect(evidence.blockedBackendWrites).toEqual([]);
        expect(evidence.errors).toEqual([]);
        evidence.passed = true;
        evidence.status = "passed";
      } catch (error) {
        const evidence = profile.flows.at(-1);
        evidence.status = "failed";
        evidence.failure =
          error instanceof Error ? error.message : String(error);
        await page
          ?.screenshot({ path: `${output}/${name}-${flow}-failed.png` })
          .catch(() => {});
      } finally {
        await context?.close();
        await persist();
      }
    }
  }
  const flows = report.profiles.flatMap((profile) => profile.flows);
  report.summary = {
    passed: flows.filter((flow) => flow.status === "passed").length,
    failed: flows.filter((flow) => flow.status === "failed").length,
    skipped: flows.filter((flow) => flow.status === "skipped").length,
  };
  report.verdict = report.summary.failed
    ? "fail"
    : report.summary.skipped
      ? "partial-pass-provider-limitation"
      : flows.some((flow) => flow.provider?.limitation)
        ? "application-pass-with-provider-limitation"
        : "pass";
} finally {
  await browser.close();
  await persist();
  console.log(
    JSON.stringify({
      verdict: report.verdict,
      report: `${output}/report.json`,
    }),
  );
}
if (report.verdict === "fail") process.exitCode = 1;
