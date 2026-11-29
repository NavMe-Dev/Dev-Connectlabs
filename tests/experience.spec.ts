import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockMatterport } from "./fixtures/matterport";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import { pearlPlanBounds } from "../src/lib/pearl-plan-bounds";
import {
  showBuildingExterior,
  showSpaceAssistant,
} from "../src/lib/experience-features";

test("CL-01: SDK failure falls back to the selected room and a manual retry recovers", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.addInitScript(() => {
    (window as any).__testFailSdk = true;
  });
  await mockMatterport(page);
  await page.goto("/experience?category=L-30");
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await expect(page.getByLabel("Published 2D FloorPlan")).toBeVisible();
  await expect(
    page.locator('.blueprint-room[aria-pressed="true"]'),
  ).toHaveCount(1);
  await expect(
    page.getByRole("status").filter({ hasText: "Switched to 2D view" }),
  ).toBeVisible();
  await page.screenshot({ path: "artifacts/CL-01/automatic-2d-fallback.png" });
  await page.evaluate(() => {
    (window as any).__testFailSdk = false;
  });
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "matterport",
  );
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__testMoves.some((move: any) => move.id === "sweep-1"),
      ),
    )
    .toBe(true);
  await page.screenshot({ path: "artifacts/CL-01/manual-3d-recovery.png" });
});

test("CL-01: unsupported WebGL opens 2D without an iframe", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.addInitScript(() => {
    (window as any).__testWebglDisabled = true;
  });
  await mockMatterport(page);
  await page.goto("/experience?category=L-30");
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await expect(page.locator(".viewer-frame iframe")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toBeEnabled();
  await page.evaluate(() => {
    (window as any).__testWebglDisabled = false;
  });
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "matterport",
  );
});

test("CL-01: failed retry stays on 2D and manual 2D cancels late readiness", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.addInitScript(() => {
    (window as any).__testFailSdk = true;
  });
  await mockMatterport(page);
  await page.goto("/experience?category=L-30");
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "3D is currently unavailable" }),
  ).toBeVisible();
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await page.evaluate(() => {
    (window as any).__testFailSdk = false;
    (window as any).__testDelaySdk = true;
  });
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).__testResolveSdk))
    .toBe("function");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await page.evaluate(() => (window as any).__testResolveSdk());
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toBeEnabled();
});

test("CL-01: readiness timeout opens 2D and ignores a late SDK", async ({
  page,
}) => {
  await page.clock.install();
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.addInitScript(() => {
    (window as any).__testDelaySdk = true;
  });
  await mockMatterport(page);
  await page.goto("/experience?category=L-30");
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).__testResolveSdk))
    .toBe("function");
  await page.clock.fastForward(30_100);
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await page.evaluate(() => (window as any).__testResolveSdk());
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
});

test("CL-01: fallback fits mobile, tablet, desktop, and kiosk viewports", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.addInitScript(() => {
    (window as any).__testFailSdk = true;
  });
  await mockMatterport(page);
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [768, 1024],
    [1024, 768],
    [1440, 900],
    [1080, 1920],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/experience?category=L-30");
    await expect(page.locator(".experience")).toHaveAttribute(
      "data-floor-view",
      "2d",
    );
    await expect(page.getByLabel("Published 2D FloorPlan")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "3D", exact: true }),
    ).toBeEnabled();
    const control = await page
      .getByRole("button", { name: "3D", exact: true })
      .boundingBox();
    const notice = await page
      .locator(".experience-viewer-notice")
      .boundingBox();
    expect(
      control && notice && notice.y >= control.y + control.height,
    ).toBeTruthy();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (width === 390 && height === 844)
      await page.screenshot({
        path: "artifacts/CL-01/mobile-automatic-2d-fallback.png",
      });
  }
});

test("CL-01: without a published 2D plan the viewer exposes an accessible retry", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: { ...published, blueprints: [], polygons: [] } }),
  );
  await page.addInitScript(() => {
    (window as any).__testFailSdk = true;
  });
  await mockMatterport(page);
  await page.goto("/experience?category=L-30");
  await expect(
    page.getByRole("alert").filter({
      hasText: "Interactive 3D controls and the 2D plan are unavailable",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Reload 3D view", exact: true }),
  ).toBeEnabled();
});

test("portrait kiosk keeps the 2D drawing and zoom controls usable with Search open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1080, height: 1920 });
  await page.addInitScript(() =>
    localStorage.setItem("connectlabs-arrival-v1", "1"),
  );
  const kioskPublication = structuredClone(published);
  kioskPublication.spaces.push(
    ...Array.from({ length: 24 }, (_, index) => ({
      ...published.spaces[0],
      id: `kiosk-room-${index}`,
      office_number: `K-${index + 1}`,
      name: `K-${index + 1}`,
    })),
  );
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: kioskPublication }),
  );
  await mockMatterport(page);
  await page.goto("/experience");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const panel = page.getByLabel("Published spaces", { exact: true });
  await expect(panel).toBeVisible();
  const plan = page.getByLabel("Published spaces on the 2D FloorPlan");
  await expect(plan).toBeVisible();
  await expect(plan).toHaveAttribute("data-fit-viewport", /.+/);
  const drawing = await plan.evaluate((element, bounds) => {
    const matrix = (element as SVGSVGElement).getScreenCTM()!;
    const start = new DOMPoint(bounds.x, bounds.y).matrixTransform(matrix);
    const end = new DOMPoint(
      bounds.x + bounds.w,
      bounds.y + bounds.h,
    ).matrixTransform(matrix);
    return {
      x: start.x,
      y: start.y,
      width: end.x - start.x,
      height: end.y - start.y,
    };
  }, pearlPlanBounds);
  expect(drawing.width).toBeGreaterThan(900);
  expect(drawing.height).toBeGreaterThan(290);
  const panelBounds = (await panel.boundingBox())!;
  expect(panelBounds.width).toBeLessThanOrEqual(380);
  expect(panelBounds.height).toBeLessThanOrEqual(340);
  expect(panelBounds.y).toBeGreaterThan(drawing.y + drawing.height);
  const resultList = panel.locator(".search-results-scroll");
  expect(
    await resultList.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  ).toBe(true);
  await resultList.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  expect(
    await resultList.evaluate((element) => element.scrollTop),
  ).toBeGreaterThan(0);
  const controls = page.getByRole("group", { name: "Navigation and zoom" });
  await expect(controls).toBeVisible();
  for (const label of ["Zoom in", "Zoom out", "Fit Plan"]) {
    const bounds = (await controls
      .getByRole("button", { name: label, exact: true })
      .first()
      .boundingBox())!;
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const before = Number((await plan.getAttribute("viewBox"))?.split(" ")[2]);
  await controls.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect
    .poll(async () =>
      Number((await plan.getAttribute("viewBox"))?.split(" ")[2]),
    )
    .toBeLessThan(before);
  await controls.getByRole("button", { name: "Fit Plan", exact: true }).click();
  const room = page.locator('.blueprint-room[aria-label^="Space L-30"]');
  await expect(room).toBeVisible();
  await expect(room.locator(".blueprint-room-label")).toHaveCSS(
    "font-size",
    "28px",
  );
  await room.click();
  await expect(room).toHaveAttribute("aria-pressed", "true");
  await expect(room.locator(".blueprint-room-label")).toHaveCSS(
    "font-size",
    "32px",
  );
  await page.screenshot({
    path: "artifacts/CL-01/portrait-kiosk-search-open.png",
  });
  await panel
    .getByRole("button", { name: "Close spaces", exact: true })
    .click();
  await expect(panel).toBeHidden();
  await expect(controls).toBeVisible();
});

test("portrait kiosk keeps desk totals and occupancy readable with touch-sized controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1080, height: 1920 });
  await page.addInitScript(() =>
    localStorage.setItem("connectlabs-arrival-v1", "1"),
  );
  const kioskPublication = {
    ...published,
    spaces: [
      ...published.spaces,
      {
        ...published.spaces[0],
        id: "shared-kiosk",
        office_number: "S-100",
        name: "Shared workspace",
        category: "Shared Work Space",
        type: "Shared Work Space",
        published_status: "Available",
      },
    ],
    desks: [
      {
        id: "desk-1",
        space_id: "shared-kiosk",
        desk_number: 1,
        status: "Available",
        availability_verified: true,
      },
      {
        id: "desk-2",
        space_id: "shared-kiosk",
        desk_number: 2,
        status: "Occupied",
        availability_verified: true,
      },
      {
        id: "desk-3",
        space_id: "shared-kiosk",
        desk_number: 3,
        status: "Reserved",
        availability_verified: true,
      },
    ],
  };
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: kioskPublication }),
  );
  await mockMatterport(page);
  await page.goto("/experience");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const panel = page.getByLabel("Published spaces", { exact: true });
  await panel
    .getByRole("combobox", { name: "Space type" })
    .selectOption("shared");
  const summary = panel.locator(
    ".experience-spaces-browser .shared-desk-summary",
  );
  await expect(summary).toContainText("Total 3");
  await expect(summary).toContainText("Available 1");
  await expect(summary).toContainText("Occupied 1");
  await expect(summary).toContainText("Reserved 1");
  const summaryFits = await summary.evaluate((element) => {
    const panel = element
      .closest(".experience-spaces")!
      .getBoundingClientRect();
    return [...element.querySelectorAll("span")].every((span) => {
      const box = span.getBoundingClientRect();
      return (
        box.left >= panel.left &&
        box.right <= panel.right &&
        box.top >= panel.top &&
        box.bottom <= panel.bottom
      );
    });
  });
  expect(summaryFits).toBe(true);
  const room = panel.locator('.space-card[data-space-id="shared-kiosk"]');
  const badge = room.locator(".shared-space-badge");
  await expect(badge).toContainText("3 desks");
  await expect(badge).toContainText("1 Available");
  await expect(badge).toContainText("1 occupied");
  await expect(badge).toContainText("1 Reserved");
  expect(
    await badge.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
  ).toBe(true);
  await room.getByRole("button").click();
  const details = panel.getByRole("region", { name: "Details for S-100" });
  const detailSummary = details.getByLabel("Desk totals");
  await detailSummary.scrollIntoViewIfNeeded();
  await expect(detailSummary).toBeInViewport();
  for (const text of ["Total 3", "Available 1", "Occupied 1", "Reserved 1"])
    await expect(detailSummary).toContainText(text);
  const undersized = await page.locator(".experience").evaluate((root) =>
    [...root.querySelectorAll("button")]
      .filter((button) => {
        const box = button.getBoundingClientRect();
        return (
          getComputedStyle(button).visibility === "visible" &&
          box.width > 0 &&
          box.height > 0
        );
      })
      .filter((button) => {
        const box = button.getBoundingClientRect();
        return box.width < 44 || box.height < 44;
      })
      .map(
        (button) =>
          button.getAttribute("aria-label") || button.textContent?.trim(),
      ),
  );
  expect(undersized).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 1080, height: 1920 },
]) {
  test(`CL-12 combines multiple space types and statuses at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() =>
      localStorage.setItem("connectlabs-arrival-v1", "1"),
    );
    const spaces = [
      { id: "lab-available", category: "Lab", published_status: "Available" },
      { id: "lab-reserved", category: "Lab", published_status: "Reserved" },
      {
        id: "office-available",
        category: "Office",
        published_status: "Available",
      },
      {
        id: "office-occupied",
        category: "Office",
        published_status: "Occupied",
      },
    ].map((space, index) => ({
      ...published.spaces[0],
      ...space,
      office_number: `Q-${index + 1}`,
      name: `Q-${index + 1}`,
    }));
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: { ...published, spaces } }),
    );
    await mockMatterport(page);
    await page.goto("/experience");
    await enterPublishedFloor(page);
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const panel = page.getByLabel("Published spaces", { exact: true });
    await panel.getByRole("button", { name: /^Space type\b/ }).click();
    const types = page.getByRole("dialog", { name: "Space type" });
    await types.getByRole("checkbox", { name: "Labs" }).check();
    await types.getByRole("checkbox", { name: "Offices" }).check();
    await types.getByRole("button", { name: "Close" }).last().click();
    await expect(panel.locator(".space-card")).toHaveCount(4);
    await panel.getByRole("button", { name: /^Occupancy status\b/ }).click();
    const statuses = page.getByRole("dialog", { name: "Occupancy status" });
    await statuses.getByRole("checkbox", { name: "Available" }).check();
    await statuses.getByRole("checkbox", { name: "Reserved" }).check();
    await statuses.getByRole("button", { name: "Close" }).last().click();
    await expect(panel.locator(".space-card")).toHaveCount(3);
    await expect(
      panel.locator('[data-space-id="office-occupied"]'),
    ).toHaveCount(0);
    await expect(panel.locator(".discovery-results-heading")).toContainText(
      "Labs + Offices · Available + Reserved",
    );
    await panel.getByRole("button", { name: /^Space type\b/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Space type" })).toHaveCount(
      0,
    );
    await expect(
      panel.getByRole("button", { name: /^Space type\b/ }),
    ).toBeFocused();
    const footer = page.getByRole("navigation", { name: "Occupancy filters" });
    await expect(
      footer.getByRole("button", { name: "Filter visible spaces: Available" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      footer.getByRole("button", { name: "Filter visible spaces: Reserved" }),
    ).toHaveAttribute("aria-pressed", "true");
    await footer
      .getByRole("button", { name: "Filter visible spaces: Occupied" })
      .click();
    await expect(panel.locator(".space-card")).toHaveCount(1);
    await expect(
      panel.locator('[data-space-id="office-occupied"]'),
    ).toHaveCount(1);
    await expect(
      footer.getByRole("button", { name: "Filter visible spaces: Available" }),
    ).toHaveAttribute("aria-pressed", "false");
    await expect(
      footer.getByRole("button", { name: "Filter visible spaces: Reserved" }),
    ).toHaveAttribute("aria-pressed", "false");
    await expect(
      footer.getByRole("button", { name: "Filter visible spaces: Occupied" }),
    ).toHaveAttribute("aria-pressed", "true");
    await panel.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(panel.locator(".space-card")).toHaveCount(4);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test.beforeEach(async ({ page }) => {
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
});

async function enterPublishedFloor(page: Page) {
  if (showBuildingExterior)
    await page.getByRole("button", { name: "Explore the 3D Space" }).click();
}

async function openPhoneViewerTools(page: Page) {
  const handle = page.getByRole("button", {
    name: "Open viewer tools",
    exact: true,
  });
  if (await handle.isVisible()) await handle.click();
}

async function openPhoneSpaceDetails(page: Page, room: string) {
  if (
    (await page.locator('.experience[data-mobile-viewer="true"]').count()) &&
    !(await page.getByLabel(`Details for ${room}`, { exact: true }).isVisible())
  )
    await page
      .getByRole("button", { name: `${room} · Space details`, exact: true })
      .click();
}

async function expectDiscoveryControlsClear(page: Page) {
  const panel = page.locator("#public-space-navigator");
  const dock = page.locator(".viewer-control-dock");
  const viewport = page.viewportSize()!;
  await expect
    .poll(async () => {
      const bounds = await panel.boundingBox();
      const header = await page.locator(".experience-header").boundingBox();
      const contact = await page.locator(".viewer-contact-dock").boundingBox();
      if (
        !bounds ||
        !header ||
        !contact ||
        bounds.x < 0 ||
        bounds.x + bounds.width > viewport.width ||
        bounds.y < header.y + header.height + 8 ||
        bounds.y + bounds.height > contact.y - 8
      )
        return false;
      if (!(await dock.isVisible())) return true;
      const controls = await dock.boundingBox();
      return Boolean(
        controls &&
        controls.x >= 0 &&
        controls.x + controls.width <= viewport.width &&
        controls.y >= 0 &&
        controls.y + controls.height <= viewport.height &&
        (bounds.x + bounds.width <= controls.x ||
          bounds.x >= controls.x + controls.width ||
          bounds.y + bounds.height <= controls.y - 8 ||
          bounds.y >= controls.y + controls.height + 8),
      );
    })
    .toBe(true);
  if (await page.locator('.experience[data-mobile-viewer="true"]').count())
    await expect(dock).toBeHidden();
  else await expect(dock).toBeVisible();
}

const published = {
  buildings: [
    {
      id: "b1",
      name: "ConnectLabs · The Pearl",
      address: "939 Pearl Park Way",
      city: "Charlotte",
    },
  ],
  floors: [
    { id: "f7", building_id: "b1", name: "Level 7", floor_number: 7 },
    { id: "f8", building_id: "b1", name: "Level 8" },
  ],
  scans: [
    {
      id: "scan7",
      building_id: "b1",
      name: "Level 7",
      model_id: "3fQTGVuERsL",
      original_url: "https://my.matterport.com/show/?m=3fQTGVuERsL",
    },
  ],
  scan_floors: [
    { id: "sf7", building_id: "b1", scan_id: "scan7", floor_id: "f7" },
  ],
  spaces: [
    {
      id: "l30",
      building_id: "b1",
      floor_id: "f7",
      office_number: "L-30",
      name: "L-30",
      type: "Private office",
      description: "A published office description",
      published_status: "Occupied",
      published_company: "Approved Company",
      published_company_description:
        "An approved public description of the company.",
      photos: [],
    },
    {
      id: "l31",
      building_id: "b1",
      floor_id: "f7",
      office_number: "L-31",
      name: "L-31",
      type: "Meeting room",
      published_status: null,
      published_company: null,
      photos: [],
    },
  ],
  markers: [
    {
      id: "m30",
      building_id: "b1",
      scan_id: "scan7",
      space_id: "l30",
      floor_id: "f7",
      visible: true,
      title: "L-30",
      position_x: 1,
      position_y: 2,
      position_z: 3,
    },
  ],
  room_viewpoints: [
    {
      id: "v30",
      building_id: "b1",
      scan_id: "scan7",
      space_id: "l30",
      model_id: "3fQTGVuERsL",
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
      scan_id: "scan7",
      asset_path: "/blueprints/pearl-l7.webp",
      width: 3024,
      height: 2160,
    },
  ],
  polygons: [
    {
      id: "p30",
      blueprint_id: "plan7",
      space_id: "l30",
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
  building_experiences: [],
};

for (const { width, theme, initialView } of [
  { width: 1440, theme: "dark", initialView: "3D" },
  { width: 390, theme: "light", initialView: "2D" },
]) {
  test(`Back to Equipment restores the Experience search from ${initialView} at ${width}px in ${theme} mode`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript((theme) => {
      localStorage.setItem("connectlabs-arrival-v1", "1");
      localStorage.setItem("connectlabs-theme", theme);
    }, theme);
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: published }),
    );
    await page.route("**/rest/v1/spatial_equipment*", (route) =>
      route.fulfill({
        json: [
          {
            id: "scanner",
            matterport_tag_id: "native-scanner",
            building_id: "b1",
            scan_id: "scan7",
            name: "Artec 3D Scanner",
            description: "A precision scanner",
            review_status: "Approved",
            public_published: true,
          },
          {
            id: "printer",
            matterport_tag_id: "native-printer",
            building_id: "b1",
            scan_id: "scan7",
            name: "Bambu 3D Printer",
            review_status: "Approved",
            public_published: true,
          },
        ],
      }),
    );
    await mockMatterport(page);
    await page.goto("/experience");
    await enterPublishedFloor(page);
    await page.getByRole("button", { name: "3D", exact: true }).click();
    const frame = page.locator(".viewer-frame iframe");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await frame.evaluate((node) =>
      node.setAttribute("data-equipment-back-retained", "true"),
    );
    if (initialView === "2D")
      await page.getByRole("button", { name: "2D", exact: true }).click();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const panel = page.locator("#public-space-navigator");
    const equipmentTab = panel.locator('[data-content-filter="equipment"]');
    await equipmentTab.click();
    await expect(
      panel.getByRole("searchbox", { name: "Search equipment", exact: true }),
    ).toHaveCount(0);
    const scanner = panel.getByRole("button", { name: /^Artec 3D Scanner/ });
    await scanner.click();
    const card = page.getByRole("article", {
      name: "Equipment details: Artec 3D Scanner",
    });
    await expect(card).toBeVisible();
    await expect(panel).toBeHidden();
    if (initialView === "2D") {
      await card.getByRole("button", { name: "View details" }).click();
      await expect(card.getByText("A precision scanner")).toBeVisible();
    }
    const back = card.getByRole("button", {
      name: "Back to Equipment",
      exact: true,
    });
    await back.focus();
    await back.press("Enter");
    await expect(card).toHaveCount(0);
    await expect(equipmentTab).toBeFocused();
    await expect(equipmentTab).toHaveAttribute("aria-pressed", "true");
    await expect(
      panel.getByRole("searchbox", {
        name: "Search all spaces and equipment",
        exact: true,
      }),
    ).toBeVisible();
    await expect(scanner).toBeVisible();
    await expect(scanner).toHaveAttribute("aria-pressed", "false");
    await expect(panel.getByRole("button", { name: /Bambu/ })).toBeVisible();
    await expect(frame).toHaveAttribute("data-equipment-back-retained", "true");
  });
}

for (const { width, height, url } of [
  { width: 1440, height: 900, url: "/experience?source=logo#viewer" },
  { width: 390, height: 844, url: "/experience?tourPreview=0#viewer" },
]) {
  test(`the Experience logo reloads the current page at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => {
      (window as any).__testStrictDisconnect = true;
      localStorage.setItem("connectlabs-arrival-v1", "1");
    });
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: published }),
    );
    await mockMatterport(page);
    await page.goto(url);
    await enterPublishedFloor(page);
    const connection = page.getByTestId("matterport-connection");
    await expect(connection).toHaveText("SDK connected");

    const originalUrl = page.url();
    const logo = page.getByRole("button", { name: "Reload workspace" });
    const navigation = page.waitForEvent(
      "framenavigated",
      (frame) => frame === page.mainFrame(),
    );
    await logo.click();
    await navigation;

    await expect(page).toHaveURL(originalUrl);
    await enterPublishedFloor(page);
    await expect(connection).toHaveText("SDK connected");
    expect(
      await page.evaluate(
        () =>
          (
            performance.getEntriesByType(
              "navigation",
            )[0] as PerformanceNavigationTiming
          ).type,
      ),
    ).toBe("reload");
    await expect(
      page.getByText("Something interrupted your workspace"),
    ).toHaveCount(0);
  });
}
for (const { width, height } of [
  { width: 1920, height: 1080 },
  { width: 390, height: 844 },
])
  test(`Matterport fills the full viewport behind floating controls at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: published }),
    );
    await page.route("**/auth/v1/**", (route) => route.abort());
    await mockMatterport(page);
    await page.goto("/experience");
    await enterPublishedFloor(page);
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const frame = page.locator(".viewer-frame iframe");
    const source = await frame.getAttribute("src");
    await frame.evaluate((node) =>
      node.setAttribute("data-viewport-retained", "true"),
    );
    const bounds = { x: 0, y: 0, width, height };
    expect(await frame.boundingBox()).toEqual(bounds);
    expect(await page.locator(".experience-stage").boundingBox()).toEqual(
      bounds,
    );
    const header = page.locator(".experience-header");
    await expect(header).toHaveCSS("background-color", "rgb(255, 255, 255)");
    const controls = page.getByRole("group", { name: "Explore floor" });
    await expect
      .poll(async () => {
        const head = (await header.boundingBox())!;
        const tools = (await controls.boundingBox())!;
        return tools.y - head.y - head.height;
      })
      .toBeGreaterThanOrEqual(8);
    const headerBounds = (await header.boundingBox())!;
    const controlBounds = (await controls.boundingBox())!;
    expect(controlBounds.y - headerBounds.y - headerBounds.height).toBeLessThan(
      14,
    );
    expect(
      await header.evaluate((node) =>
        parseFloat(getComputedStyle(node).borderRadius),
      ),
    ).toBeGreaterThan(0);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(
      page.getByLabel("Published spaces", { exact: true }),
    ).toBeVisible();
    expect(await frame.boundingBox()).toEqual(bounds);
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.getByLabel("Published 2D FloorPlan")).toBeVisible();
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await page.getByRole("button", { name: "Ask Craig", exact: true }).click();
    await expect(
      page.getByRole("dialog", { name: "Ask Craig", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await openPhoneViewerTools(page);
    await page
      .getByRole("button", { name: "Accessibility", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "Accessibility Center", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: "Switch to dark mode", exact: true })
      .click();
    await expect(header).toHaveCSS("background-color", "rgb(37, 42, 48)");
    await page
      .getByRole("button", { name: "Switch to light mode", exact: true })
      .click();
    await expect(header).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(frame).toHaveAttribute("data-viewport-retained", "true");
    await expect(frame).toHaveAttribute("src", source!);
    expect(await frame.boundingBox()).toEqual(bounds);
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/experience-full-viewport-${width}.png`,
    });
  });

test("Matterport loading keeps the full viewport until the existing connection is ready", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await page.addInitScript(() => {
    (window as any).__testDelaySdk = true;
  });
  await mockMatterport(page);
  let finishFrame: (() => Promise<void>) | undefined;
  await page.route(
    "https://my.matterport.com/**",
    (route) =>
      new Promise<void>((resolve) => {
        finishFrame = async () => {
          await route.fulfill({
            contentType: "text/html",
            body: "<html><body>Loaded viewer fixture</body></html>",
          });
          resolve();
        };
      }),
  );
  await page.goto("/experience", { waitUntil: "domcontentloaded" });
  await enterPublishedFloor(page);
  await expect(
    page.getByText("Loading 3D Viewer…", { exact: true }),
  ).toBeVisible();
  const frame = page.locator(".viewer-frame iframe");
  const bounds = { x: 0, y: 0, width: 1920, height: 1080 };
  expect(await frame.boundingBox()).toEqual(bounds);
  await expect.poll(() => Boolean(finishFrame)).toBe(true);
  await finishFrame!();
  await page.evaluate(() => (window as any).__testResolveSdk());
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect(page.locator(".viewer-loading")).toHaveCount(0);
  expect(await frame.boundingBox()).toEqual(bounds);
});

test("failed Matterport connection switches to the full-size 2D plan", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.route(/\/src\/lib\/matterport-sdk\.ts(?:\?t=\d+)?$/, (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `export const sdkError = () => "Fixture connection unavailable";
      export const matterportFailure = () => "network-or-model-timeout";
      export const raycastPosition = async () => ({x:0,y:0,z:0});
      export const connectMatterport = async () => { throw new Error("Fixture connection unavailable"); };`,
    }),
  );
  await page.goto("/experience");
  await enterPublishedFloor(page);
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await expect(page.getByLabel("Published 2D FloorPlan")).toBeVisible();
  await expect(page.locator(".viewer-frame iframe")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await expect(
    page.getByRole("button", { name: "Explore the 3D Space" }),
  ).toHaveCount(showBuildingExterior ? 1 : 0);
  await expect(page).toHaveURL(/\/experience$/);
});

test("visitor search remains available after Matterport fails at 400×714", async ({
  page,
}) => {
  await page.setViewportSize({ width: 400, height: 714 });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await page.addInitScript(() => {
    (window as any).__testFailSdk = true;
  });
  await mockMatterport(page);
  await page.goto("/experience");
  await enterPublishedFloor(page);
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const panel = page.getByLabel("Published spaces", { exact: true });
  await expect(panel).toBeVisible();
  await expect(
    panel.getByRole("button", { name: /^Space type\b/ }),
  ).toBeVisible();
  await panel.getByRole("button", { name: /^Occupancy status\b/ }).click();
  const statusOptions = page.getByRole("dialog", { name: "Occupancy status" });
  await statusOptions.getByRole("checkbox", { name: "Occupied" }).check();
  await statusOptions.getByRole("button", { name: "Close" }).last().click();
  const cards = panel.locator(".space-card");
  await expect(cards).toHaveCount(1);
  await expect(cards).toHaveAttribute("data-space-id", "l30");
  await panel
    .getByRole("button", { name: "Close spaces", exact: true })
    .click();
  await openPhoneViewerTools(page);
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toBeVisible();
});

for (const width of [390, 700, 1440])
  test(`anonymous Matterport and 2D FloorPlan flow at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const privateReads: string[] = [];
    await page.route("**/rest/v1/**", async (route) => {
      if (
        new URL(route.request().url()).pathname.endsWith(
          "/rpc/spatial_workspace_access",
        )
      )
        return route.fulfill({ json: { analytics_only: false } });
      const url = new URL(route.request().url());
      if (url.pathname.endsWith("/rpc/spatial_public_experience"))
        await route.fulfill({ json: published });
      else if (url.pathname.endsWith("/rpc/guided_tour_public_list"))
        await route.fulfill({ json: [] });
      else if (url.pathname.endsWith("/spatial_equipment"))
        await route.fulfill({ json: [] });
      else {
        privateReads.push(route.request().url());
        await route.fulfill({ status: 403, json: {} });
      }
    });
    await page.route("**/auth/v1/**", (route) => route.abort());
    await mockMatterport(page);
    await page.goto("/");
    await expect(page).toHaveURL(/\/experience$/);
    if (showBuildingExterior) {
      await expect(
        page.getByRole("button", { name: "Explore the 3D Space" }),
      ).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Interactive building exterior" }),
      ).toBeVisible();
      await expect(page.locator(".viewer-frame iframe")).toHaveCount(0);
      await enterPublishedFloor(page);
    } else {
      await expect(
        page.getByRole("button", { name: "Explore the 3D Space" }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("region", { name: "Interactive building exterior" }),
      ).toHaveCount(0);
    }
    await expect(page.locator(".viewer-frame iframe")).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Ask ConnectLabs" }),
    ).toHaveCount(0);
    await expect(
      page.getByLabel("Published spaces", { exact: true }),
    ).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Search spaces", exact: true }),
    ).toBeVisible();
    await openPhoneViewerTools(page);
    await expect(
      page.getByRole("button", { name: "Dollhouse", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Walkthrough", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "View Floor Plan", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Open Full View" }),
    ).toBeVisible();
    const accessibility = page.getByRole("button", {
      name: "Accessibility",
      exact: true,
    });
    await expect(accessibility).toBeVisible();
    const modesBeforeAccessibility = await page.evaluate(
      () => (window as any).__testModes.length,
    );
    await accessibility.click();
    const accessibilityDialog = page.getByRole("dialog", {
      name: "Accessibility Center",
    });
    await expect(accessibilityDialog).toBeVisible();
    await expect(accessibilityDialog).toContainText("Visual Accessibility");
    await page.keyboard.press("Escape");
    await expect(accessibilityDialog).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testModes.length))
      .toBe(modesBeforeAccessibility);
    await accessibility.click();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(accessibilityDialog).toBeHidden();
    await expect(page.getByLabel("Open original 3D viewer")).toHaveCount(0);
    await expect(
      page.getByText(/Connect the .*SDK to navigate to this room/i),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "3D", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".experience-view-controls button")).toHaveText([
      "3D",
      "2D",
      "",
    ]);
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await expect(page.locator(".viewer-connection")).toBeHidden();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "2D", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByLabel("Published 2D FloorPlan")).toBeVisible();
    await expect(
      page.getByLabel("Published spaces", { exact: true }),
    ).toBeHidden();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(
      page.getByLabel("Published spaces", { exact: true }),
    ).toBeVisible();
    const publishedSpaces = page.getByLabel("Published spaces", {
      exact: true,
    });
    const categoryFilter = publishedSpaces.getByLabel("Space type", {
      exact: true,
    });
    const occupancyFilter = publishedSpaces.getByLabel("Occupancy status", {
      exact: true,
    });
    const clear = publishedSpaces.getByRole("button", {
      name: "Clear",
      exact: true,
    });
    await expect(categoryFilter).toHaveValue("all");
    await categoryFilter.selectOption("labs");
    await expect(
      publishedSpaces.locator(".discovery-results-heading"),
    ).toHaveText(/All labs\s*1/);
    await occupancyFilter.selectOption("Available");
    await expect(
      publishedSpaces.getByText("No spaces match this selection."),
    ).toBeVisible();
    await clear.click();
    await expect(categoryFilter).toHaveValue("all");
    await expect(
      publishedSpaces.locator(".discovery-results-heading"),
    ).toHaveText(/All spaces\s*2/);
    await expect(
      page.getByRole("button", { name: "Back to 3D Space" }),
    ).toHaveCount(0);
    const floorplanCanvas = page.getByLabel(
      "Published spaces on the 2D FloorPlan",
    );
    await occupancyFilter.selectOption("Available");
    const occupiedShape = floorplanCanvas.getByRole("button", {
      name: "Space L-30 · Occupied",
    });
    await expect(occupiedShape).toHaveCount(0);
    await clear.click();
    await expect(occupiedShape).toHaveCount(1);
    await expect(floorplanCanvas).toHaveAttribute("data-fit-viewport", /.+/);
    await expect
      .poll(() =>
        floorplanCanvas.evaluate((node, bounds) => {
          const svg = node as SVGSVGElement;
          const matrix = svg.getScreenCTM();
          const [x, y, width, height] = node
            .getAttribute("data-fit-viewport")!
            .split(",")
            .map(Number);
          if (!matrix) return false;
          return [
            [bounds.x, bounds.y],
            [bounds.x + bounds.w, bounds.y + bounds.h],
          ].every(([px, py]) => {
            const point = new DOMPoint(px, py).matrixTransform(matrix);
            return (
              point.x >= x - 1 &&
              point.x <= x + width + 1 &&
              point.y >= y - 1 &&
              point.y <= y + height + 1
            );
          });
        }, pearlPlanBounds),
      )
      .toBe(true);
    await page.waitForTimeout(300);
    await expect(floorplanCanvas.locator("image")).toHaveAttribute(
      "clip-path",
      "url(#public-pearl-plan-crop)",
    );
    const canvasWithSpacesOpen = (await floorplanCanvas.boundingBox())!;
    const planInset = await floorplanCanvas.evaluate((node) => {
      const plan = node.closest(".public-floorplan")!;
      return (
        plan.getBoundingClientRect().left +
        parseFloat(getComputedStyle(plan).paddingLeft)
      );
    });
    expect(canvasWithSpacesOpen.x).toBe(planInset);
    expect(canvasWithSpacesOpen.x).toBeGreaterThanOrEqual(0);
    expect(
      canvasWithSpacesOpen.x + canvasWithSpacesOpen.width,
    ).toBeLessThanOrEqual(width);
    const fittedWidth = Number(
      (await floorplanCanvas.getAttribute("viewBox"))?.split(" ")[2],
    );
    await floorplanCanvas.dispatchEvent("wheel", { deltaY: -120 });
    const zoomedWidth = Number(
      (await floorplanCanvas.getAttribute("viewBox"))?.split(" ")[2],
    );
    expect(zoomedWidth).toBeLessThan(fittedWidth);
    await floorplanCanvas.dispatchEvent("wheel", { deltaY: 120 });
    await expect
      .poll(async () =>
        Number((await floorplanCanvas.getAttribute("viewBox"))?.split(" ")[2]),
      )
      .toBeGreaterThan(zoomedWidth);
    await page.getByRole("button", { name: "Close spaces" }).click();
    const canvasWithSpacesClosed = (await floorplanCanvas.boundingBox())!;
    expect(canvasWithSpacesClosed.x).toBe(canvasWithSpacesOpen.x);
    expect(canvasWithSpacesClosed.width).toBeGreaterThanOrEqual(
      canvasWithSpacesOpen.width,
    );
    const searchSpaces = page.getByRole("button", {
      name: "Search spaces",
      exact: true,
    });
    await expect(searchSpaces).toBeVisible();
    const [searchBox, planToolsBox] = await Promise.all([
      searchSpaces.boundingBox(),
      page.locator(".public-floorplan-tools").boundingBox(),
    ]);
    expect(searchBox).not.toBeNull();
    expect(planToolsBox).not.toBeNull();
    expect(searchBox!.x).toBeGreaterThanOrEqual(planToolsBox!.x);
    expect(searchBox!.x + searchBox!.width).toBeLessThanOrEqual(
      planToolsBox!.x + planToolsBox!.width,
    );
    expect(searchBox!.y).toBeGreaterThanOrEqual(planToolsBox!.y);
    expect(searchBox!.y + searchBox!.height).toBeLessThanOrEqual(
      planToolsBox!.y + planToolsBox!.height,
    );
    expect(planToolsBox!.y).toBeLessThan(150);
    if (width === 1440) {
      await page.getByRole("button", { name: "Switch to dark mode" }).click();
      const selected2D = page.getByRole("button", { name: "2D", exact: true });
      await expect
        .poll(() => selected2D.evaluate((node) => getComputedStyle(node).color))
        .toBe("rgb(245, 245, 244)");
      await page.getByRole("button", { name: "Switch to light mode" }).click();
    }
    await searchSpaces.click();
    await expect(
      page.getByRole("button", { name: "Space L-30 · Occupied" }),
    ).toBeVisible();
    await expect(
      page.locator(".experience-space").filter({ hasText: "L-30" }),
    ).toContainText("485 sq ft");
    await expect(
      page.locator(".experience-space").filter({ hasText: "L-30" }),
    ).toContainText("Private Office");
    await page.screenshot({
      path: `test-results/public-2d-floorplan-${width}.png`,
    });
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(publishedSpaces).toBeHidden();
    const header = await page.locator(".experience-header").evaluate((node) => {
      const box = node.getBoundingClientRect();
      return {
        left: box.left,
        top: box.top,
        width: box.width,
        background: getComputedStyle(node).backgroundColor,
      };
    });
    expect(header).toEqual({
      left: 6,
      top: 6,
      width: width - 12,
      background: "rgb(255, 255, 255)",
    });
    await openPhoneViewerTools(page);
    const dock = page.locator(".viewer-control-dock");
    const modeOverlay = (await page
      .locator(
        width === 390 ? ".mobile-viewer-tools-panel" : ".viewer-control-dock",
      )
      .boundingBox())!;
    expect(modeOverlay.x).toBeGreaterThanOrEqual(0);
    expect(modeOverlay.y).toBeGreaterThanOrEqual(0);
    expect(modeOverlay.x + modeOverlay.width).toBeLessThanOrEqual(width);
    expect(modeOverlay.y + modeOverlay.height).toBeLessThanOrEqual(900);
    if (width === 390) {
      await expect(dock).toHaveAttribute("data-mobile-rail", "true");
      expect(width - modeOverlay.x - modeOverlay.width).toBeLessThanOrEqual(14);
      expect(modeOverlay.width).toBeLessThanOrEqual(120);
      const viewingControls = (await page
        .locator(".experience-view-controls")
        .boundingBox())!;
      const contact = (await page
        .locator(".viewer-contact-dock")
        .boundingBox())!;
      expect(modeOverlay.y).toBeGreaterThanOrEqual(
        viewingControls.y + viewingControls.height + 8,
      );
      expect(modeOverlay.y + modeOverlay.height).toBeLessThanOrEqual(
        contact.y - 8,
      );
    } else {
      expect(modeOverlay.x).toBeLessThanOrEqual(11);
      await expect(page.locator(".viewer-control-dock")).toHaveCSS(
        "padding-bottom",
        "10px",
      );
      expect(900 - (modeOverlay.y + modeOverlay.height)).toBeLessThanOrEqual(
        width <= 900 ? 144 : 15,
      );
    }
    await expect
      .poll(() => page.evaluate(() => (window as any).__testModes[0]))
      .toBe("mode.inside");
    await page.getByRole("button", { name: "Dollhouse", exact: true }).click();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const panel = page.getByLabel("Published spaces", { exact: true });
    const occupancy = panel.getByRole("combobox", {
      name: "Occupancy status",
      exact: true,
    });
    await occupancy.selectOption("Available");
    await expect(
      panel.getByText("No spaces match this selection."),
    ).toBeVisible();
    await page.evaluate(() => (window as any).__testEmitMode("mode.inside"));
    await page.evaluate(() => (window as any).__testEmitMode("mode.dollhouse"));
    await expect(occupancy).toHaveValue("Available");
    await occupancy.selectOption("Occupied");
    await expect
      .poll(() => page.evaluate(() => (window as any).__testTags.size))
      .toBe(1);
    await panel.getByRole("button", { name: "Clear", exact: true }).click();
    await panel
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    expect(
      await page.evaluate(() => (window as any).__testModeMoves[0]),
    ).toMatchObject({ mode: "mode.inside" });
    await expect(page.getByLabel("Matterport zoom controls")).toHaveCount(0);
    if (width === 1440) {
      await page.evaluate(() => {
        (window as any).__testFailModeMove = true;
      });
      await page.getByRole("button", { name: "Walkthrough" }).click();
      const friendlyModeError = page.getByText(
        "The 3D Viewer could not change the view. Please try again.",
      );
      await expect(friendlyModeError).toBeVisible();
      await expect(page.getByText(/Mode\.moveTo/)).toHaveCount(0);
      await expect(friendlyModeError).toBeHidden({ timeout: 4500 });
    }
    await expect(page.locator("iframe")).toHaveAttribute(
      "src",
      /m=3fQTGVuERsL/,
    );
    const frame = page.locator(".viewer-frame iframe");
    const before = (await frame.boundingBox())!;
    expect(before.width).toBe(width);
    expect(before.height).toBe(900);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const pose = await page.evaluate(() =>
      structuredClone((window as any).__testPose),
    );
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await expect(
      page.getByLabel("Published spaces", { exact: true }),
    ).toBeHidden();
    expect(await frame.boundingBox()).toEqual(before);
    expect(await page.evaluate(() => (window as any).__testPose)).toEqual(pose);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(
      page.getByLabel("Published spaces", { exact: true }),
    ).toBeVisible();
    const spacesPanel = (await page
      .getByLabel("Published spaces", { exact: true })
      .boundingBox())!;
    expect(spacesPanel.x).toBeGreaterThanOrEqual(0);
    expect(spacesPanel.x + spacesPanel.width).toBeLessThanOrEqual(width);
    expect(spacesPanel.width).toBeGreaterThan(0);
    const statusField = page.getByLabel("Occupancy status", { exact: true });
    await expect(statusField).toBeVisible();
    expect(await frame.boundingBox()).toEqual(before);
    await statusField.selectOption("Occupied");
    await expect(page.locator(".experience-space")).toHaveCount(1);
    await statusField.selectOption("all");
    await expect(page.locator(".experience-space")).toHaveCount(2);
    await page.evaluate(() => {
      let current: Element | null = null;
      Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        get: () => current,
      });
      Element.prototype.requestFullscreen = async function () {
        (window as any).__publicFullViewTarget = this.className;
        current = this;
        document.dispatchEvent(new Event("fullscreenchange"));
      };
      document.exitFullscreen = async () => {
        current = null;
        document.dispatchEvent(new Event("fullscreenchange"));
      };
    });
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await openPhoneViewerTools(page);
    await page.getByRole("button", { name: "Open Full View" }).click();
    expect(
      await page.evaluate(() => (window as any).__publicFullViewTarget),
    ).toContain("experience-immersive");
    await expect(
      page.getByRole("button", { name: "Exit Full View" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Exit Full View" }).click();
    await expect(
      page.getByRole("button", { name: "Open Full View" }),
    ).toBeVisible();
    await expect(page.locator(".room-label-layer")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page.locator(".experience-space").filter({ hasText: "L-30" }).click();
    await openPhoneSpaceDetails(page, "L-30");
    const selectedDetails = page.getByLabel("Details for L-30");
    await expect(selectedDetails).toBeVisible();
    await expect(selectedDetails).toContainText(
      "A published office description",
    );
    await selectedDetails
      .getByRole("button", { name: "Take Me There", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.length))
      .toBeGreaterThan(0);
    await expect(page.getByText("Arrived at L-30.")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Go to room", exact: true }),
    ).toHaveCount(0);
    await page.screenshot({
      path: `test-results/immersive-floor-${width}.png`,
    });
    await expect(page.getByLabel("Published room details")).toHaveCount(0);
    await expect(page.locator(".marker-strip")).toHaveCount(0);
    if (
      await page
        .getByRole("button", { name: "Close spaces", exact: true })
        .isVisible()
    )
      await page
        .getByRole("button", { name: "Close spaces", exact: true })
        .click();
    await openPhoneViewerTools(page);
    await page.getByRole("button", { name: "Dollhouse", exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testModes.at(-1)))
      .toBe("mode.dollhouse");
    await page
      .getByRole("button", { name: "Walkthrough", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testModes.at(-1)))
      .toBe("mode.inside");
    await page
      .getByRole("button", { name: "View Floor Plan", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "View Floor Plan", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("button", { name: "3D", exact: true }),
    ).toHaveAttribute("aria-pressed", "false");
    await expect(frame).toHaveCount(1);
    await expect(page.getByLabel("Change Floor")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Blueprint", exact: true }),
    ).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as any).__testLifecycle.filter(
              (x: string) => x === "disconnect",
            ).length,
        ),
      )
      .toBe(0);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const beforeUnmappedSelection = await page.evaluate(
      () => (window as any).__testMoves.length,
    );
    await page.locator(".experience-space").filter({ hasText: "L-31" }).click();
    await openPhoneSpaceDetails(page, "L-31");
    await expect(page.getByLabel("Details for L-31")).toContainText(
      "A 360° viewpoint is not available for this space yet.",
    );
    await expect(
      page
        .getByLabel("Details for L-31")
        .getByRole("button", { name: "Take Me There", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Assign Company / View details" }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: /Add Space|Manage 3D Space|Delete Space|Review polygons|Set Room Viewpoint|Replace Room Viewpoint|Test Room Navigation/,
      }),
    ).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.length))
      .toBe(beforeUnmappedSelection);
    await expect(
      page.getByRole("button", { name: "Back to Building" }),
    ).toHaveCount(showBuildingExterior ? 1 : 0);
    expect(privateReads).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("public assistant returns authorized rooms and reuses Matterport navigation", async ({
  page,
}) => {
  test.skip(!showSpaceAssistant, "Public assistant is temporarily disabled.");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/functions/v1/space-assistant", async (route) => {
    expect(route.request().method()).toBe("POST");
    const body = route.request().postDataJSON();
    expect(body.mode).toBe("public");
    expect(body.floorId).toBe("f7");
    await route.fulfill({
      json: {
        answer: "1 confirmed office is currently occupied.",
        checkedAt: "2026-11-09T12:00:00.000Z",
        rooms: [
          {
            id: "l30",
            roomNumber: "L-30",
            type: "Private office",
            area: null,
            status: "Occupied",
            description: "A published office description",
            company: "Approved Company",
            hasViewpoint: true,
          },
        ],
      },
    });
  });
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience");
  await page.getByRole("button", { name: "Explore the 3D Space" }).click();
  await page.getByRole("button", { name: "Ask ConnectLabs" }).click();
  await expect(
    page.getByRole("dialog", { name: "ConnectLabs Assistant" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Find a room" }).click();
  await expect(
    page.getByText("1 confirmed office is currently occupied."),
  ).toBeVisible();
  await expect(page.locator(".assistant-room-card")).toContainText("L-30");
  await page.getByRole("button", { name: "View space" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBe(1);
  await page.evaluate(() => {
    const id = [...(window as any).__testTags.keys()][0];
    (window as any).__testEmitClick(id);
  });
  const popup = page.getByRole("region", { name: "Space preview" });
  const assistant = page.getByRole("dialog", {
    name: "ConnectLabs Assistant",
  });
  await expect(popup).toBeVisible();
  await expect(assistant).toHaveAttribute("data-minimized", "true");
  const overlays = await Promise.all([
    popup.boundingBox(),
    assistant.boundingBox(),
  ]);
  expect(overlays[0]).not.toBeNull();
  expect(overlays[1]).not.toBeNull();
  const [roomBox, assistantBox] = overlays as [
    NonNullable<(typeof overlays)[number]>,
    NonNullable<(typeof overlays)[number]>,
  ];
  const overlap = !(
    roomBox.x + roomBox.width <= assistantBox.x ||
    assistantBox.x + assistantBox.width <= roomBox.x ||
    roomBox.y + roomBox.height <= assistantBox.y ||
    assistantBox.y + assistantBox.height <= roomBox.y
  );
  expect(overlap).toBe(false);
  await expect(
    page.locator(".experience-space[aria-pressed='true']"),
  ).toContainText("L-30");
  await expect(page.getByText(/private notes|occupancy history/i)).toHaveCount(
    0,
  );
  const viewerFrame = page.locator(".viewer-frame iframe");
  await viewerFrame.evaluate((node) => {
    (window as any).__publicFrameBeforeSwitch = node;
  });
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.getByLabel("Published 2D FloorPlan")).toBeVisible();
  await expect(popup).toHaveCount(0);
  expect(
    await viewerFrame.evaluate(
      (node) => node === (window as any).__publicFrameBeforeSwitch,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(popup).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

for (const [width, theme] of [
  [390, "light"],
  [390, "dark"],
  [1440, "light"],
  [1440, "dark"],
] as const)
  test(`space details preserve safe member actions and return to browsing at ${width}px ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(
      (theme) => localStorage.setItem("connectlabs-theme", theme),
      theme,
    );
    const payload = structuredClone(published);
    Object.assign(payload.spaces[0], {
      published_company_website: "https://member.example.test/",
      published_company: "Approved Company",
    });
    await page.route("**/rest/v1/rpc/spatial_public_experience", (r) =>
      r.fulfill({ json: payload }),
    );
    await page
      .context()
      .route("https://member.example.test/**", (r) =>
        r.fulfill({ body: "Member website", contentType: "text/html" }),
      );
    await mockMatterport(page);
    await page.goto("/experience");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const details = page.getByRole("region", {
      name: "Details for L-30",
      exact: true,
    });
    const frame = page.locator(".viewer-frame iframe");
    await frame.evaluate((node) =>
      node.setAttribute("data-member-retained", "true"),
    );
    const open = async () => {
      await page.evaluate(() =>
        (window as any).__testEmitClick(
          [...(window as any).__testTags.keys()][0],
        ),
      );
      await openPhoneSpaceDetails(page, "L-30");
      await expect(details).toBeVisible();
      await expect(
        page.getByRole("region", { name: "Space preview" }),
      ).toHaveCount(0);
    };
    await open();
    await expect(
      details.getByRole("button", { name: "Take Me There", exact: true }),
    ).toBeVisible();
    await expect(
      details.locator(".experience-mobile-details-enquiry"),
    ).toHaveCount(width === 390 ? 1 : 0);
    const website = details.getByRole("link", {
      name: "Visit company website",
      exact: false,
    });
    await expect(website).toHaveAttribute(
      "href",
      "https://member.example.test/",
    );
    await expect(website).toHaveAttribute("rel", /noopener/);
    const opening = page.waitForEvent("popup");
    await website.click();
    const member = await opening;
    await member.waitForLoadState();
    expect(member.url()).toBe("https://member.example.test/");
    await member.close();
    await expect(details).toBeVisible();
    await expect(page).toHaveURL(/\/experience$/);
    // Details remain useful while the visitor looks around the same room.
    await page.evaluate(() => (window as any).__testProject(210, 230));
    await page.evaluate(() =>
      (window as any).__testCamera({ rotation: { x: 10, y: 25 } }),
    );
    await expect(details).toBeVisible();
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await expect(details).toHaveCount(0);
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.locator(".public-floorplan-canvas")).toBeVisible();
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await open();
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await expect(details).toHaveCount(0);
    await expect(frame).toHaveAttribute("data-member-retained", "true");
    // Missing or unsafe websites never produce a public member link.
    Object.assign(payload.spaces[0], {
      published_company_website: "javascript:alert(1)",
    });
    await page.reload();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await open();
    await expect(details.locator(".company-public-brand a")).toHaveCount(0);
    await expect(details).toContainText("Website not verified");
    Object.assign(payload.spaces[0], {
      published_status: "Available",
      published_company: null,
      published_company_website: null,
    });
    await page.reload();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await open();
    await expect(details.locator(".company-public-brand")).toHaveCount(0);
    await details
      .getByRole("button", { name: "Ask Craig about this space", exact: true })
      .click();
    const enquiry = page.getByRole("dialog", {
      name: "Ask Craig",
      exact: true,
    });
    await expect(enquiry).toBeVisible();
    await expect(enquiry).toContainText("L-30");
    await page.screenshot({
      path: `test-results/member-details-${width}-${theme}.png`,
    });
  });

for (const width of [390, 768, 1440, 2560])
  test(`selected space card shows complete scoped details and clears on exit at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockMatterport(page);
    const selectedSpaceFixture = JSON.parse(
      JSON.stringify(published).replaceAll(
        '"b1"',
        '"4db5f210-a003-4408-abfd-dfbf3beb94ad"',
      ),
    ) as typeof published;
    await page.addInitScript(() =>
      localStorage.setItem("connectlabs-arrival-v1", "1"),
    );
    const equipment = [
      {
        id: "eq-first",
        matterport_tag_id: "selected-instrument",
        building_id: "b1",
        scan_id: "scan7",
        model_id: "3fQTGVuERsL",
        space_id: "l30",
        name: "First instrument",
        description: "First instrument description",
        manufacturer: "First maker",
        equipment_model: "First model",
        keywords: ["First keyword"],
        review_status: "Approved",
        public_published: true,
      },
      {
        id: "eq-second",
        building_id: "b1",
        scan_id: "scan7",
        model_id: "3fQTGVuERsL",
        space_id: "l31",
        name: "Second instrument",
        description: "Second instrument description",
        review_status: "Approved",
        public_published: true,
      },
    ];
    await page.route("**/rest/v1/spatial_equipment*", (route) =>
      route.fulfill({ json: equipment }),
    );
    await page.route("https://assets.example.test/**", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="blue"/></svg>',
      }),
    );
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({
        json: {
          ...selectedSpaceFixture,
          spaces: [
            {
              ...selectedSpaceFixture.spaces[0],
              name: "First suite",
              category: "Lab",
              capacity: 12,
              amenities: ["First amenity"],
              area_sf: 555,
              description: "First space description",
              published_company: "First company",
              published_company_description: "First company description",
              published_company_website: "https://first.example.test/",
              published_company_logo:
                "https://assets.example.test/first-logo.svg",
              photos: ["https://assets.example.test/first-photo.svg"],
            },
            {
              ...selectedSpaceFixture.spaces[1],
              name: "Second suite",
              category: "Office",
              description: "Second space description",
              published_company: "Second company",
              published_company_description: "Second company description",
              published_status: "Available",
              photos: [],
            },
          ],
          markers: [
            ...selectedSpaceFixture.markers,
            {
              ...selectedSpaceFixture.markers[0],
              id: "m31",
              space_id: "l31",
              position_x: 8,
            },
          ],
          desks: [
            {
              id: "first-desk",
              space_id: "l30",
              desk_number: 701,
              status: "Available",
              availability_verified: true,
            },
            {
              id: "second-desk",
              space_id: "l31",
              desk_number: 702,
              status: "Available",
              availability_verified: true,
            },
          ],
        },
      }),
    );
    await page.goto("/experience?tourPreview=1");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await expect(page.locator(".room-navigation-label")).toHaveCount(0);
    await page.evaluate(
      (x) => (window as any).__testProject(x, 220),
      width < 600 ? 195 : 1000,
    );
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expectDiscoveryControlsClear(page);
    if (width !== 390)
      await page
        .locator(".viewer-control-dock")
        .getByRole("button", { name: "Dollhouse", exact: true })
        .click({ trial: true });
    await page
      .locator('.space-card[data-space-id="l30"]')
      .getByRole("button")
      .first()
      .click();
    await openPhoneSpaceDetails(page, "L-30");
    const card = page.getByRole("region", {
      name: "Details for L-30",
      exact: true,
    });
    const dock = page.locator(".viewer-control-dock");
    if (width !== 390) await expectDiscoveryControlsClear(page);
    for (const mode of ["Dollhouse", "Walkthrough"])
      if (width === 390)
        await expect(
          dock.getByRole("button", { name: mode, exact: true }),
        ).toBeHidden();
      else
        await expect(
          dock.getByRole("button", { name: mode, exact: true }),
        ).toBeVisible();
    for (const value of [
      "First suite",
      "Lab",
      "First amenity",
      "555 sq ft",
      "First space description",
      "First company description",
      "First instrument description",
      "First maker",
      "First model",
      "First keyword",
      "Level 7",
    ])
      await expect(card).toContainText(value);
    await expect(
      card.getByRole("link", { name: /Visit company website/ }),
    ).toHaveAttribute("href", "https://first.example.test/");
    await expect(card.locator('img[src*="first-photo"]')).toHaveCount(1);
    await expect(card.locator('[data-desk-id="first-desk"]')).toHaveCount(1);
    await expect(card).not.toContainText("Second");
    await expect(
      card.locator("dt").filter({ hasText: /^Capacity$/ }),
    ).toHaveCount(0);
    await expect(card.locator(".eyebrow")).toHaveCount(0);
    await card
      .getByRole("button", { name: "Take Me There", exact: true })
      .first()
      .click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.length))
      .toBeGreaterThan(0);
    expect(
      await page.evaluate(() =>
        (window as any).__testMoves.every((move: any) => move.id === "sweep-1"),
      ),
    ).toBe(true);
    if (width === 390) await expect(card).toBeVisible();
    else {
      await expect(card).toBeVisible();
      await expect(page.locator(".room-navigation-label")).toHaveCount(1);
      await expect(page.locator(".room-navigation-label")).toContainText(
        "L-30",
      );
    }
    await page.evaluate(() =>
      (window as any).__testEmitClick("selected-instrument"),
    );
    await expect(card).toHaveCount(0);
    await expect(page.locator(".equipment-info-card")).toHaveCount(1);
    await expect(page.locator(".equipment-info-card")).toContainText(
      "First instrument description",
    );
    await page.evaluate(() => {
      const entry = [...(window as any).__testTags.entries()].find(
        ([, tag]: any) => tag.label.startsWith("L-31"),
      );
      (window as any).__testEmitClick(entry![0]);
    });
    await openPhoneSpaceDetails(page, "L-31");
    const next = page.getByRole("region", {
      name: "Details for L-31",
      exact: true,
    });
    await expect(next).toBeVisible();
    const labels = await page
      .locator(".room-navigation-label")
      .allTextContents();
    expect(labels.length).toBeLessThanOrEqual(1);
    expect(labels.every((text) => text.includes("L-31"))).toBe(true);
    await expect(card).toHaveCount(0);
    await expect(next).toContainText("Second space description");
    await expect(next).toContainText("Second instrument description");
    await expect(next).not.toContainText("First");
    await expect(next.locator('[data-desk-id="first-desk"]')).toHaveCount(0);
    await expect(next.locator('[data-desk-id="second-desk"]')).toHaveCount(1);
    await expect(next.locator('img[src*="first-photo"]')).toHaveCount(0);
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await expect(page.locator(".experience-room-details")).toHaveCount(0);
    await expect(page.locator(".room-navigation-label")).toHaveCount(
      width === 390 ? 1 : 0,
    );
    await expect(
      page.getByRole("region", { name: "Space preview", exact: true }),
    ).toHaveCount(0);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(page.locator(".experience-room-details")).toHaveCount(0);
    await page
      .locator('.space-card[data-space-id="l30"]')
      .getByRole("button")
      .first()
      .click();
    await openPhoneSpaceDetails(page, "L-30");
    await card
      .getByRole("button", { name: "Back to Spaces", exact: true })
      .click();
    await expect(page.locator(".experience-room-details")).toHaveCount(0);
    await expect(page.locator(".room-navigation-label")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(page.locator(".experience-room-details")).toHaveCount(0);
    await page
      .locator('.space-card[data-space-id="l30"]')
      .getByRole("button")
      .first()
      .click();
    if (width > 900) {
      await page.getByRole("button", { name: "2D", exact: true }).click();
      await expect(page.locator(".experience-room-details")).toHaveCount(0);
      await page.getByRole("button", { name: "3D", exact: true }).click();
      await expect(page.locator(".experience-room-details")).toHaveCount(0);
    }
    await page
      .getByRole("button", { name: "Replay Intro", exact: true })
      .click();
    await expect(page.locator(".experience-room-details")).toHaveCount(0);
    await expect(page.locator(".room-navigation-label")).toHaveCount(0);
    await page.getByRole("button", { name: "Skip Intro", exact: true }).click();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(page.locator(".experience-room-details")).toHaveCount(0);
  });

for (const width of [390, 1440]) {
  test(`the selected tag only moves the Space details button into view on phones (${width}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem("connectlabs-arrival-v1", "1");
      localStorage.setItem("connectlabs-theme", "dark");
      (window as any).__testMarkerOccluder = null;
    });
    await mockMatterport(page);
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: published }),
    );
    await page.goto("/experience?tourPreview=1");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await expect
      .poll(() => page.evaluate(() => (window as any).__testActions.length))
      .toBe(1);

    const contact = page.locator(".viewer-frame .viewer-contact-dock");
    const launcher = contact.getByRole("button", {
      name: "L-30 · Space details",
      exact: true,
    });
    await expect(launcher).toHaveCount(0);
    await expect(contact).not.toHaveAttribute("data-tag-anchored", "true");

    const point = { x: width / 2, y: 345 };
    const tag = await page.evaluate(({ x, y }) => {
      const sdk = window as any;
      sdk.__testEmitMode("mode.inside");
      sdk.__testProject(x, y);
      const id = [...sdk.__testTags.keys()][0];
      sdk.__testEmitClick(id);
      return id as string;
    }, point);

    if (width > 600) {
      await expect(page.getByLabel("Details for L-30")).toBeVisible();
      await expect(contact).not.toHaveAttribute("data-tag-anchored", "true");
      await expect(launcher).toHaveCount(0);
      return;
    }

    await expect(contact).toHaveAttribute("data-tag-anchored", "true");
    await expect(launcher).toBeVisible();
    await expect(
      page.getByRole("button", { name: "L-30 · Space details", exact: true }),
    ).toHaveCount(1);
    await launcher.evaluate((el) =>
      el.setAttribute("data-retained-launcher", "yes"),
    );
    const bounds = (await launcher.boundingBox())!;
    const scene = (await page.locator(".viewer-frame").boundingBox())!;
    expect(bounds.y + bounds.height).toBeLessThan(scene.y + point.y);
    expect(bounds.x + bounds.width / 2).toBeCloseTo(scene.x + point.x, 0);

    const projectTag = (
      x = point.x,
      z = 0.5,
      occluder: { x: number; y: number; z: number } | null = null,
    ) =>
      page.evaluate(
        ({ x, y, z, occluder }) => {
          const sdk = window as any;
          sdk.__testMarkerOccluder = occluder;
          sdk.__testProject(x, y, z);
          const rotation = sdk.__testPose.rotation;
          sdk.__testCamera({ rotation: { ...rotation, y: rotation.y + 0.01 } });
        },
        { x, y: point.y, z, occluder },
      );

    // A model surface in front of the disc prevents anchoring even though
    // projection still reports a point inside the viewport.
    await projectTag(point.x, 0.5, { x: 3.7, y: 4.73, z: 5.7 });
    await expect(contact).not.toHaveAttribute("data-tag-anchored", "true");
    await expect(launcher).toHaveAttribute("data-retained-launcher", "yes");
    const dock = (await launcher.boundingBox())!;
    expect(dock.y).toBeGreaterThan(scene.y + scene.height * 0.8);

    await projectTag();
    await expect(contact).toHaveAttribute("data-tag-anchored", "true");

    await projectTag(point.x, -0.5);
    await expect(contact).not.toHaveAttribute("data-tag-anchored", "true");
    await projectTag();
    await expect(contact).toHaveAttribute("data-tag-anchored", "true");
    await projectTag(-100);
    await expect(contact).not.toHaveAttribute("data-tag-anchored", "true");

    await projectTag();
    await expect(contact).toHaveAttribute("data-tag-anchored", "true");
    await page.evaluate(
      (id) => (window as any).__testSetTagEnabled(id, false),
      tag,
    );
    await expect(contact).not.toHaveAttribute("data-tag-anchored", "true");
    await expect(launcher).toHaveAttribute("data-retained-launcher", "yes");
    await page.evaluate(
      (id) => (window as any).__testSetTagEnabled(id, true),
      tag,
    );
    await expect(contact).toHaveAttribute("data-tag-anchored", "true");
    await launcher.click();
    await expect(page.getByLabel("Details for L-30")).toBeVisible();
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
  });
}

for (const width of [390, 1440])
  for (const initialView of ["2D", "3D"] as const)
    test(`Take Me There retains room labels and explorable details from ${initialView} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockMatterport(page);
      await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
        route.fulfill({
          json: {
            ...published,
            markers: [
              ...published.markers,
              {
                ...published.markers[0],
                id: "m31",
                space_id: "l31",
                position_x: 8,
              },
            ],
          },
        }),
      );
      await page.goto("/experience");
      await page.getByRole("button", { name: "3D", exact: true }).click();
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
      );
      await page.evaluate(
        (x) => (window as any).__testProject(x, 220),
        width < 600 ? 195 : 1000,
      );
      if (initialView === "2D")
        await page.getByRole("button", { name: "2D", exact: true }).click();
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
      await page
        .locator('.space-card[data-space-id="l30"]')
        .getByRole("button")
        .first()
        .click();
      await openPhoneSpaceDetails(page, "L-30");
      const details = page.getByLabel("Details for L-30");
      if (!(await details.isVisible()))
        await page
          .getByRole("button", {
            name: "Select space L-30 · Occupied",
            exact: true,
          })
          .click();
      const frame = page.locator(".viewer-frame iframe");
      await frame.evaluate((el) =>
        el.setAttribute("data-navigation-retained", "true"),
      );
      await details
        .getByRole("button", { name: /^(Take Me There|Look around)$/i })
        .click();
      await expect
        .poll(() => page.evaluate(() => (window as any).__testMoves.length))
        .toBeGreaterThan(0);
      await expect(
        details.getByRole("button", { name: "Look around", exact: true }),
      ).toBeVisible();
      await expect(details).toBeVisible();
      await openPhoneSpaceDetails(page, "L-30");
      await expect(details).toBeVisible();
      await expect(details).toContainText("A published office description");
      await expect(details).toContainText("Approved Company");
      const label = page.locator('.room-navigation-label[aria-pressed="true"]');
      await expect(label).toBeVisible();
      await expect(label).toContainText("L-30");
      await expect(page.locator(".room-navigation-label")).toHaveCount(1);
      const labelBounds = (await label.boundingBox())!;
      const cardBounds = (await page
        .getByLabel("Published spaces", { exact: true })
        .boundingBox())!;
      expect(
        labelBounds.x + labelBounds.width <= cardBounds.x ||
          labelBounds.x >= cardBounds.x + cardBounds.width ||
          labelBounds.y + labelBounds.height <= cardBounds.y ||
          labelBounds.y >= cardBounds.y + cardBounds.height,
      ).toBe(true);
      const movesAfterArrival = await page.evaluate(
        () => (window as any).__testMoves.length,
      );
      await label.click();
      await openPhoneSpaceDetails(page, "L-30");
      await expect(details).toBeVisible();
      expect(
        await page.evaluate(() => (window as any).__testMoves.length),
      ).toBe(movesAfterArrival);
      await page.evaluate(
        (x) => (window as any).__testProject(x, 240),
        width < 600 ? 195 : 1000,
      );
      await expect(label).toBeVisible();
      await expect(details).toBeVisible();
      await page.evaluate(() => (window as any).__testProject(-100, 240));
      await expect(label).toBeVisible();
      await expect(label).toHaveClass(/room-navigation-label-pinned/);
      await expect(details).toBeVisible();
      if (width < 600) {
        const bounds = (await page
          .getByLabel("Published spaces", { exact: true })
          .boundingBox())!;
        expect(bounds.height).toBeLessThanOrEqual(900 * 0.62 + 1);
        const header = (await page
          .locator(".experience-header")
          .boundingBox())!;
        expect(bounds.y).toBeGreaterThan(header.y + header.height + 24);
      }
      await page.screenshot({
        path: `test-results/retained-details-${initialView}-${width}.png`,
      });
      await page.evaluate(() => {
        const entry = [...(window as any).__testTags.entries()].find(
          ([, tag]: any) => tag.label.startsWith("L-31"),
        );
        (window as any).__testEmitClick(entry![0]);
      });
      await openPhoneSpaceDetails(page, "L-31");
      await expect(page.getByLabel("Details for L-31")).toBeVisible();
      await expect(
        page
          .getByLabel("Details for L-31")
          .getByRole("button", { name: "Take Me There", exact: true }),
      ).toBeDisabled();
      expect(
        await page.evaluate(() => (window as any).__testMoves.length),
      ).toBe(movesAfterArrival);
      expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
        1,
      );
      await expect(frame).toHaveAttribute("data-navigation-retained", "true");
    });

for (const theme of ["light", "dark"] as const)
  for (const width of [390, 1440]) {
    test(`selection and Take Me There keep 2D and 3D steady at ${width}px ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(
        ({ theme, width }) => {
          localStorage.setItem("connectlabs-theme", theme);
          (window as any).__testAutoFitModel = true;
          (window as any).__testFixedProjection = true;
          (window as any).__testProjection = { x: width / 2, y: 300, z: 0.5 };
        },
        { theme, width },
      );
      await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
        route.fulfill({
          json: {
            ...published,
            polygons: [
              {
                ...published.polygons[0],
                points: [
                  [1300, 800],
                  [1500, 800],
                  [1500, 950],
                  [1300, 950],
                ],
              },
            ],
          },
        }),
      );
      await mockMatterport(page);
      await page.goto("/experience");
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
      );
      const frame = page.locator(".viewer-frame iframe");
      await frame.evaluate((node) =>
        node.setAttribute("data-preview-retained", "true"),
      );
      await openPhoneViewerTools(page);
      await page
        .getByRole("button", { name: "Dollhouse", exact: true })
        .click();
      await expect
        .poll(() => page.evaluate(() => (window as any).__testFitCalls.length))
        .toBeGreaterThan(0);
      await page.waitForTimeout(450); // Allow the measured viewport fit to settle.
      const fits = await page.evaluate(
        () => (window as any).__testFitCalls.length,
      );
      await page.evaluate(() =>
        (window as any).__testEmitClick(
          [...(window as any).__testTags.keys()][0],
        ),
      );
      await expect(
        page.getByRole("region", { name: "Space preview", exact: true }),
      ).toHaveCount(0);
      await openPhoneSpaceDetails(page, "L-30");
      const details = page.getByLabel("Details for L-30");
      await expect(details).toBeVisible();
      await page.waitForTimeout(450);
      expect(
        await page.evaluate(() => (window as any).__testFitCalls.length),
      ).toBe(fits);
      await expect
        .poll(() => page.evaluate(() => (window as any).__testMoves.length))
        .toBe(1);
      await page.getByRole("button", { name: "2D", exact: true }).click();
      const svg = page.locator(".public-floorplan-canvas");
      await page.waitForTimeout(450);
      const before = await svg.getAttribute("viewBox");
      const room = page.getByRole("button", {
        name: "Space L-30 · Occupied",
        exact: true,
      });
      await room.click();
      await page.waitForTimeout(350); // Single-click details wait for the double-click interval.
      await openPhoneSpaceDetails(page, "L-30");
      await expect(details).toBeVisible();
      await page.waitForTimeout(450);
      // Opening the selected-space console now refits the plan around it.
      await expect(svg).not.toHaveAttribute("viewBox", before!);
      await expect(
        page.getByRole("button", {
          name: "2D",
          exact: true,
          includeHidden: true,
        }),
      ).toHaveAttribute("aria-pressed", "true");
      expect(
        await page.evaluate(() => (window as any).__testMoves.length),
      ).toBe(1);
      await expect(page.locator(".blueprint-room.selected polygon")).toHaveCSS(
        "fill-opacity",
        "0.65",
      );
      await page.screenshot({
        path: `test-results/details-first-${theme}-${width}.png`,
      });
      await details
        .getByRole("button", { name: "Take Me There", exact: true })
        .click();
      await expect
        .poll(() => page.evaluate(() => (window as any).__testMoves.length))
        .toBe(2);
      expect(
        await page.evaluate(() => (window as any).__testMoves.at(-1)?.id),
      ).toBe("sweep-1");
      await expect(
        page.getByRole("button", {
          name: "3D",
          exact: true,
          includeHidden: true,
        }),
      ).toHaveAttribute("aria-pressed", "true");
      await page.evaluate(() =>
        (window as any).__testEmitClick(
          [...(window as any).__testTags.keys()][0],
        ),
      );
      await openPhoneSpaceDetails(page, "L-30");
      await expect(details).toBeVisible();
      // Confirmed arrival removes the redundant navigation action. Reopening
      // details must retain the selected room without another camera movement.
      await expect(
        details.getByRole("button", { name: "Take Me There", exact: true }),
      ).toHaveCount(0);
      expect(
        await page.evaluate(() => (window as any).__testMoves.length),
      ).toBe(2);
      await details
        .getByRole("button", { name: "Back to Spaces", exact: true })
        .click();
      const filter = page.getByRole("combobox", {
        name: "Occupancy status",
      });
      await filter.selectOption("Occupied");
      await expect(filter).toHaveValue("Occupied");
      await expect(frame).toHaveAttribute("data-preview-retained", "true");
      expect(await frame.boundingBox()).toEqual({
        x: 0,
        y: 0,
        width,
        height: 900,
      });
      expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
        1,
      );
    });
  }

test("Available details omit empty company and navigate while the embedded SDK is connecting", async ({
  page,
}) => {
  await mockMatterport(page);
  await page.addInitScript(() => {
    (window as any).__testDelaySdk = true;
  });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({
      json: {
        ...published,
        spaces: published.spaces.map((space) =>
          space.id === "l30"
            ? {
                ...space,
                published_status: "Available",
                published_company: "Stale company",
                published_company_description: "Stale company description",
              }
            : space,
        ),
      },
    }),
  );
  await page.goto("/experience");
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page
    .locator('.space-card[data-space-id="l30"]')
    .getByRole("button")
    .first()
    .click();
  const details = page.getByLabel("Details for L-30");
  await expect(details).not.toContainText("Not publicly listed");
  await expect(details).not.toContainText("Stale company");
  await expect(
    details.locator("dt").filter({ hasText: /^Company$/ }),
  ).toHaveCount(0);
  await expect(
    details.getByRole("button", { name: "Ask Craig about this space" }),
  ).toBeVisible();
  const button = details.getByRole("button", {
    name: "Take Me There",
    exact: true,
  });
  await expect(button).toBeEnabled();
  const tabs = page.context().pages().length;
  const frame = page.locator(".viewer-frame iframe");
  await frame.evaluate((node) => node.setAttribute("data-retained", "true"));
  const originalUrl = await frame.getAttribute("src");
  await button.click();
  await expect(details).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Opening your space" }),
  ).toBeVisible();
  await expect(frame).toHaveAttribute("src", originalUrl!);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(0);
  await page.evaluate(() => (window as any).__testResolveSdk());
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBe(1);
  expect(await page.evaluate(() => (window as any).__testMoves[0].id)).toBe(
    "sweep-1",
  );
  await expect(frame).toHaveAttribute("data-retained", "true");
  await expect(page).toHaveURL(/\/experience$/);
  expect(page.context().pages().length).toBe(tabs);
});

test("Take Me There after SDK failure leaves the selected room usable in 2D", async ({
  page,
}) => {
  await mockMatterport(page);
  await page.addInitScript(() => {
    (window as any).__testFailSdk = true;
  });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (r) =>
    r.fulfill({ json: published }),
  );
  await page.goto("/experience");
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page
    .locator('.space-card[data-space-id="l30"] .experience-space')
    .click();
  await page
    .getByLabel("Details for L-30")
    .getByRole("button", { name: "Take Me There", exact: true })
    .click();
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await expect(
    page.locator('.blueprint-room[aria-pressed="true"]'),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toBeEnabled();
  await expect(page).toHaveURL(/\/experience$/);
});

test("room details disable Take Me There when no saved 360 viewpoint exists", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await mockMatterport(page);
  await page.goto("/experience");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page.locator('[data-space-id="l31"] .experience-space').click();
  const details = page.getByLabel("Details for L-31");
  await expect(
    details.getByRole("button", { name: "Take Me There", exact: true }),
  ).toBeDisabled();
  await expect(details).toContainText(
    "A 360° viewpoint is not available for this space yet.",
  );
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(0);
});

test("view details shows only approved public company information", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience");
  await enterPublishedFloor(page);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.evaluate(() => {
    const id = [...(window as any).__testTags.keys()][0];
    (window as any).__testEmitClick(id);
  });

  const details = page.getByLabel("Details for L-30");
  await expect(details).toBeVisible();
  await expect(
    details.getByRole("heading", { name: "L-30", exact: true }),
  ).toBeVisible();
  await expect(details.locator(".company-public-brand strong")).toHaveText(
    "Approved Company",
  );
  await expect(details.getByText("485 sq ft", { exact: true })).toBeVisible();
  await expect(details.getByLabel("About the Space")).toContainText(
    "An approved public description of the company.",
  );
  await expect(details).not.toContainText(/contact|lease|private notes/i);
});

test("shared approved company description appears for rooms without their own description", async ({
  page,
}) => {
  const sharedCompanyData = structuredClone(published);
  sharedCompanyData.spaces[0].description = "";
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: sharedCompanyData }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience");
  await enterPublishedFloor(page);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.evaluate(() => {
    const id = [...(window as any).__testTags.keys()][0];
    (window as any).__testEmitClick(id);
  });

  const details = page.getByLabel("Details for L-30");
  await expect(details.getByLabel("About the Space")).toContainText(
    "An approved public description of the company.",
  );
});

test("new building exterior opens ConnectLabs directly in 3D Viewer", async ({
  page,
}) => {
  test.skip(
    !showBuildingExterior,
    "Building exterior is temporarily disabled.",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience");
  await expect(
    page.locator('.building-3d-stage [data-model-loaded="true"]'),
  ).toBeVisible();
  await expect(page.locator(".building-3d-fallback")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Explore the 3D Space" }),
  ).toContainText("Enter the interactive 3D experience");
  const sceneBounds = (await page
    .locator(".experience-exterior-3d")
    .boundingBox())!;
  expect(sceneBounds.width).toBe(1440);
  expect(sceneBounds.height).toBe(900);
  await expect(page.getByRole("button", { name: "Reset View" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Fit Building" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Fullscreen building viewer" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Explore the 3D Space" }),
  ).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.getByRole("button", { name: "Explore the 3D Space" }).click();
  await expect(page.locator("iframe")).toHaveAttribute("src", /m=3fQTGVuERsL/);
  await expect(
    page.getByLabel("Published spaces", { exact: true }),
  ).toBeHidden();
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.getByLabel("Published 2D FloorPlan")).toBeVisible();
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__testModes[0]))
    .toBe("mode.inside");
  await page.getByRole("button", { name: "Walkthrough" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__testModes.at(-1)))
    .toBe("mode.inside");
});

test("early view selection waits for the 3D tour without a blocked cursor", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).__testDelaySdk = true;
  });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience");
  await enterPublishedFloor(page);
  const dollhouse = page.getByRole("button", {
    name: "Dollhouse",
    exact: true,
  });
  await expect(dollhouse).toBeEnabled();
  await dollhouse.click();
  await expect(dollhouse).toHaveAttribute("aria-busy", "true");
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).__testResolveSdk))
    .toBe("function");
  await page.evaluate(() => (window as any).__testResolveSdk());
  await expect
    .poll(() => page.evaluate(() => (window as any).__testModes.at(-1)))
    .toBe("mode.dollhouse");
  await expect(dollhouse).toHaveAttribute("aria-busy", "false");
});

test("verified Google 3D building marker flies to Level 7 before Matterport", async ({
  page,
}) => {
  test.skip(
    !showBuildingExterior,
    "Building exterior is temporarily disabled.",
  );
  await page.addInitScript(() => {
    (window as any).__googleFlights = [];
    class FakeMap3D extends HTMLElement {
      constructor(options: Record<string, unknown>) {
        super();
        Object.assign(this, options);
      }
      flyCameraTo(options: unknown) {
        (window as any).__googleFlights.push({ type: "to", options });
      }
      flyCameraAround(options: unknown) {
        (window as any).__googleFlights.push({ type: "around", options });
      }
      stopCameraAnimation() {}
    }
    class FakeMarker3D extends HTMLElement {
      constructor(options: Record<string, unknown>) {
        super();
        Object.assign(this, options);
        this.setAttribute("title", String(options.title));
      }
    }
    customElements.define("gmp-map-3d", FakeMap3D);
    customElements.define("gmp-marker-3d-interactive", FakeMarker3D);
    (window as any).google = {
      maps: {
        importLibrary: async () => ({
          Map3DElement: FakeMap3D,
          Marker3DInteractiveElement: FakeMarker3D,
          MapMode: { HYBRID: "HYBRID" },
        }),
      },
    };
  });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({
      json: {
        ...published,
        building_experiences: [
          {
            id: "experience-1",
            building_id: "b1",
            google_maps_enabled: true,
            map_coordinates_verified: true,
            map_latitude: 35.21401,
            map_longitude: -80.84152,
            map_altitude: 30,
            map_initial_range: 650,
            map_initial_tilt: 67,
            map_initial_heading: 25,
            map_fly_range: 220,
            map_fly_tilt: 70,
            map_fly_heading: 10,
            map_marker_altitude: 0,
          },
        ],
      },
    }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience");
  await expect(page.locator(".google-map-3d")).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.locator("gmp-marker-3d-interactive").dispatchEvent("gmp-click");
  await expect
    .poll(() => page.evaluate(() => (window as any).__googleFlights.length))
    .toBe(1);
  await page.getByRole("button", { name: "Explore the 3D Space" }).click();
  await expect(page.locator("iframe")).toHaveAttribute("src", /m=3fQTGVuERsL/);
  await expect
    .poll(() => page.evaluate(() => (window as any).__testModes[0]))
    .toBe("mode.inside");
});
test("empty publication and unavailable API never send visitors to login", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: {} }),
  );
  await page.goto("/experience");
  await expect(
    page.getByRole("heading", { name: "Building not published" }),
  ).toBeVisible();
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ status: 404, json: {} }),
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Building data request failed" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/experience$/);
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toHaveCount(0);
});

test("public API denial is distinct from an unpublished building", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({
      status: 403,
      json: { code: "42501", message: "permission denied for function" },
    }),
  );
  await page.goto("/experience");
  await expect(
    page.getByRole("heading", { name: "Public API access denied" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Anonymous access to published building data is not enabled.",
    ),
  ).toBeVisible();
});

test("published building distinguishes missing floors and network failure", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: { ...published, floors: [], scan_floors: [] } }),
  );
  await page.goto("/experience");
  await expect(
    page.getByText("No published workspace is available."),
  ).toBeVisible();

  await page.unroute("**/rest/v1/rpc/spatial_public_experience");
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.abort("internetdisconnected"),
  );
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Network connection failed" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("public exploration is independent of an expired admin session", async ({
  page,
}) => {
  await page.addInitScript(
    ({ authStorageKey }) =>
      localStorage.setItem(
        authStorageKey,
        JSON.stringify({
          access_token: "expired-admin-token",
          refresh_token: "invalid-refresh-token",
          expires_at: 1,
          user: { id: "former-admin" },
        }),
      ),
    { authStorageKey: supabaseAuthStorageKey },
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  let authorization = "";
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) => {
    authorization = route.request().headers().authorization || "";
    return route.fulfill({ json: published });
  });
  await page.goto("/experience");
  await expect(
    page.getByRole("button", { name: "Explore the 3D Space" }),
  ).toHaveCount(showBuildingExterior ? 1 : 0);
  await enterPublishedFloor(page);
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toBeVisible();
  expect(authorization).not.toContain("expired-admin-token");
  await expect(page).toHaveURL(/\/experience$/);
});

test("a stalled publication request times out and the existing retry restores the experience", async ({
  page,
}) => {
  await page.clock.install();
  await page.route("**/rest/v1/rpc/spatial_public_experience", async () => {});
  const requested = page.waitForRequest(
    "**/rest/v1/rpc/spatial_public_experience",
  );
  await page.goto("/experience");
  await requested;
  await page.clock.runFor(13_000);
  await expect(
    page.getByRole("heading", { name: "Network connection failed" }),
  ).toBeVisible();
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toBeVisible();
});

test("a deferred asset failure reloads the visitor URL at most once per build", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("connectlabs-arrival-v1", "1"),
  );
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  let documents = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      documents++;
  });
  await page.goto("/experience?category=L-2");
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toBeVisible();
  const reloaded = page.waitForEvent(
    "framenavigated",
    (frame) => frame === page.mainFrame(),
  );
  await page.evaluate(() =>
    window.dispatchEvent(new Event("vite:preloadError", { cancelable: true })),
  );
  await reloaded;
  await expect(page).toHaveURL(/category=L-2$/);
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toBeVisible();
  const handled = await page.evaluate(
    () =>
      !window.dispatchEvent(
        new Event("vite:preloadError", { cancelable: true }),
      ),
  );
  expect(handled).toBe(false);
  expect(documents).toBe(2);
});

test("the actual exterior GLB renders without WebGL and remains fitted after a mobile resize", async ({
  page,
}) => {
  test.skip(
    !showBuildingExterior,
    "Building exterior is temporarily disabled.",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      ...args: Parameters<typeof getContext>
    ) {
      if (String(args[0]).startsWith("webgl")) return null;
      return Reflect.apply(getContext, this, args);
    } as typeof getContext;
  });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  const modelResponse = page.waitForResponse(
    (response) =>
      response.url().includes("building_exterior") &&
      response.url().includes(".glb"),
  );
  await page.goto("/experience");
  expect((await modelResponse).status()).toBe(200);
  const model = page.getByTestId("building-3d-software");
  await expect(model).toBeVisible();
  await expect(model).toHaveAttribute("data-model-loaded", "true");
  await expect
    .poll(() =>
      model.evaluate((canvas) => {
        const element = canvas as HTMLCanvasElement;
        const pixels = element
          .getContext("2d")!
          .getImageData(0, 0, element.width, element.height).data;
        const colors = new Set<number>();
        for (let offset = 0; offset < pixels.length; offset += 400)
          colors.add(
            (pixels[offset] << 16) |
              (pixels[offset + 1] << 8) |
              pixels[offset + 2],
          );
        return colors.size;
      }),
    )
    .toBeGreaterThan(20);
  await expect(page.locator(".building-3d-fallback")).toHaveCount(0);
  await expect.poll(async () => (await model.boundingBox())?.width).toBe(1440);
  await page.setViewportSize({ width: 390, height: 850 });
  await expect(model).toHaveAttribute("width", "390");
  await expect(model).toHaveAttribute("height", "850");
  await expect(
    page.getByRole("button", { name: "Explore the 3D Space", exact: true }),
  ).toBeInViewport();
  await page
    .getByRole("button", { name: "Explore the 3D Space", exact: true })
    .click();
  await expect(page.locator(".viewer-frame iframe")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Back to Building", exact: true })
    .click();
  await expect(page.getByTestId("building-3d-software")).toHaveAttribute(
    "data-model-loaded",
    "true",
  );
  await expect(page.getByTestId("building-3d-software")).toHaveCount(1);
});

test("public space details never offer viewpoint replacement", async ({
  page,
}) => {
  const data = structuredClone(published);
  data.scans[0].model_id = "dAEG5d4UhFo";
  data.scans[0].original_url = "https://my.matterport.com/show/?m=dAEG5d4UhFo";
  data.room_viewpoints[0].model_id = "dAEG5d4UhFo";
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: data }),
  );
  await mockMatterport(page);
  await page.goto("/experience");
  await enterPublishedFloor(page);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect
    .poll(() => page.evaluate(() => (window as any).__testTags.size))
    .toBe(1);
  await page.evaluate(() =>
    (window as any).__testEmitClick([...(window as any).__testTags.keys()][0]),
  );
  await expect(
    page.getByRole("region", { name: "Details for L-30", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: /Replace Room Viewpoint|Set Room Viewpoint|Capture Current Viewpoint|Save Room Viewpoint/,
    }),
  ).toHaveCount(0);
});

for (const [width, height, theme] of [
  [1440, 900, "light"],
  [390, 844, "light"],
  [390, 844, "dark"],
] as const) {
  test(`public discovery shows every filter and amenities at ${width}px ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const data = structuredClone(published);
    data.spaces = [
      { ...published.spaces[0], category: "Lab", type: "Small Lab" },
      ...Array.from({ length: 14 }, (_, i) => ({
        ...published.spaces[1],
        id: `common-${i}`,
        office_number: `C-${i + 1}`,
        name: `Common ${i}`,
        category: "Common",
        type: "Cafe",
      })),
      {
        ...published.spaces[1],
        id: "restroom",
        office_number: "R701",
        name: "Women",
        category: "Support / circulation",
        type: "Women",
      },
    ] as typeof data.spaces;
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: data }),
    );
    await page.route("**/auth/v1/**", (route) => route.abort());
    await mockMatterport(page);
    await page.goto("/experience");
    await enterPublishedFloor(page);
    await page.evaluate(
      (value) => document.documentElement.setAttribute("data-theme", value),
      theme,
    );
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const sidebar = page.locator(".experience-discovery");
    const categories = sidebar.getByRole("combobox", {
      name: "Space type",
    });
    const statuses = sidebar.getByRole("combobox", {
      name: "Occupancy status",
    });
    const clear = sidebar.getByRole("button", { name: "Clear", exact: true });
    await expect(categories.locator("option")).toHaveCount(7);
    await expect(statuses.locator("option")).toHaveCount(5);
    await statuses.selectOption("Available");
    await expect(sidebar.locator(".experience-space")).toHaveCount(0);
    await categories.selectOption("labs");
    await expect(statuses).toHaveValue("Available");
    await expect(sidebar.locator(".experience-space")).toHaveCount(0);
    await statuses.selectOption("all");
    await expect(categories).toHaveValue("labs");
    await expect(sidebar.locator(".experience-space")).toHaveCount(1);
    await sidebar.locator('[data-content-filter="equipment"]').click();
    await expect(categories).toHaveCount(0);
    await sidebar.locator(".discovery-views button").first().click();
    await expect(categories).toHaveValue("labs");
    await expect(sidebar.locator(".experience-space")).toHaveCount(1);
    await categories.selectOption("amenities");
    await expect(statuses).toHaveCount(0);
    await expect(sidebar.locator(".discovery-results-heading")).toHaveText(
      "Amenities14",
    );
    await clear.click();
    await expect(sidebar.locator(".discovery-results-heading")).toHaveText(
      "All spaces16",
    );
    await page.screenshot({
      path: `/private/tmp/discovery-${width}-${theme}.png`,
    });
  });
}

test("public footer conceals native corners from 4K down to mobile without resizing the iframe", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience");
  await enterPublishedFloor(page);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame > iframe");
  await frame.evaluate((n) => n.setAttribute("data-footer-retained", "yes"));
  for (const [width, height] of [
    [3840, 2160],
    [2560, 1440],
    [1920, 1080],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 740],
  ]) {
    await page.setViewportSize({ width, height });
    const footer = page.locator(".viewer-footer-surface");
    await expect
      .poll(async () => (await footer.boundingBox())!.width)
      .toBe(width);
    expect(await frame.boundingBox()).toEqual({ x: 0, y: 0, width, height });
    await expect(frame).toHaveCSS("clip-path", "inset(0px 0px 56px)");
    await expect(footer).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(footer).toHaveCSS("border-top-width", "0px");
    await expect(frame).not.toHaveCSS("mask-image", "none");
    expect(
      await page.evaluate(
        ({ width, height }) =>
          [1, width / 2, width - 1].every(
            (x) =>
              !document
                .elementFromPoint(x, height - 2)
                ?.matches(".viewer-frame iframe"),
          ),
        { width, height },
      ),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const credit = (await page
      .getByLabel("Platform credit", { exact: true })
      .boundingBox())!;
    const ask = (await page
      .getByRole("button", { name: "Ask Craig", exact: true })
      .boundingBox())!;
    expect(credit.x).toBeGreaterThanOrEqual(0);
    expect(credit.x + credit.width).toBeLessThanOrEqual(width);
    if (width < 600) {
      await expect(
        page.locator(".experience-header .viewer-platform-brand-header"),
      ).toBeVisible();
      await expect(
        page.locator(".viewer-contact-dock .viewer-platform-brand"),
      ).toHaveCount(0);
      expect(credit.y + credit.height).toBeLessThan(ask.y);
    } else expect(ask.y + ask.height).toBeLessThan(credit.y);
    await expect(frame).toHaveAttribute("data-footer-retained", "yes");
  }
  for (const theme of ["light", "dark"]) {
    await page.evaluate(
      (value) => document.documentElement.setAttribute("data-theme", value),
      theme,
    );
    await openPhoneViewerTools(page);
    await page.getByRole("button", { name: "Dollhouse", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Dollhouse", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    // Axe resolves rendered background layers, including transparent buttons
    // and inset interaction fills, instead of treating rgba(..., 0) as black.
    const audit = await new AxeBuilder({ page })
      .include(".viewer-control-dock")
      .include(".viewer-ask-craig")
      .withRules(["color-contrast"])
      .analyze();
    expect(
      audit.violations,
      `${theme} viewing controls must meet WCAG text contrast`,
    ).toEqual([]);
  }
});

test("right search console shows more results above contact actions and Ask Craig animates only while idle", async ({
  page,
}) => {
  await mockMatterport(page);
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({
      json: {
        ...published,
        spaces: Array.from({ length: 20 }, (_, index) => ({
          ...published.spaces[0],
          id: `compact-${index}`,
          office_number: `L-${index + 1}`,
        })),
      },
    }),
  );
  await page.goto("/experience");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const viewSwitch = (await page
    .getByRole("group", { name: "Explore floor", exact: true })
    .boundingBox())!;
  expect(
    page.viewportSize()!.width - viewSwitch.x - viewSwitch.width,
  ).toBeLessThanOrEqual(20);
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  for (const [width, height] of [
    [390, 740],
    [768, 768],
    [1440, 768],
    [2560, 1440],
  ]) {
    await page.setViewportSize({ width, height });
    const panel = page.locator("#public-space-navigator");
    await expect
      .poll(async () => {
        const bounds = (await panel.boundingBox())!;
        const header = (await page
          .locator(".experience-header")
          .boundingBox())!;
        const contact = (await page
          .locator(".viewer-contact-dock")
          .boundingBox())!;
        return (
          width - bounds.x - bounds.width <= 20 &&
          bounds.y >= header.y + header.height &&
          bounds.y <= header.y + header.height + 16 &&
          bounds.y + bounds.height <= contact.y - 8
        );
      })
      .toBe(true);
    const visibleRows = await panel
      .locator(".search-results-scroll")
      .evaluate((container) => {
        const bounds = container.getBoundingClientRect();
        return [...container.querySelectorAll(".space-card")].filter((card) => {
          const row = card.getBoundingClientRect();
          return row.top >= bounds.top && row.bottom <= bounds.bottom;
        }).length;
      });
    expect(visibleRows).toBeGreaterThanOrEqual(3);
  }

  const viewBounds = (await page
    .getByRole("group", { name: "Explore floor", exact: true })
    .boundingBox())!;
  const searchBounds = (await page
    .locator("#public-space-navigator")
    .boundingBox())!;
  expect(viewBounds.x + viewBounds.width).toBeLessThanOrEqual(
    searchBounds.x - 8,
  );
  const credit = (await page
    .getByLabel("Platform credit", { exact: true })
    .boundingBox())!;
  const controls = (await page.locator(".viewer-control-dock").boundingBox())!;
  await expect(page.locator(".viewer-control-dock")).toHaveAttribute(
    "data-icon-controls",
    "true",
  );
  expect(credit.height).toBeGreaterThanOrEqual(54);
  expect(controls.height).toBe(62);
  expect(controls.x).toBeGreaterThanOrEqual(0);
  expect(controls.y).toBeGreaterThanOrEqual(0);
  expect(controls.x + controls.width).toBeLessThanOrEqual(2560);
  expect(controls.y + controls.height).toBeLessThanOrEqual(1440);
  expect(
    controls.x + controls.width <= credit.x - 8 ||
      controls.x >= credit.x + credit.width + 8 ||
      controls.y + controls.height <= credit.y - 8 ||
      controls.y >= credit.y + credit.height + 8,
  ).toBe(true);
  await page.clock.install();
  await page.getByLabel("Space type", { exact: true }).blur();
  await page.mouse.move(50, 30);
  const ask = page.getByRole("button", { name: "Ask Craig", exact: true });
  await expect(ask).toHaveAttribute("data-idle", "false");
  await page.clock.fastForward(21000);
  await expect(ask).toHaveAttribute("data-idle", "true");
  await expect(ask).toHaveCSS("animation-name", "ask-craig-idle");
  await page.mouse.move(60, 30);
  await expect(ask).toHaveAttribute("data-idle", "false");
  await page.getByLabel("Space type", { exact: true }).focus();
  await page.clock.fastForward(21000);
  await expect(ask).toHaveAttribute("data-idle", "false");
  await page.getByLabel("Space type", { exact: true }).press("Tab");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.fastForward(21000);
  await expect(ask).toHaveAttribute("data-idle", "false");
  await expect(ask).toHaveCSS("animation-name", "none");
});

for (const [width, height] of [
  [320, 640],
  [390, 844],
  [768, 1024],
  [844, 390],
  [1024, 768],
  [1440, 900],
  [2560, 1440],
  [3840, 2160],
]) {
  test(`2D auto-fit follows discovery and keeps toolbar clear at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() =>
      localStorage.setItem("connectlabs-arrival-v1", "1"),
    );
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: published }),
    );
    if (width === 320) {
      await page.route("**/rest/v1/spatial_equipment*", (route) =>
        route.fulfill({
          json: [
            {
              id: "compact-equipment",
              scan_id: published.scans[0].id,
              model_id: published.scans[0].model_id,
              building_id: "b1",
              floor_id: "f7",
              name: "Compact Equipment Fixture",
              matterport_tag_id: "compact-equipment",
              review_status: "Approved",
              public_published: true,
            },
          ],
        }),
      );
    }
    await mockMatterport(page);
    await page.goto("/experience");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const canvas = page.locator(".public-floorplan-canvas");
    const panel = page.getByLabel("Published spaces", { exact: true });
    const search = page.getByRole("button", {
      name: "Search spaces",
      exact: true,
    });
    const assertFit = async () => {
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
            const [x, y, w, h] = area;
            const corners = [
              [bounds.x, bounds.y],
              [bounds.x + bounds.w, bounds.y + bounds.h],
            ].map(([px, py]) => new DOMPoint(px, py).matrixTransform(matrix));
            const panel = document
              .querySelector(".experience-spaces:not([hidden])")
              ?.getBoundingClientRect();
            const [a, b] = corners;
            return (
              corners.every(
                (p) =>
                  p.x >= x - 1 &&
                  p.x <= x + w + 1 &&
                  p.y >= y - 1 &&
                  p.y <= y + h + 1,
              ) &&
              (!panel ||
                b.x <= panel.left ||
                a.x >= panel.right ||
                b.y <= panel.top ||
                a.y >= panel.bottom)
            );
          }, pearlPlanBounds),
        )
        .toBe(true);
    };
    await assertFit();
    // Capture the resting composition after the deferred footer measurement
    // and fit animation, rather than a frame that already contains the plan.
    let previousView = "";
    let stableSamples = 0;
    await expect
      .poll(
        async () => {
          const current = (await canvas.getAttribute("viewBox")) || "";
          stableSamples = current === previousView ? stableSamples + 1 : 0;
          previousView = current;
          return stableSamples;
        },
        { intervals: [100, 100, 100] },
      )
      .toBeGreaterThanOrEqual(3);
    const closedView = await canvas.getAttribute("viewBox");
    await search.click();
    await expect(panel).toBeVisible();
    await assertFit();
    await expect(canvas).not.toHaveAttribute("viewBox", closedView!);
    const tools = page.locator(".public-floorplan-tools");
    await expect(
      tools.getByRole("group", { name: "Explore floor" }),
    ).toBeVisible();
    const toolsBox = (await tools.boundingBox())!;
    const panelBox = (await panel.boundingBox())!;
    expect(
      panelBox.y >= toolsBox.y + toolsBox.height ||
        panelBox.x >= toolsBox.x + toolsBox.width ||
        panelBox.x + panelBox.width <= toolsBox.x,
    ).toBe(true);
    for (const button of await tools.getByRole("button").all()) {
      const box = (await button.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await expect(button).toBeVisible();
    }
    const overlaps = await tools.getByRole("button").evaluateAll((buttons) => {
      const boxes = buttons.map((button) => button.getBoundingClientRect());
      return boxes.some((a, i) =>
        boxes
          .slice(i + 1)
          .some(
            (b) =>
              Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
              Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top),
          ),
      );
    });
    expect(overlaps).toBe(false);
    if (width === 1440)
      await page.screenshot({
        path: "/private/tmp/connectlabs-2d-search-fit.png",
      });
    await page.getByRole("button", { name: "Zoom 2D FloorPlan in" }).click();
    const zoomed = await canvas.getAttribute("viewBox");
    const zoomedArea = await canvas.getAttribute("data-fit-viewport");
    await panel.getByRole("button", { name: /^Occupancy status\b/ }).click();
    const statusOptions = page.getByRole("dialog", {
      name: "Occupancy status",
    });
    await statusOptions.getByRole("checkbox", { name: "Occupied" }).check();
    await statusOptions.getByRole("button", { name: "Close" }).last().click();
    await page.waitForTimeout(450);
    // A shorter results panel can expose a larger part of the plan.
    if ((await canvas.getAttribute("data-fit-viewport")) === zoomedArea)
      expect(await canvas.getAttribute("viewBox")).toBe(zoomed);
    else await assertFit();
    await page.getByRole("button", { name: "Fit plan", exact: true }).click();
    await assertFit();
    await page.setViewportSize({ width: width - 20, height: height - 20 });
    await assertFit();
    await page.setViewportSize({ width, height });
    await assertFit();
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await assertFit();
    await expect
      .poll(async () => {
        const current = (await canvas.getAttribute("viewBox"))!
          .split(" ")
          .map(Number);
        return current.every(
          (value, i) =>
            Math.abs(value - Number(closedView!.split(" ")[i])) < 0.01,
        );
      })
      .toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (width === 320) {
      await search.click();
      await panel.getByRole("button", { name: /^Equipment [0-9]+$/ }).click();
      await panel
        .getByRole("searchbox", { name: "Search all spaces and equipment" })
        .fill("Compact Equipment");
      await panel
        .getByRole("button", { name: /^Compact Equipment Fixture/ })
        .click();
      await expect(
        page.getByRole("article", {
          name: "Equipment details: Compact Equipment Fixture",
        }),
      ).toBeVisible();
    }
  });
}

for (const width of [390, 1440]) {
  test(`persistent footer and navigation across model and drawing views at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      (window as any).__testEnableCameraRotate = true;
    });
    await mockMatterport(page);
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: published }),
    );
    await page.goto("/experience?tourPreview=1");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const frame = page.locator(".viewer-frame > iframe");
    await frame.evaluate((element) =>
      element.setAttribute("data-persistent-viewer", "true"),
    );
    await openPhoneViewerTools(page);
    const dock = page.locator(".viewer-control-dock");
    const navigation = page.getByRole("group", {
      name: "Navigation and zoom",
      exact: true,
    });
    await expect(navigation).toHaveCount(0);
    await dock
      .getByRole("button", { name: "View Floor Plan", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "2D", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".public-floorplan")).toBeVisible();
    await expect(
      dock.getByRole("button", { name: "View Floor Plan", exact: true }),
    ).toBeVisible();
    const drawing = page.locator(".public-floorplan-canvas");
    const before = await drawing.getAttribute("viewBox");
    if (width > 900) {
      await expect(navigation).toBeVisible();
      await navigation
        .getByRole("button", { name: "Move left", exact: true })
        .click();
      await expect(drawing).not.toHaveAttribute("viewBox", before!);
      const panned = await drawing.getAttribute("viewBox");
      await navigation
        .getByRole("button", { name: "Zoom out", exact: true })
        .click();
      await expect(drawing).not.toHaveAttribute("viewBox", panned!);
    } else {
      await expect(navigation).toBeVisible();
      await drawing.dispatchEvent("wheel", { deltaY: -100 });
      await expect(drawing).not.toHaveAttribute("viewBox", before!);
    }
    await expect(
      page.getByRole("button", { name: "Ask Craig", exact: true }),
    ).toBeVisible();
    await dock
      .getByRole("button", { name: "Accessibility", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await dock
      .getByRole("button", { name: "Walkthrough", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testModes.at(-1)))
      .toBe("mode.inside");
    await expect(navigation).toHaveCount(0);
    await expect(frame).toHaveAttribute("data-persistent-viewer", "true");
    await page.screenshot({
      path: `/private/tmp/connectlabs-persistent-footer-${width}.png`,
    });
  });

  test(`global search finds room aliases, companies and other published floors at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockMatterport(page);
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({
        json: {
          ...published,
          room_viewpoints: published.room_viewpoints.map((viewpoint) => ({
            ...viewpoint,
            rotation_y: 90,
          })),
          spaces: [
            ...published.spaces,
            {
              ...published.spaces[0],
              id: "other-floor-room",
              floor_id: "f8",
              office_number: "L-3",
              published_company: "Café Bio",
            },
          ],
        },
      }),
    );
    await page.goto("/experience?tourPreview=1");
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const search = page.getByRole("searchbox", {
      name: "Search all spaces and equipment",
      exact: true,
    });
    await search.fill("l3");
    const results = page.getByRole("region", {
      name: "Global search results",
      exact: true,
    });
    await expect(results).toContainText("L-3");
    await expect(results).toContainText("Level 8");
    await search.fill("cafe bio");
    await expect(results.locator("button")).toHaveCount(1);
    await search.fill("L30");
    await expect(results).toContainText("L-30");
    await results.getByRole("button").first().click();
    await expect(results).toBeHidden();
    await expect(page.getByLabel("Details for L-30")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "3D", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.length))
      .toBeGreaterThan(0);
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.at(-1)?.id))
      .toBe("sweep-1");
  });
}

test("public search supports keyboard entry, navigation, clearing, and focus return", async ({
  page,
}) => {
  await mockMatterport(page);
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await page.goto("/experience?tourPreview=1");

  const toggle = page.getByRole("button", {
    name: "Search spaces",
    exact: true,
  });
  const panel = page.getByLabel("Published spaces", { exact: true });
  const search = page.getByRole("searchbox", {
    name: "Search all spaces and equipment",
    exact: true,
  });
  const close = panel.getByRole("button", {
    name: "Close spaces",
    exact: true,
  });
  const clear = panel.getByRole("button", {
    name: "Clear search",
    exact: true,
  });
  const results = panel.getByRole("region", {
    name: "Global search results",
    exact: true,
  });

  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(panel).toBeVisible();
  await expect(search).toBeFocused();
  await search.pressSequentially("L30");
  await expect(results).toContainText("L-30");
  await page.keyboard.press("Enter");
  await expect(search).toBeFocused();

  await page.keyboard.press("Shift+Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(search).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(clear).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(results).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(results.getByRole("button").first()).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(results).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(clear).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(search).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(toggle).toBeFocused();

  await page.keyboard.press("Space");
  await expect(panel).toBeVisible();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(toggle).toBeFocused();

  await page.keyboard.type("L30");
  await expect(search).toHaveValue("L30");
  await expect(search).toBeFocused();
});

test("searching between saved rooms never commands the default sweep", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).__testEnableCameraRotate = true;
    (window as any).__testPhotographicFrames = true;
    (window as any).__testSweeps = [
      {
        id: "sweep-1",
        sid: "sweep-1",
        enabled: true,
        position: { x: 4, y: 5, z: 6 },
      },
      {
        id: "sweep-2",
        sid: "sweep-2",
        enabled: true,
        position: { x: 8, y: 5, z: 6 },
      },
      {
        id: "sweep-3",
        sid: "sweep-3",
        enabled: true,
        position: { x: 12, y: 5, z: 6 },
      },
    ];
  });
  await mockMatterport(page);
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({
      json: {
        ...published,
        room_viewpoints: [
          {
            ...published.room_viewpoints[0],
            sweep_id: "sweep-2",
            position_x: 8,
            rotation_y: 90,
          },
          {
            ...published.room_viewpoints[0],
            id: "v31",
            space_id: "l31",
            sweep_id: "sweep-3",
            position_x: 12,
            rotation_y: 90,
          },
        ],
      },
    }),
  );
  await page.goto("/experience?tourPreview=1");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page.locator('[data-space-id="l30"] .experience-space').click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.at(-1)?.id))
    .toBe("sweep-2");
  await expect(page.getByLabel("Details for L-30")).toBeVisible();
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page.locator('[data-space-id="l31"] .experience-space').click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.at(-1)?.id))
    .toBe("sweep-3");
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.map((move: any) => move.id),
    ),
  ).toEqual(["sweep-2", "sweep-3"]);
});

for (const width of [390, 1440])
  test(`space search goes directly to its verified viewpoint at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockMatterport(page);
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({
        json: {
          ...published,
          room_viewpoints: published.room_viewpoints.map((viewpoint) => ({
            ...viewpoint,
            rotation_y: 90,
          })),
        },
      }),
    );
    await page.goto("/experience?tourPreview=1");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page.locator('[data-space-id="l30"] .experience-space').click();
    await expect(
      page.getByRole("button", { name: "3D", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#public-space-navigator")).toBeVisible();
    await expect(page.getByLabel("Details for L-30")).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.at(-1)?.id))
      .toBe("sweep-1");
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page.locator('[data-space-id="l31"] .experience-space').click();
    await openPhoneSpaceDetails(page, "L-31");
    await expect(page.getByLabel("Details for L-31")).toBeVisible();
  });

for (const width of [390, 1440])
  for (const closeDuringTravel of [false, true])
    test(`search result ${closeDuringTravel ? "respects Close during travel" : "keeps room details through arrival and rotation"} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(() => {
        (window as any).__testDelayTourMove = true;
        (window as any).__testPhotographicFrames = true;
        (window as any).__testEnableCameraRotate = true;
        (window as any).__testHoldCameraRotate = true;
      });
      await mockMatterport(page);
      await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
        route.fulfill({
          json: {
            ...published,
            room_viewpoints: published.room_viewpoints.map((viewpoint) => ({
              ...viewpoint,
              rotation_y: 90,
            })),
          },
        }),
      );
      await page.goto("/experience?tourPreview=1");
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
      );
      const frame = page.locator(".viewer-frame > iframe");
      await frame.evaluate((node) =>
        node.setAttribute("data-search-viewer-retained", "true"),
      );
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
      await page.locator('[data-space-id="l30"] .experience-space').click();
      await expect
        .poll(() => page.evaluate(() => (window as any).__testMoves.length))
        .toBeGreaterThan(0);
      await expect(page.locator("#public-space-navigator")).toBeVisible();
      const details = page.getByLabel("Details for L-30");
      await expect(details).toBeVisible();
      await expect(details).toContainText("A published office description");
      await expect(page.locator(".experience-immersive")).toHaveAttribute(
        "data-search-handoff",
        "true",
      );
      await expect(page.locator(".experience-stage")).toHaveCSS(
        "filter",
        "none",
      );
      await expect(page.locator(".viewer-presentation-cover")).toHaveCount(0);
      await expect(page.locator(".panorama-transition-cover")).toHaveCount(0);
      await expect(page.locator(".destination-motion-status")).toHaveCount(0);
      expect(
        await page.evaluate(
          () => (window as any).__testMoves.at(-1)?.options.transition,
        ),
      ).toBe("instant");
      expect(
        await page.evaluate(
          () => (window as any).__testRelativeRotations.length,
        ),
      ).toBe(0);
      if (closeDuringTravel) {
        await page
          .getByRole("button", { name: "Close spaces", exact: true })
          .click();
        await expect(details).toBeHidden();
      }
      await page.evaluate(() => (window as any).__testResolveTourMove());
      await expect(page.locator(".experience-immersive")).toHaveAttribute(
        "data-search-handoff",
        "false",
      );
      await expect(page.locator(".experience-stage")).toHaveCSS(
        "filter",
        "none",
      );
      if (!closeDuringTravel || width === 390)
        await expect
          .poll(() =>
            page.evaluate(() => (window as any).__testRelativeRotations.length),
          )
          .toBeGreaterThan(0);
      if (closeDuringTravel) await expect(details).toBeHidden();
      else {
        await expect(details).toBeVisible();
        await expect(
          details.getByRole("button", { name: "Look around", exact: true }),
        ).toBeVisible();
        await page.screenshot({
          path: `test-results/search-rotation-details-${width}.png`,
        });
        await details
          .getByRole("button", { name: "Back to Spaces", exact: true })
          .click();
        await expect(details).toBeHidden();
      }
      await page.evaluate(() => {
        (window as any).__testHoldCameraRotate = false;
        (window as any).__testResolveCameraRotate?.();
      });
      await expect(frame).toHaveAttribute(
        "data-search-viewer-retained",
        "true",
      );
      expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
        1,
      );
      await expect(page.locator(".viewer-presentation-cover")).toHaveCount(0);
      await expect(page.locator(".panorama-transition-cover")).toHaveCount(0);
      await expect(page.locator(".destination-motion-status")).toHaveCount(0);
    });

for (const width of [390, 1440])
  test(`2D floor plan Take Me There keeps room details visible during arrival and rotation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      (window as any).__testEnableCameraRotate = true;
      (window as any).__testPhotographicFrames = true;
      (window as any).__testDelayTourMove = true;
      (window as any).__testHoldCameraRotate = true;
    });
    await mockMatterport(page);
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({
        json: {
          ...published,
          room_viewpoints: published.room_viewpoints.map((viewpoint) => ({
            ...viewpoint,
            rotation_y: 90,
          })),
        },
      }),
    );
    await page.goto("/experience?tourPreview=1");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const canvas = page.locator(".public-floorplan-canvas");
    const frame = page.locator(".viewer-frame > iframe");
    await frame.evaluate((node) =>
      node.setAttribute("data-floorplan-click-retained", "true"),
    );
    await canvas
      .getByRole("button", { name: "Space L-30 · Occupied", exact: true })
      .click();
    const details = page.getByLabel("Details for L-30");
    await expect(details).toBeVisible();
    await expect(
      page.getByRole("button", { name: "2D", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await details
      .getByRole("button", { name: "Take Me There", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "3D", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(details).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.at(-1)?.id))
      .toBe("sweep-1");
    const floorplanView = page.locator(".experience-floorplan-view");
    await expect(floorplanView).toHaveAttribute("data-handoff", "holding");
    await expect(floorplanView).toBeVisible();
    expect(
      await page.evaluate(
        () => (window as any).__testMoves.at(-1)?.options.transition,
      ),
    ).toBe("instant");
    await page.evaluate(() => (window as any).__testResolveTourMove());
    await expect(floorplanView).toBeHidden();
    await expect
      .poll(() =>
        page.evaluate(() => (window as any).__testRelativeRotations.length),
      )
      .toBeGreaterThan(0);
    await expect(details).toBeVisible();
    await expect(details).toContainText("L-30");
    await expect(
      details.getByRole("button", { name: "Look around", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: `test-results/take-me-there-rotation-details-${width}.png`,
    });
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await expect(details).toBeHidden();
    await page.evaluate(() => {
      (window as any).__testHoldCameraRotate = false;
      (window as any).__testResolveCameraRotate();
    });
    await expect(page.locator(".viewer-presentation-cover")).toHaveCount(0);
    await expect(page.locator(".panorama-transition-cover")).toHaveCount(0);
    await expect(page.locator(".destination-motion-status")).toHaveCount(0);
    await expect(frame).toHaveAttribute(
      "data-floorplan-click-retained",
      "true",
    );
  });

for (const width of [640, 660])
  test(`CL-058 narrow search keeps view switches visible at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockMatterport(page);
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: published }),
    );
    await page.goto("/experience?tourPreview=1");
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const controls = page.getByRole("group", {
      name: "Explore floor",
      exact: true,
    });
    await expect(controls).toBeVisible();
    const panel = page.getByLabel("Published spaces", { exact: true });
    await expect(panel).toBeVisible();
    const controlBounds = (await controls.boundingBox())!,
      panelBounds = (await panel.boundingBox())!;
    expect(panelBounds.y).toBeGreaterThanOrEqual(
      controlBounds.y + controlBounds.height + 6,
    );
    await panel
      .getByRole("searchbox", {
        name: "Search all spaces and equipment",
        exact: true,
      })
      .pressSequentially("L30");
    await expect(
      panel.getByRole("searchbox", {
        name: "Search all spaces and equipment",
        exact: true,
      }),
    ).toHaveValue("L30");
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.locator(".public-floorplan-canvas")).toBeVisible();
  });

for (const width of [390, 1440])
  test(`2D space double-click uses the saved viewpoint at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({
        json: {
          ...published,
          room_viewpoints: published.room_viewpoints.map((v) => ({
            ...v,
            sweep_id: "sweep-2",
          })),
        },
      }),
    );
    await page.addInitScript(() => {
      (window as any).__testSweeps = ["sweep-1", "sweep-2"].map((id) => ({
        id,
        sid: id,
        enabled: true,
        position: { x: 4, y: 5, z: 6 },
      }));
    });
    await mockMatterport(page);
    await page.goto("/experience");
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const frame = page.locator(".viewer-frame iframe");
    await frame.evaluate((node) =>
      node.setAttribute("data-double-click-retained", "true"),
    );
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const room = page.getByRole("button", {
      name: "Space L-30 · Occupied",
      exact: true,
    });
    if (width === 390) await room.click();
    await expect(page.locator(".public-floorplan-canvas")).toBeVisible();
    expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(
      0,
    );
    await room.dblclick();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.length))
      .toBe(1);
    const move = await page.evaluate(() => (window as any).__testMoves[0]);
    expect(move.id).toBe("sweep-2");
    expect(move.options.rotation).toEqual({ x: 10, y: 20 });
    await expect(frame).toHaveAttribute("data-double-click-retained", "true");
    await expect(frame).toHaveCount(1);
  });

test("2D double-click without a saved viewpoint keeps the space selected on the map", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: { ...published, room_viewpoints: [], markers: [] } }),
  );
  await mockMatterport(page);
  await page.goto("/experience");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  const room = page.getByRole("button", {
    name: "Space L-30 · Occupied",
    exact: true,
  });
  await room.dblclick();
  await expect(room).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "2D", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".viewer-frame iframe")).toHaveCount(0);
});
