import { showBuildingExterior } from "../src/lib/experience-features";
import { openSpaceDetailsIfCollapsed } from "./fixtures/compact-viewer";
import { expect, test, type Page } from "@playwright/test";
import { mockMatterport } from "./fixtures/matterport";
import { supabaseAuthStorageKey } from "./fixtures/supabase";

test.use({ hasTouch: true });

const owner = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "owner@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

async function openAccountAction(page: Page, action: string) {
  await page
    .getByRole("button", { name: "Admin: Profile and account", exact: true })
    .click();
  await page
    .locator(".account-action-card")
    .filter({ hasText: action })
    .click();
}

async function equipmentWorkspace(page: Page, delaySdk = false) {
  const originalTag = {
    id: "qJA5FmV2MOX",
    label: "Original equipment tag",
    description: "Original source description",
    anchorPosition: { x: 1.123456789, y: 2.234567891, z: 3.345678912 },
    stemVector: { x: 0, y: 0.45, z: 0 },
    enabled: true,
  };
  const data: Record<string, Record<string, unknown>[]> = {
    buildings: [{ id: "b1", owner_id: owner.id, name: "Connect Labs" }],
    floors: [
      { id: "f7", building_id: "b1", name: "ConnectLabs", floor_number: 7 },
    ],
    scans: [
      {
        id: "scan7",
        building_id: "b1",
        name: "Connect Labs Tour",
        model_id: "dAEG5d4UhFo",
        original_url: "https://my.matterport.com/show/?m=dAEG5d4UhFo",
      },
    ],
    scan_floors: [{ scan_id: "scan7", floor_id: "f7" }],
    spaces: [
      {
        id: "room-1",
        building_id: "b1",
        floor_id: "f7",
        office_number: "L-20",
        name: "Existing room",
        category: "Lab",
        type: "Private office",
        status: "Occupied",
        area: 30,
      },
      {
        id: "room-2",
        building_id: "b1",
        floor_id: "f7",
        office_number: "L-21",
        name: "Other room",
        category: "Office",
        type: "Private office",
        status: "Available",
        area: 40,
      },
    ],
    equipment: [
      {
        id: "equipment-original",
        building_id: "b1",
        scan_id: "scan7",
        model_id: "dAEG5d4UhFo",
        matterport_tag_id: originalTag.id,
        name: "Existing Instrument",
        description: "Manufacturer: Acme\nModel No: ABC-123",
        position_x: originalTag.anchorPosition.x,
        position_y: originalTag.anchorPosition.y,
        position_z: originalTag.anchorPosition.z,
        stem_vector_x: 0,
        stem_vector_y: 0.45,
        stem_vector_z: 0,
        visible: true,
        review_status: "Pending",
        public_published: false,
        keywords: ["equipment"],
        media: {
          connectlabs: {
            photo: "b1/equipment.webp",
            attachmentLinks: [
              "https://example.test/equipment-manual.pdf",
              "javascript:alert(1)",
              "https://user:password@example.test/private.pdf",
            ],
          },
        },
        attachments: [],
        source_metadata: originalTag,
      },
    ],
    companies: [],
    markers: [],
    occupancies: [],
    blueprints: [],
    room_polygons: [],
    room_viewpoints: [],
    building_experiences: [],
  };
  const roomSnapshot = JSON.stringify(data.spaces);
  const writes: Record<string, unknown>[] = [];
  let privatePhotoRequests = 0;
  let failRefresh = false;
  let loseSaveResponse = false;
  await page.addInitScript(
    ({ user, tag, delay, authStorageKey }) => {
      localStorage.setItem(
        authStorageKey,
        JSON.stringify({
          access_token: "test-access",
          refresh_token: "test-refresh",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user,
        }),
      );
      (window as any).__testNativeTags = [tag];
      (window as any).__testDelaySdk = delay;
      (window as any).__testHit = {
        x: 9.123456789,
        y: 2.345678912,
        z: -7.987654321,
      };
    },
    {
      user: owner,
      tag: originalTag,
      delay: delaySdk,
      authStorageKey: supabaseAuthStorageKey,
    },
  );
  await page.route("**/auth/v1/**", (route) => route.fulfill({ json: owner }));
  await page.route(
    "**/storage/v1/object/sign/spatial-images/b1/equipment.webp",
    (route) => {
      privatePhotoRequests++;
      return route.fulfill({
        json: {
          signedURL:
            "/object/sign/spatial-images/b1/equipment.webp?token=test-private",
        },
      });
    },
  );
  await page.route(
    "**/storage/v1/object/sign/spatial-images/b1/equipment.webp?token=*",
    (route) =>
      route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jFh8AAAAASUVORK5CYII=",
          "base64",
        ),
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
    const method = route.request().method();
    if (["POST", "PATCH", "DELETE"].includes(method)) {
      // Fail closed: tests must never reach a real database or mutate room data.
      expect(key).toBe("equipment");
      expect(["POST", "PATCH"]).toContain(method);
      const values = route.request().postDataJSON();
      writes.push(structuredClone(values));
      const savedId =
        method === "PATCH"
          ? url.searchParams.get("id")?.replace("eq.", "")
          : values.id;
      const existing = data.equipment.find((item) => item.id === savedId);
      if (method === "PATCH") {
        if ("viewpoint_sweep_id" in values) {
          expect(Object.keys(values).sort()).toEqual([
            "viewpoint_model_id",
            "viewpoint_rotation_x",
            "viewpoint_rotation_y",
            "viewpoint_sweep_id",
          ]);
          expect(url.searchParams.get("scan_id")).toBe("eq.scan7");
          expect(url.searchParams.get("model_id")).toBe("eq.dAEG5d4UhFo");
        } else {
          expect(Object.keys(values)).toEqual(["public_published"]);
          expect(url.searchParams.get("building_id")).toBe("eq.b1");
        }
        expect(existing).toBeTruthy();
      }
      const row = existing || {};
      Object.assign(row, values);
      if (!existing) data.equipment.push(row);
      if (loseSaveResponse) {
        loseSaveResponse = false;
        return route.fulfill({
          status: 503,
          json: { message: "Temporary equipment save response unavailable." },
        });
      }
      return route.fulfill({ json: row });
    }
    if (key === "equipment" && failRefresh) {
      failRefresh = false;
      return route.fulfill({
        status: 400,
        json: { message: "Temporary list refresh unavailable." },
      });
    }
    return route.fulfill({ json: data[key] || [] });
  });
  await mockMatterport(page);
  return {
    data,
    writes,
    roomSnapshot,
    originalTag,
    privatePhotoRequests: () => privatePhotoRequests,
    failNextRefresh: () => {
      failRefresh = true;
    },
    loseNextSaveResponse: () => {
      loseSaveResponse = true;
    },
  };
}

async function openEquipment(page: Page) {
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
}

for (const [width, height] of [
  [1440, 900],
  [390, 844],
  [844, 330],
] as const) {
  test(`public equipment details expand only on request at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const fixture = await equipmentWorkspace(page);
    Object.assign(fixture.data.equipment[0], {
      floor_id: "f7",
      name: "Published instrument with a clear descriptive equipment title",
      manufacturer: "Approved manufacturer",
      equipment_model: "Approved model",
      description:
        "Published equipment description with operating context. ".repeat(40),
      review_status: "Approved",
      public_published: true,
    });
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: fixture.data }),
    );
    await page.route("**/rest/v1/spatial_equipment*", (route) =>
      route.fulfill({ json: fixture.data.equipment }),
    );
    await page.goto("/experience");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await page.evaluate(
      (id) => (window as any).__testEmitClick(id),
      fixture.originalTag.id,
    );
    const card = page.locator('.equipment-info-card[data-public-card="true"]');
    await expect(card.getByRole("heading")).toHaveText(
      String(fixture.data.equipment[0].name),
    );
    const toggle = card.getByRole("button", {
      name: "View details",
      exact: true,
    });
    const details = card.locator(".equipment-info-details");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toHaveAttribute(
      "aria-controls",
      (await details.getAttribute("id"))!,
    );
    await expect(toggle).toBeFocused();
    await expect(details).toBeHidden();
    await expect(
      card.getByText("Approved manufacturer", { exact: true }),
    ).toBeHidden();
    // The native pin is already at its real capture; sharing stays visible
    // independently of the collapsed description.
    await expect(card.locator(".share-location-trigger")).toBeVisible();
    await expect(card.locator(".equipment-info-heading")).toHaveCSS(
      "animation-name",
      "none",
    );
    const compactBounds = (await card.boundingBox())!;
    expect(compactBounds.x).toBeGreaterThanOrEqual(0);
    expect(compactBounds.y).toBeGreaterThanOrEqual(0);
    expect(compactBounds.x + compactBounds.width).toBeLessThanOrEqual(width);
    expect(compactBounds.y + compactBounds.height).toBeLessThanOrEqual(height);
    await page.screenshot({
      path: test.info().outputPath("public-card-collapsed.png"),
    });
    await toggle.press("Enter");
    const collapse = card.getByRole("button", {
      name: "Hide details",
      exact: true,
    });
    await expect(collapse).toHaveAttribute("aria-expanded", "true");
    await expect(details).toBeVisible();
    await expect(
      card.getByText("Approved manufacturer", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath("public-card-expanded.png"),
    });
    await card.locator(".share-location-trigger").scrollIntoViewIfNeeded();
    await expect(card.locator(".share-location-trigger")).toBeInViewport();
    await collapse.scrollIntoViewIfNeeded();
    await collapse.click();
    await expect(details).toBeHidden();
    await expect(toggle).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    expect(fixture.privatePhotoRequests()).toBe(0);
    expect(fixture.writes).toEqual([]);
  });
}

for (const width of [1280, 390]) {
  test(`branded equipment card handles native clicks at ${width}px without writes or camera changes`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    const fixture = await equipmentWorkspace(page);
    await page.goto("/editor");
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as any).__testActions?.some(
            (entry: any) =>
              entry.id === "qJA5FmV2MOX" && entry.actions.opening === false,
          ),
        ),
      )
      .toBe(true);
    const before = await page.evaluate(() =>
      JSON.stringify((window as any).__testPose),
    );
    await page.evaluate(() => (window as any).__testEmitClick("qJA5FmV2MOX"));
    const card = page.locator(".equipment-info-card");
    await expect(card).toBeVisible();
    await expect(card).toContainText("Existing Instrument");
    await expect(card).toContainText("Acme");
    await expect(card).toContainText("ABC-123");
    await page.evaluate(
      () => (document.documentElement.dataset.theme = "dark"),
    );
    await expect(card).toHaveCSS("background-color", "rgb(37, 42, 48)");
    await expect(card).toHaveCSS("color", "rgb(245, 245, 244)");
    await expect(card).toContainText("qJA5FmV2MOX");
    const bounds = (await card.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    expect(
      await page.evaluate(() => JSON.stringify((window as any).__testPose)),
    ).toBe(before);
    expect(fixture.writes).toHaveLength(0);
  });
}

test("repeated native equipment pins stay still and an explicit directory revisit navigates", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  const fixture = await equipmentWorkspace(page);
  await page.goto("/editor");
  await expect
    .poll(() =>
      page.evaluate(
        (id) =>
          (window as any).__testActions?.some(
            (entry: any) => entry.id === id && entry.actions.opening === false,
          ),
        fixture.originalTag.id,
      ),
    )
    .toBe(true);
  const before = await page.evaluate(() =>
    JSON.stringify((window as any).__testPose),
  );
  await page.evaluate(
    (id) => (window as any).__testEmitClick(id),
    fixture.originalTag.id,
  );
  await expect(page.locator(".equipment-info-card")).toContainText(
    "Existing Instrument",
  );
  await page
    .locator('.spaces-navigator-filters [data-content-filter="equipment"]')
    .click();
  const directoryItem = page
    .locator(".spaces-navigator .native-equipment-select")
    .filter({ hasText: "Existing Instrument" });
  await expect(directoryItem).toHaveAttribute("aria-pressed", "true");
  // Repeating a native click keeps the same focus ID, so no focus effect runs.
  await page.evaluate(
    (id) => (window as any).__testEmitClick(id),
    fixture.originalTag.id,
  );
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  expect(
    await page.evaluate(() => JSON.stringify((window as any).__testPose)),
  ).toBe(before);
  expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([]);
  await directoryItem.click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBeGreaterThan(0);
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__testFitCalls.at(-1)?.position),
    )
    .toEqual(fixture.originalTag.anchorPosition);
  expect(
    await page.evaluate(() => JSON.stringify((window as any).__testPose)),
  ).not.toBe(before);
  expect(fixture.writes).toEqual([]);
});

test("equipment search scrolls within the panel and expands selected details on request", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 640 });
  const fixture = await equipmentWorkspace(page);
  const items = Array.from({ length: 22 }, (_, i) => ({
    ...fixture.data.equipment[0],
    id: `paged-equipment-${i}`,
    matterport_tag_id: `connectlabs:paged-equipment-${i}`,
    name: `Pagination Instrument ${i}`,
    description: "Approved searchable equipment description",
    review_status: "Approved",
    public_published: true,
    visible: true,
    position_x: 1,
    position_y: 2,
    position_z: 3,
  }));
  await page.route("**/rest/v1/rpc/spatial_public_experience", (r) =>
    r.fulfill({ json: { ...fixture.data, equipment: items } }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (r) =>
    r.fulfill({ json: items }),
  );
  await page.goto("/experience");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const panel = page.getByLabel("Published spaces", { exact: true });
  await panel.locator('[data-content-filter="equipment"]').click();
  await panel
    .getByRole("searchbox", { name: "Search equipment", exact: true })
    .fill("Pagination Instrument");
  await expect(panel.locator(".discovery-results-heading")).toHaveText(
    "Equipment assets22",
  );
  await expect(panel.locator(".native-equipment-select")).toHaveCount(22);
  const results = panel.getByRole("region", {
    name: "Search results",
    exact: true,
  });
  await panel
    .locator(".native-equipment-select")
    .last()
    .scrollIntoViewIfNeeded();
  expect(await results.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await panel
    .getByRole("searchbox", { name: "Search equipment", exact: true })
    .fill("Pagination Instrument 21");
  await expect(panel.locator(".native-equipment-select")).toHaveCount(1);
  expect(await results.evaluate((el) => el.scrollTop)).toBe(0);
  await panel.locator(".native-equipment-select").click();
  await expect(panel).toBeHidden();
  const card = page.locator(".equipment-info-card");
  await expect(card).toContainText("Pagination Instrument 21");
  await card.getByRole("button", { name: "View details", exact: true }).click();
  await expect(
    card.getByText("Approved searchable equipment description", {
      exact: true,
    }),
  ).toBeVisible();
});

test("public equipment cards use approved data and omit private equipment fields", async ({
  page,
}) => {
  const fixture = await equipmentWorkspace(page);
  const approved = {
    id: "public-instrument",
    scan_id: "scan7",
    model_id: "dAEG5d4UhFo",
    building_id: "b1",
    matterport_tag_id: fixture.originalTag.id,
    name: "Published Instrument",
    description: "Approved description",
    review_status: "Approved",
    public_published: true,
    position_x: 1,
    position_y: 2,
    position_z: 3,
  };
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: fixture.data }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [approved] }),
  );
  await page.goto("/experience");
  if (showBuildingExterior)
    await page
      .getByRole("button", { name: "Explore the 3D Space", exact: true })
      .click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__testActions?.some(
          (entry: any) =>
            entry.id === "qJA5FmV2MOX" && entry.actions.opening === false,
        ),
      ),
    )
    .toBe(true);
  await page.evaluate(() => (window as any).__testEmitClick("qJA5FmV2MOX"));
  const card = page.locator(".equipment-info-card");
  await expect(card).toContainText("Published Instrument");
  await card.getByRole("button", { name: "View details", exact: true }).click();
  await expect(
    card.getByText("Approved description", { exact: true }),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: /View More|View Less/ }),
  ).toHaveCount(0);
  await expect(card).not.toContainText("Original source description");
  await expect(card).not.toContainText("Equipment tag ID");
  expect(fixture.privatePhotoRequests()).toBe(0);
  expect(fixture.writes).toHaveLength(0);
  await card.getByRole("button", { name: "Close equipment details" }).click();
  await page.evaluate(() => (window as any).__testEmitClick("private-tag"));
  await expect(card).toHaveCount(0);
});

for (const sdkState of ["connecting", "unavailable"] as const)
  test(`approved app equipment details remain available when the SDK is ${sdkState}`, async ({
    page,
  }) => {
    const fixture = await equipmentWorkspace(page, sdkState === "connecting");
    Object.assign(fixture.data.equipment[0], {
      matterport_tag_id: "connectlabs:approved-fixture",
      name: "Approved app instrument",
      description: "Approved public description",
      manufacturer: "Approved manufacturer",
      equipment_model: "Approved model",
      review_status: "Approved",
      public_published: true,
    });
    fixture.data.equipment.push({
      ...fixture.data.equipment[0],
      id: "private-equipment",
      matterport_tag_id: "connectlabs:private-fixture",
      name: "Private app instrument",
      review_status: "Pending",
      public_published: false,
    });
    const before = JSON.stringify(fixture.data);
    if (sdkState === "unavailable")
      await page.addInitScript(() => {
        (window as any).__testFailSdk = true;
      });
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: fixture.data }),
    );
    await page.route("**/rest/v1/spatial_equipment*", (route) =>
      route.fulfill({ json: fixture.data.equipment }),
    );
    await page.goto("/experience");
    if (showBuildingExterior)
      await page
        .getByRole("button", { name: "Explore the 3D Space", exact: true })
        .click();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      sdkState === "connecting" ? "Connecting SDK…" : "SDK unavailable",
    );
    await openEquipment(page);
    await page
      .locator('.discovery-views [data-content-filter="equipment"]')
      .click();
    await expect(page.locator(".native-equipment-select")).toHaveCount(1);
    await page
      .getByRole("searchbox", { name: "Search equipment", exact: true })
      .fill("Approved app instrument");
    await page.locator(".native-equipment-select").click();
    await expect(
      page.getByLabel("Published spaces", { exact: true }),
    ).toBeHidden();
    const card = page.getByRole("article", {
      name: "Equipment details: Approved app instrument",
      exact: true,
    });
    await expect(card).toBeVisible();
    await expect(card).toContainText("Approved public description");
    await expect(card).toContainText("Approved manufacturer");
    await expect(card).toContainText("Approved model");
    await expect(card).not.toContainText("Original source description");
    await expect(card).not.toContainText("Equipment tag ID");
    await expect(card).not.toContainText("Private app instrument");
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      0,
    );
    expect(fixture.privatePhotoRequests()).toBe(0);
    expect(fixture.writes).toHaveLength(0);
    expect(JSON.stringify(fixture.data)).toBe(before);
  });

for (const width of [390, 1280])
  test(`the global search finds equipment alongside rooms at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const fixture = await equipmentWorkspace(page);
    fixture.data.equipment[0].space_id = "room-1";
    fixture.data.equipment.push({
      ...fixture.data.equipment[0],
      id: "equipment-available",
      matterport_tag_id: "available-instrument",
      name: "Available Instrument",
      space_id: "room-2",
    });
    await page.goto("/editor");
    await openEquipment(page);
    await expect(
      page.locator(".spaces-navigator-equipment-results"),
    ).toBeHidden();
    await expect(
      page.locator(".spaces-navigator-list .spaces-navigator-room"),
    ).toHaveCount(2);
    await expect(page.locator(".spaces-navigator-list-heading")).toBeVisible();
    await expect(
      page.locator(".spaces-navigator-equipment-results"),
    ).toBeHidden();
    const equipmentFilter = page.locator(
      '.spaces-navigator-filters [data-content-filter="equipment"]',
    );
    const spacesFilter = page.locator(
      '.spaces-navigator-filters [data-content-filter="spaces"]',
    );
    const spaceType = page.getByRole("combobox", { name: "Space type" });
    const occupancy = page.getByRole("combobox", { name: "Occupancy status" });
    await expect(spaceType).toBeVisible();
    await expect(occupancy).toBeVisible();
    await equipmentFilter.click();
    await expect(page.locator(".native-equipment-select")).toHaveCount(2);
    await expect(
      page.getByRole("heading", { name: "Equipment", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".spaces-navigator-list-heading")).toBeHidden();
    await expect(spaceType).toBeHidden();
    await expect(occupancy).toBeHidden();
    await expect(equipmentFilter).toHaveAttribute("aria-pressed", "true");
    await expect(spacesFilter).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".spaces-navigator-list")).toBeHidden();
    await expect(
      page.locator(".spaces-navigator-equipment-results"),
    ).toBeVisible();
    await expect(
      page.locator(
        ".spaces-navigator-equipment-results .native-equipment-select",
      ),
    ).toHaveCount(2);

    await page
      .getByRole("textbox", {
        name: "Search room, space or company",
        exact: true,
      })
      .fill("Available Instrument");
    await expect(
      page.locator(
        ".spaces-navigator-equipment-results .native-equipment-select",
      ),
    ).toHaveCount(1);
    await expect(
      page.locator(".spaces-navigator-equipment-results"),
    ).toContainText("Available Instrument");
    await expect(
      page.getByRole("textbox", { name: "Search equipment" }),
    ).toHaveCount(0);
    await page
      .getByRole("textbox", { name: "Search room, space or company" })
      .fill("Existing Instrument");
    await expect(
      page.locator(
        ".spaces-navigator-equipment-results .native-equipment-select",
      ),
    ).toHaveCount(1);
    await expect(
      page.locator(".spaces-navigator-equipment-results"),
    ).toContainText("Existing Instrument");
    await spacesFilter.click();
    await expect(equipmentFilter).toHaveAttribute("aria-pressed", "false");
    await expect(spaceType).toBeVisible();
    await expect(occupancy).toBeVisible();
    await expect(page.locator(".spaces-navigator-list")).toBeVisible();
    await expect(
      page.locator(".spaces-navigator-list .spaces-navigator-room"),
    ).toHaveCount(1);
    await expect(
      page.locator(".spaces-navigator-equipment-results"),
    ).toBeHidden();
  });

test("owner can search saved equipment before SDK readiness and edit without changing source tags or room occupancy", async ({
  page,
}) => {
  const fixture = await equipmentWorkspace(page, true);
  await page.goto("/editor");
  await openEquipment(page);
  await expect(
    page.locator(".spaces-navigator-equipment-results"),
  ).toBeHidden();
  await page
    .locator('.spaces-navigator-filters [data-content-filter="equipment"]')
    .click();
  await expect(page.locator(".native-equipment-select")).toContainText(
    "Existing Instrument",
  );
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(0);
  expect(fixture.privatePhotoRequests()).toBe(0);
  await page
    .getByRole("textbox", {
      name: "Search room, space or company",
      exact: true,
    })
    .fill("ABC-123");
  await expect(page.locator(".native-equipment-select")).toHaveCount(1);
  await page.locator(".native-equipment-select").click();
  await expect(page.locator(".native-equipment-description")).toHaveJSProperty(
    "open",
    true,
  );
  await expect(page.locator(".native-equipment-description")).not.toContainText(
    fixture.originalTag.id,
  );
  await expect(page.locator(".native-equipment-description")).not.toContainText(
    "3D Model ID",
  );
  await expect(page.locator(".native-equipment-description")).not.toContainText(
    "Marker visibility",
  );
  await expect(page.locator(".native-equipment-description")).not.toContainText(
    "Tag reference",
  );
  await expect.poll(fixture.privatePhotoRequests).toBe(1);
  await expect(page.locator(".native-equipment-photo")).toBeVisible();
  await expect(page.locator(".native-equipment-attachments a")).toHaveCount(1);
  await expect(page.locator(".native-equipment-attachments a")).toHaveAttribute(
    "href",
    "https://example.test/equipment-manual.pdf",
  );
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).__testResolveSdk))
    .toBe("function");
  await page.evaluate(() => {
    (window as any).__testDelaySdk = false;
    (window as any).__testResolveSdk();
  });
  await expect
    .poll(() => page.evaluate(() => (window as any).__testConnections))
    .toBe(1);
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBeGreaterThan(0);
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__testFitCalls.at(-1)?.position),
    )
    .toEqual(fixture.originalTag.anchorPosition);
  const frame = await page.locator(".viewer-frame iframe").elementHandle();
  await page
    .getByRole("button", { name: "Edit Equipment", exact: true })
    .click();
  const editor = page.getByRole("dialog", {
    name: "Edit Equipment",
    exact: true,
  });
  await editor.locator("input[name=equipment_name]").fill("Updated Instrument");
  await editor
    .locator("textarea[name=equipment_description]")
    .fill("Updated owner description");
  await editor
    .locator("textarea[name=equipment_attachment_links]")
    .fill("https://example.test/equipment-manual.pdf");
  fixture.failNextRefresh();
  await editor
    .getByRole("button", { name: "Save Equipment", exact: true })
    .click();
  await expect(editor.getByRole("alert")).toContainText(
    "Equipment was saved, but the list could not refresh.",
  );
  expect(fixture.writes).toHaveLength(1);
  await editor
    .getByRole("button", { name: "Save Equipment", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  expect(fixture.writes).toHaveLength(1);
  expect(fixture.data.equipment).toHaveLength(1);
  expect(fixture.data.equipment[0]).toMatchObject({
    id: "equipment-original",
    matterport_tag_id: fixture.originalTag.id,
    name: "Updated Instrument",
    source_metadata: fixture.originalTag,
    position_x: fixture.originalTag.anchorPosition.x,
  });
  expect(JSON.stringify(fixture.data.spaces)).toBe(fixture.roomSnapshot);
  expect(
    await page.evaluate(
      (id) => (window as any).__testTags.get(id),
      fixture.originalTag.id,
    ),
  ).toEqual(fixture.originalTag);
  expect(await frame!.evaluate((node) => node.isConnected)).toBe(true);
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
  await page
    .getByRole("textbox", {
      name: "Search room, space or company",
      exact: true,
    })
    .fill("Updated");
  await expect(page.locator(".native-equipment-select")).toContainText(
    "Updated Instrument",
  );
  await page.reload();
  await openEquipment(page);
  await page
    .locator('.spaces-navigator-filters [data-content-filter="equipment"]')
    .click();
  await expect(page.locator(".native-equipment-select")).toContainText(
    "Updated Instrument",
  );
});

test("owner places equipment by touch and retries a lost response without duplicate records", async ({
  page,
}) => {
  const fixture = await equipmentWorkspace(page);
  fixture.data.buildings[0].public_published = true;
  fixture.data.floors[0].public_published = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor");
  await expect
    .poll(() => page.evaluate(() => (window as any).__testConnections))
    .toBe(1);
  await openAccountAction(page, "Equipment");
  await page
    .getByRole("dialog", { name: "Equipment Management", exact: true })
    .getByRole("button", { name: "Add Equipment", exact: true })
    .click();
  const placementTarget = page.getByRole("button", {
    name: /Choose a model surface/,
  });
  await expect(placementTarget).toBeVisible();
  await placementTarget.tap();
  const editor = page.getByRole("dialog", {
    name: "Add Equipment",
    exact: true,
  });
  await expect(editor).toBeVisible();
  await expect(
    page.locator(
      ".equipment-map-marker-connectlabs .equipment-map-marker-point",
    ),
  ).toHaveCount(1);
  const roomSelect = editor.locator("select[name=equipment_room]");
  await expect(roomSelect.locator('option[value="room-1"]')).toHaveCount(1);
  await expect(roomSelect.locator('option[value="room-2"]')).toHaveCount(0);
  await editor
    .getByLabel("Search space number", { exact: true })
    .fill("Existing room");
  await expect(roomSelect.locator('option[value="room-1"]')).toHaveCount(1);
  await editor.getByLabel("Search space number", { exact: true }).fill("L-21");
  await expect(roomSelect.locator('option[value="room-1"]')).toHaveCount(0);
  await editor.getByLabel("Search space number", { exact: true }).clear();
  await editor
    .locator("input[name=equipment_name]")
    .fill("Touchscreen Instrument");
  await editor
    .locator("textarea[name=equipment_description]")
    .fill("User-entered equipment description");
  await editor.locator('select[name="equipment_floor"]').selectOption("f7");
  await editor.getByText("Review and public visibility").click();
  await expect(
    editor.locator(".equipment-editor-publication select"),
  ).toHaveValue("Approved");
  await expect(
    editor.locator(".equipment-editor-publication input[type=checkbox]"),
  ).toBeChecked();
  fixture.loseNextSaveResponse();
  await editor
    .getByRole("button", { name: "Save Equipment", exact: true })
    .click();
  await expect(editor.getByRole("alert")).toContainText(
    "Temporary equipment save response unavailable.",
  );
  await expect(editor.locator("input[name=equipment_name]")).toHaveValue(
    "Touchscreen Instrument",
  );
  expect(fixture.data.equipment).toHaveLength(2);
  await editor
    .getByRole("button", { name: "Save Equipment", exact: true })
    .click();
  await expect(editor).toHaveCount(0);
  expect(fixture.writes).toHaveLength(2);
  expect(fixture.writes[0].id).toBe(fixture.writes[1].id);
  expect(fixture.data.equipment).toHaveLength(2);
  expect(fixture.data.equipment[1]).toMatchObject({
    name: "Touchscreen Instrument",
    model_id: "dAEG5d4UhFo",
    position_x: 9.123456789,
    position_y: 2.345678912,
    position_z: -7.987654321,
    review_status: "Approved",
    public_published: true,
    space_id: null,
  });
  expect(String(fixture.data.equipment[1].matterport_tag_id)).toMatch(
    /^connectlabs:/,
  );
  expect(JSON.stringify(fixture.data.spaces)).toBe(fixture.roomSnapshot);
  await page
    .getByRole("dialog", { name: "Equipment Management", exact: true })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await openEquipment(page);
  await page
    .getByRole("textbox", {
      name: "Search room, space or company",
      exact: true,
    })
    .fill("Instrument");
  await page
    .locator('.spaces-navigator-filters [data-content-filter="equipment"]')
    .click();
  await expect(page.locator(".native-equipment-select")).toHaveCount(2);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  await page
    .locator(".native-equipment-select")
    .filter({ hasText: "Touchscreen Instrument" })
    .click();
  await expect(page.locator(".equipment-info-card")).toContainText(
    "Touchscreen Instrument",
  );
  await expect(page.locator(".equipment-info-card")).toContainText(
    "User-entered equipment description",
  );
  await page
    .getByRole("button", { name: "Back to Equipment", exact: true })
    .click();
  await page
    .getByRole("textbox", {
      name: "Search room, space or company",
      exact: true,
    })
    .fill("");
  await page
    .locator('.spaces-navigator-filters [data-content-filter="spaces"]')
    .click();
  await expect(page.locator(".spaces-navigator-count")).toContainText(
    "2 of 2 registered spaces",
  );
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
});

for (const width of [390, 1280])
  test(`public space details preserve equipment associations and the Equipment filter at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({
      reducedMotion: width === 390 ? "reduce" : "no-preference",
    });
    const fixture = await equipmentWorkspace(page);
    Object.assign(fixture.data.equipment[0], {
      space_id: "room-1",
      review_status: "Approved",
      public_published: true,
    });
    fixture.data.spaces.push({
      ...fixture.data.spaces[1],
      id: "empty-room",
      office_number: "L-22",
      name: "Space without equipment",
    });
    for (let index = 2; index <= 21; index++) {
      fixture.data.equipment.push({
        ...fixture.data.equipment[0],
        id: `instrument-${index}`,
        matterport_tag_id: `tag-${index}`,
        name: index === 21 ? "Unassigned Spectrometer" : `Instrument ${index}`,
        space_id: index <= 5 ? "room-1" : index <= 8 ? "room-2" : null,
      });
    }
    fixture.data.equipment.push({
      ...fixture.data.equipment[0],
      id: "private-instrument",
      matterport_tag_id: "private-instrument",
      name: "Private instrument",
      public_published: false,
    });
    const before = JSON.stringify(fixture.data);
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: fixture.data }),
    );
    await page.route("**/rest/v1/spatial_equipment*", (route) =>
      route.fulfill({ json: fixture.data.equipment }),
    );
    await page.goto("/experience");
    if (showBuildingExterior)
      await page
        .getByRole("button", { name: "Explore the 3D Space", exact: true })
        .click();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await openEquipment(page);
    const cards = page.locator(".experience-spaces-list article");
    await expect(cards).toHaveCount(3);
    // Public discovery keeps its compact rows; associated equipment opens with
    // the selected space's details rather than expanding the directory row.
    const selectRoom = async (id: string, room: string) => {
      await cards
        .and(page.locator(`[data-space-id="${id}"]`))
        .getByRole("button")
        .click();
      await openSpaceDetailsIfCollapsed(page, room);
      const details = page.getByRole("region", {
        name: `Details for ${room}`,
        exact: true,
      });
      await expect(details).toBeVisible();
      return details;
    };
    await cards.first().getByRole("button").focus();
    await page.keyboard.press("Enter");
    await openSpaceDetailsIfCollapsed(page, "L-20");
    let roomDetails = page.getByRole("region", {
      name: "Details for L-20",
      exact: true,
    });
    await expect(roomDetails).toBeVisible();
    await expect(
      roomDetails.locator(".experience-equipment-list > li"),
    ).toHaveCount(5);
    await expect(
      roomDetails.getByRole("button", {
        name: "Existing Instrument",
        exact: true,
      }),
    ).toBeVisible();
    await expect(roomDetails).not.toContainText("Instrument 6");
    await expect(roomDetails).not.toContainText("Private instrument");
    await expect(roomDetails).not.toContainText("Unassigned Spectrometer");
    await roomDetails
      .getByRole("button", { name: "Back to Spaces", exact: true })
      .click();
    roomDetails = await selectRoom("room-2", "L-21");
    await expect(
      roomDetails.locator(".experience-equipment-list > li"),
    ).toHaveCount(3);
    await expect(roomDetails).toContainText("Instrument 6");
    await expect(roomDetails).not.toContainText("Existing Instrument");
    await roomDetails
      .getByRole("button", { name: "Back to Spaces", exact: true })
      .click();
    roomDetails = await selectRoom("empty-room", "L-22");
    await expect(roomDetails.locator(".experience-equipment-list")).toHaveCount(
      0,
    );
    await roomDetails
      .getByRole("button", { name: "Back to Spaces", exact: true })
      .click();
    roomDetails = await selectRoom("room-1", "L-20");
    await page.screenshot({
      path: testInfo.outputPath(`public-associated-equipment-${width}.png`),
    });
    await roomDetails
      .getByRole("button", { name: "Existing Instrument", exact: true })
      .click();
    const details = page.getByRole("article", {
      name: "Equipment details: Existing Instrument",
      exact: true,
    });
    await expect(details).toBeVisible();
    await expect(details).toContainText("Acme");
    await expect(details).toContainText("ABC-123");
    await expect
      .poll(() =>
        page.evaluate(
          (anchor) =>
            (window as any).__testZoom.some(
              (move: any) =>
                move.position?.x === anchor.x &&
                move.position?.y === anchor.y &&
                move.position?.z === anchor.z,
            ),
          fixture.originalTag.anchorPosition,
        ),
      )
      .toBe(true);
    await details
      .getByRole("button", { name: "Close equipment details" })
      .click();
    await openEquipment(page);
    const filter = page.locator(
      '.discovery-views [data-content-filter="equipment"]',
    );
    await expect(filter).toHaveText("Equipment21");
    await filter.click();
    await expect(page.locator(".native-equipment-select")).toHaveCount(21);
    await expect(page.locator(".experience-spaces-list")).toBeHidden();
    await page
      .getByRole("searchbox", { name: "Search equipment", exact: true })
      .fill("Unassigned Spectrometer");
    await expect(page.locator(".native-equipment-select")).toHaveCount(1);
    await expect(page.locator(".native-equipment-select")).toContainText(
      "Unassigned Spectrometer",
    );
    await page.locator(".native-equipment-select").click();
    const unassigned = page.getByRole("article", {
      name: "Equipment details: Unassigned Spectrometer",
      exact: true,
    });
    await expect(unassigned).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(unassigned).toHaveCount(0);
    await openEquipment(page);
    await page.locator(".discovery-views button").first().click();
    roomDetails = await selectRoom("room-1", "L-20");
    await expect(
      roomDetails.locator(".experience-equipment-list > li"),
    ).toHaveCount(5);
    await expect(roomDetails).not.toContainText("Unassigned Spectrometer");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(fixture.writes).toHaveLength(0);
    expect(fixture.privatePhotoRequests()).toBe(0);
    expect(JSON.stringify(fixture.data)).toBe(before);
  });

for (const mode of ["admin", "public"] as const)
  test(`${mode} L-15 and Core Lab retain associated equipment on mobile`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const fixture = await equipmentWorkspace(page);
    Object.assign(fixture.data.spaces[0], {
      office_number: "L-15",
      name: "L-15",
      published_status: "Occupied",
    });
    Object.assign(fixture.data.spaces[1], {
      office_number: "Core Lab",
      name: "Core Lab",
      published_status: "Available",
    });
    const base = fixture.data.equipment[0];
    fixture.data.equipment = Array.from({ length: 8 }, (_, index) => ({
      ...base,
      id: `card-instrument-${index}`,
      matterport_tag_id:
        index === 0 ? fixture.originalTag.id : `card-tag-${index}`,
      name: `Card instrument ${index + 1}`,
      space_id: index < 2 ? "room-1" : index < 7 ? "room-2" : null,
      review_status: "Approved",
      public_published: true,
    }));
    if (mode === "public") {
      await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
        route.fulfill({ json: fixture.data }),
      );
      await page.route("**/rest/v1/spatial_equipment*", (route) =>
        route.fulfill({ json: fixture.data.equipment }),
      );
    }
    const before = JSON.stringify(fixture.data);
    await page.goto(mode === "admin" ? "/editor" : "/experience");
    if (mode === "public" && showBuildingExterior)
      await page
        .getByRole("button", { name: "Explore the 3D Space", exact: true })
        .click();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await openEquipment(page);
    const cards = page.locator(
      mode === "admin"
        ? ".spaces-navigator-list > .space-card"
        : ".experience-spaces-list > .space-card",
    );
    await expect(cards).toHaveCount(2);
    for (const [index, count] of [
      [0, 2],
      [1, 5],
    ]) {
      const card = cards.and(
        page.locator(`[data-space-id="room-${index + 1}"]`),
      );
      const room = index === 0 ? "L-15" : "Core Lab";
      const toggle = card.getByRole("button", {
        name: `Equipment (${count}) in ${room}`,
        exact: true,
      });
      await expect(card.locator(".space-card-header")).toContainText(room);
      await expect(card).toHaveCSS(
        "border-radius",
        mode === "admin" ? "13px" : "12px",
      );
      await expect(card).toHaveCSS("border-top-width", "1px");
      await expect(card).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await expect(card.locator(".compact-space-row-dot")).toHaveCSS(
        "background-color",
        index === 0 ? "rgb(196, 181, 212)" : "rgb(184, 201, 177)",
      );
      if (mode === "public") {
        await card.getByRole("button").click();
        await openSpaceDetailsIfCollapsed(page, room);
        const details = page.getByRole("region", {
          name: `Details for ${room}`,
          exact: true,
        });
        const equipment = details.locator(".experience-equipment-list");
        await expect(equipment.locator(":scope > li")).toHaveCount(count);
        await expect(equipment).not.toContainText("Card instrument 8");
        await expect(equipment).toContainText(
          index === 0 ? "Card instrument 1" : "Card instrument 3",
        );
        expect(
          await details.evaluate(
            (node) => node.scrollWidth <= node.clientWidth,
          ),
        ).toBe(true);
        await details
          .getByRole("button", { name: "Back to Spaces", exact: true })
          .click();
        continue;
      }
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle).toHaveCSS("border-top-width", "0px");
      await page.mouse.move(0, 0);
      await expect(toggle).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const panel = card.locator(".room-equipment-collapse");
      await expect(panel).toHaveAttribute("inert", "");
      await expect(panel).toHaveAttribute("aria-hidden", "true");
      await expect(panel).toBeHidden();
      const height = (await card.boundingBox())!.height;
      await toggle.focus();
      await page.keyboard.press("Enter");
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(toggle.locator(".lucide-chevron-up")).toHaveCount(1);
      await expect(panel).toHaveCSS("opacity", "1");
      await expect(panel).toHaveCSS("position", "static");
      await expect(card.getByRole("listitem")).toHaveCount(count);
      expect((await card.boundingBox())!.height).toBeGreaterThan(height + 40);
      const parentBox = (await card.boundingBox())!;
      const panelBox = (await panel.boundingBox())!;
      expect(panelBox.x).toBeGreaterThan(parentBox.x);
      expect(panelBox.x + panelBox.width).toBeLessThan(
        parentBox.x + parentBox.width,
      );
      expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(
        parentBox.y + parentBox.height,
      );
      expect(
        await card.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await expect(card.locator(".compact-space-row-dot")).toHaveCSS(
        "background-color",
        index === 0 ? "rgb(196, 181, 212)" : "rgb(184, 201, 177)",
      );
      await toggle.focus();
      await page.keyboard.press("Space");
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(toggle.locator(".lucide-chevron-down")).toHaveCount(1);
      await expect(panel).toHaveAttribute("inert", "");
      await expect(panel).toHaveAttribute("aria-hidden", "true");
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate(() =>
          Boolean(document.activeElement?.closest(".room-equipment-collapse")),
        ),
      ).toBe(false);
    }
    if (mode === "admin") {
      const action = cards
        .and(page.locator('[data-space-id="room-1"]'))
        .getByRole("button", { name: "Space actions for L-15", exact: true });
      await expect(action.locator("..").locator("..")).toHaveClass(
        "space-card-header",
      );
      await action.click();
      await page
        .getByRole("menuitem", { name: "Edit space", exact: true })
        .click();
      await expect(page.locator(".owner-space-form")).toBeVisible();
      await expect(
        page.locator('.owner-space-form input[name="office_number"]'),
      ).toHaveValue("L-15");
      await page.keyboard.press("Escape");
    }
    expect(fixture.writes).toHaveLength(0);
    expect(JSON.stringify(fixture.data)).toBe(before);
  });

for (const mode of ["admin", "public"] as const)
  for (const { width, theme } of [
    { width: 390, theme: "light" },
    { width: 1280, theme: "dark" },
  ] as const)
    test(`${mode} room equipment is a compact aligned list at ${width}px in ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 844 });
      const fixture = await equipmentWorkspace(page);
      Object.assign(fixture.data.equipment[0], {
        space_id: "room-1",
        review_status: "Approved",
        public_published: true,
      });
      const longName =
        "Long laboratory instrument " + "extended-instrument-name".repeat(12);
      fixture.data.equipment.push(
        {
          ...fixture.data.equipment[0],
          id: "long-equipment",
          matterport_tag_id: "long-tag",
          name: longName,
        },
        {
          ...fixture.data.equipment[0],
          id: "private-equipment",
          matterport_tag_id: "private-tag",
          name: "Private instrument",
          public_published: false,
          review_status: "Pending",
        },
      );
      const before = JSON.stringify(fixture.data);
      if (mode === "public") {
        await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
          route.fulfill({ json: fixture.data }),
        );
        // Deliberately include a private item to exercise the existing UI filter.
        await page.route("**/rest/v1/spatial_equipment*", (route) =>
          route.fulfill({ json: fixture.data.equipment }),
        );
      }
      await page.addInitScript(
        (value) => localStorage.setItem("connectlabs-theme", value),
        theme,
      );
      await page.goto(mode === "admin" ? "/editor" : "/experience");
      if (mode === "public" && showBuildingExterior)
        await page
          .getByRole("button", { name: "Explore the 3D Space", exact: true })
          .click();
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
      );
      await openEquipment(page);
      if (mode === "public") {
        await page
          .locator(
            '.experience-spaces-list [data-space-id="room-1"] .experience-space',
          )
          .click();
        await openSpaceDetailsIfCollapsed(page, "L-20");
        const details = page.getByRole("region", {
          name: "Details for L-20",
          exact: true,
        });
        const section = details.getByRole("region", {
          name: "Equipment",
          exact: true,
        });
        const items = section.locator(".experience-equipment-list > li");
        await expect(items).toHaveCount(2);
        await expect(items.first()).toContainText("Existing Instrument");
        await expect(items.nth(1)).toContainText(longName);
        await expect(section).not.toContainText("Private instrument");
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        const geometry = await section.evaluate((element) => {
          const rows = [
            ...element.querySelectorAll<HTMLLIElement>(
              ".experience-equipment-list > li",
            ),
          ];
          const name =
            rows[1].querySelector<HTMLButtonElement>(":scope > button")!;
          return {
            overflow: element.scrollWidth > element.clientWidth,
            rows: rows.map((row) => {
              const bounds = row.getBoundingClientRect();
              return {
                x: bounds.x,
                right: bounds.right,
                y: bounds.y,
                bottom: bounds.bottom,
              };
            }),
            wrapped:
              name.clientHeight > parseFloat(getComputedStyle(name).lineHeight),
          };
        });
        expect(geometry.overflow).toBe(false);
        expect(geometry.wrapped).toBe(true);
        for (const [index, row] of geometry.rows.entries()) {
          expect(row.x).toBeGreaterThanOrEqual(0);
          expect(row.right).toBeLessThanOrEqual(width);
          if (index)
            expect(row.y).toBeGreaterThanOrEqual(
              geometry.rows[index - 1].bottom,
            );
        }
        await section
          .getByRole("button", { name: "Existing Instrument", exact: true })
          .click();
        await expect(
          page.getByRole("article", {
            name: "Equipment details: Existing Instrument",
            exact: true,
          }),
        ).toBeVisible();
        expect(fixture.writes).toHaveLength(0);
        expect(fixture.privatePhotoRequests()).toBe(0);
        expect(JSON.stringify(fixture.data)).toBe(before);
        return;
      }
      const section = page.locator(".spaces-navigator-equipment");
      await expect(section).toHaveCount(1);
      await expect(section.locator(".room-equipment-heading")).toHaveText(
        `Equipment (${mode === "admin" ? 3 : 2})`,
      );
      const card = section.locator("..");
      await expect(card).toHaveClass(/space-card/);
      await expect(card).toHaveCSS("border-radius", "13px");
      const collapsedHeight = (await card.boundingBox())!.height;
      {
        const toggle = section.getByRole("button", {
          name: `Equipment (${mode === "admin" ? 3 : 2}) in ${mode === "admin" ? "Existing room" : "L-20"}`,
          exact: true,
        });
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expect(
          section.locator(".room-equipment-item").first(),
        ).toBeHidden();
        await toggle.click();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        await expect(section.locator(".room-equipment-collapse")).toHaveCSS(
          "opacity",
          "1",
        );
      }
      await expect
        .poll(async () => (await card.boundingBox())!.height)
        .toBeGreaterThan(collapsedHeight + 40);
      const buttons = section.locator(".room-equipment-item");
      await expect(buttons).toHaveCount(mode === "admin" ? 3 : 2);
      await expect(buttons.nth(0)).toHaveText("Existing Instrument");
      await expect(buttons.nth(1)).toHaveText(longName);
      await expect(buttons.nth(1)).toHaveAttribute("title", longName);
      await expect(buttons.nth(1).locator(".room-equipment-name")).toHaveCSS(
        "white-space",
        "normal",
      );
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const geometry = await section.evaluate((element) => {
        const buttons = [
          ...element.querySelectorAll<HTMLButtonElement>(
            ".room-equipment-item",
          ),
        ];
        return {
          overflow: element.scrollWidth > element.clientWidth,
          rows: buttons.map((button) => {
            const bounds = button.getBoundingClientRect();
            const icon = button.querySelector("svg")!.getBoundingClientRect();
            return {
              x: bounds.x,
              y: bounds.y,
              bottom: bounds.bottom,
              height: bounds.height,
              iconWidth: icon.width,
              right: bounds.right,
            };
          }),
          wrapped: (() => {
            const name = buttons[1].querySelector<HTMLElement>(
              ".room-equipment-name",
            )!;
            return (
              name.clientHeight > parseFloat(getComputedStyle(name).lineHeight)
            );
          })(),
        };
      });
      expect(geometry.overflow).toBe(false);
      expect(geometry.wrapped).toBe(true);
      for (const [index, row] of geometry.rows.entries()) {
        expect(row.x).toBe(geometry.rows[0].x);
        expect(row.height).toBeGreaterThanOrEqual(44);
        expect(row.iconWidth).toBeCloseTo(14, 3);
        expect(row.right).toBeLessThanOrEqual(width);
        if (index)
          expect(row.y).toBeGreaterThanOrEqual(geometry.rows[index - 1].bottom);
      }
      await buttons.first().click();
      await expect(
        page.getByRole("article", {
          name: "Equipment details: Existing Instrument",
          exact: true,
        }),
      ).toBeVisible();
      expect(fixture.writes).toHaveLength(0);
      expect(JSON.stringify(fixture.data)).toBe(before);
    });

for (const width of [1440, 390]) {
  test(`equipment dashboard manages existing records and retains the viewer at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const fixture = await equipmentWorkspace(page);
    fixture.data.buildings[0].public_published = true;
    fixture.data.floors[0].public_published = true;
    fixture.data.scan_floors[0].building_id = "b1";
    fixture.data.spaces[0].public_published = true;
    Object.assign(fixture.data.equipment[0], {
      floor_id: "f7",
      space_id: "room-1",
      review_status: "Approved",
      public_published: true,
    });
    (fixture.data.equipment[0].media as any).connectlabs.attachmentLinks = [
      "https://example.test/equipment-manual.pdf",
    ];
    const published = structuredClone(fixture.data.equipment[0]);
    fixture.data.equipment.push(
      {
        ...published,
        id: "pending",
        matterport_tag_id: "pending-tag",
        name: "Pending Instrument",
        review_status: "Pending",
      },
      {
        ...published,
        id: "hidden",
        matterport_tag_id: "hidden-tag",
        name: "Hidden Instrument",
        visible: false,
      },
      {
        ...published,
        id: "missing-position",
        matterport_tag_id: "no-position-tag",
        name: "No Position Instrument",
        public_published: false,
        position_x: null,
      },
      {
        ...published,
        id: "unpublished-room",
        matterport_tag_id: "other-room-tag",
        name: "Other Room Instrument",
        space_id: "room-2",
      },
      {
        ...published,
        id: "other-building",
        building_id: "other",
        name: "Must not appear",
      },
    );
    const original = structuredClone(fixture.data.equipment[0]);
    const beforeRooms = JSON.stringify(fixture.data.spaces);
    await page.goto("/editor");
    await expect
      .poll(() => page.evaluate(() => (window as any).__testConnections))
      .toBe(1);
    const frame = await page.locator(".viewer-frame iframe").elementHandle();
    await page
      .getByRole("button", { name: "Admin: Profile and account", exact: true })
      .click();
    await expect(
      page.locator(".account-action-card").filter({ hasText: "Add Equipment" }),
    ).toHaveCount(0);
    await page
      .locator(".account-action-card")
      .filter({ hasText: "Manage equipment, publishing and details." })
      .click();
    const drawer = page.getByRole("dialog", {
      name: "Equipment Management",
      exact: true,
    });
    const count = (name: string) =>
      drawer
        .locator(".equipment-management-summary > div")
        .filter({ has: page.getByText(name, { exact: true }) })
        .locator("strong");
    await expect(count("Total Equipment")).toHaveText("5");
    await expect(count("Published Equipment")).toHaveText("1");
    await expect(count("Unpublished Equipment")).toHaveText("4");
    await expect(drawer.locator(".equipment-management-item")).toHaveCount(5);
    await drawer
      .getByLabel("Publication status", { exact: true })
      .selectOption("published");
    await expect(drawer.locator(".equipment-management-item")).toHaveCount(1);
    await drawer
      .getByLabel("Publication status", { exact: true })
      .selectOption("unpublished");
    await expect(drawer.locator(".equipment-management-item")).toHaveCount(4);
    await drawer
      .getByLabel("Publication status", { exact: true })
      .selectOption("all");
    await drawer.getByRole("searchbox").fill("L-21 Other");
    await expect(drawer.locator(".equipment-management-item")).toHaveCount(1);
    await drawer.getByRole("searchbox").fill("Existing room");
    await expect(drawer.locator(".equipment-management-item")).toHaveCount(4);
    await drawer.getByRole("searchbox").fill("Existing Instrument");
    await drawer
      .getByRole("button", {
        name: "Equipment details: Existing Instrument",
        exact: true,
      })
      .click();
    await expect(drawer).toContainText("X: 1.123456789");
    await expect(drawer).toContainText("qJA5FmV2MOX");
    await drawer
      .getByRole("button", { name: "Unpublish", exact: true })
      .click();
    await expect(count("Published Equipment")).toHaveText("0");
    await expect(drawer.getByRole("status")).toContainText(
      "Equipment publication updated.",
    );
    expect(fixture.writes).toEqual([{ public_published: false }]);
    expect(fixture.data.equipment[0]).toEqual({
      ...original,
      public_published: false,
    });
    await drawer.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(count("Published Equipment")).toHaveText("1");
    expect(fixture.data.equipment[0]).toEqual(original);
    await drawer
      .getByRole("button", { name: "Edit Equipment", exact: true })
      .click();
    const editor = page.getByRole("dialog", {
      name: "Edit Equipment",
      exact: true,
    });
    await expect(editor).toBeVisible();
    await editor
      .locator("input[name=equipment_name]")
      .fill("Renamed Instrument");
    await editor
      .getByRole("button", { name: "Save Equipment", exact: true })
      .click();
    await expect(drawer).toBeVisible();
    await expect(
      drawer.getByRole("heading", { name: "Renamed Instrument" }),
    ).toBeVisible();
    await drawer
      .getByRole("button", { name: "All Equipment", exact: true })
      .click();
    await drawer.getByRole("searchbox").clear();
    await drawer
      .getByRole("button", {
        name: "Equipment details: Pending Instrument",
        exact: true,
      })
      .click();
    await expect(drawer).toContainText(
      "Equipment must be approved before publishing.",
    );
    await drawer
      .getByRole("button", { name: "Unpublish", exact: true })
      .click();
    await expect(
      drawer.getByRole("button", { name: "Publish", exact: true }),
    ).toBeDisabled();
    await drawer
      .getByRole("button", { name: "All Equipment", exact: true })
      .click();
    const noPosition = drawer
      .locator(".equipment-management-item")
      .filter({ hasText: "No Position Instrument" });
    await expect(
      noPosition.getByRole("button", { name: "View in 3D" }),
    ).toBeDisabled();
    await expect(noPosition).toContainText(
      "No valid saved 3D position is available.",
    );
    await page.evaluate(
      () => (document.documentElement.dataset.theme = "dark"),
    );
    await expect(drawer).toHaveCSS("background-color", "rgb(37, 42, 48)");
    const bounds = (await drawer.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width + 1);
    expect(
      await drawer.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await drawer.evaluate((el) => el.scrollTo(0, 0));
    await page
      .getByRole("heading", { name: "Equipment Management", exact: true })
      .click();
    await drawer.screenshot({
      path: `docs/equipment-management-screenshots/dashboard-${width}-dark.png`,
    });
    await page.evaluate(
      () => (document.documentElement.dataset.theme = "light"),
    );
    await expect(drawer).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await drawer.screenshot({
      path: `docs/equipment-management-screenshots/dashboard-${width}-light.png`,
    });
    await drawer
      .getByRole("button", {
        name: "Equipment details: Renamed Instrument",
        exact: true,
      })
      .click();
    await drawer.evaluate((el) => el.scrollTo(0, 0));
    await drawer.screenshot({
      path: `docs/equipment-management-screenshots/details-${width}.png`,
    });
    await drawer
      .getByRole("button", { name: "View in 3D", exact: true })
      .click();
    await expect(drawer).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as any).__testFitCalls.some(
            (call: any) => call.position?.x === 1.123456789,
          ),
        ),
      )
      .toBe(true);
    expect(await frame!.evaluate((node) => node.isConnected)).toBe(true);
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    expect(JSON.stringify(fixture.data.spaces)).toBe(beforeRooms);
  });
}

test("equipment publication retries safely and public navigation follows saved visibility", async ({
  page,
}) => {
  const fixture = await equipmentWorkspace(page);
  fixture.data.buildings[0].public_published = true;
  fixture.data.floors[0].public_published = true;
  fixture.data.scan_floors[0].building_id = "b1";
  fixture.data.spaces[0].public_published = true;
  Object.assign(fixture.data.equipment[0], {
    floor_id: "f7",
    space_id: "room-1",
    review_status: "Approved",
    public_published: true,
  });
  await page.goto("/editor");
  await openAccountAction(page, "Equipment");
  let drawer = page.getByRole("dialog", {
    name: "Equipment Management",
    exact: true,
  });
  await drawer
    .getByRole("button", {
      name: "Equipment details: Existing Instrument",
      exact: true,
    })
    .click();
  fixture.loseNextSaveResponse();
  await drawer.getByRole("button", { name: "Unpublish", exact: true }).click();
  await expect(drawer.getByRole("alert")).toContainText(
    "Temporary equipment save response unavailable.",
  );
  await drawer.getByRole("button", { name: "Unpublish", exact: true }).click();
  await expect(
    drawer.getByRole("button", { name: "Publish", exact: true }),
  ).toBeEnabled();
  expect(fixture.writes).toEqual([
    { public_published: false },
    { public_published: false },
  ]);
  expect(fixture.data.equipment).toHaveLength(1);
  // Simulate the existing server public policy for this fully eligible fixture.
  // No test request is allowed to reach a live Supabase endpoint.
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: { ...fixture.data, equipment: [] } }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) => {
    if (new URL(page.url()).pathname === "/experience") {
      expect(route.request().method()).toBe("GET");
      return route.fulfill({
        json: fixture.data.equipment.filter(
          (item) => item.public_published === true,
        ),
      });
    }
    return route.fallback();
  });
  async function visitPublic() {
    await page.goto("/experience");
    if (showBuildingExterior)
      await page
        .getByRole("button", { name: "Explore the 3D Space", exact: true })
        .click();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await openEquipment(page);
  }
  await visitPublic();
  await expect(page.locator(".native-equipment-select")).toHaveCount(0);
  await expect(
    page.getByRole("dialog", { name: "Equipment Management", exact: true }),
  ).toHaveCount(0);
  await page.goto("/editor");
  await openAccountAction(page, "Equipment");
  drawer = page.getByRole("dialog", {
    name: "Equipment Management",
    exact: true,
  });
  await drawer
    .getByRole("button", {
      name: "Equipment details: Existing Instrument",
      exact: true,
    })
    .click();
  await drawer.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(
    drawer.getByRole("button", { name: "Unpublish", exact: true }),
  ).toBeEnabled();
  await visitPublic();
  await page
    .locator('.discovery-views [data-content-filter="equipment"]')
    .click();
  await expect(page.locator(".native-equipment-select")).toHaveCount(1);
  await expect(page.locator(".native-equipment-select")).toContainText(
    "Existing Instrument",
  );
});

test("equipment management is unavailable without an authenticated building owner", async ({
  page,
}) => {
  await page.route("**/rest/v1/**", (route) =>
    route.fulfill({ status: 401, json: { message: "Not authorized" } }),
  );
  await page.goto("/editor");
  await expect(
    page.getByRole("heading", { name: "Welcome to ConnectLabs" }),
  ).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Equipment Management", exact: true }),
  ).toHaveCount(0);
  const fixture = await equipmentWorkspace(page);
  fixture.data.buildings[0].owner_id = "another-owner";
  await page.goto("/editor");
  await page
    .getByRole("button", { name: "Admin: Profile and account", exact: true })
    .click();
  await expect(
    page
      .locator(".account-action-card")
      .filter({ hasText: "Manage equipment, publishing and details." }),
  ).toBeDisabled();
  expect(fixture.writes).toHaveLength(0);
});

for (const width of [320, 390, 768, 1440, 2560])
  test(`equipment search navigates and retains one equipment overlay at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await equipmentWorkspace(page);
    Object.assign(fixture.data.equipment[0], {
      matterport_tag_id: "connectlabs:workbook:imported-instrument",
      space_id: "room-1",
      review_status: "Approved",
      public_published: true,
      description: "Full equipment description. ".repeat(80),
      manufacturer: "Approved maker",
      equipment_model: "Approved model",
      position_x: null,
      position_y: null,
      position_z: null,
    });
    await page.addInitScript(
      (theme) => localStorage.setItem("connectlabs-theme", theme),
      width === 390 || width === 1440 ? "dark" : "light",
    );
    if (width === 1440)
      fixture.data.equipment.push({
        ...fixture.data.equipment[0],
        id: "equipment-selection-test",
        name: "Selection Test Instrument",
        matterport_tag_id: "selection-test-tag",
        position_x: 2,
        position_y: 2,
        position_z: 3,
      });
    await page.addInitScript(
      ({ name, second }) => {
        (window as any).__testNativeTags[0].label = name;
        if (second)
          (window as any).__testNativeTags.push({
            ...(window as any).__testNativeTags[0],
            id: "selection-test-tag",
            label: "Selection Test Instrument",
            anchorPosition: { x: 2, y: 2, z: 3 },
          });
      },
      { name: String(fixture.data.equipment[0].name), second: width === 1440 },
    );
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: fixture.data }),
    );
    await page.route("**/rest/v1/spatial_equipment*", (route) =>
      route.fulfill({ json: fixture.data.equipment }),
    );
    await page.goto("/experience");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page.getByRole("button", { name: /^Equipment\s+\d+$/ }).click();
    await page.locator(".native-equipment-select").first().click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as any).__testFitCalls.at(-1)?.position),
      )
      .toEqual(fixture.originalTag.anchorPosition);
    const overlay = page.locator(".equipment-info-card");
    await expect(overlay).toHaveCount(1);
    await expect(overlay.locator(".equipment-selection-status")).toHaveText(
      "Selected Equipment",
    );
    const selectedMarker = page.locator(
      '.equipment-map-marker[aria-pressed="true"]',
    );
    await expect(selectedMarker).toHaveCount(1);
    await expect(selectedMarker).toHaveCSS(
      "background-color",
      "rgb(242, 199, 101)",
    );
    await expect(selectedMarker).toHaveCSS("outline-style", "none");
    await expect(selectedMarker.locator("svg")).toHaveCount(1);
    const selectionLabel = page.locator(".equipment-selection-label");
    await expect(selectionLabel).toHaveCount(1);
    await expect(selectionLabel).toContainText(
      String(fixture.data.equipment[0].name),
    );
    const labelBounds = (await selectionLabel.boundingBox())!;
    expect(labelBounds.x).toBeGreaterThanOrEqual(8);
    expect(labelBounds.x + labelBounds.width).toBeLessThanOrEqual(width - 8);
    const original = await page.evaluate(
      (id) => (window as any).__testTags.get(id),
      fixture.originalTag.id,
    );
    expect(original.anchorPosition).toEqual(fixture.originalTag.anchorPosition);
    expect(original.stemVector).toEqual(fixture.originalTag.stemVector);
    if (width === 390) {
      await page.evaluate(() => (window as any).__testProject(200, 500));
      const connector = page.locator(".equipment-selection-connector");
      const markerBounds = (await selectedMarker.boundingBox())!;
      const detailsBounds = (await overlay.boundingBox())!;
      if (await connector.count())
        expect(markerBounds.y + markerBounds.height).toBeLessThanOrEqual(
          detailsBounds.y - 8,
        );
      else {
        // A compact card leaves the actual projected point visible, so no
        // displacement or invented connector is needed.
        const frameBounds = (await page
          .locator(".viewer-frame")
          .boundingBox())!;
        expect(markerBounds.y + markerBounds.height / 2).toBeCloseTo(
          frameBounds.y + 500,
          0,
        );
      }
    }
    await page.screenshot({
      path: `test-results/selected-equipment-${width}.png`,
    });
    if (width === 1440) {
      await page.evaluate(() =>
        (window as any).__testEmitClick("selection-test-tag"),
      );
      await expect(selectionLabel).toContainText("Selection Test Instrument");
      await expect(selectedMarker).toHaveCount(1);
      await expect(selectedMarker).toHaveAttribute(
        "title",
        "Selection Test Instrument",
      );
      await expect(overlay).toHaveCount(1);
      await expect(overlay.locator("h2")).toHaveText(
        "Selection Test Instrument",
      );
    }

    await expect(
      page.locator(".experience-explorer > .experience-view-controls"),
    ).toBeHidden();
    const bounds = (await overlay.boundingBox())!;
    const header = (await page.locator(".experience-header").boundingBox())!;
    expect(bounds.y).toBeGreaterThanOrEqual(header.y + header.height);
    for (const selector of [".viewer-control-dock", ".viewer-contact-dock"]) {
      const dock = await page.locator(selector).boundingBox();
      if (!dock) continue;
      expect(
        bounds.y + bounds.height <= dock.y - 8 ||
          bounds.x >= dock.x + dock.width + 8 ||
          bounds.x + bounds.width <= dock.x - 8,
      ).toBe(true);
    }
    await expect(overlay).toContainText("Approved maker");
    await expect(overlay).toContainText("Approved model");
    await expect(page.locator(".experience-room-details")).toHaveCount(0);
    await expect(
      page.getByLabel("Published spaces", { exact: true }),
    ).toBeHidden();
    await page.clock.install();
    await page.clock.fastForward(16000);
    await page.evaluate(() => (window as any).__testProject(-100, 240));
    await expect(overlay).toBeVisible();
    await overlay
      .getByRole("button", { name: "Close equipment details" })
      .click();
    await expect(overlay).toHaveCount(0);
    await expect(
      page.locator('.equipment-map-marker[aria-pressed="true"]'),
    ).toHaveCount(0);
    await expect(selectionLabel).toHaveCount(0);
    await expect(
      page.locator(".experience-explorer > .experience-view-controls"),
    ).toBeVisible();
  });

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`owner captures, previews, saves and resets equipment framing without moving its marker at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const fixture = await equipmentWorkspace(page);
    if (viewport.width === 390)
      Object.assign(fixture.data.equipment[0], {
        position_x: null,
        position_y: null,
        position_z: null,
      });
    const original = structuredClone(fixture.data.equipment[0]);
    await page.goto("/editor");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await openAccountAction(page, "Equipment");
    const management = page.getByRole("dialog", {
      name: "Equipment Management",
      exact: true,
    });
    await management
      .getByRole("button", { name: "Adjust equipment viewpoint", exact: true })
      .click();
    const panel = page.getByRole("region", {
      name: "Adjust equipment viewpoint",
      exact: true,
    });
    await expect(panel).toBeVisible();
    await panel
      .getByRole("button", { name: "Capture equipment view", exact: true })
      .click();
    await page.evaluate(() =>
      (window as any).__testCamera({ rotation: { x: 5, y: 90 } }),
    );
    await panel
      .getByRole("button", { name: "Preview equipment view", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testPose.rotation))
      .toEqual({ x: 10, y: 20 });
    expect(fixture.writes).toEqual([]);
    await panel
      .getByRole("button", { name: "Save equipment view", exact: true })
      .click();
    await expect(panel).toHaveCount(0);
    expect(fixture.writes).toHaveLength(1);
    expect(fixture.data.equipment[0]).toMatchObject({
      viewpoint_sweep_id: "sweep-1",
      viewpoint_model_id: "dAEG5d4UhFo",
      viewpoint_rotation_x: 10,
      viewpoint_rotation_y: 20,
    });
    for (const key of [
      "position_x",
      "position_y",
      "position_z",
      "matterport_tag_id",
      "source_metadata",
      "media",
    ])
      expect(fixture.data.equipment[0][key]).toEqual(original[key]);
    await expect(management).toBeVisible();
    await management
      .getByRole("button", { name: "Adjust equipment viewpoint", exact: true })
      .click();
    await panel
      .getByRole("button", { name: "Use automatic viewpoint", exact: true })
      .click();
    await expect(panel).toHaveCount(0);
    expect(fixture.writes).toHaveLength(2);
    expect(fixture.data.equipment[0].viewpoint_sweep_id).toBeNull();
    expect(JSON.stringify(fixture.data.spaces)).toBe(fixture.roomSnapshot);
  });
}
