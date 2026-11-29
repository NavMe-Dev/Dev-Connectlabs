import { expect, test, type Page } from "@playwright/test";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";
import { mockMatterport, readLookAroundCalls } from "./fixtures/matterport";

test.use({
  launchOptions: {
    channel: "chrome",
    args: ["--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"],
  },
});

const floorId = "22222222-2222-4222-8222-222222222222";
const scanId = "33333333-3333-4333-8333-333333333333";
const officeId = "44444444-4444-4444-8444-444444444444";
const planOnlyId = "55555555-5555-4555-8555-555555555555";
const equipmentId = "66666666-6666-4666-8666-666666666666";
const privateEquipmentId = "77777777-7777-4777-8777-777777777777";
const modelId = "dAEG5d4UhFo";
const equipment = {
  id: equipmentId,
  building_id: PEARL_BUILDING_ID,
  floor_id: floorId,
  scan_id: scanId,
  model_id: modelId,
  space_id: officeId,
  matterport_tag_id: "tag-spectrometer",
  name: "Spectrometer",
  description: "Published shared equipment",
  manufacturer: "Example Instruments",
  review_status: "Approved",
  public_published: true,
  visible: true,
  position_x: 4,
  position_y: 5,
  position_z: 6,
};
const published = {
  buildings: [
    { id: PEARL_BUILDING_ID, name: "ConnectLabs", city: "Charlotte" },
  ],
  floors: [
    {
      id: floorId,
      building_id: PEARL_BUILDING_ID,
      name: "Level 7",
      floor_number: 7,
    },
  ],
  scans: [
    {
      id: scanId,
      building_id: PEARL_BUILDING_ID,
      model_id: modelId,
      original_url: `https://my.matterport.com/show/?m=${modelId}`,
    },
  ],
  scan_floors: [
    {
      id: "sf7",
      building_id: PEARL_BUILDING_ID,
      scan_id: scanId,
      floor_id: floorId,
    },
  ],
  spaces: [
    {
      id: officeId,
      building_id: PEARL_BUILDING_ID,
      floor_id: floorId,
      office_number: "O-2",
      name: "",
      type: "Office",
      category: "Office",
      published_status: "Available",
      photos: [],
    },
    {
      id: planOnlyId,
      building_id: PEARL_BUILDING_ID,
      floor_id: floorId,
      office_number: "O-8",
      name: "",
      type: "Office",
      category: "Office",
      published_status: "Available",
      photos: [],
    },
  ],
  markers: [],
  room_viewpoints: [
    {
      id: "v2",
      building_id: PEARL_BUILDING_ID,
      scan_id: scanId,
      space_id: officeId,
      model_id: modelId,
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
      id: "pearl-plan",
      building_id: PEARL_BUILDING_ID,
      scan_id: scanId,
      asset_path: "/blueprints/pearl-l7.webp",
      width: 3024,
      height: 2160,
    },
  ],
  polygons: [
    {
      id: "p2",
      blueprint_id: "pearl-plan",
      space_id: officeId,
      points: [
        [1646.4, 1186.4],
        [1835.4, 1186.4],
        [1835.4, 1378.2],
        [1646.4, 1378.2],
      ],
    },
    {
      id: "p8",
      blueprint_id: "pearl-plan",
      space_id: planOnlyId,
      points: [
        [1840, 1186],
        [2040, 1186],
        [2040, 1378],
        [1840, 1378],
      ],
    },
  ],
  equipment: [],
  building_experiences: [],
};

async function setup(
  page: Page,
  query: string,
  clipboard: "ok" | "denied" = "ok",
  delayedEquipmentFocus = false,
  delayedEquipmentPose = false,
) {
  await page.addInitScript(
    ({ clipboard, delayedEquipmentFocus, delayedEquipmentPose }) => {
      localStorage.setItem("connectlabs-arrival-v1", "1");
      Object.assign(window, {
        __testNativeTags: [
          {
            id: "tag-spectrometer",
            label: "Spectrometer",
            anchorPosition: delayedEquipmentPose
              ? { x: 40, y: 5, z: 60 }
              : { x: 4, y: 5, z: 6 },
            stemVector: { x: 0, y: 0.2, z: 0 },
          },
        ],
        __copiedLocation: "",
        __testDelayEquipmentFocus: delayedEquipmentFocus,
        __testDelayEquipmentPose: delayedEquipmentPose,
        ...(delayedEquipmentPose
          ? {
              __testSweeps: [
                {
                  id: "sweep-1",
                  sid: "sweep-1",
                  enabled: true,
                  position: { x: 4, y: 5, z: 6 },
                },
                {
                  id: "sweep-equipment",
                  sid: "sweep-equipment",
                  enabled: true,
                  position: { x: 40, y: 5, z: 62 },
                },
              ],
            }
          : {}),
      });
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            if (clipboard === "denied")
              throw new DOMException("Clipboard denied", "NotAllowedError");
            Object.assign(window, { __copiedLocation: text });
          },
        },
      });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: undefined,
      });
    },
    { clipboard, delayedEquipmentFocus, delayedEquipmentPose },
  );
  const focusedEquipment = delayedEquipmentPose
    ? { ...equipment, position_x: 40, position_y: 5, position_z: 60 }
    : equipment;
  await mockMatterport(page);
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: published }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({
      json: [
        focusedEquipment,
        {
          ...equipment,
          id: privateEquipmentId,
          matterport_tag_id: "tag-private",
          name: "Private equipment",
          public_published: false,
        },
      ],
    }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await page.route("**/rest/v1/rpc/spatial_record_space_visit", (route) =>
    route.fulfill({ json: true }),
  );
  await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {},
        layers: [
          {
            id: "background",
            type: "background",
            paint: { "background-color": "#d5dce0" },
          },
        ],
      },
    }),
  );
  await page.goto(`/experience?${query}`);
}

const spaceQuery = (id = officeId) =>
  `poi=${encodeURIComponent(`space:${id}`)}`;
const equipmentQuery = (id = equipmentId) =>
  `poi=${encodeURIComponent(`equipment:${id}`)}`;
const copied = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __copiedLocation: string }).__copiedLocation,
  );

test("a published office has the same shared cinematic, label and room panorama as the L-3 pilot", async ({
  page,
}) => {
  await page.clock.install();
  await setup(page, spaceQuery());
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "globe",
  );
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.clock.runFor(14000);
  await expect(page.locator(".arrival-destination-highlight text")).toHaveText(
    "O-2",
  );
  await page.clock.runFor(14000);
  const card = page.getByLabel("Details for O-2", { exact: true });
  await expect(card).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Take Me There", exact: true }),
  ).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __testRotations: unknown[] }).__testRotations
            .length,
      ),
    )
    .toBe(0);
  await card
    .locator(".experience-detail-actions")
    .getByRole("button", { name: "Share location", exact: true })
    .click();
  const url = new URL(await copied(page));
  expect(url.pathname).toBe("/experience");
  expect(url.searchParams.get("category")).toBe("O-2");
  expect([...url.searchParams.keys()]).toEqual(["category"]);
  await expect(
    card.locator(".experience-detail-actions .share-location-status"),
  ).toHaveCount(0);
});

test("the equipment share URL opens its published card and copies a readable equipment name", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page, equipmentQuery());
  const card = page.getByLabel("Equipment details: Spectrometer", {
    exact: true,
  });
  await expect(card).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          (window as unknown as { __testMoves?: { id: string }[] })
            .__testMoves || []
        ).map((move) => move.id),
      ),
    )
    .toContain("sweep-1");
  await card.getByRole("button", { name: "View details", exact: true }).click();
  await card
    .getByRole("button", { name: "Share location", exact: true })
    .click();
  const url = new URL(await copied(page));
  expect(url.searchParams.get("category")).toBe("spectrometer");
  expect(url.href).not.toContain("tag-spectrometer");
  expect(url.href).not.toContain("sweep-1");
  await expect(page.locator(".viewer-frame > iframe")).toHaveCount(1);
  const launcher = page.locator(".viewer-ask-craig");
  await launcher.click();
  const enquiry = page.getByRole("dialog", { name: "Ask Craig", exact: true });
  await expect(enquiry).toBeVisible();
  await expect(card).not.toBeVisible();
  await page.keyboard.press("Escape");
  await expect(enquiry).toHaveCount(0);
  await expect(card).toBeVisible();
  await expect(launcher).toBeFocused();
});

test("rooms without saved 3D viewpoints open their published 2D location without a share action", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page, spaceQuery(planOnlyId));
  const card = page.getByLabel("Details for O-8", { exact: true });
  await expect(card).toBeVisible();
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-floor-view",
    "2d",
  );
  await expect(
    card.getByRole("button", { name: "Share location", exact: true }),
  ).toHaveCount(0);
  await expect(
    card.getByRole("button", { name: "Take Me There", exact: true }),
  ).toBeDisabled();
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __testMoves?: unknown[] }).__testMoves || [],
    ),
  ).toEqual([]);
});

test("a readable equipment link highlights its room and looks around after the intro", async ({
  page,
}) => {
  await page.clock.install();
  await page.addInitScript(() =>
    Object.assign(window, { __testEnableCameraRotate: true }),
  );
  await setup(page, "category=spectrometer");
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "globe",
  );
  await expect(page.locator(".arrival-panel")).toContainText("Spectrometer");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.clock.runFor(12500);
  await expect(page.locator(".arrival-floorplan polygon")).toBeVisible();
  await page.clock.runFor(15500);
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expect(
    page.getByLabel("Equipment details: Spectrometer", { exact: true }),
  ).toBeVisible();
  await expect.poll(() => readLookAroundCalls(page)).not.toHaveLength(0);
});

test("clipboard denial falls back to copying without opening a dialog", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page, spaceQuery(), "denied");
  await page.evaluate(() => {
    document.execCommand = (command) => {
      if (
        command !== "copy" ||
        !(document.activeElement instanceof HTMLTextAreaElement)
      )
        return false;
      Object.assign(window, { __copiedLocation: document.activeElement.value });
      return true;
    };
  });
  const card = page.getByLabel("Details for O-2", { exact: true });
  const share = card.locator(".experience-detail-actions").getByRole("button", {
    name: "Share location",
    exact: true,
  });
  await share.click();
  await expect.poll(() => copied(page)).toMatch(/category=O-2$/);
  await expect(card.getByLabel("Location link", { exact: true })).toHaveValue(
    /category=O-2$/,
  );
  await expect(card.getByText("Link copied", { exact: true })).toHaveCount(0);
  await expect(share).toBeFocused();
});

for (const width of [1440, 390]) {
  test(`Ask Craig replaces the location card and launcher then restores the card and keyboard focus at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setup(page, spaceQuery());
    if (width === 390)
      await page
        .getByRole("button", { name: "O-2 · Space details", exact: true })
        .click();
    const card = page.getByLabel("Details for O-2", { exact: true });
    await expect(card).toBeVisible();
    const ask = card.getByRole("button", {
      name: "Ask Craig about this space",
      exact: true,
    });
    await expect(ask).toBeVisible();
    const frame = page.locator(".viewer-frame > iframe");
    await frame.evaluate((node) =>
      node.setAttribute("data-poi-preserved", "same"),
    );
    await ask.click();
    const dialog = page.getByRole("dialog", { name: "Ask Craig", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("O-2");
    await expect(card).not.toBeVisible();
    await expect(page.locator(".viewer-ask-craig")).not.toBeVisible();
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(
      width === 390 ? 844 : 1000,
    );
    await expect(
      dialog.getByRole("button", { name: "Send", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(card).toBeVisible();
    await expect(ask).toBeFocused();
    await expect(frame).toHaveAttribute("data-poi-preserved", "same");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("a private equipment link never selects or displays the unpublished equipment", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page, equipmentQuery(privateEquipmentId));
  await expect(
    page.getByLabel("Equipment details: Private equipment", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.locator(".cinematic-arrival[data-destination='true']"),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __testEquipmentMoves?: string[] })
          .__testEquipmentMoves || [],
    ),
  ).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __testMoves?: unknown[] }).__testMoves || [],
    ),
  ).toEqual([]);
});

test("revoking equipment publication removes its open shared card on refresh", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page, equipmentQuery());
  const card = page.getByLabel("Equipment details: Spectrometer", {
    exact: true,
  });
  await expect(card).toBeVisible();
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(card).toHaveCount(0);
  await expect(
    page.getByText("This shared location is no longer available.", {
      exact: true,
    }),
  ).toBeVisible();
});

test("a temporary equipment refresh failure preserves the published card until the next successful refresh", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page, equipmentQuery());
  const card = page.getByLabel("Equipment details: Spectrometer", {
    exact: true,
  });
  await expect(card).toBeVisible();
  const failure = page.waitForEvent("console", (message) =>
    message.text().startsWith("Public equipment request failed"),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ status: 500, json: { message: "Temporary test failure" } }),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await failure;
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(card).toBeVisible();
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(card).toHaveCount(0);
});

test("a shared equipment preview waits for confirmed saved-sweep focus before its steady panorama", async ({
  page,
}) => {
  await page.clock.install();
  await setup(page, equipmentQuery(), "ok", true);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame > iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-delayed-poi-frame", "same"),
  );
  await page.clock.runFor(20000);
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "floorplan",
  );
  await expect(page.locator(".arrival-panel progress")).toHaveJSProperty(
    "value",
    15500,
  );
  await expect(
    page.getByRole("button", { name: "Share location", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __testRotations: unknown[] }).__testRotations,
    ),
  ).toEqual([]);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          typeof (
            window as unknown as { __testResolveEquipmentFocus?: () => void }
          ).__testResolveEquipmentFocus,
      ),
    )
    .toBe("function");
  await page.evaluate(() =>
    (
      window as unknown as { __testResolveEquipmentFocus: () => void }
    ).__testResolveEquipmentFocus(),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        (
          (window as unknown as { __testMoves?: { id: string }[] })
            .__testMoves || []
        ).map((move) => move.id),
      ),
    )
    .toContain("sweep-1");
  await page.clock.runFor(12500);
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expect(
    page.getByLabel("Equipment details: Spectrometer", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __testRotations: unknown[] }).__testRotations
            .length,
      ),
    )
    .toBe(0);
  await expect(frame).toHaveAttribute("data-delayed-poi-frame", "same");
});

test("equipment arrival waits for the actual facing pose even when provider navigation promises resolve early", async ({
  page,
}) => {
  await page.clock.install();
  await setup(page, equipmentQuery(), "ok", true, true);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.clock.runFor(14000);
  await page.evaluate(() =>
    (
      window as unknown as { __testResolveEquipmentFocus: () => void }
    ).__testResolveEquipmentFocus(),
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          typeof (
            window as unknown as { __testResolveEquipmentPose?: () => void }
          ).__testResolveEquipmentPose,
      ),
    )
    .toBe("function");
  await page.clock.runFor(3000);
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "floorplan",
  );
  await expect(page.locator(".arrival-panel progress")).toHaveJSProperty(
    "value",
    15500,
  );
  await expect(
    page.getByRole("button", { name: "Share location", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __testRotations: unknown[] }).__testRotations,
    ),
  ).toEqual([]);
  await page.evaluate(() =>
    (
      window as unknown as { __testResolveEquipmentPose: () => void }
    ).__testResolveEquipmentPose(),
  );
  await page.clock.runFor(12500);
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expect(
    page.getByLabel("Equipment details: Spectrometer", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __testRotations: unknown[] }).__testRotations
            .length,
      ),
    )
    .toBe(0);
});

test("CL-042 sharing gives visible feedback and a readable fallback if clipboard access fails", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page, spaceQuery(), "denied");
  await page.evaluate(() => {
    document.execCommand = () => false;
  });
  const card = page.getByLabel("Details for O-2", { exact: true });
  await card
    .getByRole("button", { name: "Share location", exact: true })
    .click();
  await expect(card.getByRole("status")).toContainText(
    "Copy this location link:",
  );
  await expect(
    card.getByRole("textbox", { name: "Location link", exact: true }),
  ).toHaveValue(/category=/);
  await page.evaluate(() => {
    document.execCommand = () => true;
  });
  await card
    .getByRole("button", { name: "Share location", exact: true })
    .click();
  await expect(card.getByRole("status")).toContainText("Location link copied.");
});

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
]) {
  test(`laptop sharing shows the selected location and link without losing its room at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await setup(page, spaceQuery());
    const card = page.getByLabel("Details for O-2", { exact: true });
    const label = page.locator(".room-navigation-label");
    await expect(label).toContainText("O-2");
    const before = await page.evaluate(() => ({
      moves: (window as any).__testMoves.length,
      connections: (window as any).__testConnections,
    }));
    await card
      .getByRole("button", { name: "Share location", exact: true })
      .click();
    const panel = card.getByRole("region", {
      name: "Share this location · O-2",
      exact: true,
    });
    await expect(panel).toBeVisible();
    await expect(panel.locator("strong")).toHaveText("O-2");
    const input = panel.getByRole("textbox", {
      name: "Location link",
      exact: true,
    });
    await expect(input).toHaveValue(/category=O-2$/);
    await input.click();
    expect(
      await input.evaluate(
        (el) =>
          (el as HTMLInputElement).selectionEnd! -
          (el as HTMLInputElement).selectionStart!,
      ),
    ).toBe((await input.inputValue()).length);
    await panel.getByRole("button", { name: "Copy link", exact: true }).click();
    await expect(
      panel.getByRole("link", { name: "View space", exact: true }),
    ).toHaveAttribute("href", await input.inputValue());
    await expect(card).toBeVisible();
    await expect(label).toContainText("O-2");
    expect(
      await page.evaluate(() => ({
        moves: (window as any).__testMoves.length,
        connections: (window as any).__testConnections,
      })),
    ).toEqual(before);
    await panel.getByRole("button", { name: "Close", exact: true }).click();
    await expect(panel).toHaveCount(0);
    await expect(
      card.getByRole("button", { name: "Share location", exact: true }),
    ).toBeFocused();
  });
}
