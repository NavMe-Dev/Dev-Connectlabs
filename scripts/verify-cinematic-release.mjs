import { chromium, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";

// Actual anonymous publication + live provider, stock visible Chrome.
// No publication substitution, SDK stubs, challenge automation or backend writes.
const baseUrl = new URL(
  process.env.CINEMATIC_BASE_URL || "http://127.0.0.1:5173",
);
if (!/^https?:$/.test(baseUrl.protocol) || baseUrl.username || baseUrl.password)
  throw new Error(
    "CINEMATIC_BASE_URL must be an HTTP(S) URL without credentials.",
  );
const startedAt = new Date().toISOString();
const runId = startedAt.replace(/[:.]/g, "-");
const output = resolve(
  process.env.CINEMATIC_OUTPUT_DIR || `docs/cinematic-verification/${runId}`,
);
// Every invocation gets a new evidence directory; historical results are retained.
mkdirSync(dirname(output), { recursive: true });
mkdirSync(output);
const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const sourceDirty = Boolean(
  execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
    encoding: "utf8",
  }).trim(),
);
const viewports = [
  [1920, 1080],
  [390, 844],
];
const report = {
  date: startedAt,
  run: Object.freeze({
    id: runId,
    startedAt,
    baseUrl: baseUrl.href,
    sourceCommit,
    sourceDirty,
    expectedDeploymentCommit: process.env.CINEMATIC_EXPECTED_COMMIT || null,
    output,
    physicalDevice: false,
    navigationCoverage: "One saved room and one equipment item per viewport",
  }),
  verdict: "running",
  expectedBuilding: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
  expectedPublishedModel:
    process.env.EXPECTED_PUBLISHED_MODEL ||
    process.env.CINEMATIC_EXPECTED_MODEL ||
    null,
  publicationMetadataSubstituted: false,
  sdkStubbed: false,
  backendMutations: [],
  checks: [],
};
const persist = () =>
  writeFileSync(
    `${output}/results.json`,
    JSON.stringify(report, null, 2) + "\n",
  );
persist();
let browser;

async function guardBackend(context, width, visit) {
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
      width,
      visit,
      blocked: true,
      method: request.method(),
      path: url.pathname,
    });
    return route.abort();
  });
}

function observeErrors(page, item, visit) {
  page.on("pageerror", (error) =>
    item.errors.push({
      visit,
      name: error.name,
      message: error.message.slice(0, 240),
    }),
  );
}

async function assertViewer(frame) {
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute("data-release-identity", "original");
}

async function assertReception(page) {
  const intro = page.locator(".cinematic-arrival");
  await expect(intro).toHaveAttribute("data-reception-visible", "true");
  const image = page.locator(".arrival-reception");
  await expect(image).toBeVisible();
  await expect(image).toHaveCSS("opacity", "1");
  await expect
    .poll(() =>
      image.evaluate((node) => node.complete && node.naturalWidth > 0),
    )
    .toBe(true);
  return image.evaluate((node) => ({
    source: node.currentSrc,
    width: node.naturalWidth,
    height: node.naturalHeight,
  }));
}

async function inspectProvider(page, item) {
  item.providerHumanVerification = false;
  item.providerModelUnavailable = false;
  for (const provider of page
    .frames()
    .filter((frame) => frame.url().startsWith("https://my.matterport.com/"))) {
    const body = await provider
      .locator("body")
      .innerText({ timeout: 2000 })
      .catch(() => "");
    if (/security verification|verify you are human/i.test(body))
      item.providerHumanVerification = true;
    if (/Oops, model not available/i.test(body))
      item.providerModelUnavailable = true;
  }
}
async function overlay(page, name) {
  await page.getByRole("button", { name, exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: name === "Accessibility" ? "Accessibility Center" : name,
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
}
async function observeExistingSdk(page) {
  // Read-only subscriptions to the already-connected SDK held by React. No
  // connect() call, replacement SDK, production debug API or camera override.
  return page.evaluate(() => {
    const element = document.querySelector(".viewer-workspace");
    const key =
      element &&
      Object.keys(element).find((k) => k.startsWith("__reactFiber$"));
    let fiber = key && element[key];
    while (fiber) {
      let hook = fiber.memoizedState;
      while (hook && typeof hook === "object") {
        const sdk = hook.memoizedState;
        if (
          sdk?.Camera?.pose?.subscribe &&
          sdk?.Sweep?.current?.subscribe &&
          sdk?.App?.state?.subscribe
        ) {
          const audit = (window.__arrivalAudit = {
            phase: null,
            pose: null,
            sweep: null,
            tags: 0,
          });
          window.__arrivalSweeps = [];
          window.__arrivalAuditSubscriptions = [
            sdk.Sweep.data.subscribe({
              onCollectionUpdated: (collection) =>
                (window.__arrivalSweeps = Object.values(collection)),
            }),
            sdk.App.state.subscribe((value) => (audit.phase = value.phase)),
            sdk.Camera.pose.subscribe(
              (value) =>
                (audit.pose = {
                  position: value.position,
                  rotation: value.rotation,
                  sweep: value.sweep,
                  mode: value.mode,
                }),
            ),
            sdk.Sweep.current.subscribe(
              (value) =>
                (audit.sweep = {
                  id: value.id,
                  sid: value.sid,
                  uuid: value.uuid,
                }),
            ),
            sdk.Tag.data.subscribe({
              onCollectionUpdated: (collection) =>
                (audit.tags = Object.keys(collection).length),
            }),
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
async function auditState(page) {
  return page.evaluate(() => window.__arrivalAudit || null);
}

async function waitForStablePose(page) {
  await page.evaluate(() => (window.__arrivalPoseStability = null));
  await page.waitForFunction(
    () => {
      const audit = window.__arrivalAudit;
      if (audit?.phase !== "appphase.playing" || !audit.pose?.position)
        return false;
      const pose = audit.pose;
      const previous = window.__arrivalPoseStability;
      const same =
        previous &&
        previous.pose.mode === pose.mode &&
        previous.pose.sweep === pose.sweep &&
        ["x", "y", "z"].every(
          (axis) =>
            Math.abs(previous.pose.position[axis] - pose.position[axis]) <
            0.001,
        ) &&
        ["x", "y"].every(
          (axis) =>
            Math.abs(previous.pose.rotation[axis] - pose.rotation[axis]) <
            0.001,
        );
      if (!same) {
        window.__arrivalPoseStability = {
          pose: structuredClone(pose),
          since: performance.now(),
        };
        return false;
      }
      return performance.now() - previous.since >= 500;
    },
    undefined,
    { timeout: 20000 },
  );
  return auditState(page);
}

function assertSamePose(before, after) {
  expect(after.pose.mode).toBe(before.pose.mode);
  expect(after.pose.sweep).toBe(before.pose.sweep);
  for (const axis of ["x", "y", "z"])
    expect(after.pose.position[axis]).toBeCloseTo(
      before.pose.position[axis],
      3,
    );
  for (const axis of ["x", "y"])
    expect(after.pose.rotation[axis]).toBeCloseTo(
      before.pose.rotation[axis],
      3,
    );
}

try {
  browser = await chromium.launch({ channel: "chrome", headless: false });
  report.browser = await browser.version();
  for (const [width, height] of viewports) {
    const context = await browser.newContext({
      viewport: { width, height },
      reducedMotion: "no-preference",
      locale: "en-US",
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    const item = {
      width,
      height,
      scenes: [],
      errors: [],
      assertions: [],
      liveNavigation: {},
    };
    report.checks.push(item);
    let published,
      equipment = [];
    await guardBackend(context, width, "standard");
    observeErrors(page, item, "standard");
    page.on("response", async (response) => {
      if (response.url().includes("/rpc/spatial_public_experience")) {
        const body = await response.json().catch(() => null);
        if (body) {
          published = body;
          item.publication = {
            httpStatus: response.status(),
            buildings: body.buildings?.map((b) => ({ id: b.id, name: b.name })),
            scans: body.scans?.map((s) => ({
              id: s.id,
              buildingId: s.building_id,
              modelId: s.model_id,
            })),
            floorIds: body.floors?.map((f) => ({
              id: f.id,
              number: f.floor_number,
            })),
            rooms: body.spaces?.length,
            markers: body.markers?.length,
            viewpoints: body.room_viewpoints?.length,
            viewpointModels: [
              ...new Set((body.room_viewpoints || []).map((v) => v.model_id)),
            ],
            responseHash: createHash("sha256")
              .update(JSON.stringify(body))
              .digest("hex"),
          };
        }
      }
      if (response.url().includes("/rest/v1/spatial_equipment?")) {
        const body = await response.json().catch(() => null);
        if (Array.isArray(body)) {
          equipment = body;
          item.equipment = {
            count: body.length,
            models: [...new Set(body.map((e) => e.model_id))],
          };
        }
      }
    });
    try {
      const response = await page.goto(new URL("/experience", baseUrl).href);
      expect(response?.ok(), "Experience document must load").toBe(true);
      expect(new URL(page.url()).origin).toBe(baseUrl.origin);
      const intro = page.locator(".cinematic-arrival");
      await expect(intro).toHaveAttribute("data-scene", "globe", {
        timeout: 25000,
      });
      item.assertions.push(
        "fresh profile shows cinematic from real publication",
      );
      await expect.poll(() => item.publication?.httpStatus).toBe(200);
      expect(
        published.buildings.some((b) => b.id === report.expectedBuilding),
      ).toBe(true);
      const publishedFloor = published.floors.find(
        (floor) =>
          floor.building_id === report.expectedBuilding &&
          floor.floor_number === 7,
      );
      expect(
        publishedFloor,
        "The configured arrival floor must be published",
      ).toBeTruthy();
      const publishedScan = published.scans.find(
        (scan) =>
          scan.building_id === report.expectedBuilding &&
          published.scan_floors.some(
            (link) =>
              link.scan_id === scan.id && link.floor_id === publishedFloor.id,
          ),
      );
      expect(
        publishedScan?.model_id,
        "The arrival floor must have a published model",
      ).toBeTruthy();
      item.expectedPublishedModel =
        report.expectedPublishedModel || publishedScan.model_id;
      expect(publishedScan.model_id).toBe(item.expectedPublishedModel);
      item.selectedPublication = {
        buildingId: report.expectedBuilding,
        floorId: publishedFloor.id,
        scanId: publishedScan.id,
        modelId: publishedScan.model_id,
      };
      const frame = page.locator(".viewer-frame > iframe");
      await expect(frame).toHaveCount(1);
      await frame.evaluate(
        (node) => (node.dataset.releaseIdentity = "original"),
      );
      const src = new URL(await frame.getAttribute("src"));
      item.iframeModel = src.searchParams.get("m");
      expect(item.iframeModel).toBe(item.expectedPublishedModel);
      const started = Date.now();
      for (const scene of [
        "globe",
        "charlotte",
        "city",
        "building",
        "floorplan",
        "matterport",
        "complete",
      ]) {
        await expect(intro).toHaveAttribute("data-scene", scene, {
          timeout: 20000,
        });
        item.scenes.push({ scene, observedMilliseconds: Date.now() - started });
        if (scene === "globe")
          await expect(page.locator(".arrival-earth canvas")).toBeVisible();
        if (scene === "city")
          await page.waitForFunction(
            () => (document.querySelector("progress")?.value || 0) >= 8300,
          );
        if (scene === "building") {
          await page.waitForFunction(
            () => (document.querySelector("progress")?.value || 0) >= 9700,
          );
          await expect(
            page.locator('.arrival-pearl-pin[data-floor-selected="true"]'),
          ).toHaveText("Pearl - Floor 7 - Connect Labs Charlotte");
          await expect(page.locator(".arrival-building")).toHaveCount(0);
          await expect(page.locator(".arrival-floor-label")).toHaveText(
            "Floor 7",
          );
          item.pearlMapApproach = true;
          item.uploadedExteriorUsed = false;
        }
        if (scene === "floorplan") {
          await page.waitForFunction(
            () => (document.querySelector("progress")?.value || 0) >= 11500,
          );
          await expect(page.locator(".arrival-floorplan")).toHaveAttribute(
            "data-ready",
            "true",
          );
          await expect(page.locator(".arrival-floorplan")).toHaveCSS(
            "opacity",
            "1",
          );
          const card = await page.locator(".arrival-floorplan").boundingBox();
          const panel = await page.locator(".arrival-panel").boundingBox();
          expect(card.y + card.height).toBeLessThanOrEqual(panel.y);
          item.floorplanHandoff = {
            asset: await page
              .locator(".arrival-floorplan image")
              .getAttribute("href"),
            fitsAbovePanel: true,
          };
        }
        if (scene === "complete") item.reception = await assertReception(page);
        await page.screenshot({ path: `${output}/${width}-${scene}.png` });
      }
      await assertViewer(frame);
      item.viewerRetainedAtCompletion = true;
      item.landingHasNoHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      );
      expect(item.landingHasNoHorizontalOverflow).toBe(true);
      for (const name of ["Explore the 3D Space", "Ask Craig"]) {
        const box = await intro
          .getByRole("button", { name, exact: true })
          .boundingBox();
        expect(box, `${name} must be visible on the landing`).not.toBeNull();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(box.y + box.height).toBeLessThanOrEqual(height);
      }
      await overlay(page, "Ask Craig");
      await expect(intro).toHaveAttribute("data-scene", "complete");
      await assertReception(page);
      await assertViewer(frame);
      item.assertions.push("reception image and landing enquiry retain viewer");
      await page
        .getByRole("button", { name: "Explore the 3D Space", exact: true })
        .click();
      await expect(intro).toHaveCount(0);
      await assertViewer(frame);
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
        { timeout: 60000 },
      );
      item.sdk = await page.getByTestId("matterport-connection").textContent();
      await expect.poll(() => observeExistingSdk(page)).toBe(true);
      item.liveSdkObserved = true;
      await page.waitForFunction(
        () =>
          window.__arrivalAudit?.phase === "appphase.playing" &&
          window.__arrivalAudit?.pose?.mode === "mode.inside",
        undefined,
        { timeout: 20000 },
      );
      item.liveSdkAtArrival = await waitForStablePose(page);
      item.walkthroughVerified = true;
      await inspectProvider(page, item);
      expect(item.providerHumanVerification).toBe(false);
      expect(item.providerModelUnavailable).toBe(false);
      await page.screenshot({ path: `${output}/${width}-live-matterport.png` });
      await overlay(page, "Ask Craig");
      await overlay(page, "Accessibility");
      await assertViewer(frame);
      item.assertions.push("Ask Craig and Accessibility open/close");
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
      const sidebar = page.getByRole("complementary", {
        name: "Published spaces",
      });
      await expect(sidebar).toBeVisible();
      await page.screenshot({ path: `${output}/${width}-rooms.png` });
      const liveScan = published.scans.find(
        (s) =>
          s.model_id === item.iframeModel &&
          s.building_id === report.expectedBuilding,
      );
      expect(
        liveScan,
        "The viewer must use the expected published building",
      ).toBeTruthy();
      const candidates = published.room_viewpoints.filter(
        (v) => v.scan_id === liveScan.id && v.model_id === liveScan.model_id,
      );
      const target =
        candidates.find(
          (v) =>
            published.spaces.find((s) => s.id === v.space_id)?.office_number ===
            "L-19",
        ) || candidates[0];
      const room =
        target && published.spaces.find((s) => s.id === target.space_id);
      expect(room, "A published room must have a saved viewpoint").toBeTruthy();
      const roomBeforeDetails = await waitForStablePose(page);
      item.liveNavigation.room = {
        room: room.office_number,
        expectedSweep: target.sweep_id,
        detailsPreserveCamera: false,
        verified: false,
      };
      await sidebar.getByRole("searchbox").fill(room.office_number);
      await sidebar
        .locator(`[data-space-id="${room.id}"] .experience-space`)
        .click();
      const details = sidebar.getByRole("region", {
        name: `Details for ${room.office_number}`,
        exact: true,
      });
      await expect(details).toBeVisible();
      const roomAfterDetails = await waitForStablePose(page);
      assertSamePose(roomBeforeDetails, roomAfterDetails);
      item.liveNavigation.room.detailsPreserveCamera = true;
      const takeMeThere = details.getByRole("button", {
        name: "Take Me There",
        exact: true,
      });
      await expect(takeMeThere).toBeEnabled();
      await takeMeThere.click();
      await page.waitForFunction(
        (sweepId) => {
          const audit = window.__arrivalAudit;
          const sweep = window.__arrivalSweeps.find((entry) =>
            [entry.id, entry.sid, entry.uuid].includes(sweepId),
          );
          return (
            audit?.phase === "appphase.playing" &&
            audit.pose?.mode === "mode.inside" &&
            [audit.sweep?.id, audit.sweep?.sid, audit.sweep?.uuid].includes(
              sweepId,
            ) &&
            sweep?.enabled &&
            sweep.position &&
            Math.hypot(
              audit.pose.position.x - sweep.position.x,
              audit.pose.position.y - sweep.position.y,
              audit.pose.position.z - sweep.position.z,
            ) < 0.1
          );
        },
        target.sweep_id,
        { timeout: 20000 },
      );
      item.liveNavigation.room.observed = await waitForStablePose(page);
      item.liveNavigation.room.verified = true;
      await assertViewer(frame);
      await page.screenshot({
        path: `${output}/${width}-room-navigation.png`,
      });
      if (!(await sidebar.isVisible()))
        await page
          .getByRole("button", { name: "Search spaces", exact: true })
          .click();
      // Details replace the search controls until Back to Spaces is selected.
      if (await details.isVisible())
        await details
          .getByRole("button", { name: "Back to Spaces", exact: true })
          .click();
      await sidebar.getByRole("searchbox").fill("");
      await sidebar.locator('[data-content-filter="equipment"]').click();
      await expect(
        sidebar.locator(".native-equipment-select").first(),
      ).toBeVisible();
      item.equipmentListCount = await sidebar
        .locator(".native-equipment-select")
        .count();
      await page.screenshot({ path: `${output}/${width}-equipment.png` });
      {
        await expect
          .poll(() => equipment.length, "Published equipment must load")
          .toBeGreaterThan(0);
        // Labels are translated/formatted and cannot identify a database record.
        // The rendered public row exposes its existing database and native tag IDs.
        const rows = await sidebar
          .locator(".native-equipment-select")
          .evaluateAll((buttons) =>
            buttons.map((button, index) => {
              const article = button.closest(".native-equipment-item");
              return {
                index,
                id:
                  button.dataset.equipmentId ||
                  article?.dataset.equipmentId ||
                  null,
                tagId:
                  button.dataset.equipmentTagId ||
                  article?.dataset.equipmentTagId ||
                  null,
                label:
                  button.querySelector("strong")?.textContent?.trim() || "",
              };
            }),
          );
        const sample = rows.find((row) =>
          equipment.some(
            (record) =>
              record.id === row.id &&
              record.matterport_tag_id === row.tagId &&
              record.scan_id === liveScan.id &&
              record.model_id === liveScan.model_id &&
              typeof record.matterport_tag_id === "string" &&
              record.matterport_tag_id.length > 0 &&
              ["x", "y", "z"].every((axis) => {
                const coordinate = record[`position_${axis}`];
                return (
                  coordinate !== null &&
                  coordinate !== undefined &&
                  coordinate !== "" &&
                  Number.isFinite(Number(coordinate))
                );
              }),
          ),
        );
        item.equipmentSample = {
          displayedRows: rows,
          selectedId: sample?.id || null,
        };
        expect(
          sample,
          "The equipment list must contain a positioned published navigation target",
        ).toBeTruthy();
        const button = sidebar
          .locator(".native-equipment-select")
          .nth(sample.index);
        const name = sample.label;
        const matches = equipment.filter((entry) => entry.id === sample.id);
        expect(
          matches,
          "Equipment sample must identify one published record",
        ).toHaveLength(1);
        const record = matches[0];
        expect(record.scan_id).toBe(liveScan.id);
        expect(record.model_id).toBe(liveScan.model_id);
        for (const axis of ["x", "y", "z"])
          expect(
            Number.isFinite(Number(record[`position_${axis}`])),
            `Equipment ${axis} position must be finite`,
          ).toBe(true);
        await page.waitForFunction(() => window.__arrivalSweeps?.length > 0);
        const target =
          record &&
          (await page.evaluate((record) => {
            const distance = (sweep) =>
              Math.hypot(
                sweep.position.x - Number(record.position_x),
                sweep.position.y - Number(record.position_y),
                sweep.position.z - Number(record.position_z),
              );
            const sweep = window.__arrivalSweeps
              .filter((s) => s.enabled && s.id && s.position)
              .sort((a, b) => distance(a) - distance(b))[0];
            return sweep && { id: sweep.id, position: sweep.position };
          }, record));
        expect(
          target,
          "Equipment must have a reachable enabled sweep",
        ).toBeTruthy();
        item.liveNavigation.equipment = {
          equipmentId: record.id,
          tagId: record.matterport_tag_id,
          label: (await button.innerText()).slice(0, 140),
          expectedSweep: target,
          verified: false,
        };
        await button.click();
        await page.waitForFunction(
          (target) => {
            const audit = window.__arrivalAudit;
            const position = audit?.pose?.position;
            return (
              target &&
              position &&
              audit.phase === "appphase.playing" &&
              audit.pose.mode === "mode.inside" &&
              audit.sweep?.id === target.id &&
              Math.hypot(
                position.x - target.position.x,
                position.y - target.position.y,
                position.z - target.position.z,
              ) < 0.1
            );
          },
          target,
          { timeout: 20000 },
        );
        const card = page.locator(".equipment-info-card");
        await expect(card).toBeVisible({ timeout: 5000 });
        await expect(card).toContainText(name);
        item.liveNavigation.equipment.observed = await waitForStablePose(page);
        item.liveNavigation.equipment.verified = true;
        await assertViewer(frame);
        await page.screenshot({
          path: `${output}/${width}-equipment-navigation.png`,
        });
      }
      if (await sidebar.isVisible())
        await page
          .getByRole("button", { name: "Close spaces", exact: true })
          .click();
      await page
        .getByRole("button", { name: "Replay Intro", exact: true })
        .click();
      await expect(intro).toHaveAttribute("data-scene", "globe");
      await page
        .getByRole("button", { name: "Pause Animation", exact: true })
        .click();
      const paused = await page.locator("progress").getAttribute("value");
      await page.waitForTimeout(250);
      expect(await page.locator("progress").getAttribute("value")).toBe(paused);
      await page
        .getByRole("button", { name: "Resume Animation", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Skip Intro", exact: true })
        .click();
      await expect(intro).toHaveCount(0);
      await assertViewer(frame);
      await page
        .getByRole("button", { name: "Replay Intro", exact: true })
        .click();
      await page.keyboard.press("Escape");
      await expect(intro).toHaveCount(0);
      await assertViewer(frame);
      item.replaySkipAndOverlaysRetainViewer = true;
      item.assertions.push("Replay, Pause/Resume, Skip and Escape work");
      item.noHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      );
      expect(item.noHorizontalOverflow).toBe(true);
      item.headerControlsFit = true;
      const headerControls = [
        page.getByRole("button", { name: "Replay Intro", exact: true }),
        page.getByRole("link", { name: "Admin", exact: true }),
      ];
      const backToBuilding = page.getByRole("button", {
        name: "Back to Building",
        exact: true,
      });
      item.backToBuildingAvailable = (await backToBuilding.count()) > 0;
      if (item.backToBuildingAvailable) headerControls.push(backToBuilding);
      for (const control of headerControls) {
        const box = await control.boundingBox();
        if (
          !box ||
          box.x < 0 ||
          box.y < 0 ||
          box.x + box.width > width ||
          box.y + box.height > height
        )
          item.headerControlsFit = false;
      }
      expect(item.headerControlsFit).toBe(true);
      await page.screenshot({ path: `${output}/${width}-controls.png` });
      await page.evaluate(() =>
        window.__arrivalAuditSubscriptions?.forEach((s) => s.cancel()),
      );
      await page.reload();
      await expect(
        page.getByRole("button", { name: "Replay Intro", exact: true }),
      ).toBeVisible({ timeout: 20000 });
      await expect(intro).toHaveCount(0);
      item.repeatVisitBypassesIntro = true;
      await expect(frame).toHaveCount(1);
      item.repeatIframeModel = new URL(
        await frame.getAttribute("src"),
      ).searchParams.get("m");
      expect(item.repeatIframeModel).toBe(item.expectedPublishedModel);
      await frame.evaluate(
        (node) => (node.dataset.releaseIdentity = "original"),
      );
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page
        .getByRole("button", { name: "Replay Intro", exact: true })
        .click();
      // An explicit Replay requests animation without changing the device setting.
      await expect(intro).toHaveAttribute("data-playback-requested", "true");
      await expect(intro).toHaveAttribute("data-scene", "globe");
      await expect(page.locator(".arrival-earth canvas")).toBeVisible();
      expect(
        await page.evaluate(
          () => matchMedia("(prefers-reduced-motion: reduce)").matches,
        ),
      ).toBe(true);
      await page.keyboard.press("Escape");
      await expect(intro).toHaveCount(0);
      await assertViewer(frame);
      item.explicitReplayHonorsPlaybackRequest = true;

      // A separate fresh visitor verifies automatic reduced-motion behavior.
      const reducedContext = await browser.newContext({
        viewport: { width, height },
        reducedMotion: "reduce",
        locale: "en-US",
        serviceWorkers: "block",
      });
      const reducedPage = await reducedContext.newPage();
      await guardBackend(reducedContext, width, "automatic-reduced-motion");
      observeErrors(reducedPage, item, "automatic-reduced-motion");
      try {
        const reducedResponse = await reducedPage.goto(
          new URL("/experience", baseUrl).href,
        );
        expect(reducedResponse?.ok()).toBe(true);
        const reducedIntro = reducedPage.locator(".cinematic-arrival");
        await expect(reducedIntro).toHaveAttribute("data-scene", "complete", {
          timeout: 25000,
        });
        await expect(reducedIntro).toHaveAttribute(
          "data-playback-requested",
          "false",
        );
        await expect(reducedPage.locator(".arrival-earth canvas")).toHaveCount(
          0,
        );
        await expect(reducedPage.locator(".arrival-renderer")).toHaveCount(0);
        await assertReception(reducedPage);
        const reducedFrame = reducedPage.locator(".viewer-frame > iframe");
        await expect(reducedFrame).toHaveCount(1);
        expect(
          new URL(await reducedFrame.getAttribute("src")).searchParams.get("m"),
        ).toBe(item.expectedPublishedModel);
        await reducedFrame.evaluate(
          (node) => (node.dataset.releaseIdentity = "original"),
        );
        await reducedPage.screenshot({
          path: `${output}/${width}-reduced-motion.png`,
        });
        await reducedPage
          .getByRole("button", { name: "Explore the 3D Space", exact: true })
          .click();
        await expect(reducedIntro).toHaveCount(0);
        await assertViewer(reducedFrame);
        item.reducedMotionBypassesAnimation = true;
      } catch (error) {
        await reducedPage
          .screenshot({ path: `${output}/${width}-reduced-motion-failure.png` })
          .catch(() => {});
        throw error;
      } finally {
        await reducedContext.close();
      }
      expect(
        item.errors,
        "No browser runtime errors are permitted",
      ).toHaveLength(0);
      expect(
        report.backendMutations,
        "The verification must not attempt backend mutations",
      ).toHaveLength(0);
      item.complete = true;
    } catch (error) {
      item.failure = String(error.message).slice(0, 1000);
      item.failureStack = String(error.stack || error).slice(0, 6000);
      await page
        .screenshot({ path: `${output}/${width}-failure.png` })
        .catch(() => {});
    } finally {
      await inspectProvider(page, item);
      item.sdk ??= await page
        .getByTestId("matterport-connection")
        .textContent({ timeout: 1000 })
        .catch(() => "not observed");
      item.passed = Boolean(
        item.complete &&
        !item.failure &&
        !item.providerHumanVerification &&
        !item.providerModelUnavailable &&
        item.errors.length === 0,
      );
      persist();
      console.log(
        JSON.stringify({
          width,
          complete: item.complete,
          sdk: item.sdk,
          phase: item.liveSdkAtArrival?.phase,
          walkthrough: item.walkthroughVerified,
          navigation: item.liveNavigation,
          failure: item.failure,
        }),
      );
      await context.close();
    }
  }
} catch (error) {
  report.failure = String(error.message).slice(0, 1000);
  report.failureStack = String(error.stack || error).slice(0, 6000);
} finally {
  try {
    await browser?.close();
  } catch (error) {
    report.failure ??= String(error.message).slice(0, 1000);
  }
  report.finishedAt = new Date().toISOString();
  report.verdict =
    !report.failure &&
    report.backendMutations.length === 0 &&
    report.checks.length === viewports.length &&
    report.checks.every((item) => item.passed && item.errors.length === 0)
      ? "passed"
      : "failed";
  process.exitCode = report.verdict === "passed" ? 0 : 1;
  persist();
  console.log(
    JSON.stringify({
      verdict: report.verdict,
      results: `${output}/results.json`,
    }),
  );
}
