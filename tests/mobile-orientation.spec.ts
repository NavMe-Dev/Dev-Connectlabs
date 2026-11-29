import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";
import { pearlPlanBounds } from "../src/lib/pearl-plan-bounds";
import { mockMatterport } from "./fixtures/matterport";

test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 3,
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UP1A.231105.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.0.0 Mobile Safari/537.36",
  video: process.env.MOBILE_VIEWER_VIDEO
    ? { mode: "on", size: { width: 390, height: 844 } }
    : "off",
});

const publication = {
  buildings: [{ id: PEARL_BUILDING_ID, name: "Connect Labs" }],
  floors: [
    {
      id: "floor",
      building_id: PEARL_BUILDING_ID,
      floor_number: 7,
      name: "Level 7",
    },
  ],
  scans: [
    {
      id: "scan",
      building_id: PEARL_BUILDING_ID,
      name: "Connect Labs",
      model_id: "model123456",
      original_url: "https://my.matterport.com/show/?m=model123456",
    },
  ],
  scan_floors: [
    { scan_id: "scan", floor_id: "floor", building_id: PEARL_BUILDING_ID },
  ],
  spaces: [
    {
      id: "office",
      building_id: PEARL_BUILDING_ID,
      floor_id: "floor",
      office_number: "L-30",
      name: "L-30",
      type: "Private office",
      published_status: "Occupied",
      published_company: "Published Company",
    },
  ],
  room_viewpoints: [],
  markers: [],
  blueprints: [
    {
      id: "plan",
      scan_id: "scan",
      asset_path: "/blueprints/pearl-l7.webp",
      width: 3024,
      height: 2160,
    },
  ],
  polygons: [
    {
      id: "polygon",
      blueprint_id: "plan",
      space_id: "office",
      points: [
        [2326, 885],
        [2682, 885],
        [2739, 909],
        [2693, 1017],
        [2632, 989.52],
        [2326, 989.52],
      ],
    },
  ],
  equipment: [],
  building_experiences: [],
};

async function setup(page: Page, showReception = false) {
  await page.addInitScript(() => {
    localStorage.setItem("connectlabs-arrival-v1", "1");
    window.addEventListener("message", (event) => {
      if (
        event.origin === "https://my.matterport.com" &&
        event.data === "viewer-pointer"
      )
        document.documentElement.dataset.viewerPointer = "true";
    });
  });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: publication }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  const reception = showReception
    ? readFileSync(
        new URL(
          "../public/images/responsive/reception-960.webp",
          import.meta.url,
        ),
      ).toString("base64")
    : "";
  await page.route("https://my.matterport.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<html><body style="margin:0;min-height:100vh;background:${
        reception
          ? `url(data:image/webp;base64,${reception}) center/cover fixed`
          : "#eee"
      }"><div style="position:absolute;top:0;left:0;width:190px;height:64px;background:#f0f;color:#000">Matterport<br>Provider identity fixture</div><script>window.addEventListener("pointerdown",()=>window.parent.postMessage("viewer-pointer","*"))</script></body></html>`,
    }),
  );
  await page.goto("/experience?tourPreview=1");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame > iframe");
  const source = await frame.getAttribute("src");
  await frame.evaluate((node) =>
    node.setAttribute("data-orientation-retained", "true"),
  );
  return async () => {
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute("data-orientation-retained", "true");
    await expect(frame).toHaveAttribute("src", source!);
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    if (await frame.isVisible())
      expect(await frame.boundingBox()).toEqual({
        x: 0,
        y: 0,
        ...page.viewportSize()!,
      });
  };
}

async function showViewerTools(page: Page) {
  const open = page.getByRole("button", {
    name: "Open viewer tools",
    exact: true,
  });
  if (await open.isVisible()) await open.tap();
  await expect(
    page.getByRole("button", { name: "Close viewer tools", exact: true }),
  ).toBeVisible();
}

async function dragViewerTools(
  page: Page,
  handle: Locator,
  to: { x: number; y: number },
) {
  const box = (await handle.boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [from],
  });
  for (let step = 1; step <= 16; step++)
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: from.x + (to.x - from.x) * (step / 16),
          y: from.y + (to.y - from.y) * (step / 16),
        },
      ],
    });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await client.detach();
}

test("phone toolbar opens, drags, docks, tucks and preserves the viewer", async ({
  page,
}) => {
  const expectRetainedViewer = await setup(page, true);
  const toolbar = page.locator(".mobile-viewer-tools");
  const panel = toolbar.locator(".mobile-viewer-tools-panel");
  const handle = panel.locator(".mobile-viewer-tools-handle");
  const dock = toolbar.locator(".viewer-control-dock");
  const names = [
    "Dollhouse",
    "Walkthrough",
    "View Floor Plan",
    "Accessibility",
    "Guided tours",
    "Reload 3D view",
    "Open Full View",
  ];
  const output = process.env.MOBILE_VIEWER_ARTIFACTS;
  const pauseRecording = async () => {
    if (process.env.MOBILE_VIEWER_VIDEO) await page.waitForTimeout(800);
  };
  const viewerState = () =>
    page.evaluate(() => {
      const fixture = window as any;
      return [
        fixture.__testPose,
        fixture.__testModeMoves,
        fixture.__testMoves,
        fixture.__testRotations,
      ];
    });
  await expect(
    page.locator('.viewer-presentation-cover[data-state="preparing"]'),
  ).toBeHidden({ timeout: 10_000 });
  await expect(handle).toHaveAccessibleName("Open viewer tools");
  await expect(handle).toHaveAttribute("aria-expanded", "false");
  await expect(panel).toHaveAttribute("data-side", "right");
  await expect(dock).toBeHidden();
  await expect(toolbar.getByRole("button")).toHaveCount(1);
  await expectReachableControl(handle);
  const initialViewerState = await viewerState();
  if (output) {
    await page.screenshot({
      path: join(output, "mobile-toolbar-collapsed.png"),
    });
    await page.locator(".experience-header").screenshot({
      path: join(output, "mobile-header-branding.png"),
    });
  }
  await pauseRecording();

  await showViewerTools(page);
  await expect(handle).toHaveAttribute("aria-expanded", "true");
  const controls = await handle.getAttribute("aria-controls");
  expect(controls).toBeTruthy();
  await expect
    .poll(() =>
      page.evaluate(
        (id) => Boolean(id && document.getElementById(id)),
        controls,
      ),
    )
    .toBe(true);
  await expect(dock.getByRole("button")).toHaveCount(names.length);
  const width = (await dock.boundingBox())!.width;
  expect(width).toBeLessThan(90);
  for (const name of names) {
    const control = dock.getByRole("button", { name, exact: true });
    await expect(control).toBeEnabled();
    const bounds = (await control.boundingBox())!;
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
  }
  if (output)
    await page.screenshot({
      path: join(output, "mobile-toolbar-expanded.png"),
    });
  await pauseRecording();

  const before = (await handle.boundingBox())!;
  await dragViewerTools(page, handle, { x: 34, y: before.y + 65 });
  await expect(panel).toHaveAttribute("data-side", "left");
  await expect(handle).toHaveAttribute("aria-expanded", "true");
  await expectReachableControl(handle);
  const moved = (await handle.boundingBox())!;
  expect(moved.x).toBeLessThan(before.x);
  expect(moved.y).toBeGreaterThan(before.y + 8);
  await pauseRecording();

  await page.touchscreen.tap(195, 430);
  await expect(page.locator("html")).toHaveAttribute(
    "data-viewer-pointer",
    "true",
  );
  expect(await viewerState()).toEqual(initialViewerState);
  const left = (await handle.boundingBox())!;
  await dragViewerTools(page, handle, { x: 1, y: left.y + left.height / 2 });
  await expect(handle).toHaveAccessibleName("Open viewer tools");
  await expect(panel).toHaveAttribute("data-side", "left");
  await expect(dock).toBeHidden();
  await expectReachableControl(handle);
  await pauseRecording();

  await handle.focus();
  await page.keyboard.press("Enter");
  await expect(handle).toHaveAccessibleName("Close viewer tools");
  await page.keyboard.press("Escape");
  await expect(handle).toHaveAccessibleName("Open viewer tools");
  await expect(handle).toBeFocused();
  await showViewerTools(page);
  const right = page.viewportSize()!.width - 34;
  await dragViewerTools(page, handle, { x: right, y: 345 });
  await expect(panel).toHaveAttribute("data-side", "right");
  expect(await viewerState()).toEqual(initialViewerState);
  await pauseRecording();
  await handle.tap();
  await expect(handle).toHaveAccessibleName("Open viewer tools");
  await pauseRecording();

  await resizePhone(page, 844, 390);
  await expectReachableControl(handle);
  await showViewerTools(page);
  await expectReachableControl(handle);
  const fullscreen = dock.getByRole("button", {
    name: "Open Full View",
    exact: true,
  });
  await expectReachableControl(fullscreen);
  await expectRetainedViewer();
});

async function expectHeaderWithinViewport(page: Page) {
  await expect
    .poll(() =>
      page.locator(".experience-header").evaluate((header) => {
        const box = header.getBoundingClientRect();
        const logo =
          header.querySelector<HTMLImageElement>(".connectlabs-logo");
        const brand = logo?.getBoundingClientRect();
        return Boolean(
          box.left >= 0 &&
          box.top >= 0 &&
          box.right <= innerWidth &&
          box.bottom <= innerHeight &&
          logo?.complete &&
          logo.naturalWidth > 0 &&
          brand &&
          brand.width > 90 &&
          brand.left >= box.left &&
          brand.top >= box.top &&
          brand.right <= box.right &&
          brand.bottom <= box.bottom,
        );
      }),
    )
    .toBe(true);
}

test("phone branding stays beside the ConnectLabs logo through narrow widths and rotation", async ({
  page,
}) => {
  await setup(page);
  const header = page.locator(".experience-header");
  const logo = header.locator(".connectlabs-logo");
  const credit = header.getByLabel("Platform credit", { exact: true });
  const viewerCredit = page
    .locator(".viewer-workspace")
    .getByLabel("Platform credit");
  for (const [width, height] of [
    [320, 740],
    [375, 812],
    [390, 844],
    [430, 932],
    [844, 390],
  ]) {
    await resizePhone(page, width, height);
    await expectHeaderWithinViewport(page);
    await expect(
      credit.getByRole("img", { name: "NavMe", exact: true }),
    ).toBeVisible();
    await expect(credit).toContainText("Powered by");
    await expect(credit).toContainText("MetaDigi Labs INC.");
    await expect(viewerCredit).toBeHidden();
    const left = (await logo.boundingBox())!;
    const right = (await credit.boundingBox())!;
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    expect(
      Math.min(left.y + left.height, right.y + right.height),
    ).toBeGreaterThan(Math.max(left.y, right.y));
    expect(right.x + right.width).toBeLessThanOrEqual(width);
    await expect(
      header.getByRole("combobox", { name: "Language" }),
    ).toBeVisible();
    await expect(
      header.getByRole("button", { name: /switch to (dark|light) mode/i }),
    ).toBeVisible();
    await expect(
      header.getByRole("button", { name: "Replay Intro" }),
    ).toBeVisible();
    await expect(header.getByRole("link", { name: "Admin" })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await expectReachableControl(
      page.getByRole("button", { name: "Open viewer tools", exact: true }),
    );
  }
});

async function expectUsablePlan(page: Page) {
  const canvas = page.locator(".public-floorplan-canvas");
  await expect(canvas).toBeVisible();
  await expectHeaderWithinViewport(page);
  await expect
    .poll(() =>
      canvas.evaluate((node, bounds) => {
        const svg = node as SVGSVGElement;
        const matrix = svg.getScreenCTM();
        const area = node
          .getAttribute("data-fit-viewport")
          ?.split(",")
          .map(Number);
        if (!matrix || !area) return false;
        const [x, y, width, height] = area;
        const a = new DOMPoint(bounds.x, bounds.y).matrixTransform(matrix);
        const b = new DOMPoint(
          bounds.x + bounds.w,
          bounds.y + bounds.h,
        ).matrixTransform(matrix);
        const canvas = svg.getBoundingClientRect();
        const header = document
          .querySelector(".experience-header")!
          .getBoundingClientRect();
        const viewportHeight = window.visualViewport?.height || innerHeight;
        const landscape = innerWidth > innerHeight;
        return (
          width > 0 &&
          height > 0 &&
          x >= 0 &&
          y >= 0 &&
          x + width <= innerWidth + 1 &&
          y + height <= viewportHeight + 1 &&
          a.x >= x - 1 &&
          a.y >= y - 1 &&
          b.x <= x + width + 1 &&
          b.y <= y + height + 1 &&
          // Fitting a plan into a few remaining pixels is not a usable fit.
          b.x - a.x >= innerWidth * (landscape ? 0.5 : 0.65) &&
          (!landscape ||
            canvas.height >= Math.max(120, viewportHeight - header.bottom - 32))
        );
      }, pearlPlanBounds),
    )
    .toBe(true);

  const tools = page.locator(".public-floorplan-tools");
  const legend = page.getByLabel("2D FloorPlan legend", { exact: true });
  const footer = page.locator(".public-floorplan-footer");
  for (const panel of [tools, legend]) await expect(panel).toBeVisible();
  // The landscape footer may scroll internally. Its viewport must remain
  // separate from the drawing, and every control must remain reachable.
  const panels = [canvas, tools, footer];
  const boxes = await Promise.all(panels.map((panel) => panel.boundingBox()));
  const { width, height } = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.visualViewport?.height || window.innerHeight,
  }));
  for (const box of boxes) {
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    expect(box!.y + box!.height).toBeLessThanOrEqual(height + 1);
  }
  for (let i = 0; i < boxes.length; i++)
    for (const b of boxes.slice(i + 1)) {
      const a = boxes[i]!;
      expect(
        Math.min(a.x + a.width, b!.x + b!.width) > Math.max(a.x, b!.x) + 1 &&
          Math.min(a.y + a.height, b!.y + b!.height) > Math.max(a.y, b!.y) + 1,
        "The canvas, toolbar and footer have separate space",
      ).toBe(false);
    }
  for (const button of await tools.getByRole("button").all())
    await expectReachableControl(button);
  await footer.evaluate((node) => node.scrollTo({ top: 0, left: 0 }));
}

async function expectReachableControl(button: Locator) {
  await button.scrollIntoViewIfNeeded();
  await expect(button).toBeVisible();
  expect(
    await button.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const center = document.elementFromPoint(
        box.left + box.width / 2,
        box.top + box.height / 2,
      );
      return (
        box.left >= 0 &&
        box.top >= 0 &&
        box.right <= innerWidth + 1 &&
        box.bottom <= innerHeight + 1 &&
        Boolean(center && node.contains(center))
      );
    }),
    "The control is within the viewport and can receive input",
  ).toBe(true);
}

async function expectLandscapeSearchBounds(page: Page) {
  await expect
    .poll(() =>
      page.locator("#public-space-navigator").evaluate((node) => {
        const panel = node.getBoundingClientRect();
        return (
          panel.width >= 300 &&
          panel.height >= 160 &&
          panel.left >= 0 &&
          panel.right <= innerWidth &&
          panel.top >= 0 &&
          panel.bottom <= (window.visualViewport?.height || innerHeight) - 6
        );
      }),
    )
    .toBe(true);
}

async function resizePhone(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => {
    window.dispatchEvent(new Event("orientationchange"));
    window.visualViewport?.dispatchEvent(new Event("resize"));
  });
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-device-orientation",
    width > height ? "landscape" : "portrait",
  );
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-device-layout",
    "phone",
  );
  expect(
    await page.evaluate(() => ({
      width: Math.round(window.visualViewport!.width),
      height: Math.round(window.visualViewport!.height),
    })),
  ).toEqual({ width, height });
}

test("short landscape Search, Space Type, and Occupancy have separate touch areas", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await setup(page);
  await resizePhone(page, 844, 390);
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const panel = page.locator("#public-space-navigator");
  await expect(panel).toBeVisible();

  const search = panel.getByRole("searchbox", {
    name: "Search all spaces and equipment",
    exact: true,
  });
  const type = panel.getByRole("combobox", {
    name: "Space type",
    exact: true,
  });
  const occupancy = panel.getByRole("combobox", {
    name: "Occupancy status",
    exact: true,
  });

  for (const height of [390, 330]) {
    if (height !== 390) await resizePhone(page, 844, height);
    await expectLandscapeSearchBounds(page);
    for (const control of [search, type, occupancy])
      await expectReachableControl(control);

    const touchAreas = await Promise.all(
      [search, type, occupancy].map((control) => control.boundingBox()),
    );
    for (const area of touchAreas) expect(area).not.toBeNull();
    for (let i = 0; i < touchAreas.length; i++) {
      for (let j = i + 1; j < touchAreas.length; j++) {
        const a = touchAreas[i]!;
        const b = touchAreas[j]!;
        expect(
          a.x >= b.x + b.width ||
            b.x >= a.x + a.width ||
            a.y >= b.y + b.height ||
            b.y >= a.y + a.height,
          "Search, Space Type, and Occupancy controls must not overlap",
        ).toBe(true);
      }
    }

    await type.selectOption("offices");
    await occupancy.selectOption("Occupied");
    await search.fill("L30");
    await expect(search).toHaveValue("L30");
    await search.fill("");
  }
});

test("phone plan remains usable through rotation and short in-app browser viewports", async ({
  page,
}) => {
  const expectRetainedViewer = await setup(page);
  await page.getByRole("button", { name: "2D", exact: true }).click();
  const canvas = page.locator(".public-floorplan-canvas");
  await canvas.evaluate((node) =>
    node.setAttribute("data-plan-retained", "true"),
  );
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    // The shorter viewport reproduces space consumed by Android in-app chrome.
    [844, 330],
    [390, 740],
    [390, 844],
  ]) {
    if (width === 844 && height === 390) {
      await page.getByRole("button", { name: "Zoom 2D FloorPlan in" }).click();
      const box = (await canvas.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2);
      expect(await canvas.evaluate((node) => node.hasPointerCapture(1))).toBe(
        true,
      );
    }
    await resizePhone(page, width, height);
    if (width === 844 && height === 390) {
      expect(await canvas.evaluate((node) => node.hasPointerCapture(1))).toBe(
        false,
      );
      await page.mouse.up();
    }
    await expectUsablePlan(page);
    await expect(canvas).toHaveAttribute("data-plan-retained", "true");
    await expectRetainedViewer();
    if (height === 844 || height === 330)
      await page.screenshot({
        path: `test-results/mobile-plan-${width}x${height}.png`,
      });
    if (width === 844 && height === 390) {
      // In-app browser chrome can shrink only the visual viewport. Leave the
      // layout viewport/iframe unchanged and exercise that independent event.
      await page.evaluate(() => {
        Object.defineProperty(window.visualViewport!, "height", {
          configurable: true,
          value: 330,
        });
        window.visualViewport!.dispatchEvent(new Event("resize"));
      });
      await expectUsablePlan(page);
      await expectRetainedViewer();
      await page.screenshot({
        path: "test-results/mobile-plan-visual-viewport-844x330.png",
      });
      await page.evaluate(() => {
        Reflect.deleteProperty(window.visualViewport!, "height");
        window.visualViewport!.dispatchEvent(new Event("resize"));
      });
      await expectUsablePlan(page);
    }
  }
  // The final orientation refit animates after geometry settles. Capture its
  // resting camera before checking that an ordinary filter leaves it alone.
  await expect
    .poll(async () => {
      const before = await canvas.getAttribute("viewBox");
      await page.waitForTimeout(200);
      return before === (await canvas.getAttribute("viewBox"));
    })
    .toBe(true);
  const fitted = await canvas.getAttribute("viewBox");
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const panel = page.getByLabel("Published spaces", { exact: true });
  await panel
    .getByLabel("Occupancy status", { exact: true })
    .selectOption("Available");
  await expect(canvas.getByRole("button")).toHaveCount(0);
  await panel.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(canvas.getByRole("button")).toHaveCount(1);
  await panel
    .getByRole("button", { name: "Close spaces", exact: true })
    .click();
  await page.waitForTimeout(350);
  await expect(canvas).toHaveAttribute("viewBox", fitted!);
});

test("short landscape 2D search keeps its input, results and selected details reachable", async ({
  page,
}) => {
  const expectRetainedViewer = await setup(page);
  await page.getByRole("button", { name: "2D", exact: true }).click();
  const panel = page.locator("#public-space-navigator");
  const mapFilters = page.getByRole("navigation", {
    name: "Occupancy filters",
  });
  const result = panel.locator(
    '.space-card[data-space-id="office"] .experience-space',
  );
  for (const height of [390, 330]) {
    await resizePhone(page, 844, height);
    await expectUsablePlan(page);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(panel).toBeVisible();
    await expectLandscapeSearchBounds(page);
    await expect(mapFilters).toBeInViewport();
    await expect(mapFilters.getByRole("button")).toHaveCount(5);
    for (const filter of await mapFilters.getByRole("button").all())
      await expectReachableControl(filter);
    const views = panel.getByRole("group", {
      name: "Browse spaces or equipment",
    });
    await expect(views.getByRole("button")).toHaveCount(2);
    for (const tab of await views.getByRole("button").all())
      await expectReachableControl(tab);
    const type = panel.getByRole("combobox", {
      name: "Space type",
      exact: true,
    });
    await expectReachableControl(type);
    const occupancy = panel.getByRole("combobox", {
      name: "Occupancy status",
      exact: true,
    });
    await occupancy.selectOption("Occupied");
    await expectReachableControl(occupancy);

    await expect(result).toHaveCount(1);
    await expectReachableControl(result);
    await page.screenshot({
      path: `test-results/mobile-plan-search-844x${height}.png`,
    });
    await result.click();
    const detailsLauncher = page.getByRole("button", {
      name: "L-30 · Space details",
      exact: true,
    });
    await expectReachableControl(detailsLauncher);
    await detailsLauncher.click();
    const details = panel.getByRole("region", {
      name: "Details for L-30",
      exact: true,
    });
    await expect(details).toBeVisible();
    await expect(details).toContainText("Published Company");
    await expectLandscapeSearchBounds(page);
    for (const filter of await mapFilters.getByRole("button").all())
      await expectReachableControl(filter);
    const back = details.getByRole("button", {
      name: "Back to Spaces",
      exact: true,
    });
    await expectReachableControl(back);
    await page.screenshot({
      path: `test-results/mobile-plan-details-844x${height}.png`,
    });
    await back.click();
    await expect(details).toHaveCount(0);
    await expect(result).toHaveAttribute("aria-pressed", "false");
    const close = panel.getByRole("button", {
      name: "Close spaces",
      exact: true,
    });
    await expectReachableControl(close);
    await close.click();
    await expect(panel).toBeHidden();
    await expectUsablePlan(page);
    await expectRetainedViewer();
  }
});

async function expectProviderMarkCovered(page: Page) {
  await expectHeaderWithinViewport(page);
  const shield = page.locator(".viewer-header-backdrop");
  await expect(shield).toBeVisible();
  await expect
    .poll(async () => {
      const header = (await page.locator(".experience-header").boundingBox())!;
      const cover = (await shield.boundingBox())!;
      return (
        cover.x === 0 &&
        cover.y === 0 &&
        cover.width === page.viewportSize()!.width &&
        cover.height >= header.y + header.height
      );
    })
    .toBe(true);
  const pixels = await page.screenshot({
    clip: { x: 0, y: 0, width: 190, height: 64 },
  });
  const exposedProviderPixels = await page.evaluate(
    async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(
        0,
        0,
        canvas.width,
        canvas.height,
      ).data;
      let count = 0;
      for (let index = 0; index < pixels.length; index += 4)
        if (
          pixels[index] > 220 &&
          pixels[index + 1] < 40 &&
          pixels[index + 2] > 220
        )
          count++;
      return count;
    },
    `data:image/png;base64,${pixels.toString("base64")}`,
  );
  expect(
    exposedProviderPixels,
    "No provider mark peeks above the app header",
  ).toBe(0);
}

test("mobile app fullscreen retains its header, branding and viewer through rotation and Escape", async ({
  page,
}) => {
  const expectRetainedViewer = await setup(page);
  // Inspect the real provider fixture after its temporary arrival cover leaves;
  // an opaque loading surface must not make a leaking header appear correct.
  await expect(
    page.locator('.viewer-presentation-cover[data-state="preparing"]'),
  ).toBeHidden({ timeout: 10_000 });
  // A real safe-area inset is supplied by the browser/OS. An enlarged header
  // inset exercises the otherwise exposed strip without pretending to set env().
  await page.addStyleTag({
    content:
      ".experience-immersive[data-exploring-floor='true'] > .experience-header { top: 32px !important; }",
  });
  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
  const frame = page.locator(".viewer-frame > iframe");
  expect(await frame.getAttribute("allowfullscreen")).toBeNull();
  expect(
    (await frame.getAttribute("allow"))?.split(";").map((key) => key.trim()),
  ).not.toContain("fullscreen");
  await expectProviderMarkCovered(page);
  await showViewerTools(page);
  await page.getByRole("button", { name: "Open Full View" }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.fullscreenElement?.matches("main.experience"),
      ),
    )
    .toBe(true);
  await expect(
    page.getByRole("button", { name: "Exit Full View" }),
  ).toBeVisible();
  expect(
    await page
      .locator(".experience-header")
      .evaluate((header) => document.fullscreenElement?.contains(header)),
  ).toBe(true);
  await expectProviderMarkCovered(page);
  await page.screenshot({
    path: "test-results/mobile-fullscreen-header-portrait.png",
  });
  await resizePhone(page, 844, 390);
  await expectProviderMarkCovered(page);
  await page.screenshot({
    path: "test-results/mobile-fullscreen-header-landscape.png",
  });
  await expectRetainedViewer();
  await resizePhone(page, 390, 844);
  await expectProviderMarkCovered(page);
  await page.keyboard.press("Escape");
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement))
    .toBeNull();
  await showViewerTools(page);
  await expect(
    page.getByRole("button", { name: "Open Full View" }),
  ).toBeVisible();
  await expectProviderMarkCovered(page);
  await expectRetainedViewer();
});

test("an in-app browser without fullscreen keeps the usable branded experience", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const expectRetainedViewer = await setup(page);
  await page.locator("main.experience").evaluate((node) =>
    Object.defineProperty(node, "requestFullscreen", {
      configurable: true,
      value: undefined,
    }),
  );
  await showViewerTools(page);
  await page.getByRole("button", { name: "Open Full View" }).click();
  await expect(
    page.getByText("Full View is unavailable in this browser.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
  await expectProviderMarkCovered(page);
  await expectRetainedViewer();
  expect(errors).toEqual([]);
});
