import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

// Separate live-provider capability check: no admin session, draft writes,
// production changes, mocked Matterport APIs, or navigation outside real sweeps.
const output = resolve(
  process.env.CAMERA_SEQUENCE_SDK_OUTPUT ||
    "artifacts/camera-sequence/live-sdk",
);
await mkdir(output, { recursive: true });
const report = {
  checkedAt: new Date().toISOString(),
  origin: "http://127.0.0.1:5173",
  mocked: false,
  connected: false,
  checks: [],
  limitation: null,
};
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    extraHTTPHeaders: { DNT: "1", "Sec-GPC": "1" },
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    localStorage.setItem("connectlabs-arrival-v1", "1");
    Object.defineProperty(navigator, "doNotTrack", { get: () => "1" });
    Object.defineProperty(navigator, "globalPrivacyControl", {
      get: () => true,
    });
  });
  await page.route("**/rpc/spatial_record_space_visit", (route) =>
    route.fulfill({ json: true }),
  );
  await page.goto(`${report.origin}/experience?tourPreview=1`, {
    waitUntil: "domcontentloaded",
    timeout: 30_000,
  });
  const deadline = Date.now() + 55_000;
  while (Date.now() < deadline) {
    const frame = page
      .frames()
      .find((item) => item.url().startsWith("https://my.matterport.com/show"));
    const providerText = await frame
      ?.locator("body")
      .innerText({ timeout: 500 })
      .catch(() => "");
    if (
      /security verification|verify you are human|just a moment/i.test(
        providerText || "",
      )
    )
      throw new Error(
        "Matterport requires human verification. Live checks stopped without interaction or bypass.",
      );
    if (
      /Oops, model not available|model is not available/i.test(
        providerText || "",
      )
    )
      throw new Error(
        "The provider model is unavailable in this isolated browser.",
      );
    const skip = page.getByRole("button", { name: "Skip Intro", exact: true });
    if (await skip.isVisible()) await skip.click();
    const explore = page.getByRole("button", {
      name: "Explore the Space",
      exact: true,
    });
    if (await explore.isVisible()) await explore.click();
    if (
      (await page
        .getByTestId("matterport-connection")
        .textContent({ timeout: 500 })
        .catch(() => "")) === "SDK connected"
    ) {
      report.connected = true;
      break;
    }
    await page.waitForTimeout(300);
  }
  if (!report.connected)
    throw new Error(
      "The live Matterport SDK did not connect within 55 seconds. Mocked browser tests do not establish live provider behavior.",
    );
  const result = await page.evaluate(async () => {
    const element = document.querySelector(".viewer-workspace");
    const key =
      element &&
      Object.keys(element).find((name) => name.startsWith("__reactFiber$"));
    let fiber = key && element[key];
    let sdk;
    while (fiber && !sdk) {
      for (const candidate of [fiber, fiber.alternate].filter(Boolean)) {
        let hook = candidate.memoizedState;
        while (hook && typeof hook === "object") {
          const value = hook.memoizedState;
          if (value?.Camera?.pose?.subscribe && value?.Sweep?.data?.subscribe) {
            sdk = value;
            break;
          }
          hook = hook.next;
        }
      }
      fiber = fiber.return;
    }
    if (!sdk)
      throw new Error("The existing SDK instance could not be observed.");
    let pose;
    let current;
    const subscriptions = [
      sdk.Camera.pose.subscribe((value) => (pose = value)),
      sdk.Sweep.current.subscribe((value) => (current = value)),
    ];
    try {
      for (let index = 0; index < 50 && (!pose?.sweep || !current?.id); index++)
        await new Promise((resolve) => setTimeout(resolve, 100));
      if (!pose?.sweep || !current?.id)
        throw new Error(
          "The live viewer did not settle at a real capture point.",
        );
      const original = { x: pose.rotation.x, y: pose.rotation.y };
      const sweepId = current.id;
      const before = pose.rotation.y;
      await sdk.Camera.rotate(3, 0, { speed: 6 });
      const after = pose.rotation.y;
      const delta = ((((after - before + 180) % 360) + 360) % 360) - 180;
      const checks = [
        {
          name: "Camera.rotate relative clockwise",
          supported: Math.abs(delta - 3) < 0.8,
        },
      ];
      await sdk.Camera.setRotation(original, { speed: 6 });
      checks.push({
        name: "Camera.setRotation saved orientation",
        supported: true,
      });
      const instant =
        sdk.Camera.TransitionType?.INSTANT || sdk.Sweep.Transition?.INSTANT;
      if (!instant) throw new Error("Native direct transition is unavailable.");
      await sdk.Sweep.moveTo(sweepId, {
        rotation: original,
        transition: instant,
        transitionTime: 0,
      });
      checks.push({
        name: "Sweep.moveTo existing point with native direct transition",
        supported: true,
      });
      checks.push({
        name: "Native smooth/fade enums exposed",
        supported: Boolean(
          sdk.Camera.TransitionType?.FLY && sdk.Camera.TransitionType?.FADEOUT,
        ),
      });
      return {
        checks,
        qualification:
          "Only a small relative turn, orientation restore, and same-point direct transition were exercised. Multi-point route, full-revolution pacing, and all transitions still require real-model review.",
      };
    } finally {
      subscriptions.forEach((subscription) => subscription.cancel());
    }
  });
  report.checks = result.checks;
  report.limitation = result.qualification;
  await page.screenshot({ path: `${output}/viewer.png` });
} catch (error) {
  report.limitation =
    error instanceof Error ? error.message : "Live SDK verification failed.";
} finally {
  await browser.close();
  await writeFile(
    `${output}/report.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
}
