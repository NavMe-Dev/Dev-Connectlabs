import { expect, test, type Locator, type Page } from "@playwright/test";
import source from "../src/lib/pearl-l7.json" with { type: "json" };
import { pearlPlanBounds } from "../src/lib/pearl-plan-bounds";
import { mockMatterport } from "./fixtures/matterport";
import { showBuildingExterior } from "../src/lib/experience-features";
import { supabaseAuthStorageKey } from "./fixtures/supabase";

type Interface = "admin" | "public";
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "fit-owner@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

async function fitWorkspace(page: Page, ui: Interface) {
  const data: Record<string, Record<string, unknown>[]> = {
    buildings: [
      {
        id: "b1",
        owner_id: user.id,
        name: "ConnectLabs",
        public_published: true,
      },
    ],
    floors: [
      {
        id: "f7",
        building_id: "b1",
        name: "ConnectLabs",
        floor_number: 7,
        public_published: true,
      },
    ],
    scans: [
      {
        id: "scan7",
        building_id: "b1",
        name: "ConnectLabs Tour",
        model_id: "dAEG5d4UhFo",
        original_url: "https://my.matterport.com/show/?m=dAEG5d4UhFo",
      },
    ],
    scan_floors: [
      { id: "sf7", building_id: "b1", scan_id: "scan7", floor_id: "f7" },
    ],
    spaces: [
      {
        id: "room20",
        building_id: "b1",
        floor_id: "f7",
        office_number: "L-20",
        name: "L-20",
        type: "Private office",
        category: "Lab",
        status: "Available",
        public_published: true,
        public_occupancy: true,
      },
      {
        id: "room18",
        building_id: "b1",
        floor_id: "f7",
        office_number: "L-18",
        name: "L-18",
        type: "Private office",
        category: "Lab",
        status: "Occupied",
        public_published: true,
        public_occupancy: true,
      },
    ],
    markers: [
      {
        id: "m20",
        building_id: "b1",
        scan_id: "scan7",
        space_id: "room20",
        floor_id: "f7",
        title: "L-20",
        visible: true,
        position_x: -20,
        position_y: 0,
        position_z: -4,
      },
      {
        id: "m18",
        building_id: "b1",
        scan_id: "scan7",
        space_id: "room18",
        floor_id: "f7",
        title: "L-18",
        visible: true,
        position_x: 20,
        position_y: 0,
        position_z: 4,
      },
    ],
    room_viewpoints: [
      {
        id: "v20",
        building_id: "b1",
        scan_id: "scan7",
        space_id: "room20",
        model_id: "dAEG5d4UhFo",
        sweep_id: "sweep-1",
        position_x: 4,
        position_y: 5,
        position_z: 6,
        rotation_x: 10,
        rotation_y: 20,
      },
    ],
    blueprints: [
      {
        id: "plan7",
        building_id: "b1",
        scan_id: "scan7",
        source_key: "pearl-l7",
        asset_path: "/blueprints/pearl-l7.webp",
        width: 3024,
        height: 2160,
      },
    ],
    room_polygons: ["L-20", "L-18"].map((number) => {
      const room = source.rooms.find(
        (candidate) => candidate.room_number === number,
      )!;
      return {
        id: `p${number}`,
        blueprint_id: "plan7",
        building_id: "b1",
        source_room_key: room.key,
        room_number: number,
        space_id: number === "L-20" ? "room20" : "room18",
        points: room.points,
        approved: true,
        rentable: true,
      };
    }),
    companies: [],
    occupancies: [],
    equipment: [],
    building_experiences: [],
  };
  const writes: string[] = [];
  await page.addInitScript(
    ({ user, admin, authStorageKey }) => {
      (window as any).__testAutoFitModel = true;
      if (admin)
        localStorage.setItem(
          authStorageKey,
          JSON.stringify({
            access_token: "fixture-token",
            refresh_token: "fixture-refresh",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            token_type: "bearer",
            user,
          }),
        );
    },
    {
      user,
      admin: ui === "admin",
      authStorageKey: supabaseAuthStorageKey,
    },
  );
  await page.route("**/auth/v1/**", (route) =>
    ui === "admin" ? route.fulfill({ json: user }) : route.abort(),
  );
  await page.route("**/rest/v1/**", (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const request = route.request();
    const url = new URL(request.url());
    const key = url.pathname.split("/").pop()!.replace("spatial_", "");
    if (key === "public_experience")
      return route.fulfill({
        json: {
          ...data,
          spaces: data.spaces.map((room) => ({
            ...room,
            published_status: room.status,
            published_company: null,
            photos: [],
          })),
          polygons: data.room_polygons,
          companies: [],
          occupancies: [],
        },
      });
    if (request.method() !== "GET") {
      writes.push(key);
      return route.fulfill({
        status: 403,
        json: { message: "Read-only viewport fixture" },
      });
    }
    const rows = data[key] || [];
    return route.fulfill({
      json:
        key === "blueprints" &&
        request.headers().accept?.includes("object+json")
          ? rows[0]
          : rows,
    });
  });
  await mockMatterport(page);
  await page.goto(ui === "admin" ? "/editor" : "/experience");
  if (ui === "public" && showBuildingExterior)
    await page
      .getByRole("button", { name: "Explore the 3D Space", exact: true })
      .click();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.locator(".viewer-frame iframe").evaluate((frame) => {
    (frame as HTMLElement).dataset.fitFixtureStable = "true";
  });
  return { data, writes };
}

function panel(page: Page, ui: Interface) {
  return page.locator(
    ui === "admin" ? "#spaces-navigator" : "#public-space-navigator",
  );
}
async function openSearch(page: Page, ui: Interface) {
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await expect(panel(page, ui)).toBeVisible();
}
async function closeSearch(page: Page, ui: Interface) {
  await panel(page, ui)
    .getByRole("button", { name: "Close Spaces", exact: false })
    .click();
}
const fitCount = (page: Page) =>
  page.evaluate(() => (window as any).__testFitCalls.length as number);
async function nextFit(page: Page, before: number) {
  await expect.poll(() => fitCount(page)).toBeGreaterThan(before);
  await page.waitForTimeout(400);
}
async function stableViewer(page: Page, source: string | null) {
  await expect(page.locator(".viewer-frame iframe")).toHaveCount(1);
  await expect(page.locator(".viewer-frame iframe")).toHaveAttribute(
    "data-fit-fixture-stable",
    "true",
  );
  await expect(page.locator(".viewer-frame iframe")).toHaveAttribute(
    "src",
    source!,
  );
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
  expect(await page.evaluate(() => (window as any).__testFloorMoves)).toEqual(
    [],
  );
}
async function safeRect(element: Locator) {
  return element.evaluate((node) => {
    const tuple = node.getAttribute("data-fit-viewport");
    if (tuple) {
      if (tuple.startsWith("{")) return JSON.parse(tuple);
      const [x, y, width, height] = tuple.split(",").map(Number);
      return { x, y, width, height };
    }
    const data = (node as HTMLElement).dataset;
    return {
      x: Number(data.fitX),
      y: Number(data.fitY),
      width: Number(data.fitWidth),
      height: Number(data.fitHeight),
    };
  });
}
async function avoidsSearch(canvas: Locator, search: Locator) {
  const area = await safeRect(canvas);
  const overlay = await search.boundingBox();
  if (!overlay || !Number.isFinite(area.x) || area.width < 1 || area.height < 1)
    return false;
  return (
    area.x + area.width <= overlay.x + 1 ||
    area.x >= overlay.x + overlay.width - 1 ||
    area.y + area.height <= overlay.y + 1 ||
    area.y >= overlay.y + overlay.height - 1
  );
}
async function cropFits(canvas: Locator) {
  return canvas.evaluate((node, bounds) => {
    const svg = node as SVGSVGElement;
    const tuple = node.getAttribute("data-fit-viewport");
    const matrix = svg.getScreenCTM();
    if (!tuple || !matrix) return false;
    const [x, y, width, height] = tuple.split(",").map(Number);
    const corners = [
      [bounds.x, bounds.y],
      [bounds.x + bounds.w, bounds.y],
      [bounds.x, bounds.y + bounds.h],
      [bounds.x + bounds.w, bounds.y + bounds.h],
    ].map(([px, py]) => new DOMPoint(px, py).matrixTransform(matrix));
    return corners.every(
      (point) =>
        point.x >= x - 1 &&
        point.x <= x + width + 1 &&
        point.y >= y - 1 &&
        point.y <= y + height + 1,
    );
  }, pearlPlanBounds);
}
async function overviewFits(page: Page) {
  return page.evaluate(() => {
    const node = document.querySelector(".viewer-frame")!;
    const safe = JSON.parse(node.getAttribute("data-fit-viewport") || "null");
    if (!safe) return false;
    const points = [-30, 30].flatMap((x) =>
      [-2, 4].flatMap((y) => [-10, 10].map((z) => ({ x, y, z }))),
    );
    return points
      .map((point) => (window as any).__testProjectWorld(point))
      .every(
        (point) =>
          point.z > 0 &&
          point.x >= safe.x - 2 &&
          point.x <= safe.x + safe.width + 2 &&
          point.y >= safe.y - 2 &&
          point.y <= safe.y + safe.height + 2,
      );
  });
}

for (const ui of ["admin", "public"] as const) {
  const nativeModes =
    ui === "admin"
      ? (["mode.dollhouse", "mode.floorplan"] as const)
      : (["mode.dollhouse"] as const);
  for (const mode of nativeModes) {
    test(`${ui} ${ui === "admin" && mode === "mode.dollhouse" ? "fits" : "preserves"} ${mode} around Search Spaces without reloading or fitting on keystrokes`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      const { writes } = await fitWorkspace(page, ui);
      const frame = page.locator(".viewer-frame iframe");
      const source = await frame.getAttribute("src");
      const initialBox = await frame.boundingBox();
      const modeButton = page.getByRole("button", {
        name: mode === "mode.dollhouse" ? "Dollhouse" : "View Floor Plan",
        exact: true,
      });
      await modeButton.click();
      await expect(modeButton).toHaveAttribute("aria-pressed", "true");
      // Native Floorplan retains its camera; automatic fitting is Dollhouse-only.
      if (mode === "mode.floorplan") {
        const pose = await page.evaluate(() =>
          structuredClone((window as any).__testPose),
        );
        const fits = await fitCount(page);
        await openSearch(page, ui);
        await selectLab(page, ui);
        if (ui === "public") await applyAvailable(page);
        else await panel(page, ui).locator("input").first().fill("L-20");
        await page.waitForTimeout(650);
        expect(await fitCount(page)).toBe(fits);
        expect(await page.evaluate(() => (window as any).__testPose)).toEqual(
          pose,
        );
        await closeSearch(page, ui);
        await stableViewer(page, source);
        expect(writes).toEqual([]);
        return;
      }
      await expect.poll(() => fitCount(page)).toBeGreaterThan(0);
      await page.waitForTimeout(500);
      const beforeOpen = await fitCount(page);
      const poseBeforeSearch = await page.evaluate(() =>
        structuredClone((window as any).__testPose),
      );
      await openSearch(page, ui);
      if (ui === "public") {
        // Public browsing preserves the visitor's camera when opening controls.
        // The measured safe area still excludes the current right-side panel.
        await expect
          .poll(() =>
            avoidsSearch(page.locator(".viewer-frame"), panel(page, ui)),
          )
          .toBe(true);
        const area = await safeRect(page.locator(".viewer-frame"));
        const search = (await panel(page, ui).boundingBox())!;
        expect(area.x + area.width).toBeLessThanOrEqual(search.x);
        expect(area.width).toBeGreaterThan(400);
        expect(await fitCount(page)).toBe(beforeOpen);
        expect(await page.evaluate(() => (window as any).__testPose)).toEqual(
          poseBeforeSearch,
        );
        await selectLab(page, ui);
        const occupancy = await applyAvailable(page);
        await page.waitForTimeout(650);
        expect(await fitCount(page)).toBe(beforeOpen);
        expect(await page.evaluate(() => (window as any).__testPose)).toEqual(
          poseBeforeSearch,
        );
        await closeSearch(page, ui);
        await expect
          .poll(
            async () => (await safeRect(page.locator(".viewer-frame"))).width,
          )
          .toBeGreaterThan(area.width);
        await stableViewer(page, source);
        await openSearch(page, ui);
        await expect(occupancy).toHaveValue("Available");
        await expectLab(page, ui);
        expect(writes).toEqual([]);
        return;
      }
      await nextFit(page, beforeOpen);
      await expect
        .poll(() =>
          avoidsSearch(page.locator(".viewer-frame"), panel(page, ui)),
        )
        .toBe(true);
      await expect.poll(() => overviewFits(page)).toBe(true);
      const area = await safeRect(page.locator(".viewer-frame"));
      const search = (await panel(page, ui).boundingBox())!;
      expect(search.x).toBeLessThan(60);
      expect(area.x).toBeGreaterThanOrEqual(search.x + search.width);
      expect(area.width).toBeGreaterThan(400);
      expect(await frame.boundingBox()).toEqual(initialBox);
      expect(await page.evaluate(() => (window as any).__testPose.mode)).toBe(
        mode,
      );
      const openFit = await page.evaluate(() =>
        (window as any).__testFitCalls.at(-1),
      );
      expect(openFit.kind).toBe("dollhouse");

      const afterOpen = await fitCount(page);
      await selectLab(page, ui);
      const query = panel(page, ui).locator("input").first();
      await query.fill("L-20");
      await page.waitForTimeout(650);
      expect(await fitCount(page)).toBe(afterOpen);
      await closeSearch(page, ui);
      await nextFit(page, afterOpen);
      const fullArea = await safeRect(page.locator(".viewer-frame"));
      expect(fullArea.width).toBeGreaterThan(area.width);
      await stableViewer(page, source);
      await openSearch(page, ui);
      await expect(query).toHaveValue("L-20");
      await expectLab(page, ui);
      expect(writes).toEqual([]);
    });
  }

  test(`${ui} preserves Walkthrough pose and saved room navigation while Search Spaces toggles`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await fitWorkspace(page, ui);
    await page.evaluate(() => {
      (window as any).__testEmitMode("mode.inside");
      (window as any).__testCamera({
        position: { x: 12, y: 3, z: 8 },
        rotation: { x: 7, y: 123 },
      });
    });
    await page.waitForTimeout(500);
    const before = await fitCount(page);
    const pose = await page.evaluate(() => ({
      position: { ...(window as any).__testPose.position },
      rotation: { ...(window as any).__testPose.rotation },
    }));
    await openSearch(page, ui);
    await page.waitForTimeout(500);
    await closeSearch(page, ui);
    await page.waitForTimeout(500);
    expect(await fitCount(page)).toBe(before);
    expect(
      await page.evaluate(() => ({
        position: (window as any).__testPose.position,
        rotation: (window as any).__testPose.rotation,
      })),
    ).toEqual(pose);
    await openSearch(page, ui);
    await selectLab(page, ui);
    await panel(page, ui)
      .getByRole("button", {
        name: ui === "admin" ? /Go to space L-20/ : /^L-20/,
      })
      .click();
    if (ui === "public")
      await page
        .getByLabel("Details for L-20")
        .getByRole("button", { name: "Take Me There", exact: true })
        .click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.length))
      .toBe(1);
    expect(await page.evaluate(() => (window as any).__testMoves[0].id)).toBe(
      "sweep-1",
    );
    expect(await fitCount(page)).toBe(before);
  });

  for (const occluded of [true, false]) {
    test(`${ui} ${ui === "public" ? "retains space details" : occluded ? "closes Search Spaces" : "retains Search Spaces"} after saved navigation to ${occluded ? "an occluded" : "an unobstructed"} marker`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      const { writes } = await fitWorkspace(page, ui);
      await page.evaluate(() => (window as any).__testEmitMode("mode.inside"));
      await page.waitForTimeout(500);
      await openSearch(page, ui);
      await selectLab(page, ui);
      if (ui === "public") await applyAvailable(page);
      else await panel(page, ui).locator("input").first().fill("L-20");
      await page.evaluate(
        (hidden) => (window as any).__testProject(hidden ? 200 : 1000, 220),
        occluded,
      );
      const frame = page.locator(".viewer-frame iframe");
      const source = await frame.getAttribute("src");
      const fitCalls = await fitCount(page);
      const camera = await page.evaluate(() => ({
        position: { ...(window as any).__testPose.position },
        rotation: { ...(window as any).__testPose.rotation },
      }));
      await panel(page, ui)
        .getByRole("button", {
          name: ui === "admin" ? /Go to space L-20/ : /^L-20/,
        })
        .click();
      if (ui === "public")
        await panel(page, ui)
          .getByRole("button", { name: "Take Me There", exact: true })
          .click();
      await expect
        .poll(() => page.evaluate(() => (window as any).__testMoves.length))
        .toBe(1);
      await expect
        .poll(() =>
          panel(page, ui).evaluate(
            (element) =>
              element.hasAttribute("hidden") ||
              element.getAttribute("aria-hidden") === "true",
          ),
        )
        .toBe(ui === "admin" && occluded);
      await page.waitForTimeout(350);
      expect(await fitCount(page)).toBe(fitCalls);
      expect(
        await page.evaluate(() => ({
          position: (window as any).__testPose.position,
          rotation: (window as any).__testPose.rotation,
        })),
      ).toEqual(camera);
      await stableViewer(page, source);
      if (ui === "public")
        await panel(page, ui)
          .getByRole("button", { name: "Back to Spaces", exact: true })
          .click();
      else if (occluded) await openSearch(page, ui);
      await expectLab(page, ui);
      if (ui === "public")
        await expect(
          panel(page, ui).getByLabel("Occupancy status", { exact: true }),
        ).toHaveValue("Available");
      else
        await expect(panel(page, ui).locator("input").first()).toHaveValue(
          "L-20",
        );
      expect(writes).toEqual([]);
    });
  }

  if (ui === "admin")
    test("admin queues an overview fit until marker editing finishes", async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      const { writes } = await fitWorkspace(page, ui);
      await page
        .getByRole("button", { name: "Dollhouse", exact: true })
        .click();
      await expect.poll(() => fitCount(page)).toBeGreaterThan(0);
      await page.waitForTimeout(500);
      await page
        .getByRole("button", { name: "Edit spaces", exact: true })
        .click();
      const before = await fitCount(page);
      await openSearch(page, ui);
      await expect
        .poll(() =>
          avoidsSearch(page.locator(".viewer-frame"), panel(page, ui)),
        )
        .toBe(true);
      await page.waitForTimeout(500);
      expect(await fitCount(page)).toBe(before);
      await page
        .getByRole("button", { name: "Finish editing", exact: true })
        .click();
      await nextFit(page, before);
      await expect.poll(() => overviewFits(page)).toBe(true);
      expect(writes).toEqual([]);
    });

  for (const width of [390, 900, 1440]) {
    test(`${ui} custom 2D plan fits available space and retains manual gestures at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      const { writes } = await fitWorkspace(page, ui);
      await page
        .getByRole("button", {
          name: ui === "admin" || width === 390 ? "2D" : "View Floor Plan",
          exact: true,
        })
        .click();
      const canvas = page.locator(
        ui === "admin" ? ".blueprint-canvas" : ".public-floorplan-canvas",
      );
      await expect(canvas).toBeVisible();
      await expect.poll(() => cropFits(canvas)).toBe(true);
      await openSearch(page, ui);
      await expect.poll(() => avoidsSearch(canvas, panel(page, ui))).toBe(true);
      await expect.poll(() => cropFits(canvas)).toBe(true);
      const area = await safeRect(canvas);
      await page.waitForTimeout(400);
      const fittedView = await canvas.getAttribute("viewBox");
      if (ui === "public") await applyAvailable(page);
      else await panel(page, ui).locator("input").first().fill("L-20");
      await page.waitForTimeout(600);
      expect(await canvas.getAttribute("viewBox")).toBe(fittedView);
      await page.screenshot({
        path: testInfo.outputPath(`plan-search-${ui}-${width}.png`),
      });
      if (ui === "public")
        await panel(page, ui)
          .getByRole("button", { name: "Clear", exact: true })
          .click();
      else await panel(page, ui).locator("input").first().fill("");
      const cx = area.x + area.width / 2;
      const cy = area.y + area.height / 2;
      await page.mouse.move(cx, cy);
      await page.mouse.wheel(0, -200);
      await expect(canvas).not.toHaveAttribute("viewBox", fittedView!);
      const zoomedView = await canvas.getAttribute("viewBox");
      await page.waitForTimeout(650);
      expect(await canvas.getAttribute("viewBox")).toBe(zoomedView);
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + 24, cy + 12, { steps: 4 });
      await page.mouse.up();
      await expect(canvas).not.toHaveAttribute("viewBox", zoomedView!);
      await page.getByRole("button", { name: "Fit plan", exact: true }).click();
      await expect.poll(() => cropFits(canvas)).toBe(true);
      if (width === 390) {
        const beforePinch = await canvas.getAttribute("viewBox");
        const touch = await page.context().newCDPSession(page);
        const pinchY = area.y + area.height / 2;
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [
            { x: cx - 18, y: pinchY, id: 1 },
            { x: cx + 18, y: pinchY, id: 2 },
          ],
        });
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [
            { x: cx - 32, y: pinchY, id: 1 },
            { x: cx + 32, y: pinchY, id: 2 },
          ],
        });
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
        await expect(canvas).not.toHaveAttribute("viewBox", beforePinch!);
        await touch.detach();
        await page
          .getByRole("button", { name: "Fit plan", exact: true })
          .click();
        await expect.poll(() => cropFits(canvas)).toBe(true);
      }
      await selectLab(page, ui);
      const movesBeforeSelection = await page.evaluate(
        () => (window as any).__testMoves.length,
      );
      await panel(page, ui)
        .getByRole("button", {
          name: ui === "admin" ? /Go to space L-20/ : /^L-20/,
        })
        .click();
      await expect(canvas).toBeVisible();
      expect(
        await page.evaluate(() => (window as any).__testMoves.length),
      ).toBe(movesBeforeSelection);
      const selectedPolygon = canvas.locator(
        ui === "admin"
          ? '[data-room-key="pearl-l7-l-20"] polygon'
          : '[aria-label="Space L-20 · Available"] polygon',
      );
      await expect
        .poll(() =>
          selectedPolygon.evaluate((polygon) => {
            const svg = polygon.closest("svg")!;
            const [x, y, width, height] = svg
              .getAttribute("data-fit-viewport")!
              .split(",")
              .map(Number);
            const box = (polygon as SVGGraphicsElement).getBBox();
            const point = new DOMPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            ).matrixTransform(svg.getScreenCTM()!);
            return (
              point.x >= x &&
              point.x <= x + width &&
              point.y >= y &&
              point.y <= y + height
            );
          }),
        )
        .toBe(true);
      const stillOpen = await panel(page, ui).evaluate(
        (element) =>
          !element.hasAttribute("hidden") &&
          element.getAttribute("aria-hidden") !== "true",
      );
      if (stillOpen) await closeSearch(page, ui);
      await expect.poll(() => cropFits(canvas)).toBe(true);
      expect(writes).toEqual([]);
    });
  }

  test(`${ui} fullscreen fits the measured container and keeps the Search Spaces panel available`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      let target: Element | null = null;
      let originalStyle = "";
      Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        get: () => target,
      });
      Element.prototype.requestFullscreen = async function () {
        target = this;
        originalStyle = this.getAttribute("style") || "";
        Object.assign((this as HTMLElement).style, {
          position: "fixed",
          inset: "0",
          width: "100vw",
          height: "100vh",
          zIndex: "1000",
        });
        document.dispatchEvent(new Event("fullscreenchange"));
      };
      document.exitFullscreen = async () => {
        target?.setAttribute("style", originalStyle);
        target = null;
        document.dispatchEvent(new Event("fullscreenchange"));
      };
    });
    await fitWorkspace(page, ui);
    await page.evaluate(() => (window as any).__testEmitMode("mode.dollhouse"));
    await expect.poll(() => fitCount(page)).toBeGreaterThan(0);
    await page
      .getByRole("button", { name: "Open Full View", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => !!document.fullscreenElement))
      .toBe(true);
    const before = await fitCount(page);
    await openSearch(page, ui);
    if (ui === "admin") await nextFit(page, before);
    else {
      await expect
        .poll(() =>
          avoidsSearch(page.locator(".viewer-frame"), panel(page, ui)),
        )
        .toBe(true);
      expect(await fitCount(page)).toBe(before);
    }
    const search = (await panel(page, ui).boundingBox())!;
    const area = await safeRect(page.locator(".viewer-frame"));
    if (ui === "admin")
      expect(area.x).toBeGreaterThanOrEqual(search.x + search.width);
    else expect(area.x + area.width).toBeLessThanOrEqual(search.x);
    expect(
      await page.evaluate(() =>
        document.fullscreenElement!.contains(
          document.querySelector("[data-viewport-search]") ||
            document.querySelector("#spaces-navigator") ||
            document.querySelector("#public-space-navigator"),
        ),
      ),
    ).toBe(true);
    await page
      .getByRole("button", { name: "Exit Full View", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => !!document.fullscreenElement))
      .toBe(false);
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
  });
}

async function selectLab(page: Page, ui: Interface) {
  const navigator = panel(page, ui);
  if (ui === "public") {
    await navigator
      .getByLabel("Space type", { exact: true })
      .selectOption("labs");
  } else await navigator.getByLabel("Space type").selectOption("Lab");
}
async function expectLab(page: Page, ui: Interface) {
  const categories = panel(page, ui).getByLabel("Space type", { exact: true });
  await expect(categories).toHaveValue(ui === "public" ? "labs" : "Lab");
}

async function applyAvailable(page: Page) {
  const navigator = panel(page, "public");
  const occupancy = navigator.getByLabel("Occupancy status", { exact: true });
  await occupancy.selectOption("Available");
  return occupancy;
}
