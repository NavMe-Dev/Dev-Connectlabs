import { expect, test, type Page } from "@playwright/test";
import { mockMatterport } from "./fixtures/matterport";

const roomId = "11111111-1111-4111-8111-111111111111";
const planOnlyId = "22222222-2222-4222-8222-222222222222";
const equipmentId = "33333333-3333-4333-8333-333333333333";
const heading = { x: 7, y: 179 };
const points = [
  {
    id: "sweep-1",
    sid: "sweep-1",
    enabled: true,
    position: { x: 4, y: 5, z: 6 },
  },
  {
    id: "room-sweep",
    sid: "room-sweep",
    enabled: true,
    position: { x: 8, y: 5, z: 6 },
  },
  {
    id: "equipment-sweep",
    sid: "equipment-sweep",
    enabled: true,
    position: { x: 10, y: 5, z: 8 },
  },
];
const equipment = {
  id: equipmentId,
  building_id: "building",
  floor_id: "floor",
  scan_id: "scan",
  model_id: "model123456",
  space_id: roomId,
  matterport_tag_id: "native-spectrometer",
  name: "Spectrometer",
  description: "A published instrument associated with O-2",
  review_status: "Approved",
  public_published: true,
  visible: true,
  position_x: 11,
  position_y: 4,
  position_z: 8,
};
const unmappedEquipment = {
  ...equipment,
  id: "44444444-4444-4444-8444-444444444444",
  space_id: null,
  matterport_tag_id: "connectlabs:unmapped",
  name: "Unmapped instrument",
  position_x: null,
  position_y: null,
  position_z: null,
};
const published = {
  buildings: [{ id: "building", name: "Connect Labs" }],
  floors: [
    {
      id: "floor",
      building_id: "building",
      name: "Level 7",
      floor_number: 7,
    },
  ],
  scans: [
    {
      id: "scan",
      building_id: "building",
      model_id: "model123456",
      original_url: "https://my.matterport.com/show/?m=model123456",
    },
  ],
  scan_floors: [
    { building_id: "building", scan_id: "scan", floor_id: "floor" },
  ],
  spaces: [roomId, planOnlyId].map((id, index) => ({
    id,
    building_id: "building",
    floor_id: "floor",
    office_number: index ? "O-8" : "O-2",
    name: "",
    type: "Office",
    category: "Office",
    published_status: "Available",
    photos: [],
  })),
  room_viewpoints: [
    {
      id: "room-view",
      building_id: "building",
      scan_id: "scan",
      model_id: "model123456",
      space_id: roomId,
      sweep_id: "room-sweep",
      position_x: 8,
      // The authored camera height is not the SDK capture position.
      position_y: 4.7,
      position_z: 6,
      rotation_x: heading.x,
      rotation_y: heading.y,
    },
  ],
  blueprints: [
    {
      id: "plan",
      building_id: "building",
      floor_id: "floor",
      scan_id: "scan",
      asset_path: "/blueprints/pearl-l7.webp",
      width: 3024,
      height: 2160,
    },
  ],
  polygons: [roomId, planOnlyId].map((id, index) => ({
    id: `polygon-${index}`,
    blueprint_id: "plan",
    space_id: id,
    points: [
      [100 + index * 200, 500],
      [250 + index * 200, 500],
      [250 + index * 200, 600],
      [100 + index * 200, 600],
    ],
  })),
  equipment: [equipment, unmappedEquipment],
  markers: [],
  companies: [],
  occupancies: [],
  building_experiences: [],
};

async function setup(page: Page) {
  await page.addInitScript(
    ({ points }) => {
      localStorage.setItem("connectlabs-arrival-v1", "1");
      (window as any).__testSweeps = points;
      (window as any).__testNativeTags = [
        {
          id: "native-spectrometer",
          label: "Spectrometer",
          anchorPosition: { x: 11, y: 4, z: 8 },
        },
      ];
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: undefined,
      });
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (value: string) => {
            (window as any).__copiedLocation = value;
          },
        },
      });
    },
    { points },
  );
  const writes: string[] = [];
  await page.route("**/rest/v1/**", (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/rpc/spatial_public_experience"))
      return route.fulfill({ json: published });
    if (path.endsWith("/rpc/spatial_record_space_visit"))
      return route.fulfill({ json: true });
    if (route.request().method() !== "GET") {
      writes.push(path);
      return route.abort();
    }
    return route.fulfill({
      json: path.endsWith("/spatial_equipment")
        ? [equipment, unmappedEquipment]
        : [],
    });
  });
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience?tourPreview=1");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame > iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-share-retained", "true"),
  );
  return { frame, writes };
}

const shares = (page: Page) =>
  page.getByRole("button", { name: "Share location", exact: true });

async function openDirectory(page: Page) {
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  return page.getByLabel("Published spaces", { exact: true });
}

async function openRoom(page: Page, label = "O-2") {
  const directory = await openDirectory(page);
  await directory
    .getByRole("group", { name: "Browse spaces or equipment" })
    .getByRole("button", { name: /^Spaces/ })
    .click();
  await directory
    .locator(".experience-space")
    .filter({ hasText: label })
    .click();
  await revealRoomDetails(page, label);
  return page.getByRole("region", {
    name: `Details for ${label}`,
    exact: true,
  });
}

async function revealRoomDetails(page: Page, label: string) {
  const launcher = page.getByRole("button", {
    name: `${label} · Space details`,
    exact: true,
  });
  if (await launcher.isVisible()) await launcher.click();
}

async function deferNextPose(page: Page) {
  await page.evaluate(() => {
    (window as any).__testDelayEquipmentPose = true;
  });
}

async function waitForPendingPose(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => typeof (window as any).__testResolveEquipmentPose),
    )
    .toBe("function");
}

for (const width of [1440, 390]) {
  test(`room Share appears only after the actual saved frame, survives looking around, and clears after leaving at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    const { frame, writes } = await setup(page);
    const card = await openRoom(page);
    await expect(shares(page)).toHaveCount(0);
    await deferNextPose(page);
    await card
      .getByRole("button", { name: "Take Me There", exact: true })
      .click();
    await waitForPendingPose(page);
    // The SDK move promise has resolved, but neither the capture nor heading did.
    await expect(shares(page)).toHaveCount(0);
    await page.evaluate((point) => {
      (window as any).__testMoveToSweep(point);
      (window as any).__testCamera({ rotation: { x: 7, y: 90 } });
    }, points[1]);
    // Hold the wrong heading past the native 120ms arrival stability window.
    await page.waitForTimeout(250);
    await expect(shares(page)).toHaveCount(0);
    await page.evaluate(() => (window as any).__testResolveEquipmentPose());
    await revealRoomDetails(page, "O-2");
    await expect(
      card.getByRole("button", { name: "Share location", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => (window as any).__testPose.rotation),
    ).toEqual(heading);
    await page.evaluate(() =>
      (window as any).__testCamera({ rotation: { x: -12, y: -100 } }),
    );
    await expect(shares(page)).toHaveCount(1);
    await shares(page).click();
    expect(
      new URL(
        await page.evaluate(() => (window as any).__copiedLocation),
      ).searchParams.get("category"),
    ).toBe("O-2");
    await page.evaluate(
      (point) => (window as any).__testMoveToSweep(point),
      points[0],
    );
    await expect(shares(page)).toHaveCount(0);
    await page.evaluate(
      (point) => (window as any).__testMoveToSweep(point),
      points[1],
    );
    await expect(shares(page)).toHaveCount(0);
    await expect(frame).toHaveAttribute("data-share-retained", "true");
    expect(writes).toEqual([]);
  });

  test(`native pin details are not arrival; equipment Share waits for anchor-facing capture and clears on mode change at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    const { frame, writes } = await setup(page);
    await page.evaluate(() =>
      (window as any).__testEmitClick("native-spectrometer"),
    );
    const card = page.getByLabel("Equipment details: Spectrometer", {
      exact: true,
    });
    await expect(card).toBeVisible();
    await card
      .getByRole("button", { name: "View details", exact: true })
      .click();
    await expect(shares(page)).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([]);
    await card
      .getByRole("button", { name: "Close equipment details", exact: true })
      .click();
    const directory = await openDirectory(page);
    await directory
      .getByRole("group", { name: "Browse spaces or equipment" })
      .getByRole("button", { name: /Equipment/ })
      .click();
    await directory.getByRole("searchbox").fill("Spectrometer");
    await expect(
      directory.getByRole("button", { name: "Share location", exact: true }),
    ).toHaveCount(0);
    await deferNextPose(page);
    await directory
      .locator(".global-search-result")
      .filter({ hasText: /^Spectrometer/ })
      .click();
    await expect(card).toBeVisible();
    await card
      .getByRole("button", { name: "View details", exact: true })
      .click();
    await waitForPendingPose(page);
    await page.waitForTimeout(250);
    await expect(shares(page)).toHaveCount(0);
    await card
      .getByRole("button", { name: "Hide details", exact: true })
      .click();
    await page.evaluate(() => (window as any).__testResolveEquipmentPose());
    await expect(shares(page)).toHaveCount(1);
    await expect(
      card.getByRole("button", { name: "View details", exact: true }),
    ).toBeVisible();
    const pose = await page.evaluate(() => (window as any).__testPose);
    expect(pose.sweep).toBe("equipment-sweep");
    expect(pose.rotation.x).toBeCloseTo(-45, 4);
    expect(pose.rotation.y).toBeCloseTo(-90, 4);
    await page.evaluate(() =>
      (window as any).__testCamera({ rotation: { x: 0, y: 20 } }),
    );
    await expect(shares(page)).toHaveCount(1);
    await shares(page).click();
    expect(
      new URL(
        await page.evaluate(() => (window as any).__copiedLocation),
      ).searchParams.get("category"),
    ).toBe("spectrometer");
    await page.evaluate(() => (window as any).__testEmitMode("mode.dollhouse"));
    await expect(shares(page)).toHaveCount(0);
    await page.evaluate(() => (window as any).__testEmitMode("mode.inside"));
    await expect(shares(page)).toHaveCount(0);
    await expect(frame).toHaveAttribute("data-share-retained", "true");
    expect(writes).toEqual([]);
  });

  test(`2D room, equipment and association directories have no Share buttons at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    const { frame, writes } = await setup(page);
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const card = await openRoom(page);
    await expect(
      card.getByRole("button", { name: "Spectrometer", exact: true }),
    ).toBeVisible();
    await expect(shares(page)).toHaveCount(0);
    await card
      .getByRole("button", { name: "Back to Spaces", exact: true })
      .click();
    const directory = page.getByLabel("Published spaces", { exact: true });
    await expect(directory.locator(".experience-space")).toHaveCount(2);
    await expect(shares(page)).toHaveCount(0);
    await directory
      .getByRole("group", { name: "Browse spaces or equipment" })
      .getByRole("button", { name: /Equipment/ })
      .click();
    await expect(directory.locator(".native-equipment-item")).toHaveCount(2);
    await expect(shares(page)).toHaveCount(0);
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    const missing = await openRoom(page, "O-8");
    await expect(
      missing.getByRole("button", { name: "Take Me There", exact: true }),
    ).toBeDisabled();
    await expect(shares(page)).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([]);
    await expect(frame).toHaveAttribute("data-share-retained", "true");
    expect(writes).toEqual([]);
  });
}

test("an unconfirmed room movement times out without exposing Share", async ({
  page,
}) => {
  const { writes } = await setup(page);
  const card = await openRoom(page);
  await page.clock.install();
  await deferNextPose(page);
  await card
    .getByRole("button", { name: "Take Me There", exact: true })
    .click();
  await waitForPendingPose(page);
  // Arrival expires after 8 seconds; its public notice lasts another 3 seconds.
  await page.clock.runFor(9_000);
  await expect(
    page.getByText("This space could not be opened. Please try again.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(shares(page)).toHaveCount(0);
  await expect(
    card.getByRole("button", { name: "Take Me There", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
    "sweep-1",
  );
  await page.evaluate(() => (window as any).__testResolveEquipmentPose());
  await page.clock.runFor(30_000);
  await expect(shares(page)).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("published equipment without a saved location has details without Share", async ({
  page,
}) => {
  const { writes } = await setup(page);
  const directory = await openDirectory(page);
  await directory
    .getByRole("group", { name: "Browse spaces or equipment" })
    .getByRole("button", { name: /Equipment/ })
    .click();
  await directory.getByRole("searchbox").fill("Unmapped instrument");
  await directory
    .locator(`[data-equipment-id="${equipmentId}"] .native-equipment-select`)
    .click();
  const card = page.getByLabel("Equipment details: Unmapped instrument", {
    exact: true,
  });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "View details", exact: true }).click();
  await expect(card).toContainText(
    "A location has not been saved for this equipment yet.",
  );
  await expect(shares(page)).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([]);
  expect(writes).toEqual([]);
});
