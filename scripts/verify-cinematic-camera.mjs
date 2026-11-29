import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { chromium } from "@playwright/test";
import {
  classifyRenderedScene,
  renderedSceneGate,
} from "./lib/rendered-scene-health.mjs";

// Read-only real-provider behavior and broad blank-scene gate. Full image
// fidelity and local scan defects still require separate visual review.
// BASE=https://connectlabs.navme.space OUTPUT=/tmp/cinematic-smoke \
// EXPECTED_COMMIT=<release-sha> RELEASE_ROOT=<clean-checkout> node scripts/verify-cinematic-camera.mjs
// Optional: PROFILES=mobile PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/current/chrome
// ROOM_LABEL=L-2 selects that exact published room label/name and fails if it
// is missing, ambiguous, or lacks an enabled saved viewpoint; default is L-30.
// Each selected profile starts its own fresh normal browser process.
const releaseRoot = resolve(
  process.env.RELEASE_ROOT ||
    resolve(dirname(fileURLToPath(import.meta.url)), ".."),
);
const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: releaseRoot,
  encoding: "utf8",
}).trim();
const expectedCommit = process.env.EXPECTED_COMMIT || sourceCommit;
const base = new URL(process.env.BASE || "https://connectlabs.navme.space");
if (
  !["http:", "https:"].includes(base.protocol) ||
  base.username ||
  base.password ||
  base.search
)
  throw new Error(
    "BASE must be an HTTP(S) origin without credentials/query parameters.",
  );
const output = resolve(
  process.env.OUTPUT || "/tmp/connectlabs-cinematic-production",
);
const expectedModel = process.env.EXPECTED_MODEL || "msie3zFeryv";
const requestedRoomLabel = process.env.ROOM_LABEL?.trim();
if (requestedRoomLabel === "")
  throw new Error("ROOM_LABEL must not be blank when provided.");
const requestedProfiles = new Set(
  (process.env.PROFILES || "desktop,mobile").split(","),
);
const browserExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
mkdirSync(output, { recursive: true });
const report = {
  date: new Date().toISOString(),
  origin: base.origin,
  expectedCommit,
  sourceCommit,
  requestedRoomLabel: requestedRoomLabel || null,
  qualification:
    "One fresh normal Chrome process per selected profile; anonymous desktop/mobile contexts; existing app SDK subscriptions and supported Renderer.takeScreenShot only. Settled raw provider images must pass a broad blank/placeholder pixel gate. This does not certify image quality, full-resolution textures, local scan defects, or physical devices. App and iframe-region screenshots retain composited application overlays; raw scene captures exclude them.",
  profiles: [],
  complete: false,
  visualReview: "required",
  renderGate: {
    passed: false,
    qualification:
      "All settled raw provider scene captures must be rendered; blank and unknown evidence fail.",
  },
};
const persist = () =>
  writeFileSync(
    `${output}/results.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
const safePath = (value) => {
  try {
    const url = new URL(value);
    return url.origin + url.pathname;
  } catch {
    return "[invalid URL]";
  }
};
const safeText = (value, limit = 500) =>
  String(value ?? "")
    .replace(/https?:\/\/[^\s)]+/g, safePath)
    .replace(/applicationKey[=:]\s*\S+/gi, "applicationKey=[redacted]")
    .slice(0, limit);
const safeError = (error) => safeText(error?.message || error);
const providerResourceCategory = (value) => {
  const url = new URL(value);
  return url.hostname === "events.matterport.com" &&
    url.pathname === "/api/v1/event"
    ? "telemetry"
    : "scene-or-sdk";
};
const providerFailureIsNonfatal = (failure) =>
  failure.cancelled || failure.category === "telemetry";
function recordProviderFailure(item, url, detail) {
  const entry = {
    timestamp: new Date().toISOString(),
    path: safePath(url),
    category: providerResourceCategory(url),
    ...detail,
  };
  item.providerFailures.push(entry);
  if (entry.category === "telemetry") item.telemetryDiagnostics.push(entry);
}
function correlateConsoleErrors(item) {
  for (const error of item.runtimeErrors) {
    const nearest = item.consoleErrors
      .map((entry) => ({
        ...entry,
        deltaMs: entry.timestampMs - error.timestampMs,
      }))
      .filter((entry) => Math.abs(entry.deltaMs) <= 5000)
      .sort((a, b) => Math.abs(a.deltaMs) - Math.abs(b.deltaMs))[0];
    // Correlation supplies evidence; it never exempts a runtime error.
    error.nearestConsoleError = nearest || null;
  }
}
const angle = (a, b) => Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const finite = (point) =>
  point && [point.x, point.y, point.z].every(Number.isFinite);
const aliases = (point) => [point.id, point.sid, point.uuid].filter(Boolean);
const retainedFrames = new WeakMap();
const provider = (page) =>
  page
    .frames()
    .find((frame) => frame.url().startsWith("https://my.matterport.com/show"));
async function inspectProvider(page, item) {
  const text = await provider(page)
    ?.locator("body")
    .innerText({ timeout: 1000 })
    .catch(() => "");
  if (/security verification|verify you are human/i.test(text || "")) {
    item.humanVerification = true;
    throw new Error(
      "Provider human verification; stopped without interaction or retry.",
    );
  }
  if (/Oops, model not available|model is not available/i.test(text || "")) {
    item.modelUnavailable = true;
    throw new Error("Provider model unavailable.");
  }
}
async function wait(page, item, predicate, description, timeout = 60000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    await inspectProvider(page, item);
    if (await predicate()) return;
    const status = await page
      .getByTestId("matterport-connection")
      .textContent({ timeout: 1000 })
      .catch(() => "");
    if (/unavailable/i.test(status))
      throw new Error("Existing SDK is unavailable.");
    await page.waitForTimeout(250);
  }
  throw new Error(description);
}
async function enterPublicExperience(page, item) {
  await wait(
    page,
    item,
    async () => {
      const skip = page.getByRole("button", {
        name: "Skip Intro",
        exact: true,
      });
      if (await skip.isVisible()) {
        await skip.click();
        return false;
      }
      const explore = page.getByRole("button", {
        name: "Explore the Space",
        exact: true,
      });
      if (await explore.isVisible()) {
        await explore.click();
        return false;
      }
      return page
        .getByRole("button", { name: "Search spaces", exact: true })
        .isVisible();
    },
    "The public entry did not expose the experience controls.",
    30000,
  );
}
async function observeSdk(page, requireFresh = false) {
  return page.evaluate((requireFresh) => {
    const element = document.querySelector(".viewer-workspace");
    const key =
      element &&
      Object.keys(element).find((key) => key.startsWith("__reactFiber$"));
    let fiber = key && element[key];
    while (fiber) {
      for (const candidate of [fiber, fiber.alternate].filter(Boolean)) {
        let hook = candidate.memoizedState;
        while (hook && typeof hook === "object") {
          const sdk = hook.memoizedState;
          if (
            sdk?.Camera?.pose?.subscribe &&
            sdk?.Sweep?.data?.subscribe &&
            sdk?.App?.state?.subscribe &&
            (!requireFresh || sdk !== window.__cinematicProductionPreviousSdk)
          ) {
            const audit = (window.__cinematicProductionAudit = {
              points: [],
              trace: [],
              recording: false,
            });
            window.__cinematicProductionSdk = sdk;
            window.__cinematicProductionSubscriptions = [
              sdk.App.state.subscribe((state) => (audit.phase = state.phase)),
              sdk.Camera.pose.subscribe((pose) => {
                audit.pose = {
                  mode: pose.mode,
                  sweep: pose.sweep,
                  position: { ...pose.position },
                  rotation: { ...pose.rotation },
                  projection: Array.from(pose.projection || []),
                };
                if (audit.recording && audit.trace.length < 3000)
                  audit.trace.push({
                    elapsedMs: performance.now() - audit.startedAt,
                    pose: structuredClone(audit.pose),
                  });
              }),
              sdk.Sweep.current.subscribe(
                (point) =>
                  (audit.current = {
                    id: point.id,
                    sid: point.sid,
                    uuid: point.uuid,
                    enabled: point.enabled,
                    position: { ...point.position },
                  }),
              ),
              sdk.Sweep.data.subscribe({
                onCollectionUpdated: (collection) =>
                  (audit.points = Object.values(collection).map((point) => ({
                    id: point.id,
                    sid: point.sid,
                    uuid: point.uuid,
                    enabled: point.enabled,
                    position: { ...point.position },
                  }))),
              }),
            ];
            return true;
          }
          hook = hook.next;
        }
      }
      fiber = fiber.return;
    }
    return false;
  }, requireFresh);
}
const observation = (page) =>
  page.evaluate(() => structuredClone(window.__cinematicProductionAudit));
async function arrive(
  page,
  item,
  target,
  heading,
  additional = async () => true,
) {
  let stableSince;
  await wait(
    page,
    item,
    async () => {
      const audit = await observation(page),
        pose = audit?.pose,
        current = audit?.current;
      const ready =
        audit?.phase === "appphase.playing" &&
        pose?.mode === "mode.inside" &&
        current &&
        aliases(target).includes(current.id) &&
        aliases(target).includes(pose.sweep) &&
        finite(pose.position) &&
        distance(pose.position, target.position) <= 0.05 &&
        angle(pose.rotation.x, heading.x) <= 2 &&
        angle(pose.rotation.y, heading.y) <= 2;
      if (!ready || !(await additional())) {
        stableSince = undefined;
        return false;
      }
      stableSince ??= Date.now();
      return Date.now() - stableSince >= 300;
    },
    "The intended photographic position and authored heading did not settle.",
  );
}
const bounded = async (operation, milliseconds, description) => {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(description)), milliseconds);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};
async function captureRenderedScene(page, prefix) {
  try {
    const captured = await bounded(
      page.evaluate(async () => {
        const width = Math.round(innerWidth * devicePixelRatio),
          height = Math.round(innerHeight * devicePixelRatio);
        if (width <= 0 || height <= 0 || width > 4096 || height > 4096)
          return {
            status: "unknown",
            reason: "native-screenshot-dimensions-unsupported",
            requested: { width, height },
          };
        const renderer = window.__cinematicProductionSdk?.Renderer;
        if (typeof renderer?.takeScreenShot !== "function")
          return {
            status: "unknown",
            reason: "public-renderer-screenshot-unavailable",
          };
        const url = await renderer.takeScreenShot(
          { width, height },
          {
            mattertags: false,
            measurements: false,
            sweeps: false,
            views: false,
          },
        );
        if (
          typeof url !== "string" ||
          !/^data:image\/(?:jpeg|jpg|png|webp);base64,/i.test(url)
        )
          return {
            status: "unknown",
            reason: "invalid-provider-image",
            requested: { width, height },
          };
        return { url, requested: { width, height } };
      }),
      4500,
      "public-renderer-screenshot-timeout",
    );
    if (!captured.url) return captured;
    const decoded = await bounded(
      page.evaluate(async ({ url, requested }) => {
        const photo = new Image();
        photo.src = url;
        await photo.decode();
        const width = photo.naturalWidth,
          height = photo.naturalHeight;
        if (width !== requested.width || height !== requested.height)
          return {
            status: "unknown",
            reason: "provider-image-size-mismatch",
            width,
            height,
          };
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context)
          return {
            status: "unknown",
            reason: "decoded-pixel-readback-unavailable",
          };
        context.drawImage(photo, 0, 0);
        const data = context.getImageData(0, 0, width, height).data;
        const rgba = [],
          columns = Math.min(96, width),
          rows = Math.min(96, height);
        for (let row = 0; row < rows; row++)
          for (let column = 0; column < columns; column++) {
            const x = Math.min(
              width - 1,
              Math.floor(((column + 0.5) * width) / columns),
            );
            const y = Math.min(
              height - 1,
              Math.floor(((row + 0.5) * height) / rows),
            );
            const offset = (y * width + x) * 4;
            rgba.push(
              data[offset],
              data[offset + 1],
              data[offset + 2],
              data[offset + 3],
            );
          }
        canvas.width = canvas.height = 0;
        return { width, height, rgba };
      }, captured),
      4500,
      "provider-image-decode-timeout",
    );
    const extension = /^data:image\/png/i.test(captured.url)
      ? "png"
      : /^data:image\/webp/i.test(captured.url)
        ? "webp"
        : "jpg";
    const file = `${prefix}-raw-scene.${extension}`;
    writeFileSync(
      `${output}/${file}`,
      Buffer.from(captured.url.split(",")[1], "base64"),
    );
    return {
      ...(decoded.status ? decoded : classifyRenderedScene(decoded)),
      file,
      source: "public-Renderer.takeScreenShot",
      requested: captured.requested,
      decoded: { width: decoded.width, height: decoded.height },
      sampledAfterProviderArrival: true,
    };
  } catch (error) {
    const detail = safeError(error);
    return {
      status: "unknown",
      reason: /timeout/.test(detail)
        ? detail
        : "provider-screenshot-or-decode-failed",
      detail,
    };
  }
}
async function waitForStreamingAllowance(page, item) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    await inspectProvider(page, item);
    await page.waitForTimeout(
      Math.max(0, Math.min(500, deadline - Date.now())),
    );
  }
}
async function requireRenderedScene(page, item, prefix) {
  const result = await captureRenderedScene(page, prefix);
  item.renderChecks.push({ endpoint: prefix, ...result });
  persist();
  if (result.status !== "rendered")
    throw new Error(
      `Settled scene rendering is ${result.status}: ${result.reason}`,
    );
  return result;
}
async function capture(page, prefix) {
  await page.screenshot({ path: `${output}/${prefix}-app.png` });
  const frame = provider(page);
  if (!frame) return null;
  const canvases = frame.locator("canvas");
  const measurements = await canvases.evaluateAll((nodes) =>
    nodes.map((node, index) => {
      const box = node.getBoundingClientRect();
      return {
        index,
        width: node.width,
        height: node.height,
        cssWidth: box.width,
        cssHeight: box.height,
        visible: box.width > 0 && box.height > 0,
      };
    }),
  );
  const largest = measurements
    .filter((row) => row.visible)
    .sort((a, b) => b.cssWidth * b.cssHeight - a.cssWidth * a.cssHeight)[0];
  if (largest)
    await canvases
      .nth(largest.index)
      .screenshot({ path: `${output}/${prefix}-iframe-region.png` });
  return {
    viewport: await frame.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      dpr: devicePixelRatio,
    })),
    canvas: largest || null,
  };
}
async function checkStill(page, item, scene, target, heading) {
  await arrive(
    page,
    item,
    target,
    heading,
    scene.kind === "tour"
      ? async () =>
          page
            .getByRole("dialog", { name: "Guided tours", exact: true })
            .getAttribute("data-phase")
            .then((phase) => phase === "exploring")
      : undefined,
  );
  scene.before = (await observation(page)).pose;
  scene.sameIframeBefore = await retainedFrames
    .get(page)
    .evaluate(
      (node) =>
        node.isConnected &&
        document.querySelector(".viewer-frame > iframe") === node,
    );
  scene.visibleApplicationCovers = await page
    .locator(".viewer-presentation-cover, .panorama-transition-cover")
    .evaluateAll(
      (nodes) =>
        nodes.filter((node) => {
          const box = node.getBoundingClientRect(),
            css = getComputedStyle(node);
          return (
            box.width > 0 &&
            box.height > 0 &&
            css.display !== "none" &&
            css.visibility !== "hidden" &&
            css.opacity !== "0"
          );
        }).length,
    );
  scene.surface = await capture(page, `${item.name}-${scene.kind}-arrival`);
  await page.evaluate(() => {
    const audit = window.__cinematicProductionAudit;
    audit.trace = [];
    audit.startedAt = performance.now();
    audit.recording = true;
  });
  console.log(
    JSON.stringify({
      profile: item.name,
      scene: scene.kind,
      stage: "observed-arrival-start10s",
    }),
  );
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    await inspectProvider(page, item);
    await page.waitForTimeout(
      Math.max(0, Math.min(500, deadline - Date.now())),
    );
  }
  const audit = await observation(page);
  await page.evaluate(
    () => (window.__cinematicProductionAudit.recording = false),
  );
  scene.after = audit.pose;
  scene.sameIframeAfter = await retainedFrames
    .get(page)
    .evaluate(
      (node) =>
        node.isConnected &&
        document.querySelector(".viewer-frame > iframe") === node,
    );
  scene.trace = audit.trace;
  if (scene.kind === "tour")
    await page
      .getByRole("dialog", { name: "Guided tours", exact: true })
      .getByRole("button", { name: "Pause tour", exact: true })
      .click();
  scene.afterSurface = await capture(
    page,
    `${item.name}-${scene.kind}-after10s`,
  );
  scene.renderedScene = await requireRenderedScene(
    page,
    item,
    `${item.name}-${scene.kind}-after10s`,
  );
  const samples = [
    scene.before,
    ...scene.trace.map((row) => row.pose),
    scene.after,
  ];
  scene.maxPositionDrift = Math.max(
    ...samples.map((pose) => distance(pose.position, scene.before.position)),
  );
  scene.maxYawDrift = Math.max(
    ...samples.map((pose) => angle(pose.rotation.y, scene.before.rotation.y)),
  );
  scene.cumulativeYaw = samples
    .slice(1)
    .reduce(
      (sum, pose, index) =>
        sum + angle(pose.rotation.y, samples[index].rotation.y),
      0,
    );
  scene.sameSweep = samples.every(
    (pose) =>
      aliases(target).includes(pose.sweep) && pose.mode === "mode.inside",
  );
  scene.projectionObserved = samples.every(
    (pose) => pose.projection.length === 16,
  );
  scene.maxProjectionDrift = scene.projectionObserved
    ? Math.max(
        ...samples.flatMap((pose) =>
          pose.projection.map((value, index) =>
            Math.abs(value - scene.before.projection[index]),
          ),
        ),
      )
    : null;
  scene.passed =
    scene.sameIframeBefore &&
    scene.sameIframeAfter &&
    scene.visibleApplicationCovers === 0 &&
    scene.sameSweep &&
    scene.maxPositionDrift <= 0.05 &&
    scene.maxYawDrift <= 2 &&
    scene.cumulativeYaw <= 5 &&
    (!scene.projectionObserved || scene.maxProjectionDrift <= 0.0001) &&
    scene.renderedScene.status === "rendered";
  if (!scene.passed)
    throw new Error(
      `${scene.kind} did not remain still during its10-second viewing interval.`,
    );
  console.log(
    JSON.stringify({
      profile: item.name,
      scene: scene.kind,
      stage: "pass",
      yawDrift: scene.maxYawDrift,
      cumulativeYaw: scene.cumulativeYaw,
    }),
  );
  persist();
}
async function captureNextStop(page, item, guide, target, heading) {
  const shot = { from: "C-1", to: "C-2", frames: [], arrived: false };
  item.nextStopTransition = shot;
  await page.evaluate(() => {
    const audit = window.__cinematicProductionAudit;
    audit.trace = [];
    audit.startedAt = performance.now();
    audit.recording = true;
  });
  const started = Date.now();
  await guide.getByRole("button", { name: "Next stop", exact: true }).click();
  while (Date.now() - started < 30_000) {
    await inspectProvider(page, item);
    const frameStarted = Date.now();
    const file = `${output}/${item.name}-tour-next-${String(shot.frames.length).padStart(2, "0")}.png`;
    await page.screenshot({ path: file });
    const audit = await observation(page);
    const phase = await guide.getAttribute("data-phase");
    shot.frames.push({
      elapsedMs: Date.now() - started,
      file,
      phase,
      pose: audit.pose,
    });
    const pose = audit.pose;
    if (
      ["exploring", "paused"].includes(phase) &&
      pose.mode === "mode.inside" &&
      aliases(target).includes(pose.sweep) &&
      distance(pose.position, target.position) <= 0.05 &&
      angle(pose.rotation.x, heading.x) <= 2 &&
      angle(pose.rotation.y, heading.y) <= 2
    ) {
      shot.arrived = true;
      break;
    }
    if (["error", "complete"].includes(phase)) break;
    await page.waitForTimeout(Math.max(0, 250 - (Date.now() - frameStarted)));
  }
  shot.trace = (await observation(page)).trace;
  await page.evaluate(() => {
    window.__cinematicProductionAudit.recording = false;
  });
  console.log(
    JSON.stringify({
      profile: item.name,
      scene: "tour-next",
      arrived: shot.arrived,
      frames: shot.frames.length,
      elapsedMs: Date.now() - started,
    }),
  );
  persist();
  if (!shot.arrived)
    throw new Error(
      "The next real guided stop did not arrive during transition sampling.",
    );
  await arrive(page, item, target, heading);
  await waitForStreamingAllowance(page, item);
  shot.renderedScene = await requireRenderedScene(
    page,
    item,
    `${item.name}-tour-next-after10s`,
  );
}
async function verifyL2Recovery(page, item, rooms, viewFor, points) {
  const room = rooms.find(
    (candidate) => candidate.office_number === "L-2" && viewFor(candidate),
  );
  if (!room)
    throw new Error(
      "The published L-2 incident location has no enabled saved view.",
    );
  const view = viewFor(room);
  const target = points.find((point) => aliases(point).includes(view.sweep_id));
  const heading = { x: view.rotation_x, y: view.rotation_y };
  const recovery = (item.recovery = {
    roomId: room.id,
    floorId: room.floor_id,
    label: "L-2",
    targetSweep: target.id,
    expectedHeading: heading,
    qualification:
      item.name === "mobile"
        ? "Phone tools retain their established behavior: close details to expose Reload 3D. Verify the page, floor, filter and view survive, then explicitly revisit L-2 after reconnection. Selected-details preservation under blank-alert Retry is tested separately with controlled fixtures."
        : "Keep selected L-2 details open during the manual provider reload and require its saved view to return without a page refresh.",
    complete: false,
  });
  const main = await page.locator("main.experience").elementHandle();
  const currentPage = page.url();
  const closeSpaces = async () => {
    const close = page.getByRole("button", {
      name: "Close spaces",
      exact: true,
    });
    if (await close.isVisible()) await close.click();
  };
  const selectL2 = async () => {
    const panel = page.getByLabel("Published spaces", { exact: true });
    if (!(await panel.isVisible()))
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
    await panel
      .getByRole("group", { name: "Browse spaces or equipment" })
      .getByRole("button", { name: /^Spaces/ })
      .click();
    await panel.getByRole("searchbox").fill("L-2");
    await panel
      .locator(`.space-card[data-space-id="${room.id}"] .experience-space`)
      .click();
    const details = panel.getByRole("region", {
      name: "Details for L-2",
      exact: true,
    });
    const take = details.getByRole("button", {
      name: "Take Me There",
      exact: true,
    });
    if (await take.isVisible()) await take.click();
    await arrive(page, item, target, heading);
    await details
      .getByRole("button", { name: "Share location", exact: true })
      .waitFor({ state: "visible", timeout: 10000 });
    return details;
  };
  await closeSpaces();
  await selectL2();
  recovery.l2 = {
    kind: "l2",
    expectedHeading: heading,
    targetSweep: target.id,
  };
  item.requiredRenderChecks++;
  await checkStill(page, item, recovery.l2, target, heading);
  await closeSpaces();
  await page.getByRole("button", { name: "2D", exact: true }).click();
  const reserved = page.getByRole("button", {
    name: "Filter visible spaces: Reserved",
    exact: true,
  });
  await reserved.click();
  if ((await reserved.getAttribute("aria-pressed")) !== "true")
    throw new Error("The nondefault Reserved floor filter was not selected.");
  recovery.statusFilter = "Reserved";
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await arrive(page, item, target, heading);
  await waitForStreamingAllowance(page, item);
  item.requiredRenderChecks++;
  recovery.after2DReturn = await requireRenderedScene(
    page,
    item,
    `${item.name}-l2-after-2d-return`,
  );
  recovery.sameIframeAfter2D = await retainedFrames
    .get(page)
    .evaluate(
      (node) =>
        node.isConnected &&
        document.querySelector(".viewer-frame > iframe") === node,
    );
  if (!recovery.sameIframeAfter2D)
    throw new Error("The 2D return replaced the provider iframe.");
  await capture(page, `${item.name}-l2-after-2d-return`);
  let details = await selectL2();
  if (item.name === "mobile") await closeSpaces();
  const oldFrame = retainedFrames.get(page);
  // Detach only this verifier's subscriptions; the UI owns provider disposal.
  await page.evaluate(() => {
    window.__cinematicProductionPreviousSdk = window.__cinematicProductionSdk;
    window.__cinematicProductionSubscriptions?.forEach((subscription) =>
      subscription.cancel(),
    );
  });
  await page
    .getByRole("button", { name: "Reload 3D view", exact: true })
    .click();
  await wait(
    page,
    item,
    async () => !(await oldFrame.evaluate((node) => node.isConnected)),
    "Manual reload did not replace its provider iframe.",
    15000,
  );
  await wait(
    page,
    item,
    async () =>
      (await page
        .getByTestId("matterport-connection")
        .textContent({ timeout: 1000 })
        .catch(() => "")) === "SDK connected",
    "The manually reloaded provider did not reconnect.",
  );
  await wait(
    page,
    item,
    () => observeSdk(page, true),
    "The reconnected app SDK could not be observed.",
    10000,
  );
  recovery.observedFreshSdk = true;
  retainedFrames.set(
    page,
    await page.locator(".viewer-frame > iframe").elementHandle(),
  );
  recovery.providerIframeReplaced = true;
  recovery.samePage =
    page.url() === currentPage &&
    (await main.evaluate(
      (node) =>
        node.isConnected && document.querySelector("main.experience") === node,
    ));
  if (!recovery.samePage)
    throw new Error(
      "Manual provider reload refreshed or replaced the experience page.",
    );
  if (item.name === "mobile") {
    await wait(
      page,
      item,
      async () => {
        const audit = await observation(page);
        return (
          audit.phase === "appphase.playing" &&
          audit.pose?.mode === "mode.inside" &&
          audit.points.some(
            (point) =>
              point.enabled === true &&
              aliases(point).includes(audit.pose.sweep) &&
              finite(audit.pose.position) &&
              distance(audit.pose.position, point.position) <= 0.05,
          )
        );
      },
      "The reloaded mobile provider did not reach a real photographic capture.",
    );
    await waitForStreamingAllowance(page, item);
    item.requiredRenderChecks++;
    recovery.reloadedInitial = await requireRenderedScene(
      page,
      item,
      `${item.name}-manual-reload-initial`,
    );
    details = await selectL2();
    recovery.explicitlyRevisitedL2 = true;
  } else {
    await details.waitFor({ state: "visible", timeout: 10000 });
    await arrive(page, item, target, heading);
    recovery.selectedDetailsPreserved = true;
  }
  await arrive(page, item, target, heading);
  await waitForStreamingAllowance(page, item);
  item.requiredRenderChecks++;
  recovery.afterManualReload = await requireRenderedScene(
    page,
    item,
    `${item.name}-l2-after-manual-reload`,
  );
  await capture(page, `${item.name}-l2-after-manual-reload`);
  if (
    (await details
      .getByRole("button", { name: "Share location", exact: true })
      .count()) !== 1
  )
    throw new Error(
      "The reconfirmed L-2 view does not expose its single Share action.",
    );
  await closeSpaces();
  await page.getByRole("button", { name: "2D", exact: true }).click();
  recovery.filterPreservedAfterReload =
    (await reserved.getAttribute("aria-pressed")) === "true";
  if (!recovery.filterPreservedAfterReload)
    throw new Error(
      "Manual provider reload lost the selected floor status filter.",
    );
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await arrive(page, item, target, heading);
  recovery.viewPreservedAfterReload =
    (await page.locator("main.experience").getAttribute("data-floor-view")) ===
    "matterport";
  recovery.sameIframeAfterReloadReturn = await retainedFrames
    .get(page)
    .evaluate(
      (node) =>
        node.isConnected &&
        document.querySelector(".viewer-frame > iframe") === node,
    );
  recovery.complete =
    recovery.samePage &&
    recovery.viewPreservedAfterReload &&
    recovery.filterPreservedAfterReload &&
    recovery.sameIframeAfterReloadReturn;
  if (!recovery.complete)
    throw new Error(
      "The manual reload did not preserve the expected public experience state.",
    );
  persist();
}
let browser;
persist();
try {
  if (report.sourceCommit !== expectedCommit)
    throw new Error(
      "Clean release checkout differs from the expected deployment.",
    );
  for (const profile of [
    { name: "desktop", width: 1920, height: 1080, dpr: 1 },
    { name: "mobile", width: 390, height: 844, dpr: 3 },
  ].filter((profile) => requestedProfiles.has(profile.name))) {
    browser = await chromium.launch({
      ...(browserExecutable
        ? { executablePath: browserExecutable }
        : { channel: "chrome" }),
      headless: false,
    });
    report.browser = browser.version();
    const item = {
      ...profile,
      physicalDevice: false,
      scenes: [],
      mutations: [],
      providerFailures: [],
      telemetryDiagnostics: [],
      consoleErrors: [],
      runtimeErrors: [],
      renderChecks: [],
      requiredRenderChecks: 4,
      complete: false,
    };
    report.profiles.push(item);
    const context = await browser.newContext({
      viewport: { width: profile.width, height: profile.height },
      deviceScaleFactor: profile.dpr,
      isMobile: profile.name === "mobile",
      hasTouch: profile.name === "mobile",
    });
    const page = await context.newPage();
    let publication,
      equipment = [];
    const captures = [];
    try {
      await context.route(/\/(rest|auth|functions|storage)\/v1\//, (route) => {
        const request = route.request(),
          path = new URL(request.url()).pathname;
        if (
          ["GET", "HEAD", "OPTIONS"].includes(request.method()) ||
          (request.method() === "POST" &&
            (path === "/rest/v1/rpc/spatial_public_experience" ||
              path.startsWith("/storage/v1/object/sign/")))
        )
          return route.continue();
        item.mutations.push({ method: request.method(), path });
        return route.abort();
      });
      page.on("response", (response) => {
        const path = new URL(response.url()).pathname;
        if (path === "/rest/v1/rpc/spatial_public_experience")
          captures.push(response.json().then((value) => (publication = value)));
        if (path === "/rest/v1/spatial_equipment")
          captures.push(
            response.json().then((value) => {
              if (Array.isArray(value)) equipment = value;
            }),
          );
      });
      page.on("requestfailed", (request) => {
        if (/matterport/.test(new URL(request.url()).hostname))
          recordProviderFailure(item, request.url(), {
            error: request.failure()?.errorText,
            cancelled:
              /ERR_ABORTED|cancelled|canceled|NS_BINDING_ABORTED/i.test(
                request.failure()?.errorText || "",
              ),
          });
      });
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        const location = message.location();
        item.consoleErrors.push({
          timestamp: new Date().toISOString(),
          timestampMs: Date.now(),
          text: safeText(message.text(), 2000),
          location: {
            sourceUrl: location.url ? safePath(location.url) : null,
            lineNumber: location.lineNumber,
            columnNumber: location.columnNumber,
          },
        });
        correlateConsoleErrors(item);
      });
      page.on("pageerror", (error) => {
        item.runtimeErrors.push({
          timestamp: new Date().toISOString(),
          timestampMs: Date.now(),
          name: safeText(error.name, 100),
          message: safeError(error),
          stack: safeText(error.stack, 6000),
        });
        correlateConsoleErrors(item);
      });
      page.on("response", (response) => {
        if (
          response.status() >= 400 &&
          /matterport/.test(new URL(response.url()).hostname)
        )
          recordProviderFailure(item, response.url(), {
            status: response.status(),
          });
      });
      await page.goto(`${report.origin}/experience?tourPreview=1`, {
        waitUntil: "domcontentloaded",
        timeout: 45000,
      });
      const skip = page.getByRole("button", {
        name: "Skip Intro",
        exact: true,
      });
      if (await skip.isVisible()) await skip.click();
      await wait(
        page,
        item,
        async () =>
          (await page
            .getByTestId("matterport-connection")
            .textContent({ timeout: 1000 })
            .catch(() => "")) === "SDK connected",
        "Existing SDK did not connect within60 seconds.",
      );
      await Promise.allSettled(captures);
      if (await skip.isVisible()) await skip.click();
      await enterPublicExperience(page, item);
      if (!publication)
        throw new Error("Anonymous publication was not captured.");
      item.sourceCounts = {
        rooms: publication.spaces.length,
        viewpoints: publication.room_viewpoints.length,
        equipment: equipment.length,
      };
      item.modelId = await page
        .locator(".viewer-frame > iframe")
        .evaluate((node) => new URL(node.src).searchParams.get("m"));
      retainedFrames.set(
        page,
        await page.locator(".viewer-frame > iframe").elementHandle(),
      );
      if (item.modelId !== expectedModel)
        throw new Error(
          "The production model differs from the preserved published model.",
        );
      if (!(await observeSdk(page)))
        throw new Error("The existing SDK could not be observed.");
      await wait(
        page,
        item,
        async () => (await observation(page)).points.length > 0,
        "The enabled sweep collection was not observed.",
        10000,
      );
      const initial = await observation(page);
      const points = initial.points.filter(
        (point) => point.enabled === true && finite(point.position),
      );
      item.enabledSweeps = points.length;
      const initialPoint = points.find((point) =>
        aliases(point).includes(initial.pose?.sweep),
      );
      if (!initialPoint || !finite(initial.pose?.position))
        throw new Error(
          "The initial panorama has no observed enabled capture point.",
        );
      await arrive(page, item, initialPoint, initial.pose.rotation);
      await waitForStreamingAllowance(page, item);
      item.initialRenderedScene = await requireRenderedScene(
        page,
        item,
        `${item.name}-initial-after10s`,
      );
      const scan = publication.scans.find(
        (scan) => scan.model_id === item.modelId,
      );
      const rooms = publication.spaces.filter(
        (room) => room.building_id === scan.building_id && !room.archived_at,
      );
      const viewFor = (room) =>
        publication.room_viewpoints.find(
          (view) =>
            view.space_id === room.id &&
            view.scan_id === scan.id &&
            view.model_id === scan.model_id &&
            points.some((point) => aliases(point).includes(view.sweep_id)),
        );
      const requestedRooms = requestedRoomLabel
        ? rooms.filter((room) =>
            [room.office_number, room.name].some(
              (label) =>
                String(label || "")
                  .trim()
                  .toLowerCase() === requestedRoomLabel.toLowerCase(),
            ),
          )
        : [];
      if (requestedRoomLabel && requestedRooms.length !== 1)
        throw new Error(
          "ROOM_LABEL must match exactly one published room; no fallback was selected.",
        );
      const room = requestedRoomLabel
        ? requestedRooms[0]
        : rooms.find(
            (room) => room.office_number === "L-30" && viewFor(room),
          ) || rooms.find((room) => viewFor(room));
      if (!room)
        throw new Error(
          "No published room has a real enabled saved viewpoint.",
        );
      if (!viewFor(room))
        throw new Error(
          "The ROOM_LABEL target has no enabled saved viewpoint; no fallback was selected.",
        );
      const view = viewFor(room),
        roomPoint = points.find((point) =>
          aliases(point).includes(view.sweep_id),
        );
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
      let panel = page.getByLabel("Published spaces", { exact: true });
      await panel
        .getByRole("searchbox")
        .fill(String(room.office_number || room.name));
      await panel
        .locator(`.space-card[data-space-id="${room.id}"] .experience-space`)
        .click();
      const details = panel.getByRole("region", {
        name: `Details for ${room.office_number}`,
        exact: true,
      });
      await details
        .getByRole("button", { name: "Take Me There", exact: true })
        .click();
      const roomScene = {
        kind: "room",
        id: room.id,
        label: room.office_number,
        targetSweep: roomPoint.id,
        expectedHeading: { x: view.rotation_x, y: view.rotation_y },
      };
      item.scenes.push(roomScene);
      await checkStill(
        page,
        item,
        roomScene,
        roomPoint,
        roomScene.expectedHeading,
      );
      const close = page.getByRole("button", {
        name: "Close spaces",
        exact: true,
      });
      if (await close.isVisible()) await close.click();
      const candidates = equipment.filter(
        (row) =>
          row.scan_id === scan.id &&
          row.model_id === scan.model_id &&
          row.review_status === "Approved" &&
          row.public_published === true &&
          row.visible !== false &&
          finite({ x: row.position_x, y: row.position_y, z: row.position_z }),
      );
      const instrument =
        candidates.find((row) => row.name === "Bambu 3D Printer") ||
        candidates[0];
      if (!instrument)
        throw new Error(
          "No approved/public equipment has a finite saved anchor.",
        );
      const anchor = {
        x: instrument.position_x,
        y: instrument.position_y,
        z: instrument.position_z,
      };
      const equipmentPoint = [...points].sort(
        (a, b) => distance(a.position, anchor) - distance(b.position, anchor),
      )[0];
      const dx = anchor.x - equipmentPoint.position.x,
        dy = anchor.y - equipmentPoint.position.y,
        dz = anchor.z - equipmentPoint.position.z;
      const equipmentHeading = {
        x: (Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI,
        y: (Math.atan2(-dx, -dz) * 180) / Math.PI,
      };
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
      panel = page.getByLabel("Published spaces", { exact: true });
      await panel
        .getByRole("group", { name: "Browse spaces or equipment" })
        .getByRole("button", { name: /Equipment/ })
        .click();
      await panel.getByRole("searchbox").fill(instrument.name);
      await panel
        .locator(".native-equipment-select")
        .filter({ hasText: instrument.name })
        .first()
        .click();
      const equipmentScene = {
        kind: "equipment",
        id: instrument.id,
        label: instrument.name,
        targetSweep: equipmentPoint.id,
        expectedHeading: equipmentHeading,
      };
      item.scenes.push(equipmentScene);
      await checkStill(
        page,
        item,
        equipmentScene,
        equipmentPoint,
        equipmentHeading,
      );
      await page
        .getByRole("button", { name: "Close equipment details", exact: true })
        .click();
      if (await close.isVisible()) await close.click();
      await page
        .getByRole("button", { name: "Guided tours", exact: true })
        .click();
      const guide = page.getByRole("dialog", {
        name: "Guided tours",
        exact: true,
      });
      const amenities = rooms
        .filter(
          (room) =>
            /^(common|amenities)$/i.test(String(room.category || "")) &&
            viewFor(room),
        )
        .sort((a, b) =>
          String(a.office_number || a.name).localeCompare(
            String(b.office_number || b.name),
            "en",
            { numeric: true, sensitivity: "base" },
          ),
        );
      const first = amenities[0],
        firstView = first && viewFor(first),
        tourPoint =
          firstView &&
          points.find((point) => aliases(point).includes(firstView.sweep_id));
      if (!tourPoint)
        throw new Error(
          "No first amenity stop with a real saved viewpoint was found.",
        );
      await guide
        .getByRole("button", { name: "Start Tour", exact: true })
        .click();
      const tourScene = {
        kind: "tour",
        id: first.id,
        label: first.office_number,
        targetSweep: tourPoint.id,
        expectedHeading: { x: firstView.rotation_x, y: firstView.rotation_y },
      };
      item.scenes.push(tourScene);
      await checkStill(
        page,
        item,
        tourScene,
        tourPoint,
        tourScene.expectedHeading,
      );
      const second = amenities[1],
        secondView = second && viewFor(second);
      const secondPoint =
        secondView &&
        points.find((point) => aliases(point).includes(secondView.sweep_id));
      if (secondPoint) {
        item.requiredRenderChecks++;
        await captureNextStop(page, item, guide, secondPoint, {
          x: secondView.rotation_x,
          y: secondView.rotation_y,
        });
      }
      await guide
        .getByRole("button", { name: "Close guided tour", exact: true })
        .click();
      await verifyL2Recovery(page, item, rooms, viewFor, points);
      item.complete =
        item.mutations.length === 0 &&
        item.runtimeErrors.length === 0 &&
        item.providerFailures.every(providerFailureIsNonfatal) &&
        item.renderChecks.length >= item.requiredRenderChecks &&
        renderedSceneGate(item.renderChecks) &&
        item.recovery.complete &&
        item.scenes.length === 3 &&
        item.scenes.every((scene) => scene.passed);
    } catch (error) {
      item.failure = safeError(error);
      console.log(
        JSON.stringify({
          profile: item.name,
          stage: "stopped",
          failure: item.failure,
          humanVerification: item.humanVerification || false,
        }),
      );
    } finally {
      await page
        .evaluate(() =>
          window.__cinematicProductionSubscriptions?.forEach((subscription) =>
            subscription.cancel(),
          ),
        )
        .catch(() => {});
      await context.close();
      await browser.close();
      browser = undefined;
      persist();
    }
    if (item.humanVerification || item.modelUnavailable) {
      report.stopped =
        "Provider verification or model failure; no interaction or additional profile attempt.";
      break;
    }
  }
  report.complete =
    report.profiles.length === requestedProfiles.size &&
    report.profiles.every(
      (profile) =>
        profile.complete &&
        profile.runtimeErrors.length === 0 &&
        profile.providerFailures.every(providerFailureIsNonfatal),
    );
  report.renderGate.passed =
    report.profiles.length === requestedProfiles.size &&
    report.profiles.every(
      (profile) =>
        profile.renderChecks.length >= profile.requiredRenderChecks &&
        renderedSceneGate(profile.renderChecks),
    );
  report.complete = report.complete && report.renderGate.passed;
} catch (error) {
  report.failure = safeError(error);
} finally {
  if (browser) await browser.close();
  persist();
  console.log(
    JSON.stringify({
      output: `${output}/results.json`,
      complete: report.complete,
      renderGate: report.renderGate,
      profiles: report.profiles.map((profile) => ({
        name: profile.name,
        complete: profile.complete,
        renderedEndpoints: profile.renderChecks.filter(
          (check) => check.status === "rendered",
        ).length,
        requiredRenderedEndpoints: profile.requiredRenderChecks,
        runtimeErrors: profile.runtimeErrors.length,
        providerFailures: profile.providerFailures.filter(
          (failure) => !providerFailureIsNonfatal(failure),
        ).length,
        telemetryDiagnostics: profile.telemetryDiagnostics.length,
        passedScenes: profile.scenes.filter((scene) => scene.passed).length,
        failure: profile.failure,
        recoveryComplete: profile.recovery?.complete || false,
      })),
      failure: report.failure,
    }),
  );
  process.exitCode = report.complete ? 0 : 1;
}
