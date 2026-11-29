import { expect, test, type Page } from "@playwright/test";
import { mockMatterport, readLookAroundCalls } from "./fixtures/matterport";
import { supabaseAuthStorageKey } from "./fixtures/supabase";

const owner = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "isolated-admin-sharing@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
const buildingId = "4db5f210-a003-4408-abfd-dfbf3beb94ad";
const modelId = "dAEG5d4UhFo";

async function sharingFixture(
  page: Page,
  publication: {
    building?: boolean;
    floor?: boolean;
    room?: boolean;
    equipment?: boolean;
    review?: string;
    visible?: boolean;
  } = {},
  animated = false,
) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({
    reducedMotion: animated ? "no-preference" : "reduce",
  });
  const data: Record<string, Record<string, unknown>[]> = {
    buildings: [
      {
        id: buildingId,
        owner_id: owner.id,
        name: "Pearl owner workspace",
        public_published: publication.building ?? true,
      },
    ],
    floors: [
      {
        id: "floor7",
        building_id: buildingId,
        name: "Level 7",
        floor_number: 7,
        public_published: publication.floor ?? true,
      },
    ],
    scans: [
      {
        id: "scan7",
        building_id: buildingId,
        name: "Owner scan",
        model_id: modelId,
        original_url: `https://my.matterport.com/show/?m=${modelId}`,
      },
    ],
    scan_floors: [
      { scan_id: "scan7", floor_id: "floor7", building_id: buildingId },
    ],
    spaces: [
      {
        id: "room7",
        building_id: buildingId,
        floor_id: "floor7",
        office_number: "L-30",
        name: "Private research project canary",
        internal_notes: "private-room-canary",
        type: "Private office",
        category: "Offices",
        status: "Available",
        public_published: publication.room ?? true,
        public_name: false,
      },
    ],
    room_viewpoints: [
      {
        id: "view7",
        building_id: buildingId,
        scan_id: "scan7",
        space_id: "room7",
        model_id: modelId,
        sweep_id: "sweep-1",
        position_x: 4,
        position_y: 5,
        position_z: 6,
        rotation_x: 10,
        rotation_y: 20,
      },
    ],
    markers: [
      {
        id: "marker7",
        building_id: buildingId,
        scan_id: "scan7",
        space_id: "room7",
        position_x: 4,
        position_y: 5,
        position_z: 4,
        normal_x: 0,
        normal_y: 1,
        normal_z: 0,
        visible: true,
      },
    ],
    equipment: [
      {
        id: "equipment7",
        building_id: buildingId,
        floor_id: "floor7",
        scan_id: "scan7",
        model_id: modelId,
        space_id: "room7",
        matterport_tag_id: "connectlabs:private-instrument",
        name: "Private spectrometer canary",
        description: "Owner instrumentation canary",
        review_status: publication.review ?? "Approved",
        public_published: publication.equipment ?? true,
        visible: publication.visible ?? true,
        position_x: 4,
        position_y: 5,
        position_z: 4,
      },
    ],
    blueprints: [],
    room_polygons: [],
    companies: [],
    occupancies: [],
    building_experiences: [],
    space_categories: [],
    space_types: [],
  };
  const mutations: string[] = [];
  await page.addInitScript(
    ({ owner, storageKey }) => {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          access_token: "isolated-sharing-access",
          refresh_token: "isolated-sharing-refresh",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user: owner,
        }),
      );
      Object.assign(window, {
        __testEnableCameraRotate: true,
        __testConfirmEquipmentFocus: true,
        __testAutoFitModel: true,
        __testFixedProjection: true,
      });
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: async () => {} },
        configurable: true,
      });
    },
    { owner, storageKey: supabaseAuthStorageKey },
  );
  await page.route("**/auth/v1/**", (route) => route.fulfill({ json: owner }));
  await page.route("**/rest/v1/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split("/").at(-1)!.replace("spatial_", "");
    if (table === "workspace_access")
      return route.fulfill({ json: { analytics_only: false } });
    if (table === "master_data_schema")
      return route.fulfill({
        status: 404,
        json: { code: "PGRST202", message: "Optional schema unavailable" },
      });
    if (request.method() !== "GET") {
      mutations.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({
        status: 403,
        json: { message: "Read-only fixture" },
      });
    }
    const rows = (data[table] || []).filter((row) =>
      [...url.searchParams].every(
        ([key, value]) =>
          !value.startsWith("eq.") || String(row[key]) === value.slice(3),
      ),
    );
    return route.fulfill({
      json: request.headers().accept?.includes("pgrst.object")
        ? rows[0] || null
        : rows,
    });
  });
  await mockMatterport(page);
  await page.goto("/admin");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  return { mutations };
}

async function selectRoom(page: Page) {
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page
    .getByRole("button", { name: /^Go to (room|space) L-30 · Available$/ })
    .click();
  await expect(
    page.getByRole("group", { name: "Room views", exact: true }),
  ).toBeVisible();
  const closeSearch = page.getByRole("button", {
    name: "Close Spaces",
    exact: true,
  });
  if (await closeSearch.isVisible()) await closeSearch.click();
  await expect(page.locator(".marker-popup")).toBeVisible();
}

async function selectEquipment(page: Page) {
  const toggle = page.getByRole("button", {
    name: "Search spaces",
    exact: true,
  });
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
  await page
    .getByRole("textbox", {
      name: "Search room, space or company",
      exact: true,
    })
    .fill("spectrometer");
  await page
    .locator(".global-search-results")
    .getByRole("button")
    .filter({ hasText: "Private spectrometer canary" })
    .click();
  await expect(page.locator(".equipment-info-card")).toBeVisible();
  // The camera must actually reach the authored capture/anchor before either
  // presence or absence of sharing can establish the publication behavior.
  await expect
    .poll(() =>
      page.evaluate(() => Math.abs((window as any).__testPose.rotation.y)),
    )
    .toBeLessThan(0.1);
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBeGreaterThan(0);
}

test("manual Admin viewer input cancels a room selection queued for the next frame", async ({
  page,
}) => {
  const { mutations } = await sharingFixture(page, {}, true);
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page.clock.install();
  await page.evaluate(() => {
    (window as any).__testCamera({ rotation: { x: 0, y: 90 } });
    document
      .querySelector<HTMLButtonElement>(".spaces-navigator-room")!
      .click();
    window.dispatchEvent(new Event("connectlabs:manual-viewer-navigation"));
  });
  await page.clock.runFor(3000);
  expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([]);
  expect(await readLookAroundCalls(page)).toEqual([]);
  expect(
    await page.evaluate(() => (window as any).__testPose.rotation),
  ).toEqual({ x: 0, y: 90 });
  expect(mutations).toEqual([]);
});

test("Admin shares published room and equipment by stable ID without private fields", async ({
  page,
}) => {
  const { mutations } = await sharingFixture(page);
  await selectRoom(page);
  const popup = page.locator(".marker-popup");
  await popup
    .getByRole("button", { name: "Share location", exact: true })
    .click();
  const roomLink = new URL(
    await popup
      .getByRole("textbox", { name: "Location link", exact: true })
      .inputValue(),
  );
  expect(roomLink.pathname).toBe("/experience");
  expect([...roomLink.searchParams]).toEqual([["category", "space:room7"]]);
  expect(roomLink.href).not.toMatch(
    /canary|L-30|sweep-1|scan7|access|preview/i,
  );
  await selectEquipment(page);
  const card = page.locator(".equipment-info-card");
  await card
    .getByRole("button", { name: "Share location", exact: true })
    .click();
  const equipmentLink = new URL(
    await card
      .getByRole("textbox", { name: "Location link", exact: true })
      .inputValue(),
  );
  expect(equipmentLink.pathname).toBe("/experience");
  expect([...equipmentLink.searchParams]).toEqual([
    ["category", "equipment:equipment7"],
  ]);
  expect(equipmentLink.href).not.toMatch(
    /canary|spectrometer|sweep-1|scan7|access|preview/i,
  );
  expect(mutations).toEqual([]);
});

for (const target of ["building", "floor", "room"] as const) {
  test(`Admin never offers room or equipment sharing beneath an unpublished ${target}`, async ({
    page,
  }) => {
    const { mutations } = await sharingFixture(page, { [target]: false });
    await selectRoom(page);
    await expect(
      page
        .locator(".marker-popup")
        .getByRole("button", { name: "Share location", exact: true }),
    ).toHaveCount(0);
    await selectEquipment(page);
    await expect(
      page
        .locator(".equipment-info-card")
        .getByRole("button", { name: "Share location", exact: true }),
    ).toHaveCount(0);
    expect(mutations).toEqual([]);
  });
}

for (const publication of [
  { equipment: false },
  { review: "Pending" },
  { visible: false },
]) {
  test(`Admin equipment sharing requires publication, approval and visibility: ${JSON.stringify(publication)}`, async ({
    page,
  }) => {
    const { mutations } = await sharingFixture(page, publication);
    await selectEquipment(page);
    await expect(
      page
        .locator(".equipment-info-card")
        .getByRole("button", { name: "Share location", exact: true }),
    ).toHaveCount(0);
    expect(mutations).toEqual([]);
  });
}

test("starting Admin editing cancels the pending look-around and locks presentation navigation", async ({
  page,
}) => {
  const { mutations } = await sharingFixture(page, {}, true);
  await page.evaluate(() => {
    (window as any).__testHoldCameraRotate = true;
  });
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page
    .getByRole("button", { name: /^Go to (room|space) L-30 · Available$/ })
    .click();
  await expect.poll(() => readLookAroundCalls(page)).toHaveLength(1);
  await page.getByRole("button", { name: "Edit spaces", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Finish editing", exact: true }),
  ).toBeVisible();
  for (const name of [
    "Replay Intro",
    "Dollhouse",
    "Walkthrough",
    "View Floor Plan",
    "Accessibility",
    "Guided tours",
    "Reload 3D view",
  ]) {
    await expect(
      page.getByRole("button", { name, exact: true }),
    ).toBeDisabled();
  }
  await expect(
    page.getByRole("group", { name: "Navigation and zoom", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".destination-motion-status")).toHaveCount(0);
  await page.clock.install();
  await page.evaluate(() => {
    (window as any).__testHoldCameraRotate = false;
    (window as any).__testResolveCameraRotate();
  });
  await page.clock.runFor(5000);
  expect(await readLookAroundCalls(page)).toHaveLength(1);
  await page
    .getByRole("button", { name: "Finish editing", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Replay Intro", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Dollhouse", exact: true }),
  ).toBeEnabled();
  expect(mutations).toEqual([]);
});
