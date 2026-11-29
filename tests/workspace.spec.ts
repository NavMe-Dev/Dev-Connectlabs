import { openSpaceDetailsIfCollapsed } from "./fixtures/compact-viewer";
import { mockMatterport, readLookAroundCalls } from "./fixtures/matterport";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import { mkdirSync, readFileSync } from "node:fs";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { showSpaceAssistant } from "../src/lib/experience-features";
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "owner@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
const building = {
  id: "b1",
  owner_id: user.id,
  name: "Test Building",
  city: "Bengaluru",
  country: "India",
  updated_at: "2026-11-06",
};

async function openSpaceEditor(page: Page, roomLabel: string) {
  const actions = page.getByLabel(`Space actions for ${roomLabel}`);
  const menu = page.getByRole("menu", {
    name: `Actions for ${roomLabel}`,
    exact: true,
  });
  if (!(await menu.isVisible())) await actions.click();
  await menu.getByRole("menuitem", { name: "Edit space" }).click();
}

async function chooseSpaceOption(form: Locator, label: string, value: string) {
  await form.getByRole("button", { name: label, exact: true }).click();
  await form
    .locator(".space-option-menu")
    .getByRole("button", { name: value, exact: true })
    .click();
}

async function openAccountAction(page: Page, action: string) {
  await page
    .getByRole("button", { name: "Admin: Profile and account", exact: true })
    .click();
  await page
    .locator(".account-action-card")
    .filter({ hasText: action })
    .click();
}

async function expectWorkspaceCounts(
  page: Page,
  total: number,
  occupied: number,
) {
  const toggle = page.getByRole("button", {
    name: "Search spaces",
    exact: true,
  });
  const wasOpen = (await toggle.getAttribute("aria-expanded")) === "true";
  if (!wasOpen) await toggle.click();
  const panel = page.getByRole("complementary", {
    name: "Spaces",
    exact: true,
  });
  await expect(panel.locator('[data-content-filter="spaces"] span')).toHaveText(
    String(total),
  );
  await expect(
    panel.getByRole("button", { name: /^Go to (room|space) .+ · Occupied$/ }),
  ).toHaveCount(occupied);
  if (!wasOpen)
    await panel
      .getByRole("button", { name: "Close Spaces", exact: true })
      .click();
}

async function workspace(page: Page, otherWorkspace = false, signedIn = true) {
  const data: Record<string, Record<string, unknown>[]> = {
    buildings: [
      { ...building, owner_id: otherWorkspace ? "someone-else" : user.id },
    ],
    floors: [
      {
        id: "f3",
        building_id: "b1",
        name: "Floor 3",
        floor_number: 3,
        display_order: 3,
      },
    ],
    scans: [],
    spaces: [],
    companies: [],
    markers: [],
    occupancies: [],
    scan_floors: [],
    blueprints: [],
    room_polygons: [],
    room_viewpoints: [],
    building_experiences: [],
    equipment: [],
  };
  if (signedIn)
    await page.addInitScript(
      ({ user, authStorageKey }) =>
        localStorage.setItem(
          authStorageKey,
          JSON.stringify({
            access_token: "test-access",
            refresh_token: "test-refresh",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            token_type: "bearer",
            user,
          }),
        ),
      { user, authStorageKey: supabaseAuthStorageKey },
    );
  await page.route("**/auth/v1/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/token")
        ? {
            access_token: "test-access",
            refresh_token: "test-refresh",
            expires_in: 3600,
            token_type: "bearer",
            user,
          }
        : user,
    }),
  );
  await page.route("**/rest/v1/**", async (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const url = new URL(route.request().url());
    const key = url.pathname.split("/").pop()!.replace("spatial_", "");
    if (key === "public_experience") {
      const preview = Boolean(route.request().postDataJSON()?.preview);
      const buildings = data.buildings.filter(
        (row) => preview || row.public_published,
      );
      const buildingIds = new Set(buildings.map((row) => row.id));
      const floors = data.floors.filter(
        (row) =>
          buildingIds.has(String(row.building_id)) &&
          (preview || row.public_published),
      );
      const floorIds = new Set(floors.map((row) => row.id));
      const spaces = data.spaces
        .filter(
          (row) =>
            buildingIds.has(String(row.building_id)) &&
            floorIds.has(String(row.floor_id)) &&
            !row.archived_at &&
            (preview || row.public_published),
        )
        .map((row) => ({
          id: row.id,
          building_id: row.building_id,
          floor_id: row.floor_id,
          office_number: row.office_number,
          name: row.office_number,
          type: row.type,
          description: row.public_description ? row.description : null,
          photos: row.public_images ? row.photos || [] : [],
          published_status: row.public_occupancy ? row.status : null,
          published_company: null,
        }));
      return route.fulfill({
        json: {
          buildings,
          floors,
          spaces,
          scans: data.scans,
          scan_floors: data.scan_floors,
          markers: data.markers.filter((row) =>
            spaces.some((space) => space.id === row.space_id),
          ),
          room_viewpoints: data.room_viewpoints.filter((row) =>
            spaces.some((space) => space.id === row.space_id),
          ),
          blueprints: data.blueprints,
          polygons: data.room_polygons,
          building_experiences: data.building_experiences,
        },
      });
    }
    if (key === "profiles")
      return route.fulfill({ json: { name: "Test Owner" } });
    if (key === "end_assignment") {
      const body = route.request().postDataJSON();
      const assignment = data.occupancies.find(
        (o) => o.id === body.assignment_id,
      );
      if (!assignment)
        return route.fulfill({
          status: 403,
          json: { code: "42501", message: "Assignment unavailable" },
        });
      assignment.ends_on = body.end_date;
      assignment.ended_at = new Date().toISOString();
      const room = data.spaces.find((s) => s.id === assignment.space_id);
      if (room) room.status = "Available";
      return route.fulfill({ json: assignment.id });
    }
    if (key === "save_scan") {
      const body = route.request().postDataJSON();
      const existing = data.scans.find((scan) => scan.id === body.scan_id);
      const saved = existing || { id: "scan1" };
      Object.assign(saved, {
        building_id: body.bid,
        name: body.scan_name,
        model_id: body.model,
        original_url: body.url,
      });
      if (!existing) data.scans.push(saved);
      data.scan_floors = [
        ...data.scan_floors.filter((link) => link.scan_id !== saved.id),
        ...body.floor_ids.map((id: string) => ({
          scan_id: saved.id,
          floor_id: id,
        })),
      ];
      return route.fulfill({ json: saved.id });
    }
    if (key === "manage_space") {
      const body = route.request().postDataJSON();
      const room = data.spaces.find(
        (space) => space.id === body.target_space_id,
      );
      if (!room)
        return route.fulfill({
          status: 403,
          json: { code: "42501", message: "Space unavailable." },
        });
      const history = data.occupancies.filter(
        (entry) => entry.space_id === room.id,
      );
      if (body.requested_action === "delete" && history.length)
        return route.fulfill({
          status: 400,
          json: {
            code: "P0001",
            message: "Space has occupancy history; archive it instead.",
          },
        });
      if (body.requested_action === "archive") {
        room.archived_at = new Date().toISOString();
        room.archived_by = user.id;
        return route.fulfill({
          json: { action: "archived", space_id: room.id },
        });
      }
      if (body.requested_action === "restore") {
        room.archived_at = null;
        room.archived_by = null;
        return route.fulfill({
          json: { action: "restored", space_id: room.id },
        });
      }
      const markerCount = data.markers.filter(
        (marker) => marker.space_id === room.id,
      ).length;
      const viewpointCount = data.room_viewpoints.filter(
        (viewpoint) => viewpoint.space_id === room.id,
      ).length;
      const mapped = data.room_polygons.filter(
        (polygon) => polygon.space_id === room.id,
      );
      for (const polygon of mapped) {
        polygon.space_id = null;
        polygon.approved = false;
        polygon.revision = Number(polygon.revision || 0) + 1;
      }
      data.markers = data.markers.filter(
        (marker) => marker.space_id !== room.id,
      );
      data.room_viewpoints = data.room_viewpoints.filter(
        (viewpoint) => viewpoint.space_id !== room.id,
      );
      data.spaces = data.spaces.filter((space) => space.id !== room.id);
      return route.fulfill({
        json: {
          action: "deleted",
          space_id: room.id,
          markers_removed: markerCount,
          polygons_unlinked: mapped.length,
          viewpoints_removed: viewpointCount,
        },
      });
    }
    if (["PATCH", "DELETE"].includes(route.request().method())) {
      const id = url.searchParams.get("id")?.replace("eq.", "");
      const row = data[key]?.find((row) => row.id === id);
      if (!row) return route.fulfill({ json: [] });
      if (route.request().method() === "PATCH") {
        Object.assign(row, route.request().postDataJSON());
        return route.fulfill({ json: row });
      }
      data[key] = data[key].filter((row) => row.id !== id);
      return route.fulfill({ json: [{ id }] });
    }
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      const row = { id: `${key}-${Date.now()}`, ...body };
      data[key]?.push(row);
      return route.fulfill({ json: row });
    }
    const rows = (data[key] || []).filter((row) =>
      [...url.searchParams].every(
        ([k, v]) => !v.startsWith("eq.") || String(row[k]) === v.slice(3),
      ),
    );
    return route.fulfill({ json: rows });
  });
  return data;
}
test("unauthenticated dashboard is protected and recovery controls are available", async ({
  page,
}) => {
  await page.goto("/buildings");
  await expect(
    page.getByRole("heading", { name: "Welcome to ConnectLabs" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(
    page.getByRole("button", { name: "Send reset link" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(
    page.getByRole("button", { name: "Create account", exact: true }),
  ).toBeVisible();
});
test("password visibility can be toggled without submitting the form", async ({
  page,
}) => {
  await workspace(page, false, false);
  await page.goto("/editor");
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("Superadmin");
  await expect(password).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await expect(password).toHaveValue("Superadmin");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
});
for (const width of [375, 390, 768, 1024, 1440])
  test(`workspace and drawer fit ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await workspace(page);
    await page.goto("/editor");
    await expect(
      page.getByRole("heading", {
        name: "Your space, connected.",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Add 3D Space", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `test-results/overview-${width}.png`,
      fullPage: true,
    });
    await page.goto("/spaces");
    await page
      .getByRole("button", { name: "Add space", exact: true })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(
      await page
        .getByRole("dialog")
        .evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
    ).toBe(true);
    await page.getByRole("button", { name: "Close", exact: true }).click();
    if (width < 700) {
      await page.getByRole("button", { name: "Open navigation" }).click();
      await expect(
        page.getByRole("link", { name: "My Buildings" }),
      ).toBeVisible();
    }
  });
test("buildings and independent floors can be created", async ({ page }) => {
  const data = await workspace(page);
  await page.goto("/buildings");
  await page.getByRole("button", { name: "Add Building", exact: true }).click();
  await page.getByLabel("Building name").fill("New property");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("button", { name: "New property", exact: true }),
  ).toBeVisible();
  expect(data.floors).toHaveLength(1);
  await page.goto("/floors");
  await page
    .getByRole("button", { name: "Add Floor", exact: true })
    .first()
    .click();
  await page.getByLabel("Floor name").fill("Floor 5");
  await page.getByLabel("Floor number").fill("5");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("button", { name: "Floor 5", exact: true }),
  ).toBeVisible();
});
test("scan URL saves then reopens its real native iframe", async ({ page }) => {
  await workspace(page);
  await page.route("https://my.matterport.com/**", (route) =>
    route.fulfill({ body: "Authorized model needed for live verification" }),
  );
  await page.goto("/scans");
  await page
    .getByRole("button", { name: "Add 3D Space", exact: true })
    .first()
    .click();
  await page.getByLabel("3D Space name").fill("Floor 3 scan");
  await page
    .getByLabel("3D Tour URL")
    .fill("https://my.matterport.com/show/?m=abcdefghijk");
  await page.getByLabel("Floor 3", { exact: true }).check();
  await page.getByRole("button", { name: "Save & open 3D Space" }).click();
  const iframeSource = new URL(
    (await page.getByTitle("Floor 3 scan").getAttribute("src"))!,
  );
  expect(iframeSource.hostname).toBe("my.matterport.com");
  expect(iframeSource.searchParams.get("m")).toBe("abcdefghijk");
  expect(iframeSource.searchParams.get("play")).toBe("1");
  expect(iframeSource.searchParams.get("brand")).toBe("0");
  expect(iframeSource.searchParams.get("title")).toBe("2");
  await page.goto("/scans");
  await page.getByRole("button", { name: "Open 3D Space" }).click();
  await expect(page.getByTitle("Floor 3 scan")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit spaces" }),
  ).toBeDisabled();
});

test("starting space editing closes Search Spaces without replacing the viewer", async ({
  page,
}) => {
  const data = await workspace(page);
  data.scans.push({
    id: "scan-edit-overlay",
    building_id: "b1",
    name: "Edit overlay scan",
    model_id: "abcdefghijk",
    original_url: "https://my.matterport.com/show/?m=abcdefghijk",
  });
  data.scan_floors.push({ scan_id: "scan-edit-overlay", floor_id: "f3" });
  await mockMatterport(page);
  await page.goto("/editor");
  const frame = page.locator(".viewer-frame iframe");
  await expect(frame).toBeVisible();
  const originalFrame = await frame.elementHandle();
  const search = page.getByRole("button", {
    name: "Search spaces",
    exact: true,
  });
  await search.click();
  await expect(search).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: "Edit spaces", exact: true }).click();
  await expect(search).toHaveAttribute("aria-expanded", "false");
  await expect(
    page.getByRole("button", { name: "Finish editing", exact: true }),
  ).toBeVisible();
  expect(
    await frame.evaluate((node, original) => node === original, originalFrame),
  ).toBe(true);
});

test("full Matterport view expands the existing iframe without recreating it", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).__fullViewRequests = 0;
    let fullscreenTarget: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => fullscreenTarget,
    });
    Element.prototype.requestFullscreen = async function () {
      (window as any).__fullViewRequests += 1;
      fullscreenTarget = this;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
    document.exitFullscreen = async () => {
      fullscreenTarget = null;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
  });
  const data = await workspace(page);
  data.scans.push({
    id: "scan-full-view",
    building_id: "b1",
    name: "Full View scan",
    model_id: "abcdefghijk",
    original_url: "https://my.matterport.com/show/?m=abcdefghijk",
  });
  data.scan_floors.push({ scan_id: "scan-full-view", floor_id: "f3" });
  await mockMatterport(page);
  await page.goto("/editor");
  const frame = page.locator(".viewer-frame iframe");
  await expect(frame).toBeVisible();
  const occupancyFooter = page.getByRole("navigation", {
    name: "Occupancy filters",
  });
  await expect(occupancyFooter).toBeHidden();
  const toolbarBox = (await page.locator(".viewer-toolbar").boundingBox())!;
  const workspaceBox = (await page.locator(".viewer-workspace").boundingBox())!;
  const frameBox = (await page.locator(".viewer-frame").boundingBox())!;
  const spacesToggleBox = (await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .boundingBox())!;
  const dockLayering = await page.evaluate(() => ({
    dock: Number(
      getComputedStyle(document.querySelector(".viewer-control-dock")!).zIndex,
    ),
    iframe: Number(
      getComputedStyle(document.querySelector(".viewer-frame iframe")!).zIndex,
    ),
  }));
  expect(dockLayering.dock).toBeGreaterThan(dockLayering.iframe);
  expect(
    toolbarBox.x + toolbarBox.width <= spacesToggleBox.x ||
      spacesToggleBox.x + spacesToggleBox.width <= toolbarBox.x ||
      toolbarBox.y + toolbarBox.height <= spacesToggleBox.y ||
      spacesToggleBox.y + spacesToggleBox.height <= toolbarBox.y,
  ).toBe(true);
  expect(Math.abs(frameBox.y - workspaceBox.y)).toBeLessThanOrEqual(1);
  expect(
    await page.locator(".viewer-toolbar").evaluate((toolbar) => {
      const { backgroundColor, borderBottomWidth } = getComputedStyle(toolbar);
      return (
        backgroundColor === "rgba(0, 0, 0, 0)" && borderBottomWidth === "0px"
      );
    }),
  ).toBe(true);
  const source = await frame.getAttribute("src");
  await page.evaluate(() =>
    (window as any).__testCamera({
      position: { x: 8, y: 9, z: 10 },
      rotation: { x: 12, y: 34 },
      mode: "mode.dollhouse",
    }),
  );
  await page.evaluate(() => (window as any).__testEmitMode("mode.dollhouse"));
  await expect(occupancyFooter).toBeVisible();
  const dockBox = (await page.locator(".viewer-control-dock").boundingBox())!;
  expect(dockBox.x).toBe(10);
  await expect(page.locator(".viewer-control-dock")).toHaveCSS(
    "padding-bottom",
    "10px",
  );
  const filterBox = (await occupancyFooter.boundingBox())!;
  const creditBox = (await page.getByLabel("Platform credit").boundingBox())!;
  const separatedHorizontally = dockBox.x + dockBox.width < filterBox.x;
  if (separatedHorizontally)
    expect(
      Math.abs(dockBox.y + dockBox.height - (filterBox.y + filterBox.height)),
    ).toBeLessThanOrEqual(8);
  else
    expect(filterBox.y + filterBox.height).toBeLessThanOrEqual(dockBox.y - 8);
  expect(
    separatedHorizontally || filterBox.y + filterBox.height <= dockBox.y - 8,
  ).toBe(true);
  expect(filterBox.x + filterBox.width).toBeLessThan(creditBox.x);
  expect(
    Math.abs(dockBox.y + dockBox.height - (creditBox.y + creditBox.height)),
  ).toBeLessThanOrEqual(8);
  const poseBeforeNavigator = await page.evaluate(() => ({
    ...(window as any).__testPose,
    position: { ...(window as any).__testPose.position },
    rotation: { ...(window as any).__testPose.rotation },
  }));
  const frameBeforeNavigator = (await frame.boundingBox())!;
  await expect(
    page.getByRole("button", { name: "Ask ConnectLabs" }),
  ).toHaveCount(0);
  const lifecycleBefore = await page.evaluate(() => [
    ...(window as any).__testLifecycle,
  ]);
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const navigator = page.getByRole("complementary", { name: "Spaces" });
  await expect(navigator).toBeVisible();
  const frameWithNavigator = (await frame.boundingBox())!;
  expect(frameWithNavigator.width).toBe(frameBeforeNavigator.width);
  expect(frameWithNavigator.height).toBe(frameBeforeNavigator.height);
  const navigatorBox = (await navigator.boundingBox())!;
  expect(navigatorBox.width).toBeGreaterThanOrEqual(359.9);
  expect(navigatorBox.width).toBeLessThanOrEqual(460);
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute("src", source!);
  expect(await page.evaluate(() => (window as any).__testPose)).toEqual(
    poseBeforeNavigator,
  );
  expect(
    await page.evaluate(() => [...(window as any).__testLifecycle]),
  ).toEqual(lifecycleBefore);
  await expect(page.locator(".room-label-layer")).toHaveCount(0);
  await navigator.getByRole("button", { name: "Close Spaces" }).click();
  await expect(navigator).toBeHidden();
  const frameAfterNavigator = (await frame.boundingBox())!;
  expect(frameAfterNavigator.width).toBe(frameBeforeNavigator.width);
  expect(frameAfterNavigator.height).toBe(frameBeforeNavigator.height);
  expect(await page.evaluate(() => (window as any).__testPose)).toEqual(
    poseBeforeNavigator,
  );
  await page.getByRole("button", { name: "Open Full View" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__fullViewRequests))
    .toBe(1);
  expect(
    await occupancyFooter.evaluate((node) =>
      document.fullscreenElement?.contains(node),
    ),
  ).toBe(true);
  await page.evaluate(() => (window as any).__testEmitMode("mode.inside"));
  await expect(occupancyFooter).toBeHidden();
  await page.evaluate(() => (window as any).__testEmitMode("mode.floorplan"));
  await expect(occupancyFooter).toBeVisible();
  await page.getByRole("button", { name: "Exit Full View" }).click();
  await expect(
    page.getByRole("button", { name: "Open Full View" }),
  ).toBeVisible();
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute("src", source!);
});

test("mobile Spaces bottom sheet preserves the viewer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = await workspace(page);
  data.scans.push({
    id: "scan-mobile-overlay",
    building_id: "b1",
    name: "Mobile overlay scan",
    model_id: "abcdefghijk",
    original_url: "https://my.matterport.com/show/?m=abcdefghijk",
  });
  data.scan_floors.push({ scan_id: "scan-mobile-overlay", floor_id: "f3" });
  await mockMatterport(page);
  await page.goto("/editor");

  const frame = page.locator(".viewer-frame iframe");
  await expect(frame).toBeVisible();
  const source = await frame.getAttribute("src");
  const frameBefore = (await frame.boundingBox())!;
  await expect(
    page.getByRole("button", { name: "Ask ConnectLabs" }),
  ).toHaveCount(0);

  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const navigator = page.getByRole("complementary", { name: "Spaces" });
  await expect(navigator).toBeVisible();
  const frameOpen = (await frame.boundingBox())!;
  expect(frameOpen.width).toBe(frameBefore.width);
  expect(frameOpen.height).toBe(frameBefore.height);
  const sheet = (await navigator.boundingBox())!;
  expect(sheet.width).toBe(370);
  expect(sheet.x).toBe(10);
  expect(sheet.y).toBeGreaterThan(0);
  await navigator.getByRole("button", { name: "Close Spaces" }).click();
  await expect(navigator).toBeHidden();

  const frameAfter = (await frame.boundingBox())!;
  expect(frameAfter.width).toBe(frameBefore.width);
  expect(frameAfter.height).toBe(frameBefore.height);
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute("src", source!);
});
test("another account cannot manage buildings outside its workspace", async ({
  page,
}) => {
  await workspace(page, true);
  await page.goto("/buildings");
  await expect(
    page.getByRole("button", { name: "Test Building", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Edit", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Delete", exact: true }),
  ).toHaveCount(0);
  await page.goto("/floors");
  await expect(
    page.getByRole("button", { name: "Add Floor", exact: true }),
  ).toHaveCount(0);
});
test("spaces, companies, and company assignments use persistent forms", async ({
  page,
}) => {
  const data = await workspace(page);
  await page.goto("/spaces");
  await page
    .getByRole("button", { name: "Add space", exact: true })
    .first()
    .click();
  await page.getByLabel("Space name").fill("Office A-301");
  await page.getByLabel("Office number").fill("A-301");
  await chooseSpaceOption(page.getByRole("dialog"), "Category", "Office");
  await chooseSpaceOption(page.getByRole("dialog"), "Space type", "Office");
  await page
    .getByRole("dialog")
    .getByLabel("Floor", { exact: false })
    .selectOption("f3");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("button", { name: "Office A-301", exact: true }),
  ).toBeVisible();
  expect(data.spaces[0].floor_id).toBe("f3");
  await page.goto("/companies");
  await page
    .getByRole("button", { name: "Add company", exact: true })
    .first()
    .click();
  await page.getByLabel("Company name").fill("Test Tenant");
  await page.getByLabel("Contact email").fill("tenant@example.test");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Test Tenant", exact: true }).click();
  await page
    .getByRole("button", { name: "Assign company", exact: true })
    .click();
  await page
    .getByLabel("Space", { exact: false })
    .selectOption(String(data.spaces[0].id));
  await page
    .getByRole("dialog")
    .locator("select[name=company_id]")
    .selectOption(String(data.companies[0].id));
  await page.getByRole("button", { name: "Save changes" }).click();
  expect(data.occupancies).toHaveLength(1);
});
test("dashboard has no serious accessibility violations", async ({ page }) => {
  const { default: AxeBuilder } = await import("@axe-core/playwright");
  await workspace(page);
  await page.goto("/editor");
  await expect(
    page.getByRole("heading", { name: "Your space, connected." }),
  ).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(
    results.violations.filter((v) =>
      ["serious", "critical"].includes(v.impact || ""),
    ),
  ).toEqual([]);
});

test("email/password sign-in reaches the protected workspace", async ({
  page,
}) => {
  await workspace(page, false, false);
  await page.goto("/editor");
  await page.getByLabel("Email address").fill("owner@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your space, connected." }),
  ).toBeVisible();
});
test("editing and confirmed deletion update the building library", async ({
  page,
}) => {
  await workspace(page);
  await page.goto("/buildings");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Building name").fill("Renamed building");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(
    page.getByRole("button", { name: "Renamed building", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Renamed building", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Renamed building", exact: true }),
  ).toHaveCount(0);
});

test("password recovery returns to the dashboard after updating", async ({
  page,
}) => {
  await workspace(page);
  await page.goto("/auth/recovery");
  await expect(
    page.getByRole("heading", { name: "Choose a new password" }),
  ).toBeVisible();
  await page
    .getByLabel("Password", { exact: true })
    .fill("updated-test-password");
  await page
    .getByRole("button", { name: "Save password", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your space, connected." }),
  ).toBeVisible();
  await expect(page).toHaveURL(
    new URL("/editor", test.info().project.use.baseURL).href,
  );
});

test("registration opens the workspace without an email confirmation screen", async ({
  page,
}) => {
  await workspace(page, false, false);
  await page.route("**/auth/v1/signup**", (route) =>
    route.fulfill({
      json: {
        access_token: "test-access",
        refresh_token: "test-refresh",
        expires_in: 3600,
        token_type: "bearer",
        user,
      },
    }),
  );
  await page.goto("/editor");
  await expect(
    page.getByRole("button", { name: "Resend confirmation email" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email address").fill("new-owner@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your space, connected." }),
  ).toBeVisible();
});

test("settings has one Superadmin account type without role management", async ({
  page,
}) => {
  await workspace(page);
  await page.goto("/settings");
  await expect(
    page.getByRole("heading", { name: "Superadmin profile" }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Role", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Building access" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save member" })).toHaveCount(
    0,
  );
  await expect(page.locator(".account-access")).toContainText("Superadmin");
});

// These API/SDK fixtures test application wiring. Live-model verification is separate.
async function unifiedFixture(page: Page) {
  const data = await workspace(page);
  data.scans.push({
    id: "saved",
    building_id: "b1",
    name: "905 Pearl Park",
    model_id: "dAEG5d4UhFo",
    original_url: "https://my.matterport.com/show/?m=dAEG5d4UhFo",
  });
  data.scan_floors.push({ scan_id: "saved", floor_id: "f3" });
  data.blueprints.push({
    id: "pearl-l7-blueprint",
    building_id: "b1",
    scan_id: "saved",
    source_key: "pearl-l7",
    asset_path: "/blueprints/pearl-l7.webp",
    width: 3024,
    height: 2160,
  });
  await mockMatterport(page);
  return data;
}

test("Back to Equipment returns to both Editor equipment lists", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const data = await unifiedFixture(page);
  data.equipment.push({
    id: "spectrometer",
    building_id: "b1",
    floor_id: "f3",
    scan_id: "saved",
    model_id: "dAEG5d4UhFo",
    matterport_tag_id: "native-spectrometer",
    name: "Spectrometer",
    position_x: 4,
    position_y: 5,
    position_z: 6,
    review_status: "Approved",
    visible: true,
  });

  await page.goto("/editor");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-equipment-back-retained", "true"),
  );
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const panel = page.getByRole("complementary", {
    name: "Spaces",
    exact: true,
  });
  const equipmentTab = panel.getByRole("button", {
    name: "Equipment",
    exact: true,
  });
  await equipmentTab.click();
  const search = panel.getByRole("textbox", {
    name: "Search room, space or company",
  });
  await search.fill("spectro");
  const equipment = panel.getByRole("button", { name: "Spectrometer" });
  await equipment.click();
  const card = page.getByRole("article", {
    name: "Equipment details: Spectrometer",
  });
  const back = card.getByRole("button", {
    name: "Back to Equipment",
    exact: true,
  });
  await back.click({ timeout: 6000 });
  await expect(card).toHaveCount(0);
  await expect(equipmentTab).toBeFocused();
  await expect(equipmentTab).toHaveAttribute("aria-pressed", "true");
  await expect(search).toHaveValue("spectro");
  await expect(equipment).toBeVisible();

  await openAccountAction(page, "Manage equipment, publishing and details.");
  const management = page.getByRole("dialog", { name: "Equipment Management" });
  const managementSearch = management.getByRole("searchbox", {
    name: "Search equipment",
  });
  await managementSearch.fill("spectro");
  await management
    .getByRole("button", { name: "Equipment details: Spectrometer" })
    .click();
  await management.getByRole("button", { name: "View in 3D" }).click();
  await expect(management).toBeHidden();
  await back.click({ timeout: 6000 });
  await expect(card).toHaveCount(0);
  await expect(
    management.getByRole("heading", { name: "Spectrometer" }),
  ).toBeVisible();
  await management.getByRole("button", { name: "All Equipment" }).click();
  await expect(managementSearch).toHaveValue("spectro");
  await expect(frame).toHaveAttribute("data-equipment-back-retained", "true");
});

test("the Admin edits Amenities Tour stops and opens viewpoint capture without reloading the viewer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const data = await unifiedFixture(page);
  data.buildings[0].public_published = true;
  data.floors[0].public_published = true;
  data.scans[0].guided_amenity_space_ids = null;
  const readyId = "22222222-2222-4222-8222-222222222222";
  const missingId = "33333333-3333-4333-8333-333333333333";
  for (const [id, office_number, name] of [
    [readyId, "C-1", "Break Room"],
    [missingId, "C-7", "Wellness"],
  ]) {
    data.spaces.push({
      id,
      name,
      office_number,
      building_id: "b1",
      floor_id: "f3",
      category: "Amenities",
      public_published: true,
    });
  }
  data.room_viewpoints.push({
    id: "break-room-viewpoint",
    building_id: "b1",
    scan_id: "saved",
    model_id: "dAEG5d4UhFo",
    space_id: readyId,
    sweep_id: "sweep-1",
    position_x: 4,
    position_y: 5,
    position_z: 6,
    rotation_x: 0,
    rotation_y: 0,
  });

  const toolbar = page.locator(".viewer-control-dock");
  const guidedTours = page.getByRole("dialog", {
    name: "Guided tours",
    exact: true,
  });
  const editor = page.getByRole("dialog", {
    name: "Edit guided tour",
    exact: true,
  });
  const frame = page.locator(".viewer-frame > iframe");
  const connection = page.getByTestId("matterport-connection");
  const currentStops = editor.getByRole("region", { name: "Tour stop order" });
  const pending = editor.getByRole("region", {
    name: "Amenities that need a viewpoint",
  });
  const setViewpoint = pending.getByRole("button", {
    name: "Set Space Viewpoint · C-7 · Wellness",
    exact: true,
  });
  const save = editor.getByRole("button", { name: "Save Changes" });
  async function openEditor() {
    if (!(await guidedTours.isVisible()))
      await toolbar.getByRole("button", { name: "Guided tours" }).click();
    await guidedTours.getByRole("button", { name: "Edit guided tour" }).click();
    await expect(editor).toBeVisible();
  }
  async function saveStops(ids: string[], previousFilter: string) {
    const request = page.waitForRequest(
      (entry) =>
        new URL(entry.url()).pathname.endsWith("/rest/v1/spatial_scans") &&
        entry.method() === "PATCH",
    );
    await save.click();
    const update = await request;
    expect(update.postDataJSON()).toEqual({ guided_amenity_space_ids: ids });
    expect(Object.fromEntries(new URL(update.url()).searchParams)).toEqual({
      id: "eq.saved",
      building_id: "eq.b1",
      model_id: "eq.dAEG5d4UhFo",
      guided_amenity_space_ids: previousFilter,
      select: "id",
    });
    await expect(editor).toBeHidden();
    expect(data.scans[0].guided_amenity_space_ids).toEqual(ids);
  }

  await page.goto("/editor");
  await expect(connection).toHaveText("SDK connected");
  await frame.evaluate((node) => node.setAttribute("data-tour-test", "ready"));
  await openEditor();
  await expect(currentStops).toContainText("C-1 · Break Room");
  await expect(setViewpoint).toBeEnabled();
  await currentStops.getByRole("button", { name: /Remove C-1/ }).click();
  await expect(currentStops).toContainText("No tour stops selected.");
  await expect(setViewpoint).toBeDisabled();
  await saveStops([], "is.null");
  await expect(frame).toHaveAttribute("data-tour-test", "ready");

  await page.reload();
  await expect(connection).toHaveText("SDK connected");
  await frame.evaluate((node) =>
    node.setAttribute("data-tour-test", "reloaded"),
  );
  await openEditor();
  await expect(currentStops).toContainText("No tour stops selected.");
  await editor
    .getByRole("region", { name: "Available amenities" })
    .getByRole("button", { name: /Add C-1/ })
    .click();
  await expect(currentStops).toContainText("C-1 · Break Room");
  await saveStops([readyId], "eq.{}");
  await expect(frame).toHaveAttribute("data-tour-test", "reloaded");

  await openEditor();
  await setViewpoint.click();
  await expect(editor).toBeHidden();
  await expect(
    page.getByRole("region", { name: "Set Space Viewpoint", exact: true }),
  ).toContainText("C-7");
  await expect(frame).toHaveAttribute("data-tour-test", "reloaded");
});

test("the Admin edits Equipment Tour stops independently of Amenities Tour", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const data = await unifiedFixture(page);
  data.buildings[0].public_published = true;
  data.floors[0].public_published = true;
  const scan = data.scans[0];
  scan.guided_amenity_space_ids = [];
  scan.guided_equipment_ids = null;
  const equipment = {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Flow Cytometer",
    building_id: "b1",
    floor_id: "f3",
    scan_id: scan.id,
    model_id: scan.model_id,
    matterport_tag_id: "native-cytometer-tag",
    review_status: "Approved",
    public_published: true,
    position_x: 4,
    position_y: 5,
    position_z: 6,
  };
  data.equipment.push(equipment, {
    ...equipment,
    id: "55555555-5555-4555-8555-555555555555",
    name: "Unreviewed Analyzer",
    matterport_tag_id: "native-analyzer-tag",
    review_status: "Pending",
    public_published: false,
  });

  const guidedTours = page.getByRole("dialog", {
    name: "Guided tours",
    exact: true,
  });
  const tourType = guidedTours.getByRole("combobox", { name: "Tour type" });
  const equipmentOption = tourType.locator('option[value="equipment"]');
  const editor = page.getByRole("dialog", {
    name: "Edit guided tour",
    exact: true,
  });
  const stops = editor.getByRole("region", { name: "Tour stop order" });
  const edit = guidedTours.getByRole("button", { name: "Edit guided tour" });

  async function openEquipmentTour() {
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await page
      .locator(".viewer-control-dock")
      .getByRole("button", { name: "Guided tours" })
      .click();
    await tourType.selectOption("equipment");
  }

  async function saveEquipmentStops(ids: string[], previousFilter: string) {
    const request = page.waitForRequest(
      (entry) =>
        new URL(entry.url()).pathname.endsWith("/rest/v1/spatial_scans") &&
        entry.method() === "PATCH",
    );
    await editor.getByRole("button", { name: "Save Changes" }).click();
    const update = await request;
    expect(update.postDataJSON()).toEqual({ guided_equipment_ids: ids });
    expect(Object.fromEntries(new URL(update.url()).searchParams)).toEqual({
      id: "eq.saved",
      building_id: "eq.b1",
      model_id: "eq.dAEG5d4UhFo",
      guided_equipment_ids: previousFilter,
      select: "id",
    });
    await expect(editor).toBeHidden();
    await expect(tourType).toHaveValue("equipment");
    expect(scan.guided_equipment_ids).toEqual(ids);
    expect(scan.guided_amenity_space_ids).toEqual([]);
  }

  await page.goto("/editor");
  await openEquipmentTour();
  await expect(equipmentOption).toHaveText("Equipment Tour (1 stop)");
  await edit.click();
  await expect(
    editor.getByRole("heading", { name: "Equipment Tour" }),
  ).toBeVisible();
  await expect(stops).toContainText("Flow Cytometer");
  await expect(stops).not.toContainText("Unreviewed Analyzer");
  await stops.getByRole("button", { name: "Remove Flow Cytometer" }).click();
  await expect(stops).toContainText("No tour stops selected.");
  await saveEquipmentStops([], "is.null");
  await expect(equipmentOption).toHaveText("Equipment Tour (0 stops)");

  await page.reload();
  await openEquipmentTour();
  await expect(equipmentOption).toHaveText("Equipment Tour (0 stops)");
  await edit.click();
  await expect(stops).toContainText("No tour stops selected.");
  await editor.getByRole("button", { name: "Add Flow Cytometer" }).click();
  await expect(stops).toContainText("Flow Cytometer");
  await saveEquipmentStops([equipment.id], "eq.{}");
  await expect(equipmentOption).toHaveText("Equipment Tour (1 stop)");
});

for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const) {
  test(`workspace logo reloads the current page at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await unifiedFixture(page);
    await page.goto("/editor?source=logo#viewer");

    const logo = page.getByRole("button", { name: "Reload workspace" });
    await expect(logo).toBeVisible();
    const navigation = page.waitForEvent(
      "framenavigated",
      (frame) => frame === page.mainFrame(),
    );
    await logo.click();
    await navigation;

    await expect(page).toHaveURL(/\/editor\?source=logo#viewer$/);
    await expect(logo).toBeVisible();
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
  });

  test(`admin viewer keeps warm controls, independent filters and owner tools at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.addInitScript(() => {
      localStorage.setItem("connectlabs-theme", "light");
      const fixture = window as any;
      fixture.__testEnableCameraRotate = true;
      fixture.__testSweeps = [
        {
          id: "sweep-1",
          sid: "sweep-1",
          enabled: true,
          position: { x: 4, y: 5, z: 6 },
        },
        {
          id: "lab-sweep",
          sid: "lab-sweep",
          enabled: true,
          position: { x: 8, y: 5, z: 6 },
        },
      ];
      fixture.__testNativeTags = [
        {
          id: "native-spectrometer",
          label: "Spectrometer",
          anchorPosition: { x: 12, y: 5, z: 6 },
        },
      ];
    });
    const data = await unifiedFixture(page);
    const layoutRooms = JSON.parse(
      readFileSync("src/lib/pearl-l7.json", "utf8"),
    ).rooms as {
      room_number: string;
      key: string;
      points: number[][];
    }[];
    const selectedRooms = [
      {
        id: "available-lab",
        number: "L-30",
        name: "Laser Lab",
        category: "Lab",
        type: "Core Lab",
        status: "Available",
      },
      {
        id: "occupied-lab",
        number: "L-27",
        name: "Imaging Lab",
        category: "Lab",
        type: "Core Lab",
        status: "Occupied",
      },
      {
        id: "available-office",
        number: "O-1",
        name: "Team Office",
        category: "Office",
        type: "Office",
        status: "Available",
      },
      {
        id: "amenity",
        number: "C-1",
        name: "Break Room",
        category: "Common",
        type: "Conference",
        status: "Common",
      },
    ];
    for (const [index, room] of selectedRooms.entries()) {
      data.spaces.push({
        id: room.id,
        building_id: "b1",
        floor_id: "f3",
        name: room.name,
        office_number: room.number,
        category: room.category,
        type: room.type,
        status: room.status,
      });
      data.markers.push({
        id: `marker-${room.id}`,
        building_id: "b1",
        scan_id: "saved",
        space_id: room.id,
        title: room.number,
        visible: true,
        position_x: 6 + index * 2,
        position_y: 5,
        position_z: 6,
      });
      const source = layoutRooms.find(
        (item) => item.room_number === room.number,
      );
      if (source)
        data.room_polygons.push({
          id: `polygon-${room.id}`,
          blueprint_id: data.blueprints[0].id,
          building_id: "b1",
          source_room_key: source.key,
          room_number: room.number,
          points: source.points,
          approved: true,
          rentable: true,
          space_id: room.id,
          revision: 1,
        });
    }
    data.room_viewpoints.push({
      id: "lab-viewpoint",
      building_id: "b1",
      scan_id: "saved",
      model_id: "dAEG5d4UhFo",
      space_id: "available-lab",
      sweep_id: "lab-sweep",
      position_x: 8,
      position_y: 5,
      position_z: 6,
      rotation_x: 3,
      rotation_y: -15,
    });
    data.equipment.push({
      id: "spectrometer",
      building_id: "b1",
      floor_id: "f3",
      scan_id: "saved",
      model_id: "dAEG5d4UhFo",
      space_id: "available-lab",
      matterport_tag_id: "native-spectrometer",
      name: "Spectrometer",
      review_status: "Approved",
      visible: true,
      position_x: 12,
      position_y: 5,
      position_z: 6,
    });
    const before = JSON.stringify(data);
    const screenshotDirectory = process.env.ADMIN_PARITY_SCREENSHOTS;
    if (screenshotDirectory) {
      const reception = readFileSync(
        "public/images/responsive/reception-1440.webp",
      ).toString("base64");
      await page.route("https://my.matterport.com/**", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: `<body style="margin:0"><img id="viewer-reception" alt="" style="display:block;width:100vw;height:100vh;object-fit:cover;object-position:${width < 640 ? "96% center" : "center"}" src="data:image/webp;base64,${reception}"></body>`,
        }),
      );
    }

    await page.goto("/editor");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const frame = page.locator(".viewer-frame > iframe");
    await frame.evaluate((node) =>
      node.setAttribute("data-admin-parity", "retained"),
    );
    const controls = page.getByRole("navigation", {
      name: "Workspace view",
      exact: true,
    });
    const search = controls.getByRole("button", {
      name: "Search spaces",
      exact: true,
    });
    const panel = page.getByRole("complementary", {
      name: "Spaces",
      exact: true,
    });
    const tools = page.getByRole("button", {
      name: "Open viewer tools",
      exact: true,
    });
    if (width < 640) {
      const header = page.locator(".connect-header");
      const logo = header.getByRole("img", {
        name: "Connect Labs by Wexford",
      });
      const credit = header.getByRole("img", { name: "NavMe", exact: true });
      const language = header.getByRole("combobox", { name: "Language" });
      const theme = header.getByRole("button", { name: "Switch to dark mode" });
      const edit = header.getByRole("button", {
        name: "Edit spaces",
        exact: true,
      });
      const account = header.getByRole("button", {
        name: "Admin: Profile and account",
        exact: true,
      });
      await expect(account.getByText("Admin", { exact: true })).toBeVisible();
      await expect(tools).toBeVisible();
      await expect(page.locator(".viewer-control-dock")).toBeHidden();
      await expect
        .poll(async () => {
          const headerBox = (await header.boundingBox())!;
          const logoBox = (await logo.boundingBox())!;
          const creditBox = (await credit.boundingBox())!;
          const languageBox = (await language.boundingBox())!;
          const themeBox = (await theme.boundingBox())!;
          const editBox = (await edit.boundingBox())!;
          const accountBox = (await account.boundingBox())!;
          const switchBox = (await controls.boundingBox())!;
          const toolsBox = (await tools.boundingBox())!;
          return (
            logoBox.x + logoBox.width <= creditBox.x &&
            logoBox.y + logoBox.height <= editBox.y &&
            creditBox.y + creditBox.height <= accountBox.y &&
            languageBox.x < themeBox.x &&
            themeBox.x + themeBox.width <= editBox.x &&
            editBox.x + editBox.width <= accountBox.x &&
            switchBox.y >= headerBox.y + headerBox.height &&
            switchBox.x + switchBox.width >= width - 24 &&
            toolsBox.y >= switchBox.y + switchBox.height &&
            toolsBox.x + toolsBox.width >= width - 24
          );
        })
        .toBe(true);
      const enquiries = page.getByRole("button", {
        name: "Ask Craig",
        exact: true,
      });
      await expect(enquiries).toBeVisible();
      const enquiryButton = (await enquiries.boundingBox())!;
      expect(enquiryButton.x + enquiryButton.width).toBeGreaterThanOrEqual(
        width - 24,
      );
      expect(enquiryButton.y + enquiryButton.height).toBeGreaterThanOrEqual(
        height - 72,
      );
      expect(enquiryButton.y + enquiryButton.height).toBeLessThanOrEqual(
        height - 64,
      );
      if (screenshotDirectory) {
        await frame
          .contentFrame()
          .locator("#viewer-reception")
          .evaluate((node) => (node as HTMLImageElement).decode());
        await page.screenshot({
          path: `${screenshotDirectory}/admin-mobile-${width}.png`,
        });
      }
      await enquiries.click();
      const inbox = page.getByRole("dialog", {
        name: "Enquiries",
        exact: true,
      });
      await expect(inbox).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(inbox).toHaveCount(0);
      await expect(enquiries).toBeFocused();
      await tools.click();
    } else {
      await expect(
        page.getByRole("button", { name: "Ask Craig", exact: true }),
      ).toHaveCount(0);
    }
    const toolbar = page.locator(".viewer-control-dock");
    const walkthrough = toolbar.getByRole("button", {
      name: "Walkthrough",
      exact: true,
    });
    const viewerFloorPlan = toolbar.getByRole("button", {
      name: "View Floor Plan",
      exact: true,
    });
    await viewerFloorPlan.click();
    await expect(viewerFloorPlan).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".blueprint-canvas")).toBeHidden();
    await walkthrough.click();
    await expect(walkthrough).toHaveAttribute("aria-pressed", "true");
    await expect(walkthrough).toHaveCSS(
      "background-color",
      "rgb(255, 240, 228)",
    );
    await expect(
      toolbar.getByRole("button", { name: "Accessibility", exact: true }),
    ).toBeVisible();
    await expect(
      toolbar.getByRole("button", { name: "Guided tours", exact: true }),
    ).toBeVisible();
    await expect(
      toolbar.getByRole("button", { name: "Reload 3D view", exact: true }),
    ).toBeVisible();
    if (screenshotDirectory) {
      await frame
        .contentFrame()
        .locator("#viewer-reception")
        .evaluate((node) => (node as HTMLImageElement).decode());
      await page.screenshot({
        path: `${screenshotDirectory}/admin-toolbar-${width}.png`,
      });
    }
    if (width < 640)
      await page
        .getByRole("button", { name: "Close viewer tools", exact: true })
        .click();

    await search.click();
    if (width >= 640) {
      const searchBox = await panel.boundingBox();
      const dockBox = await toolbar.boundingBox();
      expect(searchBox).not.toBeNull();
      expect(dockBox).not.toBeNull();
      expect(searchBox!.y + searchBox!.height).toBeLessThanOrEqual(dockBox!.y);
    }
    const type = panel.getByRole("combobox", {
      name: "Space type",
      exact: true,
    });
    const occupancy = panel.getByRole("combobox", {
      name: "Occupancy status",
      exact: true,
    });
    const keyword = panel.getByRole("textbox", {
      name: "Search room, space or company",
    });
    const spacesTab = panel.locator('[data-content-filter="spaces"]');
    const equipmentTab = panel.locator('[data-content-filter="equipment"]');
    const cards = panel.locator(".spaces-navigator-list > li[data-space-id]");
    const listIds = () =>
      cards.evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("data-space-id")).sort(),
      );
    const tagLabels = () =>
      page.evaluate(() =>
        [...((window as any).__testTags as Map<string, { label: string }>)]
          .filter(([id]) => id !== "native-spectrometer")
          .map(([, tag]) => tag.label.split(" · ")[0])
          .sort(),
      );
    await expect(type.locator("option").first()).toHaveText("All spaces");
    await expect(occupancy.locator("option").first()).toHaveText(
      "All statuses",
    );
    await expect(keyword).toBeVisible();
    await expect(spacesTab).toHaveCSS("background-color", "rgb(255, 240, 228)");
    await occupancy.selectOption("Available");
    await type.selectOption({ label: "Labs" });
    expect(await listIds()).toEqual(["available-lab"]);
    await expect.poll(tagLabels).toEqual(["L-30"]);
    await type.selectOption({ label: "Offices" });
    await expect(occupancy).toHaveValue("Available");
    expect(await listIds()).toEqual(["available-office"]);
    await expect.poll(tagLabels).toEqual(["O-1"]);
    await type.selectOption({ label: "Amenities" });
    await expect(occupancy).toHaveCount(0);
    expect(await listIds()).toEqual(["amenity"]);
    await type.selectOption({ label: "Labs" });
    await expect(occupancy).toHaveValue("Available");
    await keyword.fill("Not a room");
    await expect(cards).toHaveCount(0);
    await keyword.fill("");
    await expect(cards).toHaveCount(1);
    await equipmentTab.click();
    await expect(equipmentTab).toHaveCSS(
      "background-color",
      "rgb(255, 240, 228)",
    );
    await expect(panel.locator(".native-equipment-select")).toContainText(
      "Spectrometer",
    );
    await spacesTab.click();
    await expect(spacesTab).toHaveCSS("background-color", "rgb(255, 240, 228)");
    await expect(type).toHaveValue("Lab");
    await expect(occupancy).toHaveValue("Available");
    if (screenshotDirectory)
      await page.screenshot({
        path: `${screenshotDirectory}/admin-search-${width}.png`,
      });

    await openSpaceEditor(page, "Laser Lab");
    const form = page.locator(".owner-space-form");
    await expect(form).toBeVisible();
    await expect(form.getByLabel("Space number", { exact: true })).toHaveValue(
      "L-30",
    );
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
    await controls.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.locator(".blueprint-canvas")).toBeVisible();
    const firstMapped = layoutRooms.find(
      (room) => room.room_number === "L-30",
    )!;
    const secondMapped = layoutRooms.find(
      (room) => room.room_number === "L-27",
    )!;
    const availablePolygon = page.locator(
      `[data-room-key="${firstMapped.key}"]`,
    );
    const occupiedPolygon = page.locator(
      `[data-room-key="${secondMapped.key}"]`,
    );
    const mapFilters = page
      .locator(".blueprint-workspace")
      .getByRole("navigation", {
        name: "Occupancy filters",
      });
    const mapFilter = (name: string) =>
      mapFilters.getByRole("button", { name, exact: true });

    await expect(panel).toBeHidden();
    await expect(mapFilters.getByRole("button")).toHaveText([
      "All Spaces",
      "Occupied",
      "Available",
      "Reserved",
      "Amenities",
    ]);
    await expect(mapFilters).toBeInViewport();
    await expect(mapFilter("Available")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(occupiedPolygon).toHaveAttribute("opacity", "0.16");
    await mapFilter("Occupied").click();
    await expect(occupiedPolygon).toHaveAttribute("opacity", "1");
    await expect(availablePolygon).toHaveAttribute("opacity", "0.16");

    await search.click();
    await expect(occupancy).toHaveValue("Occupied");
    await type.selectOption({ label: "Amenities" });
    await expect(occupancy).toHaveCount(0);
    await expect(mapFilter("Amenities")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(mapFilters).toBeInViewport();
    await mapFilter("Available").click();
    await expect(occupancy).toHaveValue("Available");
    await type.selectOption({ label: "Labs" });
    await search.click();
    await expect(panel).toBeHidden();
    await expect(mapFilter("Available")).toBeVisible();
    await expect(availablePolygon).toHaveAttribute("opacity", "1");
    await expect(occupiedPolygon).toHaveAttribute("opacity", "0.16");

    await page.clock.install();
    await availablePolygon.click();
    if (width < 640)
      await page
        .getByRole("button", { name: "L-30 · Space details", exact: true })
        .click();
    await page
      .getByRole("button", {
        name: /^(Go to (Room|Space) in 3D|Take Me There)$/i,
      })
      .click();
    await page.clock.runFor(32_000);
    const rotation = await readLookAroundCalls(page);
    expect(rotation.reduce((sum, turn) => sum + turn.horizontal, 0)).toBe(360);
    expect(
      rotation.every(
        (turn) => turn.sweep === "lab-sweep" && turn.vertical === 0,
      ),
    ).toBe(true);
    await expect(frame).toHaveAttribute("data-admin-parity", "retained");
    await expect(mapFilters).toBeHidden();
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    expect(JSON.stringify(data)).toBe(before);
    if (screenshotDirectory)
      await page.screenshot({
        path: testInfo.outputPath(`admin-arrived-${width}.png`),
      });
  });
}

test("admin sign-out cleans up the connected viewer and returns to experience", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as any).__testStrictDisconnect = true;
  });
  await unifiedFixture(page);
  await page.goto("/editor");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page
    .getByRole("button", { name: "Admin: Profile and account", exact: true })
    .click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/experience$/);
  await expect(
    page.getByRole("link", { name: "Admin", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Something interrupted your workspace"),
  ).toHaveCount(0);
  const lifecycle = await page.evaluate(
    () => (window as any).__testLifecycle as string[],
  );
  expect(lifecycle.filter((event) => event === "off")).toHaveLength(2);
  expect(lifecycle.at(-1)).toBe("disconnect");
  expect(
    await page.evaluate(
      (key) => localStorage.getItem(key),
      supabaseAuthStorageKey,
    ),
  ).toBeNull();
});

for (const { width, height } of [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
])
  test(`admin immersive viewport at ${width}x${height} retains editing and one iframe`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const data = await unifiedFixture(page);
    data.spaces.push({
      id: "immersive-room",
      building_id: "b1",
      floor_id: "f3",
      office_number: "L-15",
      name: "L-15",
      category: "Lab",
      type: "Private office",
      status: "Occupied",
    });
    const writes: string[] = [];
    page.on("request", (request) => {
      if (
        request.url().includes("/rest/v1/") &&
        !new URL(request.url()).pathname.endsWith(
          "/rpc/spatial_workspace_access",
        ) &&
        ["POST", "PATCH", "DELETE"].includes(request.method())
      )
        writes.push(request.url());
    });
    await page.goto("/editor");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const frame = page.locator(".viewer-frame iframe");
    const bounds = { x: 0, y: 0, width, height };
    const source = await frame.getAttribute("src");
    await frame.evaluate((node) =>
      node.setAttribute("data-admin-retained", "true"),
    );
    expect(await frame.boundingBox()).toEqual(bounds);
    expect(await page.locator(".workspace-stage").boundingBox()).toEqual(
      bounds,
    );
    const header = page.locator(".connect-header");
    await expect(header).toHaveCSS("position", "absolute");
    await expect(header).toHaveCSS("background-color", "rgb(255, 255, 255)");
    const controls = page.getByRole("navigation", {
      name: "Workspace view",
      exact: true,
    });
    const edit = page.getByRole("button", { name: "Edit spaces", exact: true });
    const viewGap = width < 640 ? 10 : 12;
    await expect
      .poll(async () => {
        const head = (await header.boundingBox())!;
        const tools = (await controls.boundingBox())!;
        return tools.y - head.y - head.height;
      })
      .toBeGreaterThanOrEqual(viewGap);
    const head = (await header.boundingBox())!;
    const tools = (await controls.boundingBox())!;
    const action = (await edit.boundingBox())!;
    expect(tools.y - head.y - head.height).toBeLessThan(viewGap + 2);
    expect(action.y).toBeGreaterThanOrEqual(head.y);
    expect(action.y + action.height).toBeLessThanOrEqual(head.y + head.height);
    expect(tools.x + tools.width).toBeGreaterThanOrEqual(width - 24);
    const mobileTools = page.getByRole("button", {
      name: "Open viewer tools",
      exact: true,
    });
    if (await mobileTools.isVisible()) await mobileTools.click();
    await page
      .getByRole("button", { name: "Walkthrough", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Walkthrough", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(page.locator(".spaces-navigator")).toHaveAttribute(
      "data-open",
      "true",
    );
    expect(await frame.boundingBox()).toEqual(bounds);
    await page
      .getByRole("button", { name: "Space actions for L-15", exact: true })
      .click();
    await page
      .getByRole("menuitem", { name: "Edit space", exact: true })
      .click();
    await expect(page.locator(".owner-space-form")).toBeVisible();
    expect(await frame.boundingBox()).toEqual(bounds);
    await page.keyboard.press("Escape");
    await edit.click();
    await expect(page.locator(".editor-bar")).toBeVisible();
    expect(await frame.boundingBox()).toEqual(bounds);
    await page
      .getByRole("button", { name: "Finish editing", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Admin: Profile and account", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "ConnectLabs account", exact: true }),
    ).toBeVisible();
    expect(await frame.boundingBox()).toEqual(bounds);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(page.locator(".blueprint-workspace")).toBeVisible();
    const planTools = (await page.locator(".blueprint-tools").boundingBox())!;
    expect(planTools.y).toBeGreaterThanOrEqual(head.y + head.height);
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(frame).toHaveAttribute("data-admin-retained", "true");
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
    expect(writes).toHaveLength(0);
  });

test("assigned company is the marker popup heading and the card fits its content", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  data.spaces.push({
    id: "l33",
    building_id: "b1",
    floor_id: "f3",
    office_number: "L-33",
    name: "L-33",
    status: "Occupied",
    type: "Private office",
  });
  data.companies.push({
    id: "tract-bio",
    building_id: "b1",
    name: "Tract Bio",
    status: "Active",
  });
  data.occupancies.push({
    id: "l33-assignment",
    building_id: "b1",
    space_id: "l33",
    company_id: "tract-bio",
    starts_on: "2020-01-01",
    ends_on: null,
    ended_at: null,
  });
  data.markers.push({
    id: "l33-marker",
    building_id: "b1",
    floor_id: "f3",
    scan_id: "saved",
    space_id: "l33",
    title: "L-33",
    visible: true,
    position_x: 1,
    position_y: 2,
    position_z: 3,
  });
  data.room_viewpoints.push({
    id: "l33-viewpoint",
    building_id: "b1",
    scan_id: "saved",
    space_id: "l33",
    model_id: "dAEG5d4UhFo",
    sweep_id: "sweep-1",
    position_x: 1,
    position_y: 2,
    position_z: 3,
    rotation_x: 0,
    rotation_y: 0,
  });

  await page.goto("/editor");
  await expect
    .poll(() => page.evaluate(() => (window as any).__testTags?.size || 0))
    .toBe(1);
  await page.evaluate(() => {
    const id = [...(window as any).__testTags.keys()][0];
    (window as any).__testEmitClick(id);
  });

  const popup = page.getByRole("region", { name: "Space preview" });
  await expect(popup.locator(".eyebrow")).toHaveText("L-33");
  await expect(
    popup.getByRole("heading", { name: "Tract Bio", exact: true }),
  ).toBeVisible();
  await expect(popup.getByTestId("popup-company")).toHaveCount(0);
  const box = await popup.boundingBox();
  expect(box!.width).toBe(280);
  expect(box!.height).toBeLessThan(230);
});

test("owner manages a central company profile from the 3D workspace", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  await page.goto("/editor");
  await openAccountAction(page, "Companies");
  const manager = page.getByRole("dialog", { name: "Manage Companies" });
  await expect(manager).toBeVisible();
  await manager.getByRole("button", { name: "Add Company" }).click();
  await manager.getByLabel("Company name").fill("Trac Bio");
  await manager.getByLabel("Description").fill("Life science research");
  await manager.getByLabel("Contact email").fill("private@example.test");
  await manager.getByRole("button", { name: "Save company" }).click();
  await expect(
    manager.getByRole("heading", { name: "Trac Bio" }),
  ).toBeVisible();
  expect(data.companies).toHaveLength(1);
  await manager.getByRole("button", { name: "Edit Profile" }).click();
  await manager.getByLabel("Description").fill("Updated research profile");
  await manager.getByRole("button", { name: "Save company" }).click();
  await expect(manager).toContainText("Updated research profile");
  await manager
    .getByRole("textbox", { name: "Search companies" })
    .fill("missing");
  await expect(manager).toContainText("No companies match this search.");
  await manager.getByRole("textbox", { name: "Search companies" }).fill("Trac");
  await expect(manager.getByRole("button", { name: /Trac Bio/ })).toBeVisible();
});

test("company removal stays readable and identifies the assigned room blocker", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  data.spaces.push({
    id: "l29",
    building_id: "b1",
    floor_id: "f3",
    office_number: "L-29",
    name: "L-29",
    status: "Occupied",
    type: "Private office",
  });
  data.companies.push({
    id: "continuum",
    building_id: "b1",
    name: "Continuum",
    status: "Inactive",
    archived_at: null,
  });
  data.occupancies.push({
    id: "continuum-l29",
    building_id: "b1",
    space_id: "l29",
    company_id: "continuum",
    starts_on: "2020-01-01",
    ends_on: null,
    ended_at: null,
  });

  await page.goto("/editor");
  await openAccountAction(page, "Companies");
  const manager = page.getByRole("dialog", { name: "Manage Companies" });
  await manager.getByRole("button", { name: /Continuum/ }).click();
  const remove = manager.getByRole("button", { name: "Remove Company" });
  await expect(remove).toHaveCSS("color", "rgb(255, 255, 255)");
  await remove.click();
  await expect(manager).toContainText(
    "End the assignment for L-29 before removing this company.",
  );
  await expect(
    manager.getByRole("button", { name: "End L-29 first" }),
  ).toBeDisabled();
  await expect(manager).not.toContainText(
    "Company archiving needs the pending database migration.",
  );
});

test("company removal archives an unassigned company and preserves its record", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  data.companies.push({
    id: "unassigned-company",
    building_id: "b1",
    name: "Unassigned Company",
    status: "Active",
    archived_at: null,
  });

  await page.goto("/editor");
  await openAccountAction(page, "Companies");
  const manager = page.getByRole("dialog", { name: "Manage Companies" });
  await manager.getByRole("button", { name: /Unassigned Company/ }).click();
  await manager.getByRole("button", { name: "Remove Company" }).click();
  await manager.getByRole("button", { name: "Confirm Remove" }).click();

  await expect.poll(() => data.companies[0].archived_at).not.toBeNull();
  expect(data.companies).toHaveLength(1);
});

test("Publish & Preview navigates in-app and survives a page refresh", async ({
  page,
}) => {
  await unifiedFixture(page);
  await page.goto("/editor");
  await openAccountAction(page, "Publish & Preview");
  await expect(page).toHaveURL(/\/publishing$/);
  await expect(
    page.getByRole("heading", { name: "Choose what visitors can see." }),
  ).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/\/publishing$/);
  await expect(
    page.getByRole("heading", { name: "Choose what visitors can see." }),
  ).toBeVisible();
});

test("Add Space can be cancelled without changing room data", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  const roomCount = data.spaces.length;
  await page.goto("/editor");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await openAccountAction(page, "Add Space");
  await expect(
    page.getByRole("button", { name: "Cancel Add Space", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Cancel Add Space", exact: true })
    .click();
  await expect(page.locator(".editor-bar")).toHaveCount(0);
  await expect(page.locator(".marker-placement-target")).toHaveCount(0);
  expect(data.spaces).toHaveLength(roomCount);

  await openAccountAction(page, "Add Space");
  await page.keyboard.press("Escape");
  await expect(page.locator(".editor-bar")).toHaveCount(0);
  await expect(page.locator(".marker-placement-target")).toHaveCount(0);
  expect(data.spaces).toHaveLength(roomCount);
});

test("admin viewer matches the Experience 3D, 2D, and space-search controls", async ({
  page,
}) => {
  await unifiedFixture(page);
  await page.goto("/editor");

  const header = page.locator(".connect-header");
  expect(
    await header.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        borderRadius: style.borderRadius,
        marginLeft: style.marginLeft,
      };
    }),
  ).toEqual({ borderRadius: "15px", marginLeft: "0px" });
  await expect(
    header.getByRole("img", { name: "Connect Labs by Wexford" }),
  ).toBeVisible();
  await expect(header.getByLabel("Language")).toBeVisible();
  await expect(
    header.getByRole("button", { name: "Admin: Profile and account" }),
  ).toContainText("Admin");
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__testSettings?.some(
          (setting: { key: string; value: boolean }) =>
            setting.key === "labels" && setting.value === false,
        ),
      ),
    )
    .toBe(true);

  const controls = page.getByRole("navigation", { name: "Workspace view" });
  const controlsBounds = await controls.boundingBox();
  expect(controlsBounds).not.toBeNull();
  expect(controlsBounds!.y).toBeLessThan(100);
  await expect(controls.getByRole("button", { name: "3D" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(controls.getByRole("button", { name: "2D" })).toBeVisible();
  await expect(
    controls.getByRole("button", { name: "Search spaces" }),
  ).toHaveAttribute("aria-expanded", "false");

  await controls.getByRole("button", { name: "2D" }).click();
  await expect(page.locator(".blueprint-canvas")).toBeVisible();
  await expect(page.locator(".connect-workspace")).toHaveCSS(
    "background-color",
    "rgb(255, 249, 242)",
  );
  await controls.getByRole("button", { name: "Search spaces" }).click();
  await expect(
    page.getByRole("textbox", { name: "Search room, space or company" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close Spaces" }).click();
  await expect(
    controls.getByRole("button", { name: "Search spaces" }),
  ).toHaveAttribute("aria-expanded", "false");
  await controls.getByRole("button", { name: "3D" }).click();
  await expect(page.getByTitle("905 Pearl Park")).toBeVisible();
});

test("Spaces tab retains its independent total count", async ({ page }) => {
  const data = await unifiedFixture(page);
  for (let index = 1; index <= 45; index++)
    data.spaces.push({
      id: `count-room-${index}`,
      building_id: "b1",
      floor_id: "f3",
      office_number: `L-${index}`,
      type: "Private office",
      status: "Available",
    });
  await page.goto("/editor");
  await page.getByRole("button", { name: "Search spaces" }).click();
  const spaces = page
    .getByRole("complementary", { name: "Spaces" })
    .getByRole("button", { name: "Spaces", exact: true });
  await expect(spaces).toHaveAttribute("aria-pressed", "true");
  await expect(spaces.locator("span")).toHaveText("45");
});

for (const width of [320, 390, 1440]) {
  test(`account drawer includes the existing workspace actions as matching cards at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await unifiedFixture(page);
    await page.goto("/editor");
    await page
      .getByRole("button", { name: "Admin: Profile and account", exact: true })
      .click();

    const dialog = page.locator(".account-drawer");
    const content = dialog.locator(".account-settings");
    const actions = content.locator(".account-action-card");
    await expect(actions).toHaveCount(12);
    const titles = await actions
      .locator(".account-manage-copy > strong")
      .allTextContents();
    expect(titles).toEqual(
      [...titles].sort((left, right) => left.localeCompare(right, "en")),
    );
    const master = content.locator(
      'a.account-action-card[href="/master-data"]',
    );
    const publish = content.locator(
      'a.account-action-card[href="/publishing"]',
    );
    await expect(publish).toHaveAttribute("href", "/publishing");
    await expect(master).toBeVisible();
    await expect(
      page.locator(".connect-header a[href='/publishing']"),
    ).toHaveCount(0);
    for (const action of [
      "Analytics",
      "Companies",
      "Enquiries",
      "Add Space",
      "Equipment",
    ]) {
      await expect(
        page.locator(".connect-header button").filter({ hasText: action }),
      ).toHaveCount(0);
    }
    for (const name of [
      "Analytics",
      "Companies",
      "Enquiries",
      "Add Space",
      "Equipment",
      "Manage 3D Space",
    ]) {
      await expect(
        content.locator("button.account-action-card").filter({ hasText: name }),
      ).toBeEnabled();
    }

    const preferences = content.locator(".account-preference-card");
    await expect(preferences).toHaveCount(2);
    const theme = preferences.filter({
      has: page.locator(".theme-switcher-segmented"),
    });
    const language = preferences.filter({
      has: page.locator(".language-selector select"),
    });
    await expect(theme).toHaveAttribute("role", "group");
    await expect(theme).toHaveAttribute("aria-label", "Theme");
    await expect(language).toHaveAttribute("role", "group");
    await expect(language).toHaveAttribute("aria-label", "Language");
    await expect(content.locator(".account-preferences")).toHaveCount(0);

    async function assertCardLayout() {
      const cards = await actions.all();
      const bounds = await Promise.all(cards.map((card) => card.boundingBox()));
      expect(bounds.every(Boolean)).toBe(true);
      for (const boundsOfCard of bounds) {
        expect(Math.abs(boundsOfCard!.x - bounds[0]!.x)).toBeLessThan(1);
        expect(Math.abs(boundsOfCard!.width - bounds[0]!.width)).toBeLessThan(
          1,
        );
      }
      for (let index = 1; index < bounds.length; index++) {
        const gap =
          bounds[index]!.y - (bounds[index - 1]!.y + bounds[index - 1]!.height);
        expect(Math.abs(gap - 12)).toBeLessThan(1);
      }
      for (const card of [theme, language]) {
        await expect(card.locator(".account-action-icon")).toHaveCSS(
          "width",
          "42px",
        );
        await expect(card.locator(".account-action-icon")).toHaveCSS(
          "height",
          "42px",
        );
        await expect(card).toHaveCSS("border-radius", "16px");
        const layout = await card.evaluate((element) => {
          const boundsOfCard = element.getBoundingClientRect();
          const copy = element.querySelector(".account-manage-copy")!;
          const controls = element.querySelector(
            ".theme-switcher-segmented, .language-selector",
          )!;
          const a = copy.getBoundingClientRect();
          const b = controls.getBoundingClientRect();
          return {
            overflow: element.scrollWidth > element.clientWidth + 1,
            controlsInside:
              b.left >= boundsOfCard.left &&
              b.right <= boundsOfCard.right &&
              b.top >= boundsOfCard.top &&
              b.bottom <= boundsOfCard.bottom,
            overlap:
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
          };
        });
        expect(layout).toEqual({
          overflow: false,
          controlsInside: true,
          overlap: false,
        });
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        await content.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
    }

    await master.scrollIntoViewIfNeeded();
    await assertCardLayout();
    await page.screenshot({
      path: `/private/tmp/account-preferences-${width}.png`,
    });
    await theme.getByRole("button", { name: "Dark", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(
      theme.getByRole("button", { name: "Dark", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await theme.getByRole("button", { name: "Light", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await theme.getByRole("button", { name: "Dark", exact: true }).click();
    expect(
      await page.evaluate(() => localStorage.getItem("connectlabs-theme")),
    ).toBe("dark");
    await language
      .getByRole("combobox", { name: "Language", exact: true })
      .selectOption("ar");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(language.locator("select")).toHaveValue("ar");
    await master.scrollIntoViewIfNeeded();
    await assertCardLayout();
    await page.screenshot({
      path: `/private/tmp/account-preferences-${width}-arabic.png`,
    });
    const visibleScrollport = await content.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const left = bounds.left + element.clientLeft;
      const right = left + element.clientWidth;
      const styles = getComputedStyle(element);
      const cards = [...element.querySelectorAll(".account-action-card")].map(
        (card) => {
          const rect = card.getBoundingClientRect();
          const middleY = rect.top + rect.height / 2;
          const visible = middleY > bounds.top && middleY < bounds.bottom;
          return {
            label: card.querySelector("strong")?.textContent,
            left: rect.left,
            right: rect.right,
            width: rect.width,
            leftEdgeHittable: visible
              ? card.contains(document.elementFromPoint(rect.left + 2, middleY))
              : null,
            rightEdgeHittable: visible
              ? card.contains(
                  document.elementFromPoint(rect.right - 2, middleY),
                )
              : null,
          };
        },
      );
      return {
        scrollport: {
          outerLeft: bounds.left,
          outerRight: bounds.right,
          left,
          right,
          clientLeft: element.clientLeft,
          clientWidth: element.clientWidth,
          scrollLeft: element.scrollLeft,
          paddingInlineStart: styles.paddingInlineStart,
          paddingInlineEnd: styles.paddingInlineEnd,
        },
        cards,
        clippedCards: cards.filter(
          (card) => card.left < left - 1 || card.right > right + 1,
        ),
        blockedVisibleEdges: cards.filter(
          (card) =>
            card.leftEdgeHittable === false || card.rightEdgeHittable === false,
        ),
      };
    });
    await import("node:fs/promises").then((fs) =>
      fs.writeFile(
        `/private/tmp/account-preferences-${width}-geometry.json`,
        JSON.stringify(visibleScrollport, null, 2),
      ),
    );
    expect(
      visibleScrollport.clippedCards,
      JSON.stringify(visibleScrollport),
    ).toEqual([]);
    expect(
      visibleScrollport.blockedVisibleEdges,
      JSON.stringify(visibleScrollport),
    ).toEqual([]);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  });
}

test("owner filters analytics by space type, status, country and language in the mobile Admin drawer", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = await unifiedFixture(page);
  data.floors.push({
    id: "f4",
    building_id: "b1",
    name: "Floor 4",
    floor_number: 4,
  });
  data.spaces.push(
    {
      id: "room-3",
      building_id: "b1",
      floor_id: "f3",
      office_number: "L-3",
      name: "Research lab",
      category: "Lab",
      status: "Available",
    },
    {
      id: "room-4",
      building_id: "b1",
      floor_id: "f4",
      office_number: "O-4",
      name: "Project office",
      category: "Office",
      status: "Available",
    },
    {
      id: "room-5",
      building_id: "b1",
      floor_id: "f3",
      office_number: "L-5",
      category: "Lab",
      status: "Available",
    },
    {
      id: "amenity-1",
      building_id: "b1",
      floor_id: "f3",
      office_number: "C-1",
      name: "Break room",
      category: "Common",
      status: "Common",
    },
    {
      id: "equipment-1",
      building_id: "b1",
      floor_id: "f3",
      office_number: "E-1",
      category: "Equipment rooms",
      status: "Reserved",
    },
  );
  data.occupancies.push({
    id: "assignment-1",
    building_id: "b1",
    space_id: "room-4",
    starts_on: "2020-01-01",
  });
  const requests: { p_building_id: string; p_days: number }[] = [];
  await page.route("**/rest/v1/rpc/spatial_space_visit_analytics", (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    if (requests.length === 1)
      return route.fulfill({ status: 404, json: { code: "PGRST202" } });
    const recent = body.p_days === 7;
    return route.fulfill({
      json: {
        days: body.p_days,
        since: "2026-11-01T09:00:00.000Z",
        spaces: [
          {
            space_id: "room-3",
            office_number: "L-3",
            name: "Research lab",
            inspections: recent ? 0 : 22,
            visits: recent ? 4 : 30,
            inspection_breakdown: recent
              ? []
              : [
                  { country: "US", language: "en", inspections: 8 },
                  { country: "US", language: "es", inspections: 4 },
                  { country: "IN", language: "ja", inspections: 6 },
                  { country: null, language: null, inspections: 3 },
                  { country: null, language: "de", inspections: 1 },
                ],
            countries: recent
              ? [{ country: "JP", inspections: 0, visits: 4 }]
              : [
                  { country: "JP", inspections: 0, visits: 20 },
                  { country: "US", inspections: 12, visits: 7 },
                  { country: "IN", inspections: 6, visits: 2 },
                  { country: null, inspections: 4, visits: 1 },
                ],
          },
          {
            space_id: "room-4",
            office_number: "O-4",
            name: "Project office",
            inspections: recent ? 0 : 9,
            visits: recent ? 0 : 3,
            inspection_breakdown: recent
              ? []
              : [{ country: "IN", language: "en", inspections: 9 }],
            countries: recent
              ? []
              : [{ country: "IN", inspections: 9, visits: 3 }],
          },
          {
            space_id: "room-5",
            office_number: "L-5",
            name: null,
            inspections: 0,
            visits: 14,
            countries: [{ country: "JP", inspections: 0, visits: 14 }],
          },
          {
            space_id: "amenity-1",
            office_number: "C-1",
            name: "Break room",
            inspections: 0,
            countries: [],
          },
          {
            space_id: "equipment-1",
            office_number: "E-1",
            name: null,
            inspections: 0,
            countries: [],
          },
        ],
      },
    });
  });
  await page.goto("/editor");
  const admin = page.getByRole("button", {
    name: "Admin: Profile and account",
    exact: true,
  });
  await admin.click();
  await page.getByRole("button", { name: /^Analytics\b/ }).click();
  const drawer = page.getByRole("dialog", {
    name: "Space analytics",
    exact: true,
  });
  await expect(drawer.getByRole("alert")).toContainText(
    "waiting for its database setup",
  );
  await drawer.getByRole("button", { name: "Retry", exact: true }).click();
  const search = drawer.getByRole("searchbox", { name: "Search spaces" });
  const country = drawer.getByRole("combobox", {
    name: "Country",
    exact: true,
  });
  const viewingLanguage = drawer.getByRole("combobox", {
    name: "Language",
    exact: true,
  });
  const languages = drawer.getByRole("region", {
    name: "Viewing languages",
    exact: true,
  });
  const type = drawer.getByRole("combobox", {
    name: "Space type",
    exact: true,
  });
  const status = drawer.getByRole("combobox", { name: "Status", exact: true });
  const showUninspected = drawer.getByRole("checkbox", {
    name: "Show uninspected spaces",
    exact: true,
  });
  const overview = drawer.getByRole("region", { name: "Visitor countries" });
  const kpis = drawer.locator("dl.space-analytics-kpis");
  const spaces = drawer.getByRole("table", { name: "Space analytics" });
  const researchLab = spaces.getByRole("button", {
    name: /^L-3 Research lab\b/,
  });
  const researchLabRow = spaces.getByRole("row").filter({
    has: page.getByRole("button", { name: /^L-3 Research lab\b/ }),
  });
  const office = spaces.getByRole("rowheader", {
    name: /^O-4 Project office\b/,
  });
  const inactiveLab = spaces.getByRole("rowheader", { name: /^L-5/ });
  const amenity = spaces.getByRole("rowheader", { name: /^C-1 Break room\b/ });
  const equipment = spaces.getByRole("rowheader", { name: /^E-1/ });

  await expect(type.locator("option")).toHaveText([
    "All spaces",
    "Labs",
    "Equipment spaces",
    "Offices",
    "Shared spaces",
    "Amenities",
    "Support / circulation",
  ]);
  await expect(status.locator("option")).toHaveText([
    "All statuses",
    "Available",
    "Occupied",
    "Reserved",
    "Amenities",
  ]);

  await expect(kpis.locator("dt")).toHaveText([
    "Inspections",
    "Spaces inspected",
  ]);
  await expect(kpis.locator("dd")).toHaveText(["31", "2"]);
  for (const [name, count] of [
    ["India", "15"],
    ["United States", "12"],
    ["Unknown", "4"],
  ] as const) {
    const row = overview.getByRole("row").filter({
      has: page.getByRole("rowheader", { name, exact: true }),
    });
    await expect(row.getByRole("cell")).toHaveText([count]);
  }

  await expect(languages.getByRole("rowheader")).toHaveText([
    "English",
    "日本語",
    "Español",
    "Français",
    "العربية",
    "简体中文",
    "Português",
  ]);
  await expect(
    languages.locator(".space-analytics-track > span").first(),
  ).toHaveAttribute("style", "inline-size: 100%;");
  await expect(languages.locator(".space-analytics-track")).toHaveCount(3);
  for (const [name, count] of [
    ["English", "17"],
    ["日本語", "6"],
    ["Español", "4"],
    ["Français", "0"],
    ["العربية", "0"],
    ["简体中文", "0"],
    ["Português", "0"],
  ] as const) {
    const row = languages.getByRole("row").filter({
      has: page.getByRole("rowheader", { name, exact: true }),
    });
    await expect(row.getByRole("cell")).toHaveText([count]);
  }
  await expect(viewingLanguage.locator("option")).toHaveText([
    "All languages",
    "English",
    "Español",
    "Français",
    "العربية",
    "简体中文",
    "日本語",
    "Português",
  ]);

  await expect(drawer.getByText("3D visits", { exact: true })).toHaveCount(0);
  await expect(country.locator("option")).toHaveText([
    "All countries",
    "India",
    "United States",
    "Unknown",
  ]);
  await expect(overview.getByRole("rowheader", { name: "Japan" })).toHaveCount(
    0,
  );
  await expect(researchLab).toHaveAttribute("aria-expanded", "false");
  await expect(
    spaces.getByRole("columnheader", { name: "Top country" }),
  ).toBeVisible();
  await expect(researchLabRow.getByRole("cell")).toHaveText([
    "22",
    "United States",
    "English",
  ]);
  await expect(researchLabRow.getByRole("rowheader")).toContainText("Labs");
  await expect(researchLabRow.getByRole("rowheader")).toContainText(
    "Available",
  );
  await expect(office).toContainText("Offices");
  await expect(office).toContainText("Occupied");
  await expect(showUninspected).not.toBeChecked();
  await expect(inactiveLab).toHaveCount(0);

  await type.selectOption({ label: "Labs" });
  await expect(kpis.locator("dd")).toHaveText(["22", "1"]);
  await expect(researchLab).toBeVisible();
  await expect(office).toHaveCount(0);
  await expect(
    overview
      .getByRole("row")
      .filter({
        has: page.getByRole("rowheader", { name: "India", exact: true }),
      })
      .getByRole("cell"),
  ).toHaveText(["6"]);

  await status.selectOption({ label: "Occupied" });
  await expect(kpis.locator("dd")).toHaveText(["0", "0"]);
  await expect(
    drawer.getByText("No spaces match these filters.", { exact: true }),
  ).toBeVisible();

  await type.selectOption({ label: "Offices" });
  await expect(kpis.locator("dd")).toHaveText(["9", "1"]);
  await expect(office).toBeVisible();
  await expect(researchLab).toHaveCount(0);
  await expect(overview.getByRole("rowheader")).toHaveText(["India"]);

  await type.selectOption({ label: "Labs" });
  await status.selectOption({ label: "Available" });
  await showUninspected.check();
  await expect(inactiveLab).toBeVisible();
  await expect(
    spaces
      .getByRole("row")
      .filter({ has: page.getByRole("rowheader", { name: /^L-5/ }) })
      .getByRole("cell"),
  ).toHaveText(["0", "—", "—"]);
  await expect(office).toHaveCount(0);
  await showUninspected.uncheck();
  await expect(inactiveLab).toHaveCount(0);

  await type.selectOption({ label: "All spaces" });
  await showUninspected.check();
  await status.selectOption({ label: "Reserved" });
  await expect(equipment).toBeVisible();
  await expect(amenity).toHaveCount(0);
  await status.selectOption({ label: "Amenities" });
  await expect(amenity).toBeVisible();
  await expect(equipment).toHaveCount(0);
  await showUninspected.uncheck();
  await status.selectOption({ label: "All statuses" });

  await country.selectOption({ label: "India" });
  await expect(kpis.locator("dd")).toHaveText(["15", "2"]);
  await expect(researchLabRow.getByRole("cell")).toHaveText([
    "6",
    "India",
    "日本語",
  ]);
  await expect(office).toBeVisible();
  await expect(inactiveLab).toHaveCount(0);
  await search.fill("O4");
  await expect(researchLab).toHaveCount(0);
  await expect(office).toBeVisible();
  await search.clear();
  await viewingLanguage.selectOption({ label: "日本語" });
  await expect(kpis.locator("dd")).toHaveText(["6", "1"]);
  await expect(researchLabRow.getByRole("cell")).toHaveText([
    "6",
    "India",
    "日本語",
  ]);
  await expect(office).toHaveCount(0);
  await expect(overview.getByRole("rowheader")).toHaveText(["India"]);
  await viewingLanguage.selectOption({ label: "Español" });
  await expect(kpis.locator("dd")).toHaveText(["0", "0"]);
  await expect(
    drawer.getByText("No space activity for these filters in this period.", {
      exact: true,
    }),
  ).toBeVisible();
  await viewingLanguage.selectOption({ label: "All languages" });

  await country.selectOption({ label: "All countries" });
  await viewingLanguage.selectOption({ label: "Français" });
  await expect(kpis.locator("dd")).toHaveText(["0", "0"]);
  await expect(
    drawer.getByText("No space activity for these filters in this period."),
  ).toBeVisible();
  await viewingLanguage.selectOption({ label: "All languages" });

  await country.selectOption({ label: "United States" });
  await expect(kpis.locator("dd")).toHaveText(["12", "1"]);
  await expect(
    overview.getByRole("rowheader", { name: "India" }),
  ).toBeVisible();
  await expect(researchLabRow.getByRole("cell")).toHaveText([
    "12",
    "United States",
    "English",
  ]);
  await expect(office).toHaveCount(0);
  await expect(inactiveLab).toHaveCount(0);
  await showUninspected.check();
  await expect(office).toBeVisible();
  await expect(inactiveLab).toBeVisible();
  await expect(kpis.locator("dd")).toHaveText(["12", "1"]);
  await showUninspected.uncheck();

  await country.selectOption({ label: "Unknown" });
  await expect(researchLabRow.getByRole("cell")).toHaveText([
    "4",
    "Unknown",
    "—",
  ]);
  await expect(office).toHaveCount(0);
  await researchLab.click();
  await expect(
    spaces.getByRole("table", { name: "Viewing languages", exact: true }),
  ).toHaveCount(0);
  await expect(
    spaces.getByRole("table", { name: "Visitor countries", exact: true }),
  ).toBeVisible();

  await country.selectOption({ label: "All countries" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await drawer.getByRole("heading", { name: "Space analytics" }).click();
  await drawer.evaluate((element) => element.scrollTo(0, 0));
  await drawer.screenshot({
    path: testInfo.outputPath("space-analytics-desktop.png"),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await drawer.screenshot({
    path: testInfo.outputPath("space-analytics-mobile.png"),
  });
  await search.fill("L3");
  await expect(researchLabRow.getByRole("cell")).toHaveText([
    "22",
    "United States",
    "English",
  ]);
  await expect(office).toHaveCount(0);
  await expect(inactiveLab).toHaveCount(0);
  await researchLab.click();
  const countries = spaces.getByRole("table", {
    name: "Visitor countries",
    exact: true,
  });
  for (const [name, count] of [
    ["United States", "12"],
    ["India", "6"],
    ["Unknown", "4"],
  ] as const) {
    const row = countries.getByRole("row").filter({
      has: page.getByRole("rowheader", { name, exact: true }),
    });
    await expect(row.getByRole("cell")).toHaveText([count]);
  }
  const roomLanguages = spaces.getByRole("table", {
    name: "Viewing languages",
    exact: true,
  });
  await expect(roomLanguages.getByRole("rowheader")).toHaveText([
    "English",
    "日本語",
    "Español",
  ]);
  await expect(roomLanguages.getByRole("cell")).toHaveText(["8", "6", "4"]);
  await expect(countries.getByRole("rowheader", { name: "Japan" })).toHaveCount(
    0,
  );
  expect(
    await drawer.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await countries.scrollIntoViewIfNeeded();
  await drawer.screenshot({
    path: testInfo.outputPath("space-analytics-mobile-detail.png"),
  });
  await drawer.getByRole("combobox", { name: "Date range" }).selectOption("7");
  await expect(
    drawer.getByRole("status").filter({
      hasText: "No inspections in this period.",
    }),
  ).toBeVisible();
  await expect(countries).toHaveCount(0);
  await expect(kpis.locator("dd")).toHaveText(["0", "0"]);
  await expect(languages.getByRole("cell")).toHaveText(Array(7).fill("0"));
  await expect(languages.locator(".space-analytics-track")).toHaveCount(0);
  expect(requests).toEqual([
    { p_building_id: "b1", p_days: 30 },
    { p_building_id: "b1", p_days: 30 },
    { p_building_id: "b1", p_days: 7 },
  ]);
  await drawer.getByRole("button", { name: "Close", exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await expect(admin).toBeFocused();
});

test("owner reviews Ask Craig enquiries and safely retries status updates in the existing account workflow", async ({
  page,
}) => {
  await unifiedFixture(page);
  let row = {
    id: "enquiry-1",
    building_id: "b1",
    scan_id: "saved",
    space_id: "space-1",
    room_number: "L-2",
    model_id: "dAEG5d4UhFo",
    source: "space",
    first_name: "Alex",
    last_name: "Morgan",
    company: "Example Research",
    email: "alex@example.test",
    phone: "+1 555 0100",
    interest: "Leasing Information",
    referral: "Internet Search",
    message: "Please share the laboratory details.",
    consent: null,
    status: "new",
    submitted_at: "2026-11-11T12:00:00Z",
    updated_at: "2026-11-11T12:00:00Z",
  };
  const writes: Record<string, string>[] = [];
  await page.route("**/rest/v1/spatial_enquiries*", async (route) => {
    if (route.request().method() === "PATCH") {
      writes.push(route.request().postDataJSON());
      if (writes.length === 1)
        return route.fulfill({
          status: 503,
          json: { message: "Please retry the status update." },
        });
      row = { ...row, status: writes.at(-1)!.status };
      return route.fulfill({ json: row });
    }
    return route.fulfill({ json: [row] });
  });
  await page.goto("/editor");
  await openAccountAction(page, "Enquiries");
  const drawer = page.getByRole("dialog", { name: "Enquiries", exact: true });
  const details = drawer.getByRole("region", {
    name: "Enquiry details",
    exact: true,
  });
  await expect(details).toContainText("alex@example.test");
  await expect(details).toContainText("Example Research");
  await expect(details).toContainText("L-2");
  await expect(details).toContainText("Please share the laboratory details.");
  await expect(
    drawer.getByRole("region", { name: "Ask Craig analytics" }),
  ).toContainText("Total enquiries");
  const status = drawer.getByRole("combobox", {
    name: "Enquiry status",
    exact: true,
  });
  await status.selectOption("contacted");
  await drawer
    .getByRole("button", { name: "Save status", exact: true })
    .click();
  await expect(drawer.getByRole("alert")).toContainText(
    "Please retry the status update.",
  );
  await expect(status).toHaveValue("contacted");
  await drawer
    .getByRole("button", { name: "Save status", exact: true })
    .click();
  await expect(drawer.getByRole("status")).toContainText(
    "Enquiry status updated.",
  );
  await status.selectOption("closed");
  await drawer
    .getByRole("button", { name: "Save status", exact: true })
    .click();
  await expect(drawer.getByRole("status")).toContainText(
    "Enquiry status updated.",
  );
  expect(writes).toEqual([
    { status: "contacted" },
    { status: "contacted" },
    { status: "closed" },
  ]);
  await page.keyboard.press("Escape");
  await openAccountAction(page, "Enquiries");
  await expect(
    page.getByRole("combobox", { name: "Enquiry status", exact: true }),
  ).toHaveValue("closed");
  await page
    .getByRole("combobox", { name: "Enquiry status", exact: true })
    .selectOption("new");
  await page.getByRole("button", { name: "Save status", exact: true }).click();
  await expect(
    page
      .getByRole("dialog", { name: "Enquiries", exact: true })
      .getByRole("status"),
  ).toContainText("Enquiry status updated.");
  expect(row.status).toBe("new");
});

for (const { width, theme } of [
  { width: 1440, theme: "light" },
  { width: 390, theme: "dark" },
]) {
  test(`Ask Craig email settings save safely, gate delivery and retain the viewer at ${width}px ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await unifiedFixture(page);
    await page.addInitScript(
      (value) => localStorage.setItem("connectlabs-theme", value),
      theme,
    );
    let settings: Record<string, unknown> | null = null;
    let verified = false;
    let providerReady = false;
    const jobs: Record<string, unknown>[] = [];
    const settingsWrites: Record<string, unknown>[] = [];
    const tests: Record<string, unknown>[] = [];
    await page.route(
      "**/rest/v1/spatial_enquiry_email_settings*",
      async (route) => {
        if (["POST", "PATCH"].includes(route.request().method())) {
          const body = route.request().postDataJSON();
          settingsWrites.push(body);
          verified = false;
          settings = {
            ...settings,
            ...body,
            building_id: "b1",
            provider_domain_id: null,
            domain_verified_at: null,
            updated_at: new Date().toISOString(),
          };
        }
        return route.fulfill({ json: settings });
      },
    );
    await page.route("**/rest/v1/spatial_enquiry_emails*", (route) =>
      route.fulfill({ json: jobs }),
    );
    await page.route("**/functions/v1/ask-craig-email", (route) => {
      const body = route.request().postDataJSON();
      expect(route.request().headers().authorization).toBe(
        "Bearer test-access",
      );
      if (body.action === "verify") {
        verified = providerReady;
        if (settings)
          Object.assign(settings, {
            provider_domain_id: verified ? "domain-1" : null,
            domain_verified_at: verified ? new Date().toISOString() : null,
          });
      }
      if (body.action === "test") {
        expect(verified).toBe(true);
        tests.push(body);
        if (tests.length === 1)
          return route.fulfill({
            status: 503,
            json: { error: "Provider unavailable. Retry safely." },
          });
        jobs.push({
          id: "test-email",
          kind: "test",
          status: "accepted",
          attempt_count: 1,
          recipient_email: settings?.recipient_email,
          provider_id: "provider-1",
        });
      }
      if (body.action === "sync")
        jobs.forEach((job) => {
          if (job.id === body.jobId) job.status = "delivered";
        });
      return route.fulfill({
        json: {
          configured: verified,
          configurationMessage: verified
            ? "Resend configured · sender domain verified"
            : "Email Not Configured",
          ...(body.action === "test"
            ? {
                jobId: "test-email",
                message: "Test processed. Review its delivery status below.",
              }
            : {}),
        },
      });
    });
    await page.goto("/editor");
    const frame = page.locator(".viewer-frame iframe");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await frame.evaluate((node) =>
      node.setAttribute("data-email-retained", "true"),
    );
    await page
      .getByRole("button", { name: "Admin: Profile and account", exact: true })
      .click();
    await expect(
      page.locator(".account-action-card").filter({ hasText: "Enquiries" }),
    ).toHaveCount(1);
    await expect(
      page
        .locator(".account-action-card")
        .filter({ hasText: "Ask Craig Settings" }),
    ).toHaveCount(0);
    await page
      .locator(".account-action-card")
      .filter({ hasText: "Enquiries" })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Enquiries",
      exact: true,
    });
    const allTab = dialog.getByRole("tab", {
      name: "All Enquiries",
      exact: true,
    });
    const settingsTab = dialog.getByRole("tab", {
      name: "Ask Craig Settings",
      exact: true,
    });
    await expect(allTab).toHaveAttribute("aria-selected", "true");
    await expect(
      dialog.getByRole("tabpanel", { name: "Ask Craig Settings", exact: true }),
    ).toBeHidden();
    await allTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(settingsTab).toBeFocused();
    await expect(settingsTab).toHaveAttribute("aria-selected", "true");
    await expect(
      dialog.getByRole("button", { name: "Send Test Email", exact: true }),
    ).toBeDisabled();
    await expect(
      dialog.getByRole("region", { name: "Email configuration" }),
    ).toContainText("Email Not Configured");
    await dialog
      .getByLabel("Recipient email address", { exact: true })
      .fill("craig@example.test");
    await allTab.click();
    await dialog
      .getByRole("searchbox", { name: "Search enquiries", exact: true })
      .fill("retained enquiry filter");
    await settingsTab.click();
    await expect(
      dialog.getByLabel("Recipient email address", { exact: true }),
    ).toHaveValue("craig@example.test");
    await allTab.click();
    await expect(
      dialog.getByRole("searchbox", { name: "Search enquiries", exact: true }),
    ).toHaveValue("retained enquiry filter");
    await settingsTab.click();
    await dialog
      .getByRole("button", { name: "Save Settings", exact: true })
      .click();
    await expect(
      dialog.getByText("Settings saved.", { exact: false }),
    ).toBeVisible();
    await dialog
      .getByLabel("Verified sender email address", { exact: true })
      .fill("ask@example.test");
    await dialog
      .getByLabel("Sender domain", { exact: true })
      .fill("example.test");
    await dialog
      .getByLabel("Enable email notifications", { exact: true })
      .check();
    await dialog
      .getByLabel("Send visitor confirmation emails", { exact: true })
      .check();
    await dialog
      .getByRole("button", { name: "Save Settings", exact: true })
      .click();
    await dialog
      .getByRole("button", { name: "Check configuration", exact: true })
      .click();
    await expect(
      dialog.getByRole("button", { name: "Send Test Email", exact: true }),
    ).toBeDisabled();
    expect(tests).toHaveLength(0);
    mkdirSync("docs/ask-craig-email-screenshots", { recursive: true });
    await dialog.screenshot({
      path: `docs/ask-craig-email-screenshots/not-configured-${width}-${theme}.png`,
    });
    providerReady = true;
    await dialog
      .getByRole("button", { name: "Check configuration", exact: true })
      .click();
    await expect(
      dialog.getByRole("button", { name: "Send Test Email", exact: true }),
    ).toBeEnabled();
    await dialog
      .getByRole("button", { name: "Send Test Email", exact: true })
      .click();
    await expect(dialog.getByRole("alert")).toContainText(
      "Provider unavailable",
    );
    await dialog
      .getByRole("button", { name: "Send Test Email", exact: true })
      .click();
    await expect(
      dialog.getByRole("region", { name: "Recent email delivery status" }),
    ).toContainText("Accepted by Resend");
    expect(tests).toHaveLength(2);
    expect(tests[0].requestId).toBe(tests[1].requestId);
    expect(settingsWrites).toHaveLength(2);
    expect(JSON.stringify(settingsWrites)).not.toMatch(
      /provider_domain_id|domain_verified_at|RESEND_API_KEY/,
    );
    await dialog.screenshot({
      path: `docs/ask-craig-email-screenshots/configured-${width}-${theme}.png`,
    });
    await dialog
      .getByRole("button", { name: "Check delivery status", exact: true })
      .click();
    await expect(
      dialog.getByRole("region", { name: "Recent email delivery status" }),
    ).toContainText("Delivered");
    expect(tests).toHaveLength(2);
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(frame).toHaveAttribute("data-email-retained", "true");
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    await openAccountAction(page, "Enquiries");
    await expect(allTab).toHaveAttribute("aria-selected", "true");
    await settingsTab.click();
    await expect(
      dialog.getByLabel("Recipient email address", { exact: true }),
    ).toHaveValue("craig@example.test");
    await expect(
      dialog.getByLabel("Sender domain", { exact: true }),
    ).toHaveValue("example.test");
  });
}

test("Ask Craig enquiries and analytics remain available while email migration is pending", async ({
  page,
}) => {
  await unifiedFixture(page);
  await page.route("**/rest/v1/spatial_enquiries*", (route) =>
    route.fulfill({
      json: [
        {
          id: "receipt",
          building_id: "b1",
          first_name: "Alex",
          last_name: "Morgan",
          company: "Example Lab",
          email: "alex@example.test",
          phone: "",
          interest: "Taking a Tour",
          referral: "Broker",
          message: "Please contact me.",
          source: "general",
          status: "new",
          submitted_at: "2026-11-11T12:00:00Z",
        },
      ],
    }),
  );
  await page.route("**/rest/v1/spatial_enquiry_emails*", (route) =>
    route.fulfill({
      status: 404,
      json: { code: "PGRST205", message: "Not found" },
    }),
  );
  await page.goto("/editor");
  await openAccountAction(page, "Enquiries");
  const dialog = page.getByRole("dialog", { name: "Enquiries", exact: true });
  const stats = dialog.getByRole("region", { name: "Ask Craig analytics" });
  await expect(
    stats
      .locator("div")
      .filter({ hasText: "Total enquiries" })
      .locator("strong"),
  ).toHaveText("1");
  await expect(
    stats.locator("div").filter({ hasText: "New enquiries" }).locator("strong"),
  ).toHaveText("1");
  await expect(
    dialog.getByRole("region", { name: "Enquiry details" }),
  ).toContainText("alex@example.test");
  await expect(
    dialog.getByRole("region", { name: "Email notification status" }),
  ).toContainText("migration is awaiting approval");
});

test("admin floorplan follows the saved blueprint association, not an obsolete model ID or publication flag", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  data.floors[0].public_published = false;
  await page.goto("/editor");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const matterport = page.getByTitle("905 Pearl Park");
  const originalSource = await matterport.getAttribute("src");
  await expect(
    page.getByRole("button", { name: "3D", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.locator(".blueprint-canvas image")).toHaveAttribute(
    "href",
    "/blueprints/pearl-l7.webp",
  );
  await expect(
    page.getByLabel("ConnectLabs architectural plan with space regions"),
  ).toBeVisible();
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(matterport).toHaveCount(1);
  await expect(matterport).toHaveAttribute("src", originalSource!);
});

for (const width of [375, 390, 700, 768, 1024, 1440])
  test(`unified saved viewer, inline editing and filters fit ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const data = await unifiedFixture(page);
    data.spaces.push({
      id: "unknown",
      building_id: "b1",
      floor_id: "f3",
      name: "Reserved room",
      office_number: "L-32",
      status: "Inactive",
      type: "Private office",
    });
    await page.goto("/editor");
    await expect(page.getByTitle("905 Pearl Park")).toBeVisible();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const summaryBox = await page
      .getByRole("button", { name: "Edit spaces", exact: true })
      .boundingBox();
    const navigatorBox = await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .boundingBox();
    expect(summaryBox).not.toBeNull();
    expect(navigatorBox).not.toBeNull();
    expect(
      summaryBox!.x + summaryBox!.width > navigatorBox!.x &&
        navigatorBox!.x + navigatorBox!.width > summaryBox!.x &&
        summaryBox!.y + summaryBox!.height > navigatorBox!.y &&
        navigatorBox!.y + navigatorBox!.height > summaryBox!.y,
    ).toBe(false);
    let frames = 0;
    page.on("request", (req) => {
      if (req.isNavigationRequest() && req.frame().parentFrame()) frames++;
    });
    await openAccountAction(page, "Add Space");
    await page
      .getByRole("button", { name: /Choose a model surface/ })
      .press("Enter");
    await page
      .getByRole("button", { name: "Use Doorway Position", exact: true })
      .click();
    await page.getByLabel("Space number").fill("L-30");
    await chooseSpaceOption(page.getByRole("dialog"), "Category", "Lab");
    await chooseSpaceOption(page.getByRole("dialog"), "Space type", "Core Lab");
    await page.getByLabel("Space name", { exact: true }).fill("Tissue Room");
    await page
      .getByRole("button", { name: "Add New Company", exact: true })
      .click();
    await page.getByLabel("Company name", { exact: true }).fill("TractBio");
    await page.getByLabel("Contact email").fill("owner@example.test");
    await page
      .getByRole("button", { name: "Save company", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Save space and occupancy" })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(data.markers).toHaveLength(1);
    expect(data.occupancies).toHaveLength(1);
    await expect
      .poll(() =>
        page.evaluate(() =>
          [
            ...(
              window as unknown as {
                __testTags: Map<string, { label: string }>;
              }
            ).__testTags.values(),
          ]
            .map((t) => t.label)
            .join(" "),
        ),
      )
      .toContain("TractBio");
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Occupancy status", exact: true })
      .selectOption("Available");
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { __testTags: Map<string, unknown> })
              .__testTags.size,
        ),
      )
      .toBe(0);
    await page
      .getByRole("combobox", { name: "Occupancy status", exact: true })
      .selectOption("All");
    await page.getByLabel("Search room, space or company").fill("TractBio");
    await expect(
      page.locator(".spaces-global-company").filter({ hasText: "TractBio" }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Space actions for Tissue Room"),
    ).toBeVisible();
    await expect(
      page.getByLabel("Space actions for Reserved room"),
    ).toHaveCount(0);
    await openSpaceEditor(page, "Tissue Room");
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(
      await page
        .getByRole("dialog")
        .evaluate((el) => el.getBoundingClientRect().right <= innerWidth),
    ).toBe(true);
    await page
      .getByRole("button", { name: "Save space and occupancy" })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(data.companies[0].contact_email).toBe("owner@example.test");
    expect(frames).toBe(0);
    await page.reload();
    await expect(page.getByTitle("905 Pearl Park")).toBeVisible();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await openSpaceEditor(page, "Reserved room");
    await expect(
      page.getByRole("dialog").locator('input[name="category"]'),
    ).toHaveValue("");
    await chooseSpaceOption(page.getByRole("dialog"), "Category", "Lab");
    await chooseSpaceOption(page.getByRole("dialog"), "Space type", "Core Lab");
    await expect(page.getByLabel("Confirmed occupancy")).toHaveValue("");
    await page.getByLabel("Confirmed occupancy").selectOption("Available");
    await page
      .getByRole("button", { name: "Save space and occupancy" })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(data.spaces[0].status).toBe("Available");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: `test-results/connectlabs-${width}.png` });
  });

test("partial save retries reuse records, and marker controls preserve the space", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  let failMarker = true;
  await page.route("**/rest/v1/spatial_markers**", async (route) => {
    if (route.request().method() === "POST" && failMarker) {
      failMarker = false;
      return route.fulfill({
        status: 503,
        json: { message: "Temporary marker save failure" },
      });
    }
    return route.fallback();
  });
  await page.goto("/editor");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await openAccountAction(page, "Add Space");
  await page
    .getByRole("button", { name: /Choose a model surface/ })
    .press("Enter");
  await page
    .getByRole("button", { name: "Use Doorway Position", exact: true })
    .click();
  await page.getByLabel("Space number").fill("TEST-RETRY");
  await chooseSpaceOption(page.getByRole("dialog"), "Category", "Office");
  await chooseSpaceOption(page.getByRole("dialog"), "Space type", "Office");
  await page.getByLabel("Space name", { exact: true }).fill("Retry room");
  await page.getByLabel("Confirmed occupancy").selectOption("Available");
  await page.getByRole("button", { name: "Save space and occupancy" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Some changes may already be saved",
  );
  expect(data.spaces).toHaveLength(1);
  await page.getByRole("button", { name: "Save space and occupancy" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(data.spaces).toHaveLength(1);
  expect(data.markers).toHaveLength(1);
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await openSpaceEditor(page, "Retry room");
  await page.getByRole("button", { name: "Hide marker", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Show marker", exact: true }),
  ).toBeVisible();
  expect(data.markers[0].visible).toBe(true);
  await page
    .getByRole("button", { name: "Save space and occupancy", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await openSpaceEditor(page, "Retry room");
  expect(data.markers[0].visible).toBe(false);
  await page.getByRole("button", { name: "Show marker", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Hide marker", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Save space and occupancy", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await openSpaceEditor(page, "Retry room");
  await page
    .getByRole("button", { name: "Edit Marker Position", exact: true })
    .click();
  await page
    .getByRole("button", { name: /Choose a model surface/ })
    .press("Enter");
  await page
    .getByRole("button", { name: "Save new position", exact: true })
    .click();
  await expect(page.getByText("Marker saved.", { exact: true })).toBeVisible();
  expect(data.markers).toHaveLength(1);
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await openSpaceEditor(page, "Retry room");
  await page
    .getByRole("button", { name: "Remove Marker", exact: true })
    .click();
  await expect(
    page.getByRole("alertdialog", { name: "Confirm marker removal" }),
  ).toBeVisible();
  expect(data.markers).toHaveLength(1);
  await page
    .getByRole("button", { name: "Confirm Remove Marker", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Remove Marker", exact: true }),
  ).toHaveCount(0);
  expect(data.spaces).toHaveLength(1);
  expect(data.markers).toHaveLength(0);
});

for (const width of [390, 1440])
  test(`guided existing-room doorway markers never create duplicate spaces at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const data = await unifiedFixture(page);
    const originalRooms = [
      {
        id: "existing-l4",
        building_id: "b1",
        floor_id: "f3",
        office_number: "L-4",
        name: "L-4",
        type: "Private office",
        status: "Available",
      },
      {
        id: "existing-l5",
        building_id: "b1",
        floor_id: "f3",
        office_number: "L-5",
        name: "L-5",
        type: "Private office",
        status: "Reserved",
      },
      {
        id: "existing-l30",
        building_id: "b1",
        floor_id: "f3",
        office_number: "L-30",
        name: "L-30",
        type: "Private office",
        status: "Occupied",
      },
    ];
    data.spaces.push(...originalRooms);
    data.markers.push({
      id: "preserved-l30-marker",
      building_id: "b1",
      scan_id: "saved",
      floor_id: "f3",
      space_id: "existing-l30",
      title: "L-30",
      type: "Office",
      visible: true,
      position_x: 1.26,
      position_y: -0.008,
      position_z: -7.585,
    });
    const l30Snapshot = JSON.stringify(data.markers[0]);

    await page.goto("/editor");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await page
      .getByRole("button", {
        name: "Edit spaces",
        exact: true,
      })
      .click();
    const missing = page.getByRole("region", {
      name: "Spaces Without Markers",
    });
    await expect(missing).toContainText("1 of 3 spaces marked");
    await missing.getByLabel("Search spaces without markers").fill("L-4");
    await expect(missing).toContainText("Available");
    await missing.getByRole("button", { name: "Mark Doorway" }).click();
    await page
      .getByRole("button", { name: "Choose Doorway Position", exact: true })
      .click();
    await page
      .getByRole("button", { name: /Choose a model surface/ })
      .press("Enter");
    await page
      .getByRole("button", { name: "Save and continue", exact: true })
      .click();

    await expect(missing).toContainText("2 of 3 spaces marked");
    await expect(missing).not.toContainText("L-4");
    expect(data.spaces).toHaveLength(3);
    expect(data.spaces.map((room) => room.id)).toEqual(
      originalRooms.map((room) => room.id),
    );
    const l4Markers = data.markers.filter(
      (marker) =>
        marker.scan_id === "saved" && marker.space_id === "existing-l4",
    );
    expect(l4Markers).toHaveLength(1);
    expect(l4Markers[0]).toMatchObject({
      position_x: 1,
      position_y: 2,
      position_z: 3,
    });
    expect(JSON.stringify(data.markers[0])).toBe(l30Snapshot);

    await page.reload();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    expect(
      data.markers.filter((marker) => marker.space_id === "existing-l4"),
    ).toHaveLength(1);
    expect(data.spaces).toHaveLength(3);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test("guided marker workflow blocks ambiguous duplicate room numbers", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  data.spaces.push(
    {
      id: "l28-canonical",
      building_id: "b1",
      floor_id: "f3",
      office_number: "L-28",
      name: "",
      type: "Private office",
      status: "Available",
    },
    {
      id: "l28-conflict",
      building_id: "b1",
      floor_id: "f3",
      office_number: "L-28",
      name: "",
      type: "Private office",
      status: "Inactive",
    },
  );
  data.markers.push({
    id: "l28-existing-marker",
    building_id: "b1",
    scan_id: "saved",
    floor_id: "f3",
    space_id: "l28-canonical",
    title: "L-28",
    type: "Office",
    visible: true,
    position_x: 1,
    position_y: 2,
    position_z: 3,
  });
  await page.goto("/editor");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.getByRole("button", { name: "Edit spaces", exact: true }).click();
  const missing = page.getByRole("region", {
    name: "Spaces Without Markers",
  });
  await expect(missing).toContainText("1 number conflicts");
  await expect(
    missing.getByRole("button", { name: "Review duplicate" }),
  ).toBeDisabled();
  await expect(page.getByLabel("Select Existing Space")).not.toContainText(
    "L-28",
  );
  expect(data.spaces).toHaveLength(2);
  expect(data.markers).toHaveLength(1);
});

test("URL-only setup saves a property and scan without inventing a floor", async ({
  page,
}) => {
  const data = await workspace(page);
  data.buildings = [];
  data.floors = [];
  await page.route("https://my.matterport.com/**", (route) =>
    route.fulfill({ body: "Isolated iframe fixture" }),
  );
  await page.goto("/editor");
  await page.getByRole("button", { name: "Add 3D Space", exact: true }).click();
  await expect(page.getByLabel("Property name")).toHaveValue("905 Pearl Park");
  const tourUrl = page.getByLabel("3D Tour URL");
  const offeredTour = new URL(await tourUrl.inputValue());
  expect(offeredTour.origin).toBe("https://my.matterport.com");
  expect(offeredTour.pathname).toBe("/show/");
  expect(offeredTour.searchParams.get("m")).toMatch(/^[A-Za-z0-9]{11}$/);
  await tourUrl.fill("https://my.matterport.com/show/?m=dAEG5d4UhFo");
  await expect(page.getByLabel("Floor number")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Save & open 3D Space", exact: true })
    .click();
  await expect(page.getByTitle("905 Pearl Park")).toBeVisible();
  expect(data.buildings).toHaveLength(1);
  expect(data.floors).toHaveLength(0);
  expect(data.scans).toHaveLength(1);
  expect(data.scan_floors).toHaveLength(0);
  await page.reload();
  await expect(page.getByTitle("905 Pearl Park")).toBeVisible();
});
for (const [status, code, title] of [
  [403, "42501", "Workspace access denied"],
  [401, "PGRST301", "Your sign-in could not be verified"],
  [503, "", "Workspace could not be loaded"],
] as const)
  test(`scan load ${status} cannot look like an empty workspace`, async ({
    page,
  }) => {
    await workspace(page);
    await page.route("**/rest/v1/spatial_scans**", (route) =>
      route.fulfill({ status, json: { code, message: "Isolated failure" } }),
    );
    await page.goto("/editor");
    await expect(page.getByRole("heading", { name: title })).toBeVisible({
      timeout: 15000,
    });
    await expect(
      page.getByRole("button", { name: "Add 3D Space", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("combobox", { name: "Current scan" }),
    ).toHaveCount(0);
  });
test("saving an existing model reuses the saved scan", async ({ page }) => {
  const data = await unifiedFixture(page);
  await page.goto("/editor");
  await expect(page.getByTitle("905 Pearl Park")).toBeVisible();
  await openAccountAction(page, "Manage 3D Space");
  await page
    .getByRole("button", { name: "Edit current 3D Space", exact: true })
    .click();
  await page.getByLabel("3D Tour URL").fill(String(data.scans[0].original_url));
  await page
    .getByRole("button", { name: "Save & open 3D Space", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(data.scans).toHaveLength(1);
  expect(data.scan_floors).toHaveLength(1);
});

test("a saved scan without floors supports Add Space and marker persistence", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  data.floors = [];
  data.scan_floors = [];
  await page.goto("/editor");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await openAccountAction(page, "Add Space");
  await page
    .getByRole("button", { name: /Choose a model surface/ })
    .press("Enter");
  await page
    .getByRole("button", { name: "Use Doorway Position", exact: true })
    .click();
  await page.getByLabel("Space number").fill("TEST-FLOORLESS");
  await chooseSpaceOption(page.getByRole("dialog"), "Category", "Office");
  await chooseSpaceOption(page.getByRole("dialog"), "Space type", "Office");
  await page
    .getByLabel("Space name", { exact: true })
    .fill("Floorless room fixture");
  await expect(
    page.getByRole("combobox", { name: "Floor (optional)", exact: true }),
  ).toHaveValue("");
  await page
    .getByRole("button", { name: "Save space and occupancy", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(data.floors).toHaveLength(0);
  expect(data.spaces[0].floor_id).toBeNull();
  expect(data.markers[0].floor_id).toBeNull();
  expect(data.spaces[0].status).toBe("Reserved");
  await page.reload();
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await expect(
    page.getByLabel("Space actions for Floorless room fixture"),
  ).toBeVisible();
});

for (const width of [390, 1440])
  test(`custom marker uses ${width < 640 ? "a compact launcher" : "one bounded popup"} and closes before details at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const data = await unifiedFixture(page);
    data.spaces.push({
      id: "office",
      building_id: "b1",
      floor_id: "f3",
      office_number: "L-30",
      name: "Tract Bio",
      status: "Occupied",
      type: "Private office",
    });
    data.markers.push({
      id: "marker",
      building_id: "b1",
      floor_id: "f3",
      scan_id: "saved",
      space_id: "office",
      title: "Tract Bio",
      visible: true,
      position_x: 1,
      position_y: 2,
      position_z: 3,
    });
    await page.goto("/editor");
    await expect
      .poll(() =>
        page.evaluate(() => (window as any).__testActions?.length || 0),
      )
      .toBe(1);
    expect(
      await page.evaluate(() => (window as any).__testActions[0].actions),
    ).toEqual({
      opening: false,
      navigating: false,
      docking: false,
      sharing: false,
    });
    const click = () =>
      page.evaluate(() => {
        const id = [...(window as any).__testTags.keys()][0];
        (window as any).__testEmitClick(id);
      });
    await click();
    const popup = page.getByRole("region", { name: "Space preview" });
    const launcher = page.getByRole("button", {
      name: "L-30 · Space details",
      exact: true,
    });
    const dialog = page.getByRole("dialog");
    const preview = width < 640 ? launcher : popup;
    const openDetails = () =>
      (width < 640
        ? launcher
        : popup.getByRole("button", { name: "View details", exact: true })
      ).click();
    await expect(preview).toBeVisible();
    if (width < 640) {
      await expect(popup).toHaveCount(0);
      await expect(dialog).toHaveCount(0);
    } else {
      await expect(popup).toContainText("Occupied — company not recorded");
      await expect(popup).not.toContainText("No company assigned");
      const view = (await page.locator(".viewer-frame").boundingBox())!;
      for (const [x, y] of [
        [120, 240],
        [view.width - 80, 240],
        [120, view.height - 130],
        [view.width - 80, view.height - 130],
      ]) {
        await page.evaluate(
          ([x, y]) => (window as any).__testProject(x, y),
          [x, y],
        );
        await expect(popup).toBeVisible();
        await expect
          .poll(() => page.locator(".popup-connector line").getAttribute("x1"))
          .toBe(String(x));
        await expect
          .poll(() => page.locator(".popup-connector line").getAttribute("y1"))
          .toBe(String(y));
        const box = (await popup.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(view.x);
        expect(box.y).toBeGreaterThanOrEqual(view.y);
        expect(box.x + box.width).toBeLessThanOrEqual(view.x + view.width);
        expect(box.y + box.height).toBeLessThanOrEqual(
          view.y + view.height - 70,
        );
      }
      await expect(popup).toHaveAttribute("data-placement", "above");
      await page.getByRole("button", { name: "Search spaces" }).click();
      await page.evaluate(
        ([x, y]) => (window as any).__testProject(x, y),
        [view.width - 80, Math.floor(view.height / 2)],
      );
      await expect(popup).toBeVisible();
      const popupBox = await popup.boundingBox();
      const sidebarBox = await page
        .locator(".spaces-navigator[data-open='true']")
        .boundingBox();
      expect(
        popupBox!.x >= sidebarBox!.x + sidebarBox!.width ||
          popupBox!.x + popupBox!.width <= sidebarBox!.x,
      ).toBe(true);
      await page.getByRole("button", { name: "Close Spaces" }).click();
      await expect(popup).toBeVisible();
    }
    await page.screenshot({
      path: `test-results/popup-corrected-${width}.png`,
    });
    await openDetails();
    await expect(dialog).toContainText("Occupied — company not recorded");
    await expect(preview).toHaveCount(0);
    await click();
    await expect(preview).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await click();
    await openDetails();
    await page
      .getByRole("button", { name: "Add New Company", exact: true })
      .click();
    await page
      .getByLabel("Company name", { exact: true })
      .fill("Actual TractBio Company");
    await page
      .getByRole("button", { name: "Save company", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await click();
    if (width >= 640) {
      await expect(popup).toContainText("Actual TractBio Company");
      await expect(popup).not.toContainText("company not recorded");
    }
    await openDetails();
    await expect(dialog).toContainText("Actual TractBio Company");
    await page
      .getByRole("button", {
        name: "End assignment and confirm Available",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await click();
    if (width < 640) {
      await openDetails();
      await expect(dialog).toContainText("No company assigned");
      await expect(dialog.getByLabel("Confirmed occupancy")).toHaveValue(
        "Available",
      );
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
    } else {
      await expect(popup).toContainText("Vacant · No company assigned");
      await expect(
        popup.getByRole("button", {
          name: "Assign Company / View details",
          exact: true,
        }),
      ).toBeVisible();
    }
    await page.evaluate(() =>
      (window as any).__testEmitClick("native-original"),
    );
    await expect(popup).toHaveCount(0);
    expect(
      await page.evaluate(
        () =>
          (window as any).__testActions.some(
            (v: any) => v.id === "native-original",
          ) || (window as any).__testClosed.includes("native-original"),
      ),
    ).toBe(false);
  });

test("blueprint reports actual status coverage before any mapping is approved", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  data.floors = [];
  data.scan_floors = [];
  data.spaces.push(
    {
      id: "occupied-l27",
      building_id: "b1",
      office_number: "L-27",
      name: "Legacy occupied",
      status: "Occupied",
    },
    {
      id: "occupied-l30",
      building_id: "b1",
      office_number: "L-30",
      name: "Legacy occupied",
      status: "Occupied",
    },
    {
      id: "available-l26",
      building_id: "b1",
      office_number: "L-26",
      name: "",
      status: "Available",
    },
    {
      id: "reserved-l29",
      building_id: "b1",
      office_number: "L-29",
      name: "",
      status: "Reserved",
    },
  );
  await page.goto("/editor");
  await page.getByRole("button", { name: "2D", exact: true }).click();

  await page.getByRole("button", { name: "Occupied", exact: true }).click();
  const occupiedCoverage = page.getByRole("status", {
    name: "Occupied FloorPlan coverage",
  });
  await expect(occupiedCoverage).toContainText(
    "2 Occupied spaces — 0 mapped to this FloorPlan.",
  );
  await expect(occupiedCoverage).toContainText(
    "L-27, L-30 need an approved space-number mapping",
  );
  await occupiedCoverage
    .getByRole("button", { name: "Review polygons", exact: true })
    .click();
  await expect(
    page.getByRole("complementary", { name: "Source space inventory" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Available", exact: true }).click();
  await expect(
    page.getByRole("status", { name: "Available FloorPlan coverage" }),
  ).toContainText("1 Available spaces — 0 mapped to this FloorPlan.");
  await page.getByRole("button", { name: "Reserved", exact: true }).click();
  await expect(
    page.getByRole("status", { name: "Reserved FloorPlan coverage" }),
  ).toContainText("1 Reserved spaces — 0 mapped to this FloorPlan.");
  await page.getByRole("button", { name: "All Spaces", exact: true }).click();
  await expect(page.locator(".blueprint-coverage")).toHaveCount(0);
});

for (const width of [390, 1440])
  test(`L-30 owner editor separates room and company and keeps model interactive at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const data = await unifiedFixture(page);
    data.spaces.push({
      id: "l30",
      building_id: "b1",
      floor_id: null,
      office_number: "L-30",
      name: "Tract Bio",
      type: "Private office",
      status: "Occupied",
      capacity: 1,
      area: 0,
    });
    data.markers.push({
      id: "l30-marker",
      building_id: "b1",
      floor_id: null,
      scan_id: "saved",
      space_id: "l30",
      title: "Tract Bio",
      visible: true,
      position_x: 1,
      position_y: 2,
      position_z: 3,
    });
    await page.goto("/editor");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const clickMarker = () =>
      page.evaluate(() => {
        const id = [...(window as any).__testTags.keys()][0];
        (window as any).__testEmitClick(id);
      });
    await expect
      .poll(() => page.evaluate(() => (window as any).__testTags?.size || 0))
      .toBe(1);
    await clickMarker();
    const popup = page.getByRole("region", { name: "Space preview" });
    if (width === 390) {
      await openSpaceDetailsIfCollapsed(page, "L-30");
    } else {
      await expect(popup).toContainText("Occupied — company not recorded");
      await popup
        .getByRole("button", { name: "View details", exact: true })
        .click();
    }
    const panel = page.getByRole("dialog");
    await expect(panel).toBeVisible();
    await expect(panel.locator(".owner-status")).toHaveText(
      "Occupied — company not recorded",
    );
    await expect(popup).toHaveCount(0);
    await expect(page.getByLabel("Space name", { exact: true })).toHaveValue(
      "Tract Bio",
    );
    await expect(page.getByLabel("Suggested company")).toHaveValue("TractBio");
    await expect(
      page.getByRole("combobox", { name: "Assign company", exact: true }),
    ).toHaveValue("");
    expect(data.companies).toHaveLength(0);
    expect(data.occupancies).toHaveLength(0);
    expect(
      await page
        .getByTitle("905 Pearl Park")
        .evaluate((el) => !!el.closest('[aria-hidden="true"]')),
    ).toBe(false);
    await page
      .getByTitle("905 Pearl Park")
      .click({ position: { x: Math.min(width / 3, 500), y: 250 } });
    await expect(panel).toBeVisible();
    await page.getByLabel("Suggested company").fill("Candidate only");
    await page
      .getByRole("button", { name: "Use suggestion", exact: true })
      .click();
    await expect(page.getByLabel("Company name", { exact: true })).toHaveValue(
      "Candidate only",
    );
    await page.getByRole("button", { name: "Back to room" }).click();
    await expect(panel).toBeVisible();
    await expect(page.getByLabel("Space name", { exact: true })).toHaveValue(
      "Tract Bio",
    );
    expect(data.companies).toHaveLength(0);
    expect(data.spaces[0].name).toBe("Tract Bio");
    await page.getByLabel("Suggested company").fill("TractBio");
    await page
      .getByRole("button", { name: "Use suggestion", exact: true })
      .click();
    await page.getByLabel("Contact email").fill("private-contact@example.test");
    await page
      .getByRole("button", { name: "Save company", exact: true })
      .click();
    await expect(
      page.getByRole("combobox", { name: "Assign company", exact: true }),
    ).toHaveValue(data.companies[0].id);
    let reloads = 0;
    page.on("request", (req) => {
      if (req.isNavigationRequest() && req.frame().parentFrame()) reloads++;
    });
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await expect(panel).toHaveCount(0);
    expect(data.spaces[0].name).toBe("Tract Bio");
    expect(data.companies[0].name).toBe("TractBio");
    expect(data.occupancies[0].company_id).toBe(data.companies[0].id);
    expect(reloads).toBe(0);
    await page.reload();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await openSpaceEditor(page, "Tract Bio");
    await expect(panel.locator(".owner-room-summary > strong")).toHaveText(
      "TractBio",
    );
    await expect(
      page.getByRole("heading", { name: "3D marker", exact: true }),
    ).toBeVisible();
    await expect(panel).toContainText("1.000, 2.000, 3.000");
    await page.screenshot({
      path: `test-results/l30-owner-editor-${width}.png`,
    });
    await page
      .getByRole("button", { name: "Remove Marker", exact: true })
      .click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    expect(data.markers).toHaveLength(1);
    await page
      .getByRole("button", { name: "Keep editing", exact: true })
      .click();
    expect(data.markers).toHaveLength(1);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page
      .getByRole("button", { name: "Admin: Profile and account", exact: true })
      .click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const events = (window as any).__testLifecycle;
          const unsubscribe = events.indexOf("off");
          return unsubscribe >= 0 && unsubscribe < events.indexOf("disconnect");
        }),
      )
      .toBe(true);
    await expect(page).toHaveURL(/\/experience$/);
    await page.getByRole("link", { name: "Admin", exact: true }).click();
    await page.getByLabel("Email address").fill("owner@example.test");
    await page.getByLabel("Password", { exact: true }).fill("test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByTitle("905 Pearl Park")).toBeVisible();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await openSpaceEditor(page, "Tract Bio");
    await expect(panel.locator(".owner-room-summary > strong")).toHaveText(
      "TractBio",
    );
  });

test("reserved owner editor restores scheduled company and dates", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  data.spaces.push({
    id: "reserved",
    building_id: "b1",
    floor_id: null,
    name: "Reserved lab",
    office_number: "TEST-RESERVED",
    category: "Lab",
    type: "Private office",
    status: "Reserved",
    capacity: 1,
  });
  data.companies.push({
    id: "future-company",
    building_id: "b1",
    name: "Future Tenant",
    contact_email: "private@example.test",
    status: "Active",
  });
  data.occupancies.push({
    id: "reservation",
    building_id: "b1",
    space_id: "reserved",
    company_id: "future-company",
    starts_on: "2099-01-01",
    ends_on: "2099-02-01",
  });
  await page.goto("/editor");
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await openSpaceEditor(page, "Reserved lab");
  await expect(page.getByLabel("Confirmed occupancy")).toHaveValue("Reserved");
  await expect(
    page.getByRole("combobox", { name: "Assign company", exact: true }),
  ).toHaveValue("future-company");
  await expect(page.getByLabel("Occupancy starts")).toHaveValue("2099-01-01");
  await expect(
    page.getByRole("dialog").locator(".owner-room-summary > strong"),
  ).toHaveText("Future Tenant");
  await page
    .getByRole("button", { name: "Save space and occupancy", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(data.occupancies).toHaveLength(1);
  expect(data.spaces[0].status).toBe("Reserved");
});
test("owner editor does not expose contacts for a property outside the account", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  data.buildings[0].owner_id = "other-owner";
  data.spaces.push({
    id: "private",
    building_id: "b1",
    floor_id: "f3",
    name: "Private room",
    status: "Occupied",
    type: "Private office",
  });
  data.companies.push({
    id: "private-company",
    building_id: "b1",
    name: "Private company",
    contact_email: "never-render@example.test",
  });
  data.occupancies.push({
    id: "private-assignment",
    building_id: "b1",
    space_id: "private",
    company_id: "private-company",
    starts_on: "2020-01-01",
    ends_on: null,
  });
  await page.goto("/editor");
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await openSpaceEditor(page, "Private room");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
  await expect(page.getByLabel("Contact email")).toHaveCount(0);
  await expect(page.getByRole("dialog")).not.toContainText(
    "never-render@example.test",
  );
});

for (const width of [390, 1440])
  test(`number-only doorway room completes Available Occupied Available at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const data = await unifiedFixture(page);
    data.floors = [];
    data.scan_floors = [];
    await page.goto("/editor");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await openAccountAction(page, "Add Space");
    await page
      .getByRole("button", { name: /Choose a model surface/ })
      .press("Enter");
    await expect(
      page.getByRole("button", { name: "Use Doorway Position", exact: true }),
    ).toBeVisible();
    expect(data.spaces).toHaveLength(0);
    expect(data.markers).toHaveLength(0);
    await page
      .getByRole("button", { name: "Adjust Doorway Position", exact: true })
      .click();
    await page.evaluate(
      () => ((window as any).__testHit = { x: 4, y: 5, z: 6 }),
    );
    await page
      .getByRole("button", { name: /Choose a model surface/ })
      .press("Enter");
    await page
      .getByRole("button", { name: "Use Doorway Position", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    expect(data.spaces).toHaveLength(0);
    await page.getByLabel("Space number").fill("TEST-DOOR-101");
    await chooseSpaceOption(page.getByRole("dialog"), "Category", "Office");
    await chooseSpaceOption(page.getByRole("dialog"), "Space type", "Office");
    await expect(page.getByLabel("Space name", { exact: true })).toHaveValue(
      "",
    );
    await page.getByLabel("Confirmed occupancy").selectOption("Available");
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(data.spaces).toHaveLength(1);
    expect(data.spaces[0].name).toBe("");
    expect(data.companies).toHaveLength(0);
    expect(data.occupancies).toHaveLength(0);
    expect(data.markers).toHaveLength(1);
    const initial = JSON.parse(JSON.stringify(data.markers[0]));
    const roomId = data.spaces[0].id;
    expect([
      initial.position_x,
      initial.position_y,
      initial.position_z,
    ]).toEqual([4, 5, 6]);
    const tag = () =>
      page.evaluate(() =>
        [...(window as any).__testTags.entries()].find(([, t]: any) =>
          t.label.includes("TEST-DOOR-101"),
        ),
      );
    await expect
      .poll(async () => ((await tag()) as any)?.[1]?.color?.g || 0)
      .toBeGreaterThan(0.5);
    const sdkId = ((await tag()) as any)[0];
    let navigations = 0;
    page.on("request", (req) => {
      if (req.isNavigationRequest() && req.frame().parentFrame()) navigations++;
    });
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await openSpaceEditor(page, "TEST-DOOR-101");
    await page
      .getByRole("button", { name: "Add New Company", exact: true })
      .click();
    await page
      .getByLabel("Company name", { exact: true })
      .fill("Lifecycle Tenant");
    await page
      .getByRole("button", { name: "Save company", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect
      .poll(async () => ((await tag()) as any)?.[1]?.color?.b || 0)
      .toBe(212 / 255);
    expect(((await tag()) as any)[0]).toBe(sdkId);
    expect(((await tag()) as any)[1].label).toContain("Lifecycle Tenant");
    await page.evaluate((id) => (window as any).__testEmitClick(id), sdkId);
    const popup = page.getByRole("region", { name: "Space preview" });
    if (width === 390) {
      await openSpaceDetailsIfCollapsed(page, "TEST-DOOR-101");
      await expect(
        page.getByRole("dialog").locator(".owner-room-summary > strong"),
      ).toHaveText("Lifecycle Tenant");
    } else {
      await expect(popup.locator(".eyebrow")).toHaveText("TEST-DOOR-101");
      await expect(
        popup.getByRole("heading", { name: "Lifecycle Tenant", exact: true }),
      ).toBeVisible();
      await expect(popup.getByTestId("popup-company")).toHaveCount(0);
      await popup
        .getByRole("button", { name: "View details", exact: true })
        .click();
    }
    await page
      .getByRole("button", {
        name: "End assignment and confirm Available",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect
      .poll(async () => ((await tag()) as any)?.[1]?.color?.g || 0)
      .toBeGreaterThan(0.5);
    expect(((await tag()) as any)[0]).toBe(sdkId);
    expect(data.spaces[0].id).toBe(roomId);
    expect(data.spaces[0].status).toBe("Available");
    expect(data.spaces[0].office_number).toBe("TEST-DOOR-101");
    expect(data.markers).toEqual([initial]);
    expect(data.occupancies).toHaveLength(1);
    expect(data.occupancies[0].ended_at).toBeTruthy();
    expect(data.occupancies[0].ends_on).toBe(data.occupancies[0].starts_on);
    expect(data.companies).toHaveLength(1);
    expect(navigations).toBe(0);
    await expectWorkspaceCounts(page, 1, 0);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Occupancy status", exact: true })
      .selectOption("Occupied");
    await expect
      .poll(() => page.evaluate(() => (window as any).__testTags.size))
      .toBe(0);
    await page
      .getByRole("combobox", { name: "Occupancy status", exact: true })
      .selectOption("Available");
    await expect
      .poll(() => page.evaluate(() => (window as any).__testTags.size))
      .toBe(1);
    await page.reload();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await openSpaceEditor(page, "TEST-DOOR-101");
    await expect(page.getByLabel("Confirmed occupancy")).toHaveValue(
      "Available",
    );
    await expect(
      page.getByRole("combobox", { name: "Assign company", exact: true }),
    ).toHaveValue("");
    await expect(page.getByLabel("Space name", { exact: true })).toHaveValue(
      "",
    );
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page
      .getByRole("button", { name: "Admin: Profile and account", exact: true })
      .click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/experience$/);
    await page.getByRole("link", { name: "Admin", exact: true }).click();
    await page.getByLabel("Email address").fill("owner@example.test");
    await page.getByLabel("Password", { exact: true }).fill("test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByTitle("905 Pearl Park")).toBeVisible();
    expect(data.spaces).toHaveLength(1);
    expect(data.markers).toEqual([initial]);
  });

for (const width of [390, 1440])
  test(`blueprint and 3D share automatic active/future/move-out lifecycle at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const data = await unifiedFixture(page);
    data.floors = [];
    data.scan_floors = [];
    data.spaces.push({
      id: "mapped-room",
      building_id: "b1",
      office_number: "L-30",
      name: "",
      status: "Available",
      type: "Other",
      capacity: 1,
    });
    data.markers.push({
      id: "mapped-marker",
      space_id: "mapped-room",
      building_id: "b1",
      scan_id: "saved",
      title: "L-30",
      visible: true,
      position_x: 4,
      position_y: 5,
      position_z: 6,
    });
    const coordinates = JSON.stringify(data.markers);
    await page.goto("/editor");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const getTag = () =>
      page.evaluate(() =>
        [...(window as any).__testTags.entries()].find(([, t]: any) =>
          t.label.includes("L-30"),
        ),
      );
    await expect.poll(async () => !!(await getTag())).toBe(true);
    const tagId = (await getTag())![0];
    let navigations = 0;
    page.on("request", (req) => {
      if (req.isNavigationRequest() && req.frame().parentFrame()) navigations++;
    });
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const polygon = page.getByTestId("polygon-L-30");
    const player = page.locator(".matterport-view");
    await expect(player).toHaveAttribute("aria-hidden", "true");
    await expect(player).toHaveAttribute("inert", "");
    const playerBounds = await player.boundingBox();
    expect(playerBounds!.width).toBeGreaterThan(300);
    expect(playerBounds!.height).toBeGreaterThan(300);
    expect(
      await player.evaluate((el) => getComputedStyle(el).display),
    ).not.toBe("none");

    await expect(polygon).toHaveAttribute("data-status", "Unregistered");
    await page.locator('[data-room-key="pearl-l7-l-30"]').press("Enter");
    await expect(page.getByLabel("Link existing space")).toHaveValue(
      "mapped-room",
    );
    await page
      .getByLabel("I reviewed the source boundary and confirm this mapping")
      .check();
    await page
      .getByRole("button", { name: "Approve and save mapping", exact: true })
      .click();
    await expect(polygon).toHaveAttribute("data-status", "Available");
    await expect(polygon).toHaveAttribute("fill", "#B8C9B1");
    expect(data.room_polygons).toHaveLength(1);
    const polygonId = data.room_polygons[0].id;
    await page
      .getByRole("button", { name: "Close polygon review", exact: true })
      .click();
    const open = async () => {
      await expect(
        page.getByRole("button", { name: "2D", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await polygon.click();
      if (width < 640) {
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await page
          .getByRole("button", { name: "L-30 · Space details", exact: true })
          .click();
      }
    };
    await open();
    await expect(page.getByRole("dialog")).toContainText("485 SF");
    await page
      .getByRole("button", { name: "Add New Company", exact: true })
      .click();
    await page
      .getByLabel("Company name", { exact: true })
      .fill("Blueprint Tenant");
    await page
      .getByRole("button", { name: "Save company", exact: true })
      .click();
    await expect(page.getByLabel("Confirmed occupancy")).toHaveValue(
      "Occupied",
    );
    await expect(page.getByLabel("Confirmed occupancy")).toBeDisabled();
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(polygon).toHaveAttribute("data-status", "Occupied");
    await expect(polygon).toHaveAttribute("fill", "#C4B5D4");
    await expect
      .poll(async () => (await getTag())![1].color)
      .toEqual({
        r: 196 / 255,
        g: 181 / 255,
        b: 212 / 255,
      });
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(
      page.locator('[data-space-id="mapped-room"] .compact-space-row-dot'),
    ).toHaveCSS("background-color", "rgb(196, 181, 212)");
    await page
      .getByRole("button", { name: "Close Spaces", exact: true })
      .click();
    expect((await getTag())![0]).toBe(tagId);
    await expectWorkspaceCounts(page, 1, 1);
    await page.getByRole("button", { name: "Occupied", exact: true }).click();
    await expect(polygon).toHaveAttribute("fill", "#C4B5D4");
    await expect(polygon).toHaveAttribute("fill-opacity", "0.42");
    await expect(
      page.getByRole("status", { name: "Occupied FloorPlan coverage" }),
    ).toContainText("1 Occupied spaces — 1 mapped to this FloorPlan.");
    await page.screenshot({
      path: `test-results/blueprint-occupied-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Available", exact: true }).click();
    await expect(
      page.locator('[data-room-key="pearl-l7-l-30"]'),
    ).toHaveAttribute("opacity", "0.16");
    await page.getByRole("button", { name: "All Spaces", exact: true }).click();
    // Filtering may rebuild hidden tags; ordinary assignment edits below retain identity.
    await expect.poll(async () => !!(await getTag())).toBe(true);
    const afterFilterId = (await getTag())![0];
    await open();
    await page
      .getByRole("button", {
        name: "End assignment and confirm Available",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(polygon).toHaveAttribute("fill", "#B8C9B1");
    await expect.poll(async () => (await getTag())![1].color.g).toBe(201 / 255);
    expect((await getTag())![0]).toBe(afterFilterId);
    await open();
    await page
      .getByRole("combobox", { name: "Assign company", exact: true })
      .selectOption(String(data.companies[0].id));
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await page
      .getByLabel("Occupancy starts (effective date)", { exact: true })
      .fill(tomorrow);
    await expect(page.getByLabel("Confirmed occupancy")).toHaveValue(
      "Reserved",
    );
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(polygon).toHaveAttribute("fill", "#E8D59E");
    await expect.poll(async () => (await getTag())![1].color.r).toBe(232 / 255);
    await page.clock.setFixedTime(new Date(`${tomorrow}T12:00:00Z`));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(polygon).toHaveAttribute("data-status", "Occupied");
    await expect
      .poll(async () => (await getTag())![1].color)
      .toEqual({
        r: 196 / 255,
        g: 181 / 255,
        b: 212 / 255,
      });
    await open();
    await page
      .getByRole("button", {
        name: "End assignment and confirm Available",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(polygon).toHaveAttribute("fill", "#B8C9B1");
    await page.screenshot({
      path: `test-results/blueprint-available-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(page.getByTitle("905 Pearl Park")).toBeVisible();
    expect(navigations).toBe(0);
    expect(data.spaces).toHaveLength(1);
    expect(data.markers).toHaveLength(1);
    expect(JSON.stringify(data.markers)).toBe(coordinates);
    expect(data.room_polygons[0].id).toBe(polygonId);
    expect(data.occupancies).toHaveLength(2);
    expect(data.occupancies.every((o) => o.ended_at)).toBe(true);
    await page.reload();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(polygon).toHaveAttribute("data-status", "Available");
    await page
      .getByRole("button", { name: "Admin: Profile and account", exact: true })
      .click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(/\/experience$/);
    await page.getByRole("link", { name: "Admin", exact: true }).click();
    await page.getByLabel("Email address").fill("owner@example.test");
    await page.getByLabel("Password", { exact: true }).fill("test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(polygon).toHaveAttribute("data-status", "Available");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(JSON.stringify(data.markers)).toBe(coordinates);
  });

test("blueprint source review, drawing, unregistered scope and missing 3D positions", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  await page.goto("/editor");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.locator(".blueprint-canvas image")).toHaveAttribute(
    "href",
    "/blueprints/pearl-l7.webp",
  );
  await expectWorkspaceCounts(page, 0, 0);
  await page
    .getByRole("button", { name: "Review polygons", exact: true })
    .click();
  await page.getByLabel("Find source space").fill("L-30");
  await page
    .getByRole("button", {
      name: "L-30 · Small Lab · Review trace",
      exact: true,
    })
    .click();
  const svg = page.locator(".blueprint-canvas");
  // Move the selected source walls into the open canvas before tracing. The
  // review inspector deliberately remains available beside the drawing.
  const canvasBounds = (await svg.boundingBox())!;
  await page.mouse.move(
    canvasBounds.x + canvasBounds.width * 0.4,
    canvasBounds.y + canvasBounds.height * 0.5,
  );
  await page.mouse.down();
  await page.mouse.move(
    canvasBounds.x + canvasBounds.width * 0.15,
    canvasBounds.y + canvasBounds.height * 0.5,
    { steps: 5 },
  );
  await page.mouse.up();
  await page
    .getByRole("button", { name: "Draw boundary", exact: true })
    .click();
  async function clickPoint(x: number, y: number) {
    const p = await svg.evaluate(
      (el, xy) => {
        const pt = new DOMPoint(xy[0], xy[1]).matrixTransform(
          (el as SVGSVGElement).getScreenCTM()!,
        );
        return { x: pt.x, y: pt.y };
      },
      [x, y],
    );
    await page.mouse.click(p.x, p.y);
  }
  for (const p of [
    [2326, 885],
    [2682, 885],
    [2739, 909],
    [2693, 1017],
    [2632, 989.52],
    [2326, 989.52],
  ])
    await clickPoint(p[0], p[1]);
  await page
    .getByRole("button", { name: "Finish drawing", exact: true })
    .click();
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(
    page.getByText(
      "Draft saved. Review and approve before occupancy coloring.",
    ),
  ).toBeVisible();
  expect(data.room_polygons[0].approved).toBe(false);
  await page
    .getByRole("button", {
      name: "Register this space in owner editor",
      exact: true,
    })
    .click();
  await expect(page.getByLabel("Space number")).toHaveValue("L-30");
  await expect(page.getByLabel("Confirmed occupancy")).toHaveValue("Reserved");
  await chooseSpaceOption(page.getByRole("dialog"), "Space type", "Small Lab");
  await page
    .getByRole("button", { name: "Save space and occupancy", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Review polygons", exact: true })
    .click();
  await page.locator('[data-room-key="pearl-l7-l-30"]').press("Enter");
  await page
    .getByRole("button", { name: "Edit space details", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Go to Space in 3D", exact: true })
    .click();
  await expect(
    page.getByText(
      "L-30: no saved navigation viewpoint. Use Set Room Viewpoint at its entrance.",
    ),
  ).toBeVisible();
  expect(data.markers).toHaveLength(0);
});

for (const width of [375, 768, 1024])
  test(`blueprint zoom, pan and review controls fit ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await unifiedFixture(page);
    await page.goto("/editor");
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const svg = page.locator(".blueprint-canvas");
    await expect(svg).toHaveAttribute("data-fit-viewport", /.+/);
    await page.waitForTimeout(350);
    const original = await svg.getAttribute("viewBox");
    await page
      .getByRole("button", { name: "Zoom blueprint in", exact: true })
      .click();
    await expect(svg).not.toHaveAttribute("viewBox", original!);
    await page.getByRole("button", { name: "Fit plan", exact: true }).click();
    await expect(svg).toHaveAttribute("viewBox", original!);
    const rect = await svg.boundingBox();
    await page.mouse.move(
      rect!.x + rect!.width * 0.4,
      rect!.y + rect!.height * 0.65,
    );
    await page.mouse.down();
    await page.mouse.move(
      rect!.x + rect!.width * 0.4 + 60,
      rect!.y + rect!.height * 0.65 + 40,
      { steps: 5 },
    );
    await page.mouse.up();
    await expect(svg).not.toHaveAttribute("viewBox", original!);
    await page
      .getByRole("button", { name: "Review polygons", exact: true })
      .click();
    const polygonReview = page.getByRole("complementary", {
      name: "Source space inventory",
      exact: true,
    });
    await expect(polygonReview).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Search spaces", exact: true }),
    ).toBeHidden();
    await polygonReview
      .getByRole("button", { name: "Close polygon review", exact: true })
      .click();
    await expect(polygonReview).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Search spaces", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

for (const width of [390, 1440])
  test(`room viewpoint capture, blueprint navigation, search and persistence at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const data = await unifiedFixture(page);
    for (const [id, number, x] of [
      ["nav-l30", "L-30", 1],
      ["nav-l27", "L-27", 10],
    ] as const) {
      data.spaces.push({
        id,
        building_id: "b1",
        office_number: number,
        name: "",
        type: "Private office",
        status: "Available",
      });
      data.markers.push({
        id: `marker-${id}`,
        building_id: "b1",
        scan_id: "saved",
        space_id: id,
        title: number,
        visible: true,
        position_x: x,
        position_y: 2,
        position_z: 3,
      });
    }
    // A correctly approved existing mapping opens the same room panel.
    const pearlPlan = JSON.parse(readFileSync("src/lib/pearl-l7.json", "utf8"));
    const source = pearlPlan.rooms.find((r: any) => r.room_number === "L-30")!;
    const blueprintId = data.blueprints[0].id;
    data.room_polygons.push({
      id: "nav-polygon",
      blueprint_id: blueprintId,
      building_id: "b1",
      source_room_key: source.key,
      room_number: "L-30",
      points: source.points,
      approved: true,
      rentable: true,
      space_id: "nav-l30",
      revision: 1,
    });
    const originalMarkers = JSON.stringify(data.markers);
    let reloads = 0;
    page.on("request", (r) => {
      if (r.isNavigationRequest() && r.frame().parentFrame()) reloads++;
    });
    await page.goto("/editor");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await expect(page.locator(".room-label-layer")).toHaveCount(0);
    const baseline = reloads;
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const navigator = page.locator(".spaces-navigator");
    await expect(navigator.locator('[data-space-id="nav-l30"]')).toContainText(
      "485 sq ft",
    );
    await expect(
      navigator.locator('[data-space-id="nav-l30"]'),
    ).not.toContainText("Private Office");
    await navigator
      .getByRole("button", { name: "Go to space L-30 · Available" })
      .click();
    await expect(
      page.getByText(/L-30: no saved navigation viewpoint/),
    ).toBeVisible();
    expect(await page.evaluate(() => (window as any).__testMoves)).toHaveLength(
      0,
    );
    if (width < 640)
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
    await navigator
      .locator('[data-space-id="nav-l30"]')
      .getByRole("button", { name: "Set Space Viewpoint", exact: true })
      .click();
    await page.evaluate(() =>
      (window as any).__testCamera({ mode: "mode.dollhouse" }),
    );
    await page
      .getByRole("button", { name: "Capture Current Viewpoint" })
      .click();
    await expect(page.getByText(/Walk to a space entrance/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Save Space Viewpoint" }),
    ).toHaveCount(0);
    await page.evaluate(() =>
      (window as any).__testCamera({ mode: "mode.inside" }),
    );
    await page
      .getByRole("button", { name: "Capture Current Viewpoint" })
      .click();
    await page.getByRole("button", { name: "Save Space Viewpoint" }).click();
    await expect(
      page.getByRole("button", { name: "Test Space Navigation" }),
    ).toBeVisible();
    expect(data.room_viewpoints).toHaveLength(1);
    const savedViewpoint = { ...data.room_viewpoints[0] };
    const savedRotation = {
      x: Number(savedViewpoint.rotation_x),
      y: Number(savedViewpoint.rotation_y),
    };
    const entranceRotation = {
      x: savedRotation.x,
      y:
        (Math.atan2(
          Number(savedViewpoint.position_x) - 1,
          Number(savedViewpoint.position_z) - 3,
        ) *
          180) /
        Math.PI,
    };
    async function turnAwayFromSavedView() {
      await page.evaluate((rotation) => {
        (window as any).__testCamera({
          rotation: { x: rotation.x + 15, y: rotation.y + 80 },
        });
      }, savedRotation);
      expect(
        await page.evaluate(() => (window as any).__testPose.rotation),
      ).not.toEqual(savedRotation);
      return page.evaluate(() => (window as any).__testMoves.length);
    }
    async function expectRoomArrival(
      previousMoves: number,
      rotation = savedRotation,
    ) {
      await expect
        .poll(() => page.evaluate(() => (window as any).__testPose))
        .toMatchObject({
          mode: "mode.inside",
          sweep: savedViewpoint.sweep_id,
          position: {
            x: savedViewpoint.position_x,
            y: savedViewpoint.position_y,
            z: savedViewpoint.position_z,
          },
          rotation,
        });
      await expect(page.locator(".viewer-frame")).toHaveAttribute(
        "data-panorama-transition",
        "idle",
      );
      const moves = await page.evaluate(
        (start) => (window as any).__testMoves.slice(start),
        previousMoves,
      );
      for (const move of moves)
        expect(move).toEqual({
          id: savedViewpoint.sweep_id,
          options: { rotation, transition: "instant" },
        });
    }
    const beforeTestNavigation = await turnAwayFromSavedView();
    await page.getByRole("button", { name: "Test Space Navigation" }).click();
    await expectRoomArrival(beforeTestNavigation);
    if (width >= 640)
      await page.getByRole("button", { name: "Close preview" }).click();
    else
      await expect(
        page.getByRole("button", { name: "L-30 · Space details", exact: true }),
      ).toBeVisible();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await page.locator(`[data-room-key="${source.key}"]`).click();
    if (width < 640)
      await page
        .getByRole("button", { name: "L-30 · Space details", exact: true })
        .click();
    const beforeBlueprintNavigation = await turnAwayFromSavedView();
    await page
      .getByRole("button", { name: "Go to Space in 3D", exact: true })
      .click();
    await expectRoomArrival(beforeBlueprintNavigation, entranceRotation);
    const beforeSavedViewRestore = await page.evaluate(
      () => (window as any).__testMoves.length,
    );
    await page.getByRole("button", { name: "Saved view", exact: true }).click();
    await expectRoomArrival(beforeSavedViewRestore);
    await expect(navigator.locator('[data-space-id="nav-l30"]')).toHaveClass(
      /selected/,
    );
    if (width >= 640)
      await page.getByRole("button", { name: "Close preview" }).click();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const beforeDoubleClickNavigation = await turnAwayFromSavedView();
    await page.locator(`[data-room-key="${source.key}"]`).dblclick();
    await expectRoomArrival(beforeDoubleClickNavigation, entranceRotation);
    const beforeSecondSavedViewRestore = await page.evaluate(
      () => (window as any).__testMoves.length,
    );
    await page.getByRole("button", { name: "Saved view", exact: true }).click();
    await expectRoomArrival(beforeSecondSavedViewRestore);
    await expect(
      page.getByRole("button", { name: "3D", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    if (width >= 640)
      await page.getByRole("button", { name: "Close preview" }).click();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(navigator).toBeVisible();
    await page
      .getByLabel("Search room, space or company")
      .fill("Private office");
    await expect(navigator.locator(".spaces-navigator-list > li")).toHaveCount(
      2,
    );
    const beforeUnmappedNavigation = await page.evaluate(
      () => (window as any).__testMoves.length,
    );
    await page.getByLabel("Search room, space or company").fill("L-27");
    await navigator
      .getByRole("button", { name: "Go to space L-27 · Available" })
      .click();
    if (width < 640) {
      await expect(
        page.getByRole("button", { name: "L-27 · Space details", exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
    } else await expect(page.locator(".marker-popup")).toContainText("L-27");
    await expect(navigator.locator('[data-space-id="nav-l27"]')).toHaveClass(
      /selected/,
    );
    expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(
      beforeUnmappedNavigation,
    );
    expect(reloads).toBe(baseline);
    expect(JSON.stringify(data.markers)).toBe(originalMarkers);
    expect(data.spaces).toHaveLength(2);
    if (width < 640)
      await expect(
        page.getByRole("region", { name: "Space preview" }),
      ).toHaveCount(0);
    else {
      await page.keyboard.press("Escape");
      await expect(
        page.getByRole("region", { name: "Space preview" }),
      ).toHaveCount(0);
    }
    await page.getByLabel("Search room, space or company").fill("");
    const l30Tag = await page.evaluate(
      () =>
        [...(window as any).__testTags.entries()].find(([, tag]: any) =>
          tag.label.includes("L-30"),
        )?.[0],
    );
    if (width < 640)
      await navigator.getByRole("button", { name: "Close Spaces" }).click();
    if (width < 640) await expect(navigator).toBeHidden();
    await page.evaluate((id) => (window as any).__testEmitClick(id), l30Tag);
    if (width < 640)
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
    await expect(navigator.locator('[data-space-id="nav-l30"]')).toHaveClass(
      /selected/,
    );
    if (width < 640)
      await navigator.getByRole("button", { name: "Close Spaces" }).click();
    await page.reload();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const beforePersistedNavigation = await turnAwayFromSavedView();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await navigator
      .getByRole("button", { name: "Go to space L-30 · Available" })
      .click();
    await expectRoomArrival(beforePersistedNavigation, entranceRotation);
    expect(data.room_viewpoints).toEqual([savedViewpoint]);
  });

for (const width of [390, 1440])
  test(`safe space deletion, archival and restore at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const data = await unifiedFixture(page);
    data.spaces.push(
      {
        id: "delete-room",
        building_id: "b1",
        floor_id: "f3",
        office_number: "L-40",
        name: "",
        type: "Private office",
        status: "Available",
      },
      {
        id: "archive-room",
        building_id: "b1",
        floor_id: "f3",
        office_number: "L-41",
        name: "",
        type: "Private office",
        status: "Occupied",
      },
    );
    data.companies.push({
      id: "archive-company",
      building_id: "b1",
      name: "Historical Tenant",
    });
    data.occupancies.push({
      id: "archive-assignment",
      building_id: "b1",
      space_id: "archive-room",
      company_id: "archive-company",
      starts_on: "2026-01-01",
      ends_on: null,
      ended_at: null,
    });
    for (const [spaceId, x] of [
      ["delete-room", 20],
      ["archive-room", 24],
    ] as const) {
      data.markers.push({
        id: `marker-${spaceId}`,
        building_id: "b1",
        scan_id: "saved",
        floor_id: "f3",
        space_id: spaceId,
        title: spaceId,
        visible: true,
        position_x: x,
        position_y: 2,
        position_z: 3,
      });
      data.room_viewpoints.push({
        id: `viewpoint-${spaceId}`,
        building_id: "b1",
        scan_id: "saved",
        space_id: spaceId,
        model_id: "3fQTGVuERsL",
        sweep_id: "sweep-1",
        position_x: 4,
        position_y: 5,
        position_z: 6,
        rotation_x: 10,
        rotation_y: 20,
      });
      data.room_polygons.push({
        id: `polygon-${spaceId}`,
        building_id: "b1",
        blueprint_id: "blueprint",
        source_room_key: spaceId,
        room_number: spaceId === "delete-room" ? "L-40" : "L-41",
        points: [
          [1, 1],
          [20, 1],
          [20, 20],
        ],
        rentable: true,
        approved: true,
        revision: 1,
        space_id: spaceId,
      });
    }

    await page.goto("/editor");
    const navigator = page.getByRole("complementary", { name: "Spaces" });
    if (!(await navigator.isVisible()))
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();

    await page.getByLabel("Space actions for L-40").click();
    const cleanMenu = page.getByRole("menu");
    await expect(
      cleanMenu.getByRole("menuitem", { name: "View details" }),
    ).toBeVisible();
    await expect(
      cleanMenu.getByRole("menuitem", { name: "Edit space" }),
    ).toBeVisible();
    const menuBox = (await cleanMenu.boundingBox())!;
    const navigatorBox = (await navigator.boundingBox())!;
    expect(menuBox.x).toBeGreaterThanOrEqual(navigatorBox.x);
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(
      navigatorBox.x + navigatorBox.width,
    );
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(
      navigatorBox.y + navigatorBox.height,
    );
    await cleanMenu.getByRole("menuitem", { name: "Delete space" }).click();
    const deleteDialog = page.getByRole("dialog", { name: "Delete Space" });
    await expect(deleteDialog).toContainText("L-40");
    await expect(deleteDialog).toContainText("Available");
    await expect(deleteDialog).toContainText("3D Viewer marker");
    await expect(deleteDialog).toContainText("Blueprint mapping");
    await expect(deleteDialog).toContainText("0 records");
    await expect(
      deleteDialog.getByRole("button", { name: "Delete Space" }),
    ).toBeDisabled();
    await deleteDialog.getByLabel("I confirm this space deletion.").check();
    await deleteDialog.getByRole("button", { name: "Delete Space" }).click();
    await expect(deleteDialog).toHaveCount(0);
    await expect(
      navigator.locator('[data-space-id="delete-room"]'),
    ).toHaveCount(0);
    expect(data.spaces.some((space) => space.id === "delete-room")).toBe(false);
    expect(
      data.markers.some((marker) => marker.space_id === "delete-room"),
    ).toBe(false);
    expect(
      data.room_viewpoints.some(
        (viewpoint) => viewpoint.space_id === "delete-room",
      ),
    ).toBe(false);
    expect(
      data.room_polygons.find(
        (polygon) => polygon.id === "polygon-delete-room",
      ),
    ).toMatchObject({ space_id: null, approved: false, revision: 2 });
    await expectWorkspaceCounts(page, 1, 1);

    await page.getByLabel("Space actions for L-41").click();
    await page
      .getByRole("menu")
      .getByRole("menuitem", { name: "Delete space" })
      .click();
    const archiveDialog = page.getByRole("dialog", { name: "Delete Space" });
    await expect(archiveDialog).toContainText("Historical Tenant");
    await expect(archiveDialog).toContainText("Permanent deletion is blocked");
    await expect(
      archiveDialog.getByRole("button", { name: "Delete Space" }),
    ).toHaveCount(0);
    await archiveDialog.getByLabel("I confirm this archive.").check();
    await archiveDialog.getByRole("button", { name: "Archive Space" }).click();
    await expect(archiveDialog).toHaveCount(0);
    await expect(
      navigator.locator('[data-space-id="archive-room"]'),
    ).toHaveCount(0);
    await expect(navigator.getByText("Archived Spaces (1)")).toBeVisible();
    expect(
      data.occupancies.some(
        (assignment) => assignment.space_id === "archive-room",
      ),
    ).toBe(true);
    expect(
      data.markers.some((marker) => marker.space_id === "archive-room"),
    ).toBe(true);
    expect(
      data.room_polygons.some(
        (polygon) =>
          polygon.space_id === "archive-room" && polygon.approved === true,
      ),
    ).toBe(true);

    await page.reload();
    const restoredNavigator = page.getByRole("complementary", {
      name: "Spaces",
    });
    if (!(await restoredNavigator.isVisible()))
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
    await restoredNavigator.getByText("Archived Spaces (1)").click();
    await restoredNavigator
      .getByRole("button", { name: "Restore", exact: true })
      .click();
    const restoreDialog = page.getByRole("dialog", { name: "Restore Space" });
    await expect(restoreDialog).toContainText("retained marker");
    await restoreDialog.getByLabel("I confirm this restore.").check();
    await restoreDialog.getByRole("button", { name: "Restore Space" }).click();
    await expect(restoreDialog).toHaveCount(0);
    await expect(
      restoredNavigator.locator('[data-space-id="archive-room"]'),
    ).toBeVisible();
    await expect(
      restoredNavigator.getByText("Archived Spaces (1)"),
    ).toHaveCount(0);
  });

test("space delete action is hidden outside the property owner account", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const data = await unifiedFixture(page);
  data.buildings[0].owner_id = "another-account";
  data.spaces.push({
    id: "read-only-room",
    building_id: "b1",
    floor_id: "f3",
    office_number: "L-50",
    type: "Private office",
    status: "Available",
  });
  await page.goto("/editor");
  await expect(
    page.getByRole("button", { name: "Ask Craig", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Edit spaces", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Admin: Profile and account", exact: true })
    .click();
  const account = page.getByRole("dialog", {
    name: "ConnectLabs account",
    exact: true,
  });
  await expect(
    account.getByRole("button", { name: /^Analytics\b/ }),
  ).toHaveCount(0);
  await account.getByRole("button", { name: "Close", exact: true }).click();
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page.getByLabel("Space actions for L-50").click();
  const menu = page.getByRole("menu");
  await expect(
    menu.getByRole("menuitem", { name: "View details" }),
  ).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Edit space" }),
  ).toBeVisible();
  await expect(
    menu.getByRole("menuitem", { name: "Delete space" }),
  ).toHaveCount(0);
});

for (const width of [390, 1440])
  test(`Spaces filters and floating actions stay tidy at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const data = await unifiedFixture(page);
    for (let index = 1; index <= 20; index++)
      data.spaces.push({
        id: `menu-room-${index}`,
        building_id: "b1",
        floor_id: "f3",
        office_number: `L-${index}`,
        type: "Private office",
        status: "Available",
      });
    data.spaces.push({
      id: "details-room",
      building_id: "b1",
      floor_id: "f3",
      office_number: "O-4",
      type: "Private office",
      status: "Occupied",
    });
    await page.goto("/editor");
    await page.getByRole("button", { name: "Search spaces" }).click();
    const panel = page.getByRole("complementary", { name: "Spaces" });
    const filters = panel.getByRole("group", {
      name: "Space and equipment filters",
    });
    const tabs = panel.getByRole("group", {
      name: "Browse spaces or equipment",
    });
    await expect(tabs.getByRole("button")).toHaveCount(2);
    await expect(filters.getByRole("combobox")).toHaveCount(2);
    expect(
      await filters.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await expect(panel).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
    const filterBox = (await filters.boundingBox())!;
    for (const control of await filters.getByRole("combobox").all()) {
      await control.scrollIntoViewIfNeeded();
      const box = (await control.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(filterBox.x - 1);
      expect(box.x + box.width).toBeLessThanOrEqual(
        filterBox.x + filterBox.width + 2,
      );
    }
    const card = panel.locator('[data-space-id="details-room"]');
    const trigger = page.getByLabel("Space actions for O-4");
    await trigger.scrollIntoViewIfNeeded();
    const before = await card.boundingBox();
    const list = panel.locator(".spaces-navigator-content");
    const scrollHeight = await list.evaluate((element) => element.scrollHeight);
    const frame = page.locator(".viewer-frame iframe");
    const frameBox = await frame.boundingBox();
    const frameSource = await frame.getAttribute("src");
    await trigger.click();
    const menu = panel.getByRole("menu");
    await expect(menu).toBeVisible();
    expect((await card.boundingBox())!.height).toBe(before!.height);
    expect(await list.evaluate((element) => element.scrollHeight)).toBe(
      scrollHeight,
    );
    const menuBox = (await menu.boundingBox())!;
    const panelBox = (await panel.boundingBox())!;
    const currentFilterBox = (await filters.boundingBox())!;
    expect(menuBox.y).toBeGreaterThanOrEqual(
      currentFilterBox.y + currentFilterBox.height,
    );
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(
      panelBox.y + panelBox.height,
    );
    await panel.screenshot({
      path: test.info().outputPath("spaces-menu-light.png"),
    });
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "dark";
    });
    await panel.screenshot({
      path: test.info().outputPath("spaces-menu-dark.png"),
    });
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
    });
    await page.keyboard.press("ArrowDown");
    await expect(
      menu.getByRole("menuitem", { name: "Edit space" }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await panel.locator(".spaces-navigator-list-heading").click();
    await expect(menu).toHaveCount(0);
    await trigger.click();
    await list.evaluate((element) => element.scrollBy(0, -100));
    await expect(menu).toHaveCount(0);
    await trigger.click();
    await page.getByRole("menuitem", { name: "View details" }).click();

    await expect(page.getByRole("dialog", { name: "O-4" })).toBeVisible();
    await expect(menu).toHaveCount(0);
    await expect(page.locator(".spaces-navigator")).toHaveAttribute(
      "data-open",
      "false",
    );

    await page
      .getByRole("dialog", { name: "O-4" })
      .getByRole("button", { name: "Close" })
      .click();
    await page.getByRole("button", { name: "Search spaces" }).click();
    await expect(menu).toHaveCount(0);
    await expect(frame).toHaveAttribute("src", frameSource!);
    const frameAfter = (await frame.boundingBox())!;
    expect(frameAfter.width).toBe(frameBox!.width);
    expect(frameAfter.height).toBe(frameBox!.height);
  });

test("authorized admin assistant can report read-only workspace gaps", async ({
  page,
}) => {
  test.skip(!showSpaceAssistant, "Admin assistant is temporarily disabled.");
  const data = await unifiedFixture(page);
  data.spaces.push({
    id: "missing-marker-room",
    building_id: "b1",
    floor_id: "f3",
    office_number: "L-52",
    type: "Private office",
    status: "Available",
  });
  await page.route("**/functions/v1/space-assistant", async (route) => {
    expect(route.request().headers().authorization).toBe("Bearer test-access");
    const body = route.request().postDataJSON();
    expect(body).toMatchObject({
      mode: "admin",
      buildingId: "b1",
      floorId: "f3",
      scanId: "saved",
    });
    await route.fulfill({
      json: {
        answer: "1 authorized space does not have a 3D Viewer marker.",
        checkedAt: "2026-11-09T12:00:00.000Z",
        rooms: [
          {
            id: "missing-marker-room",
            roomNumber: "L-52",
            type: "Private office",
            area: 120,
            status: "Available",
            description: "",
            company: "",
            hasViewpoint: false,
          },
        ],
      },
    });
  });
  await page.goto("/editor");
  await page.getByRole("button", { name: "Ask ConnectLabs" }).click();
  await page
    .locator("#connectlabs-assistant-input")
    .fill("Which rooms are missing markers?");
  await page.getByRole("button", { name: "Send question" }).click();
  await expect(
    page.getByText("1 authorized space does not have a 3D Viewer marker."),
  ).toBeVisible();
  await expect(page.locator(".assistant-room-card")).toContainText("L-52");
  await expect(
    page.getByRole("button", { name: "No saved viewpoint" }),
  ).toBeDisabled();
});

test("owner stages, publishes and verifies effective room visibility", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value: string) => {
          (window as any).__copiedPublicLink = value;
        },
      },
      configurable: true,
    });
  });
  const data = await unifiedFixture(page);
  data.spaces.push({
    id: "l30-publish",
    building_id: "b1",
    floor_id: "f3",
    office_number: "L-30",
    name: "L-30",
    type: "Private office",
    status: "Occupied",
    description: "Pending approved description",
  });
  data.spaces.push({
    id: "l31-publish",
    building_id: "b1",
    floor_id: "f3",
    office_number: "L-31",
    name: "L-31",
    type: "Private office",
    status: "Available",
  });
  data.spaces.push({
    id: "unassigned-publish",
    building_id: "b1",
    floor_id: null,
    office_number: "L-99",
    name: "L-99",
    type: "Private office",
    status: "Available",
  });
  data.markers.push({
    id: "unassigned-publish-marker",
    building_id: "b1",
    scan_id: "saved",
    space_id: "unassigned-publish",
    floor_id: null,
    title: "L-99",
    type: "Office",
    visible: true,
    position_x: 1,
    position_y: 2,
    position_z: 3,
  });
  data.companies.push({
    id: "company-publish",
    building_id: "b1",
    name: "Private Legal Name",
  });
  await page.goto("/editor");
  await openAccountAction(page, "Publish & Preview");
  await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publish Changes" }),
  ).toBeDisabled();
  const summary = page.getByLabel("Publication summary");
  await expect(summary).toContainText("3Registered spaces");
  await expect(summary).toContainText("0Published spaces");
  const building = page
    .locator(".publishing-row")
    .filter({ has: page.getByText("Test Building", { exact: true }) })
    .first();
  await expect(
    building.getByRole("checkbox", { name: "Publish Building", exact: true }),
  ).not.toBeChecked();
  await building
    .getByRole("checkbox", { name: "Publish Building", exact: true })
    .check();
  expect(data.buildings[0].public_published).toBeFalsy();
  await expect(
    page.getByText("Unpublished Changes", { exact: true }),
  ).toBeVisible();
  const floor = page
    .locator(".publishing-row")
    .filter({ has: page.getByText("Floor 3", { exact: true }) });
  await floor
    .getByRole("checkbox", { name: "Publish Floor", exact: true })
    .check();
  expect(data.floors[0].public_published).toBeFalsy();
  const room = page
    .locator(".publishing-row")
    .filter({ has: page.getByText("L-30", { exact: true }) });
  await room
    .getByRole("checkbox", { name: "Publish Space", exact: true })
    .check();
  expect(data.spaces[0].public_published).toBeFalsy();
  await room
    .getByRole("checkbox", { name: "Publish description", exact: true })
    .check();
  const [preview] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByRole("button", { name: "Preview Draft" }).click(),
  ]);
  await expect
    .poll(() =>
      preview.evaluate(() =>
        sessionStorage.getItem("connectlabs-publication-preview"),
      ),
    )
    .toContain("Pending approved description");
  await preview.close();
  expect(data.spaces[0].public_description).toBeFalsy();
  expect(data.spaces[0].public_company).toBeUndefined();
  expect(data.spaces[0].status).toBe("Occupied");
  const unassignedRoom = page
    .locator(".publishing-row")
    .filter({ has: page.getByText("L-99", { exact: true }) });
  await expect(
    unassignedRoom.getByRole("checkbox", {
      name: "Publish Space",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    unassignedRoom.getByText(
      "Assign a floor in the editor before publishing this space.",
    ),
  ).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Publish All Eligible Spaces" })
    .click();
  await expect(
    page.getByText(
      "1 eligible space is staged. Review the selection, then choose Publish Changes.",
    ),
  ).toBeVisible();
  expect(data.spaces[1].public_published).toBeFalsy();
  expect(data.spaces[1].public_description).toBeUndefined();
  expect(data.spaces[1].public_company).toBeUndefined();
  expect(data.spaces[2].public_published).toBeFalsy();
  expect(data.markers[0]).toMatchObject({
    id: "unassigned-publish-marker",
    floor_id: null,
    position_x: 1,
    position_y: 2,
    position_z: 3,
  });
  await page.getByLabel("Public display name").fill("Approved Name");
  const company = page
    .locator(".publishing-row")
    .filter({ has: page.getByText("Private Legal Name", { exact: true }) });
  await company
    .getByRole("checkbox", { name: "Approve public company name" })
    .check();
  expect(data.companies[0].public_display_name).toBeUndefined();
  expect(data.companies[0].name).toBe("Private Legal Name");
  await expect(
    page.getByRole("button", { name: /Publish Changes/ }),
  ).toBeEnabled();
  await page.getByRole("button", { name: /Publish Changes/ }).click();
  await expect(
    page.getByText(
      "Publication complete. 2 spaces are effectively published for anonymous visitors.",
    ),
  ).toBeVisible();
  expect(data.buildings[0].public_published).toBe(true);
  expect(data.floors[0].public_published).toBe(true);
  expect(data.spaces[0]).toMatchObject({
    public_published: true,
    public_description: true,
  });
  expect(data.spaces[1]).toMatchObject({ public_published: true });
  expect(data.spaces[1].public_company).toBeUndefined();
  expect(data.spaces[2].public_published).toBeFalsy();
  expect(data.companies[0]).toMatchObject({
    public_published: true,
    public_display_name: "Approved Name",
  });
  await expect(room.getByText("Published", { exact: true })).toBeVisible();
  await expect(summary).toContainText("2Published spaces");
  await expect(
    page.getByRole("button", { name: "Preview Draft" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "View Live Experience" }),
  ).toHaveAttribute(
    "href",
    new URL("/experience", test.info().project.use.baseURL).href,
  );
  await page
    .getByRole("button", { name: "Copy Public Experience Link" })
    .click();
  await expect(page.getByText("Public Experience link copied.")).toBeVisible();
  expect(await page.evaluate(() => (window as any).__copiedPublicLink)).toBe(
    new URL("/experience", test.info().project.use.baseURL).href,
  );
});

test("publication blocks a room until its building and floor are published", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  data.spaces.push({
    id: "blocked-room",
    building_id: "b1",
    floor_id: "f3",
    office_number: "L-40",
    name: "L-40",
    type: "Private office",
    status: "Available",
  });
  await page.goto("/publishing");
  const room = page
    .locator(".publishing-row")
    .filter({ has: page.getByText("L-40", { exact: true }) });
  await room.getByRole("checkbox", { name: "Publish Space" }).check();
  await page.getByRole("button", { name: /Publish Changes/ }).click();
  await expect(page.getByRole("alert")).toContainText(
    "L-40 requires Publish Floor first.",
  );
  await expect(page.getByRole("alert")).toContainText(
    "L-40 requires Publish Building first.",
  );
  expect(data.spaces[0].public_published).toBeFalsy();
});

test("admin workspace hides building exterior settings", async ({ page }) => {
  const data = await unifiedFixture(page);
  await page.goto("/editor");
  await expect(
    page.getByRole("button", { name: "Building Experience" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Admin: Profile and account", exact: true })
    .click();
  await expect(
    page.locator(".account-action-card").filter({ hasText: "Add Space" }),
  ).toBeVisible();
  expect(data.building_experiences).toHaveLength(0);
});

test("failed publication save restores the previous checkbox value", async ({
  page,
}) => {
  await workspace(page);
  await page.route("**/rest/v1/spatial_buildings*", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({
          status: 403,
          json: { code: "42501", message: "Permission denied" },
        })
      : route.fallback(),
  );
  await page.goto("/publishing");
  const control = page
    .locator(".publishing-row")
    .first()
    .getByRole("checkbox", { name: "Publish Building", exact: true });
  await expect(control).not.toBeChecked();
  await control.click();
  await expect(control).toBeChecked();
  await page.getByRole("button", { name: /Publish Changes/ }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(control).not.toBeChecked();
  await expect(control).toBeEnabled();
  await expect(
    page.getByText("Publication complete.", { exact: false }),
  ).toHaveCount(0);
});

for (const [number, width] of [
  ["L-19", 390],
  ["L-19", 1440],
  ["L-12", 1440],
] as const) {
  test(`replace saved room viewpoint for ${number} at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const data = await unifiedFixture(page);
    const room = {
      id: "replace-room",
      building_id: "b1",
      floor_id: "f3",
      office_number: number,
      name: number,
      type: "Small Lab",
      status: "Available",
    };
    data.spaces.push(room);
    data.markers.push({
      id: "replace-marker",
      building_id: "b1",
      scan_id: "saved",
      space_id: room.id,
      title: number,
      visible: true,
      position_x: 1,
      position_y: 2,
      position_z: 3,
    });
    const existing = {
      id: "existing-viewpoint",
      building_id: "b1",
      scan_id: "saved",
      space_id: room.id,
      model_id: "dAEG5d4UhFo",
      sweep_id: "sweep-1",
      position_x: 4,
      position_y: 5,
      position_z: 6,
      rotation_x: 0,
      rotation_y: 0,
    };
    data.room_viewpoints.push(existing);
    const original = JSON.stringify({
      spaces: data.spaces,
      markers: data.markers,
      occupancies: data.occupancies,
    });
    await page.goto("/editor");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const iframe = await page.locator(".viewer-frame iframe").elementHandle();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testTags.size))
      .toBe(1);
    await page.evaluate(() =>
      (window as any).__testEmitClick(
        [...(window as any).__testTags.keys()][0],
      ),
    );
    const popup = page.getByRole("region", { name: "Space preview" });
    const openReplacement = async () => {
      if (width === 390) await openSpaceDetailsIfCollapsed(page, number);
      const actions = width === 390 ? page.getByRole("dialog") : popup;
      await actions
        .getByRole("button", { name: "Replace Space Viewpoint", exact: true })
        .click();
    };
    await openReplacement();
    const panel = page.getByRole("region", {
      name: "Set Space Viewpoint",
      exact: true,
    });
    await expect(panel).toBeVisible();
    await expect(popup).toHaveCount(0);
    const capture = panel.getByRole("button", {
      name: "Capture Current Viewpoint",
      exact: true,
    });
    const hit = await capture.evaluate((button) => {
      const r = button.getBoundingClientRect();
      const top = document.elementFromPoint(
        r.x + r.width / 2,
        r.y + r.height / 2,
      );
      return {
        clickable: !!top && button.contains(top),
        top: top?.outerHTML.slice(0, 120),
        rect: { x: r.x, y: r.y },
      };
    });
    expect(hit.clickable, JSON.stringify(hit)).toBe(true);
    await page.evaluate(() =>
      (window as any).__testMoveToSweep({
        id: "sweep-new",
        sid: "sweep-new",
        position: { x: 7, y: 8, z: 9 },
      }),
    );
    await page.evaluate(() =>
      (window as any).__testCamera({
        mode: "mode.inside",
        rotation: { x: 15, y: 65 },
      }),
    );
    await capture.click();
    await panel
      .getByRole("button", { name: "Cancel viewpoint setup", exact: true })
      .click();
    expect(data.room_viewpoints[0]).toEqual(existing);
    await page.evaluate(() =>
      (window as any).__testEmitClick(
        [...(window as any).__testTags.keys()][0],
      ),
    );
    await openReplacement();
    await capture.click();
    await panel
      .getByRole("button", { name: "Preview Captured View", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.at(-1)?.id))
      .toBe("sweep-new");
    await page.screenshot({
      path: `docs/viewpoint-replacement-screenshots/${number}-${width}-capture.png`,
    });
    if (width === 390) {
      let failOnce = true;
      await page.route("**/rest/v1/spatial_room_viewpoints*", async (route) => {
        if (route.request().method() === "PATCH") {
          expect(new URL(route.request().url()).searchParams.get("id")).toBe(
            "eq.existing-viewpoint",
          );
          expect(
            new URL(route.request().url()).searchParams.get("scan_id"),
          ).toBe("eq.saved");
          if (failOnce) {
            failOnce = false;
            return route.fulfill({
              status: 503,
              json: {
                message: "Viewpoint save temporarily unavailable. Retry.",
              },
            });
          }
        }
        return route.fallback();
      });
      await panel
        .getByRole("button", { name: "Save Space Viewpoint", exact: true })
        .click();
      await expect(panel.getByRole("alert")).toContainText(
        "Viewpoint save temporarily unavailable",
      );
      expect(data.room_viewpoints[0].rotation_y).toBe(0);
    }
    await panel
      .getByRole("button", { name: "Save Space Viewpoint", exact: true })
      .click();
    await expect(panel).toHaveCount(0);
    expect(data.room_viewpoints).toHaveLength(1);
    expect(data.room_viewpoints[0]).toMatchObject({
      ...existing,
      sweep_id: "sweep-new",
      position_x: 7,
      position_y: 8,
      position_z: 9,
      rotation_x: 15,
      rotation_y: 65,
    });
    await page
      .getByRole("button", { name: "Test Space Navigation", exact: true })
      .click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as any).__testMoves.at(-1)?.options.rotation,
        ),
      )
      .toEqual({ x: 15, y: 65 });
    expect(await iframe!.evaluate((node) => node.isConnected)).toBe(true);
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    expect(
      JSON.stringify({
        spaces: data.spaces,
        markers: data.markers,
        occupancies: data.occupancies,
      }),
    ).toBe(original);
  });
}

test("viewpoint setup reports a pending SDK and retries using the existing connection", async ({
  page,
}) => {
  const data = await unifiedFixture(page);
  data.spaces.push({
    id: "pending-room",
    building_id: "b1",
    floor_id: "f3",
    office_number: "L-19",
    name: "L-19",
    status: "Available",
  });
  await page.addInitScript(() => ((window as any).__testDelaySdk = true));
  await page.goto("/editor");
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const row = page.locator('[data-space-id="pending-room"]');
  await row.locator(".spaces-navigator-room").click();
  await row
    .getByRole("button", { name: "Set Space Viewpoint", exact: true })
    .click();
  const panel = page.getByRole("region", {
    name: "Set Space Viewpoint",
    exact: true,
  });
  await expect(panel.getByRole("alert")).toContainText(
    "3D connection is not ready",
  );
  await expect(
    panel.getByRole("button", { name: "Capture Current Viewpoint" }),
  ).toBeDisabled();
  await panel.getByRole("button", { name: "Retry viewpoint setup" }).click();
  await expect(panel.getByRole("alert")).toBeVisible();
  const frame = await page.locator(".viewer-frame iframe").elementHandle();
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).__testResolveSdk))
    .toBe("function");
  await page.evaluate(() => (window as any).__testResolveSdk());
  await expect(
    panel.getByRole("button", { name: "Capture Current Viewpoint" }),
  ).toBeEnabled();
  await panel
    .getByRole("button", { name: "Capture Current Viewpoint" })
    .click();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await panel.getByRole("button", { name: "Cancel viewpoint setup" }).click();
  expect(data.room_viewpoints).toHaveLength(0);
  expect(await frame!.evaluate((node) => node.isConnected)).toBe(true);
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
});

for (const path of [
  "/editor",
  "/admin",
  "/overview",
  "/buildings",
  "/floors",
  "/scans",
  "/spaces",
  "/companies",
  "/settings",
  "/publishing",
]) {
  test(`user flow: ${path} loads and reloads`, async ({ page }) => {
    await workspace(page);
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible();
    await page.reload();
    await expect(page.locator("main")).toBeVisible();
    await expect(
      page.getByText("Something interrupted your workspace"),
    ).toHaveCount(0);
  });
}

test("user flow: settings sign-out returns to experience and Admin requires sign-in", async ({
  page,
}) => {
  await workspace(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/experience$/);
  await page.getByRole("link", { name: "Admin", exact: true }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/experience$/);
});

test("user flow: every admin route requires sign-in and auth pages return to landing", async ({
  page,
}) => {
  await workspace(page, false, false);
  for (const path of [
    "/editor",
    "/admin",
    "/overview",
    "/buildings",
    "/floors",
    "/scans",
    "/spaces",
    "/companies",
    "/settings",
    "/publishing",
  ]) {
    await page.goto(path);
    await expect(page.getByLabel("Email address")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Sign in", exact: true }),
    ).toBeVisible();
  }
  await page
    .getByRole("button", { name: "Forgot password?", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Send reset link" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await page
    .getByRole("button", { name: "Create an account", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Create account", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "ConnectLabs", exact: true }).click();
  await expect(page).toHaveURL(/\/experience$/);
});

for (const mode of ["light", "dark"])
  for (const size of [
    { width: 1440, height: 600 },
    { width: 390, height: 650 },
  ])
    test(`account settings scroll up and down at ${size.width}px in ${mode} mode`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await unifiedFixture(page);
      await page.addInitScript(
        (theme) => localStorage.setItem("connectlabs-theme", theme),
        mode,
      );
      await page.goto("/editor");
      await page
        .getByRole("button", {
          name: "Admin: Profile and account",
          exact: true,
        })
        .click();
      const dialog = page.getByRole("dialog", {
        name: "ConnectLabs account",
        exact: true,
      });
      const content = dialog.getByRole("region", {
        name: "Account settings",
        exact: true,
      });
      await expect(content).toBeVisible();
      expect(
        await content.evaluate((el) => el.scrollHeight > el.clientHeight),
      ).toBe(true);
      const head = await dialog.locator(".dialog-head").boundingBox();
      await content.hover();
      await page.mouse.wheel(0, 2000);
      await expect
        .poll(() => content.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(0);
      await content.focus();
      await page.keyboard.press("Control+End");
      await expect
        .poll(() =>
          content.evaluate(
            (el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 2,
          ),
        )
        .toBe(true);
      const signout = dialog.getByRole("button", {
        name: "Sign out",
        exact: true,
      });
      await expect(signout).toBeInViewport();
      expect(await dialog.locator(".dialog-head").boundingBox()).toEqual(head);
      await page.mouse.wheel(0, -3000);
      await expect.poll(() => content.evaluate((el) => el.scrollTop)).toBe(0);
      await expect(
        dialog.locator(".account-action-card").first(),
      ).toBeInViewport();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    });
