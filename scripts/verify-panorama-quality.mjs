import { chromium, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

// Real anonymous data and the existing player only. No SDK connection/stub,
// private quality settings, challenge automation, source edits or backend writes.
const baseUrl = new URL(
  process.env.PANORAMA_BASE_URL || "http://127.0.0.1:5173",
);
if (!/^https?:$/.test(baseUrl.protocol) || baseUrl.username || baseUrl.password)
  throw new Error(
    "PANORAMA_BASE_URL must be an HTTP(S) URL without credentials.",
  );
const targets = process.env.PANORAMA_WIDTH
  ? [
      {
        width: Number(process.env.PANORAMA_WIDTH),
        height: Number(process.env.PANORAMA_HEIGHT || 1080),
        dpr: Number(process.env.PANORAMA_DPR || 1),
      },
    ]
  : [
      { width: 1920, height: 1080, dpr: 1 },
      { width: 390, height: 844, dpr: 3 },
    ];
if (
  targets.some((target) =>
    Object.values(target).some(
      (value) => !Number.isFinite(value) || value <= 0,
    ),
  )
)
  throw new Error("Viewport dimensions and DPR must be positive numbers.");
const date = new Date().toISOString();
const output = resolve(
  process.env.PANORAMA_OUTPUT_DIR ||
    `docs/panorama-quality/${date.replace(/[:.]/g, "-")}`,
);
mkdirSync(output, { recursive: true });
const report = {
  date,
  baseUrl: baseUrl.href,
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  sourceWorktreeDirty: Boolean(
    execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim(),
  ),
  expectedModel:
    process.env.EXPECTED_PUBLISHED_MODEL ||
    process.env.PANORAMA_EXPECTED_MODEL ||
    null,
  interpretation:
    "Settled camera, pixel dimensions and elapsed time do not certify full-resolution panorama textures.",
  requestedQualityOverrides: [],
  expectedViewports: targets,
  checks: [],
  verdict: "running",
};
const persist = () =>
  writeFileSync(
    `${output}/results.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
const safePath = (input) => {
  try {
    const url = new URL(input);
    return url.origin + url.pathname;
  } catch {
    return "[invalid URL]";
  }
};
const safeError = (error) =>
  String(error?.message || error)
    .replace(/https?:\/\/[^\s)]+/g, (url) => safePath(url))
    .replace(/applicationKey[=:]\s*\S+/gi, "applicationKey=[redacted]")
    .slice(0, 500);
const samePose = (left, right) =>
  left?.mode === right?.mode &&
  left?.sweep === right?.sweep &&
  ["x", "y", "z"].every(
    (axis) => Math.abs(left.position[axis] - right.position[axis]) <= 0.001,
  ) &&
  ["x", "y"].every(
    (axis) => Math.abs(left.rotation[axis] - right.rotation[axis]) <= 0.001,
  );
const providerFrame = (page) =>
  page
    .frames()
    .find((candidate) =>
      candidate.url().startsWith("https://my.matterport.com/show"),
    );
async function inspectProvider(page, item) {
  const text = await providerFrame(page)
    ?.locator("body")
    .innerText({ timeout: 1000 })
    .catch(() => "");
  item.providerHumanVerification =
    /security verification|verify you are human/i.test(text || "");
  item.providerModelUnavailable = /Oops, model not available/i.test(text || "");
  if (item.providerHumanVerification || item.providerModelUnavailable)
    throw new Error(
      item.providerHumanVerification
        ? "Provider human verification requires a person; stopped without interacting with it."
        : "Provider model is unavailable.",
    );
}
async function waitForConnection(page, item) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    await inspectProvider(page, item);
    const status = await page
      .getByTestId("matterport-connection")
      .textContent({ timeout: 1000 })
      .catch(() => "");
    if (status === "SDK connected") return;
    if (/unavailable/i.test(status))
      throw new Error("The existing SDK connection is unavailable.");
    await page.waitForTimeout(250);
  }
  throw new Error("The existing SDK did not connect within 60 seconds.");
}
async function observeExistingSdk(page) {
  return page.evaluate(() => {
    const element = document.querySelector(".viewer-workspace");
    const key =
      element &&
      Object.keys(element).find((key) => key.startsWith("__reactFiber$"));
    let fiber = key && element[key];
    while (fiber) {
      let hook = fiber.memoizedState;
      while (hook && typeof hook === "object") {
        const sdk = hook.memoizedState;
        if (
          sdk?.App?.state?.subscribe &&
          sdk?.Camera?.pose?.subscribe &&
          sdk?.Sweep?.current?.subscribe
        ) {
          const audit = (window.__panoramaQualityAudit = {});
          window.__panoramaQualitySdk = sdk;
          window.__panoramaQualitySubscriptions = [
            sdk.App.state.subscribe((state) => (audit.phase = state.phase)),
            sdk.Camera.pose.subscribe((pose) => {
              audit.pose = {
                mode: pose.mode,
                sweep: pose.sweep,
                position: { ...pose.position },
                rotation: { ...pose.rotation },
              };
              const trace = window.__panoramaQualityTourTrace;
              if (trace && ["travel", "dwell"].includes(trace.phase)) {
                const history = trace[`${trace.phase}Poses`];
                if (history.length < 8000)
                  history.push({
                    elapsedMs: performance.now() - trace.startedAt,
                    pose: structuredClone(audit.pose),
                  });
              }
            }),
            sdk.Sweep.current.subscribe(
              (sweep) =>
                (audit.sweep = {
                  id: sweep.id,
                  sid: sweep.sid,
                  uuid: sweep.uuid,
                  position: sweep.position,
                }),
            ),
          ];
          return true;
        }
        hook = hook.next;
      }
      fiber = fiber.return;
    }
    return false;
  });
}
async function waitForPoint(page) {
  await page.waitForFunction(
    () => {
      const { phase, pose, sweep } = window.__panoramaQualityAudit || {};
      return (
        phase === "appphase.playing" &&
        pose?.mode === "mode.inside" &&
        sweep?.id &&
        [sweep.id, sweep.sid, sweep.uuid].includes(pose.sweep) &&
        sweep.position &&
        Math.hypot(
          pose.position.x - sweep.position.x,
          pose.position.y - sweep.position.y,
          pose.position.z - sweep.position.z,
        ) <= 0.25
      );
    },
    undefined,
    { timeout: 20_000 },
  );
}
async function waitForTourArrival(page, item, panel) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    await inspectProvider(page, item);
    const phase = await panel.getAttribute("data-phase");
    if (["error", "paused", "complete"].includes(phase))
      throw new Error(`The native tour stopped before arrival (${phase}).`);
    const atPoint = await page.evaluate(() => {
      const { phase, pose, sweep } = window.__panoramaQualityAudit || {};
      return (
        phase === "appphase.playing" &&
        pose?.mode === "mode.inside" &&
        sweep?.id &&
        [sweep.id, sweep.sid, sweep.uuid].includes(pose.sweep) &&
        sweep.position &&
        Math.hypot(
          pose.position.x - sweep.position.x,
          pose.position.y - sweep.position.y,
          pose.position.z - sweep.position.z,
        ) <= 0.25
      );
    });
    if (phase === "exploring" && atPoint) return;
    await page.waitForTimeout(250);
  }
  throw new Error(
    "The native tour did not reach a real scan point within 60 seconds.",
  );
}
let browser;
persist();
try {
  browser = await chromium.launch({ channel: "chrome", headless: false });
  report.browser = browser.version();
  for (const target of targets) {
    const item = {
      viewport: { ...target, physicalDevice: false },
      publication: null,
      providerFailures: [],
      providerImages: [],
      runtimeErrors: [],
      backendMutations: [],
      samples: [],
      complete: false,
    };
    report.checks.push(item);
    const context = await browser.newContext({
      viewport: { width: target.width, height: target.height },
      deviceScaleFactor: target.dpr,
      reducedMotion: "no-preference",
    });
    const page = await context.newPage();
    try {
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
        item.backendMutations.push({
          method: request.method(),
          path: url.pathname,
        });
        return route.abort();
      });
      await context.addInitScript(() =>
        localStorage.setItem("connectlabs-arrival-v1", "1"),
      );
      const fromProvider = (request) => {
        try {
          return (
            /(^|\.)(matterport\.com|matterportvr\.cn)$/.test(
              new URL(request.url()).hostname,
            ) || request.frame().url().startsWith("https://my.matterport.com/")
          );
        } catch {
          return false;
        }
      };
      page.on("requestfailed", (request) => {
        if (fromProvider(request)) {
          const error = request.failure()?.errorText;
          item.providerFailures.push({
            path: safePath(request.url()),
            error,
            cancelled: error === "net::ERR_ABORTED",
          });
        }
      });
      page.on("response", async (response) => {
        const contentType = response.headers()["content-type"] || "";
        if (
          fromProvider(response.request()) &&
          contentType.startsWith("image/")
        )
          item.providerImages.push({
            path: safePath(response.url()),
            status: response.status(),
            contentType,
            declaredBytes: Number(response.headers()["content-length"]) || null,
          });
        if (response.url().includes("/rpc/spatial_public_experience")) {
          const data = await response.json().catch(() => null);
          if (data)
            item.publication = {
              status: response.status(),
              models: data.scans?.map((scan) => scan.model_id),
              rooms: data.spaces?.length,
            };
        }
        if (response.status() >= 400 && fromProvider(response.request()))
          item.providerFailures.push({
            path: safePath(response.url()),
            status: response.status(),
          });
      });
      page.on("pageerror", (error) =>
        item.runtimeErrors.push(safeError(error)),
      );
      // SDK/pose/image readiness is checked explicitly below. A slow external
      // subresource must not make the document-navigation check fail first.
      await page.goto(new URL("/experience", baseUrl).href, {
        waitUntil: "domcontentloaded",
        timeout: 60_000,
      });
      const frame = page.locator(".viewer-frame > iframe");
      await expect(frame).toHaveCount(1);
      await frame.evaluate((node) =>
        node.setAttribute("data-quality-viewer", "same"),
      );
      item.modelId = new URL(await frame.getAttribute("src")).searchParams.get(
        "m",
      );
      if (report.expectedModel) expect(item.modelId).toBe(report.expectedModel);
      await waitForConnection(page, item);
      expect(item.publication?.status).toBe(200);
      expect(item.publication?.models).toContain(item.modelId);
      if (!(await observeExistingSdk(page)))
        throw new Error("The existing SDK connection could not be observed.");
      await page
        .getByRole("button", { name: "Walkthrough", exact: true })
        .click();
      await waitForPoint(page);
      const provider = providerFrame(page);
      if (!provider) throw new Error("The real provider iframe was not found.");
      const prefix = `${target.width}-${target.dpr}x`;
      const sampleStart = Date.now();
      async function capture(name) {
        await inspectProvider(page, item);
        const audit = await page.evaluate(() => window.__panoramaQualityAudit);
        const dimensions = await provider.evaluate(() => ({
          viewport: {
            width: innerWidth,
            height: innerHeight,
            dpr: devicePixelRatio,
          },
          canvases: [...document.querySelectorAll("canvas")].map((canvas) => ({
            backing: { width: canvas.width, height: canvas.height },
            bounds: canvas.getBoundingClientRect().toJSON(),
            filter: getComputedStyle(canvas).filter,
            transform: getComputedStyle(canvas).transform,
          })),
        }));
        const sample = {
          name,
          observedAt: new Date().toISOString(),
          elapsedMs: Date.now() - sampleStart,
          audit,
          iframeBounds: await frame.boundingBox(),
          provider: dimensions,
          providerImageResponses: item.providerImages.length,
        };
        await page.screenshot({
          path: `${output}/${prefix}-${name}-viewport.png`,
        });
        try {
          const resolution = {
            width: Math.round(target.width * target.dpr),
            height: Math.round(target.height * target.dpr),
          };
          const factor = Math.min(
            1,
            4096 / Math.max(resolution.width, resolution.height),
          );
          resolution.width = Math.round(resolution.width * factor);
          resolution.height = Math.round(resolution.height * factor);
          const screenshot = await page.evaluate(
            (resolution) =>
              window.__panoramaQualitySdk.Renderer.takeScreenShot(resolution, {
                mattertags: true,
                measurements: true,
                sweeps: true,
                views: true,
              }),
            resolution,
          );
          if (
            typeof screenshot !== "string" ||
            !screenshot.startsWith("data:image/")
          )
            throw new Error("The provider did not return a screenshot.");
          const extension = screenshot.startsWith("data:image/png")
            ? "png"
            : "jpg";
          sample.sdkScreenshot = `${prefix}-${name}-sdk.${extension}`;
          sample.sdkResolution = resolution;
          writeFileSync(
            `${output}/${sample.sdkScreenshot}`,
            Buffer.from(screenshot.split(",")[1], "base64"),
          );
        } catch (error) {
          sample.sdkScreenshotFailure = safeError(error);
        }
        item.samples.push(sample);
        persist();
      }
      await capture("arrival");
      for (const seconds of [5, 10]) {
        await page.waitForTimeout(
          Math.max(1, sampleStart + seconds * 1000 - Date.now()),
        );
        await capture(`after-${seconds}-seconds`);
      }
      item.samePose = item.samples.every((sample) =>
        samePose(item.samples[0].audit.pose, sample.audit.pose),
      );
      expect(item.samePose).toBe(true);
      await expect(frame).toHaveAttribute("data-quality-viewer", "same");
      item.viewerRetained = true;
      if (process.env.PANORAMA_CHECK_TOUR === "1") {
        item.tour = {
          verified: false,
          observationMethod:
            "Read-only subscriptions to the existing SDK Camera.pose and Sweep.current; no command interception.",
        };
        await page
          .getByRole("button", { name: "Guided tours", exact: true })
          .click();
        const panel = page.getByRole("dialog", {
          name: "Guided tours",
          exact: true,
        });
        await expect(panel).toBeVisible();
        await panel
          .getByRole("combobox", { name: "Tour type", exact: true })
          .selectOption("amenities");
        await page.evaluate(() => {
          const startedAt = performance.now();
          const trace = (window.__panoramaQualityTourTrace = {
            phase: "travel",
            startedAt,
            travelPoses: [
              {
                elapsedMs: 0,
                pose: structuredClone(window.__panoramaQualityAudit.pose),
              },
            ],
            dwellPoses: [],
            appCoverObserved: false,
          });
          const observeCover = () => {
            if (document.querySelector(".panorama-transition-cover"))
              trace.appCoverObserved = true;
          };
          observeCover();
          window.__panoramaQualityTourCoverObserver = new MutationObserver(
            observeCover,
          );
          window.__panoramaQualityTourCoverObserver.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ["class", "data-phase"],
          });
        });
        await panel
          .getByRole("button", { name: "Start Tour", exact: true })
          .click();
        await waitForTourArrival(page, item, panel);
        item.tour.before = await page.evaluate(() => {
          const trace = window.__panoramaQualityTourTrace;
          trace.phase = "dwell";
          const pose = structuredClone(window.__panoramaQualityAudit.pose);
          trace.dwellPoses.push({
            elapsedMs: performance.now() - trace.startedAt,
            pose,
          });
          return pose;
        });
        const dwellStarted = Date.now();
        while (Date.now() - dwellStarted < 10_000) {
          await inspectProvider(page, item);
          expect(await panel.getAttribute("data-phase")).toBe("exploring");
          await page.waitForTimeout(
            Math.min(250, Math.max(1, 10_000 - (Date.now() - dwellStarted))),
          );
        }
        const trace = await page.evaluate(() => {
          const trace = window.__panoramaQualityTourTrace;
          trace.phase = "done";
          window.__panoramaQualityTourCoverObserver?.disconnect();
          return {
            travelPoses: trace.travelPoses,
            dwellPoses: trace.dwellPoses,
            appCoverObserved: trace.appCoverObserved,
            after: structuredClone(window.__panoramaQualityAudit.pose),
          };
        });
        item.tour.after = trace.after;
        item.tour.dwellMilliseconds = Date.now() - dwellStarted;
        item.tour.travelPoses = trace.travelPoses;
        item.tour.dwellPoseObservations = trace.dwellPoses.length;
        item.tour.appCoverObserved = trace.appCoverObserved;
        item.tour.motionObserved = trace.travelPoses.some(({ pose }) => {
          const start = trace.travelPoses[0].pose;
          return (
            pose.sweep !== start.sweep ||
            ["x", "y", "z"].some(
              (axis) =>
                Math.abs(pose.position[axis] - start.position[axis]) > 0.001,
            )
          );
        });
        item.tour.observedSweepIds = [
          ...new Set(
            trace.travelPoses.map(({ pose }) => pose.sweep).filter(Boolean),
          ),
        ];
        item.tour.sameSweep = item.tour.before.sweep === item.tour.after.sweep;
        item.tour.yawChange =
          ((((item.tour.after.rotation.y - item.tour.before.rotation.y + 180) %
            360) +
            360) %
            360) -
          180;
        item.tour.fixedPoseDuringDwell =
          samePose(item.tour.before, item.tour.after) &&
          trace.dwellPoses.every(({ pose }) =>
            samePose(item.tour.before, pose),
          );
        await expect(frame).toHaveAttribute("data-quality-viewer", "same");
        item.tour.viewerRetained = true;
        item.tour.verified =
          item.tour.before.mode === "mode.inside" &&
          item.tour.after.mode === "mode.inside" &&
          item.tour.sameSweep &&
          item.tour.fixedPoseDuringDwell &&
          !item.tour.appCoverObserved;
        await page.screenshot({
          path: `${output}/${prefix}-tour-after-ten-seconds.png`,
        });
        await page.keyboard.press("Escape");
        expect(item.tour.verified).toBe(true);
      }
      expect(item.backendMutations).toEqual([]);
      expect(item.runtimeErrors).toEqual([]);
      expect(
        item.providerFailures.filter((failure) => !failure.cancelled),
      ).toEqual([]);
      expect(item.samples.every((sample) => !sample.sdkScreenshotFailure)).toBe(
        true,
      );
      await page.evaluate(() =>
        window.__panoramaQualitySubscriptions?.forEach((subscription) =>
          subscription.cancel(),
        ),
      );
      item.complete = true;
    } catch (error) {
      item.failure = safeError(error);
      await page
        .screenshot({
          path: `${output}/${target.width}-failure.png`,
          timeout: 5000,
        })
        .catch(() => {});
    } finally {
      persist();
      await context.close();
    }
    if (item.providerHumanVerification || item.providerModelUnavailable) break;
  }
  report.verdict =
    report.checks.length === targets.length &&
    report.checks.every((item) => item.complete)
      ? "captured"
      : "failed";
} catch (error) {
  report.failure = safeError(error);
  report.verdict = "failed";
} finally {
  if (browser) await browser.close();
  persist();
  process.exitCode = report.verdict === "captured" ? 0 : 1;
  console.log(
    JSON.stringify({
      verdict: report.verdict,
      output,
      checks: report.checks.map((item) => ({
        width: item.viewport.width,
        model: item.modelId,
        complete: item.complete,
        failure: item.failure,
      })),
    }),
  );
}
