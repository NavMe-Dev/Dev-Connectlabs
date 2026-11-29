import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";
import { mockMatterport, readLookAroundCalls } from "./fixtures/matterport";

test.use({
  video: process.env.SHARED_ROOM_RECORDING
    ? { mode: "on", size: { width: 390, height: 844 } }
    : "off",
});

const rooms = [
  {
    id: "11111111-1111-4111-8111-111111111114",
    number: "L-4",
    status: "Available",
    sweep: "room-4",
    x: 8,
    pitch: 3,
  },
  {
    id: "11111111-1111-4111-8111-111111111112",
    number: "L-2",
    status: "Occupied",
    sweep: "room-2",
    x: 12,
    pitch: 5,
  },
  {
    id: "11111111-1111-4111-8111-111111111119",
    number: "L-9",
    status: "Reserved",
    sweep: "",
    x: 16,
    pitch: 5,
  },
] as const;
const [room4, room2, unmapped] = rooms;
const sweeps = [
  {
    id: "sweep-1",
    sid: "sweep-1",
    enabled: true,
    position: { x: 4, y: 5, z: 6 },
  },
  ...rooms
    .filter((room) => room.sweep)
    .map((room) => ({
      id: room.sweep,
      sid: room.sweep,
      enabled: true,
      position: { x: room.x, y: 5, z: 6 },
    })),
];
const publication = {
  buildings: [{ id: PEARL_BUILDING_ID, name: "The Pearl" }],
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
  spaces: rooms.map((room) => ({
    id: room.id,
    building_id: PEARL_BUILDING_ID,
    floor_id: "floor",
    office_number: room.number,
    name: room.number,
    category: "Lab",
    type: "Small Lab",
    published_status: room.status,
    published_company: room.status === "Occupied" ? "Example Research" : null,
    area_sqft: 205,
    photos: [],
  })),
  room_viewpoints: rooms
    .filter((room) => room.sweep)
    .map((room) => ({
      id: `view-${room.id}`,
      building_id: PEARL_BUILDING_ID,
      scan_id: "scan",
      model_id: "model123456",
      space_id: room.id,
      sweep_id: room.sweep,
      position_x: room.x,
      position_y: 5,
      position_z: 6,
      rotation_x: room.pitch,
      rotation_y: 0,
    })),
  equipment: [],
  markers: [],
  blueprints: [],
  building_experiences: [],
};

async function setup(
  page: Page,
  options: {
    theme?: "light" | "dark";
    delaySdk?: boolean;
    delayMove?: boolean;
    seenIntro?: boolean;
  } = {},
) {
  await page.clock.install();
  await page.addInitScript(
    ({ sweeps, options }) => {
      const fixture = window as any;
      fixture.__testEnableCameraRotate = true;
      fixture.__testSweeps = sweeps;
      fixture.__testDelaySdk = Boolean(options.delaySdk);
      fixture.__testDelayTourMove = Boolean(options.delayMove);
      fixture.__testViewerTouches = 0;
      if (options.seenIntro)
        localStorage.setItem("connectlabs-arrival-v1", "1");
      localStorage.setItem("connectlabs-theme", options.theme || "light");
      window.addEventListener("message", (event) => {
        if (
          event.origin === "https://my.matterport.com" &&
          event.data === "shared-space-touch"
        )
          fixture.__testViewerTouches++;
      });
    },
    { sweeps, options },
  );
  await mockMatterport(page);
  const image = process.env.SHARED_ROOM_RECORDING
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
      body: `<body style="margin:0;min-height:100vh;background:#444 ${image ? `url(data:image/webp;base64,${image}) center/cover fixed` : ""}"><script>window.addEventListener("pointerdown",()=>parent.postMessage("shared-space-touch","*"))</script></body>`,
    }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await page.route("**/rest/v1/rpc/spatial_record_space_visit", (route) =>
    route.fulfill({ json: true }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: publication }),
  );
}

const share = (number: string) => `/experience?category=${number}`;
const details = (page: Page, number: string) =>
  page.getByRole("region", { name: `Details for ${number}`, exact: true });
const launcher = (page: Page, number: string) =>
  page.getByRole("button", { name: `${number} · Space details`, exact: true });
const close = (page: Page) =>
  page.getByRole("button", { name: "Close spaces", exact: true });
const moveIds = (page: Page) =>
  page.evaluate(() =>
    ((window as any).__testMoves || []).map((move: { id: string }) => move.id),
  );
const degrees = async (page: Page, sweep: string) =>
  (await readLookAroundCalls(page))
    .filter((call) => call.sweep === sweep)
    .reduce((sum, call) => sum + call.horizontal, 0);

async function finishSharedIntro(page: Page) {
  const intro = page.locator(".cinematic-arrival");
  await expect(intro).toHaveCount(1);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.clock.runFor(29_000);
  await expect(intro).toHaveCount(0);
}

async function expectRoomTurn(
  page: Page,
  room: typeof room4 | typeof room2,
  total = 360,
) {
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.clock.runFor(32_000);
  expect(await degrees(page, room.sweep)).toBe(total);
  expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
    room.sweep,
  );
  const calls = (await readLookAroundCalls(page)).filter(
    (call) => call.sweep === room.sweep,
  );
  for (const call of calls)
    expect(call).toMatchObject({
      vertical: 0,
      options: { speed: 12 },
      pitch: room.pitch,
      mode: "mode.inside",
    });
}

test.describe("shared room on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("fresh dark shared L-4 waits for SDK and arrival, turns once and leaves mobile details collapsed", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await setup(page, { theme: "dark", delaySdk: true, delayMove: true });
    const recordingPause = async () => {
      if (process.env.SHARED_ROOM_RECORDING) await page.waitForTimeout(900);
    };
    await page.goto(share("L-4"));
    const button = launcher(page, "L-4");
    const sheet = details(page, "L-4");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(sheet).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Ask Craig", exact: true }),
    ).toHaveCount(0);
    await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
      "data-scene",
      "globe",
    );
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "Connecting SDK…",
    );
    expect(await moveIds(page)).toEqual([]);
    expect(await readLookAroundCalls(page)).toEqual([]);
    await expect
      .poll(() => page.evaluate(() => typeof (window as any).__testResolveSdk))
      .toBe("function");
    await page.evaluate(() => (window as any).__testResolveSdk());
    await expect.poll(() => moveIds(page)).toEqual([room4.sweep]);
    await page.clock.runFor(800);
    expect(await readLookAroundCalls(page)).toEqual([]);
    await recordingPause();
    await page.evaluate(() => (window as any).__testResolveTourMove());
    await finishSharedIntro(page);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(
      page.getByRole("button", { name: "Stop animation", exact: true }),
    ).toBeVisible();
    expect(await degrees(page, room4.sweep)).toBeGreaterThan(0);
    await recordingPause();

    const frame = page.locator(".viewer-frame > iframe");
    await frame.evaluate((node) =>
      node.setAttribute("data-shared-retained", "true"),
    );
    await button.tap();
    await expect(
      page.locator(".experience-mobile-space-details"),
    ).toHaveAttribute("aria-expanded", "true");
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText("Small Lab");
    await expect(sheet).toContainText("Available");
    await expect(sheet).toContainText("The Pearl");
    await expect(sheet).toContainText("Level 7");
    await expect(sheet).toContainText("Space size");
    await expect(
      sheet.getByRole("button", {
        name: "Ask Craig about this space",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      sheet.getByRole("button", { name: "Share location", exact: true }),
    ).toBeVisible();
    await recordingPause();
    await close(page).tap();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(button).toBeFocused();
    await expectRoomTurn(page, room4);
    await expect(sheet).toBeHidden();
    await page.touchscreen.tap(170, 450);
    await expect
      .poll(() => page.evaluate(() => (window as any).__testViewerTouches))
      .toBe(1);
    await expect(frame).toHaveAttribute("data-shared-retained", "true");
    await expect(page).toHaveURL(/category=L-4$/);
    expect(await moveIds(page)).toEqual([room4.sweep]);
    await recordingPause();

    await button.tap();
    await sheet
      .getByRole("button", { name: "Ask Craig about this space", exact: true })
      .tap();
    const enquiry = page.getByRole("dialog", {
      name: "Ask Craig",
      exact: true,
    });
    await expect(enquiry).toBeVisible();
    await enquiry.getByRole("button", { name: "Close", exact: true }).tap();
    await sheet.getByRole("button", { name: "Look around", exact: true }).tap();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(sheet).toBeHidden();
    await page.clock.runFor(1300);
    expect(await degrees(page, room4.sweep)).toBeGreaterThan(360);
    expect(await moveIds(page)).toEqual([room4.sweep]);
  });

  test("light mobile room selection opens the launcher and Take Me There closes its sheet", async ({
    page,
  }) => {
    await setup(page, { seenIntro: true });
    await page.goto("/experience?tourPreview=1");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await expect(
      page.getByRole("button", { name: "Ask Craig", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const panel = page.getByLabel("Published spaces", { exact: true });
    await panel.getByRole("button", { name: /^Space type\b/ }).click();
    const typeOptions = page.getByRole("dialog", { name: "Space type" });
    await typeOptions.getByRole("checkbox", { name: "Labs" }).check();
    await typeOptions.getByRole("button", { name: "Close" }).last().click();
    await panel.getByRole("button", { name: /^Occupancy status\b/ }).click();
    const statusOptions = page.getByRole("dialog", {
      name: "Occupancy status",
    });
    await statusOptions.getByRole("checkbox", { name: "Available" }).check();
    await statusOptions.getByRole("button", { name: "Close" }).last().click();
    await panel
      .locator(`.space-card[data-space-id="${room4.id}"] button`)
      .click();
    const button = launcher(page, "L-4");
    const sheet = details(page, "L-4");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(sheet).toBeHidden();
    await button.tap();
    await sheet
      .getByRole("button", { name: "Take Me There", exact: true })
      .tap();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(sheet).toBeHidden();
    await expectRoomTurn(page, room4);
    await button.tap();
    await sheet
      .getByRole("button", { name: "Back to Spaces", exact: true })
      .tap();
    await expect(
      panel.getByRole("button", { name: /^Space type\b/ }),
    ).toContainText("Labs");
    await expect(
      panel.getByRole("button", { name: /^Occupancy status\b/ }),
    ).toContainText("Available");
    expect(await moveIds(page)).toEqual([room4.sweep]);
  });
});

test("desktop shared rooms update in place through history and reload", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await setup(page);
  await page.goto(share("L-4"));
  await finishSharedIntro(page);
  await expect(details(page, "L-4")).toBeVisible();
  const frame = page.locator(".viewer-frame > iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-history-retained", "true"),
  );
  await expectRoomTurn(page, room4);
  await page.evaluate((url) => {
    window.history.pushState({}, "", url);
    window.dispatchEvent(
      new PopStateEvent("popstate", { state: window.history.state }),
    );
  }, share("L-2"));
  await finishSharedIntro(page);
  await expect(details(page, "L-2")).toBeVisible();
  await expect(details(page, "L-2")).toContainText("Example Research");
  await expectRoomTurn(page, room2);
  await page.goBack();
  await finishSharedIntro(page);
  await expect(details(page, "L-4")).toBeVisible();
  await expectRoomTurn(page, room4, 720);
  await page.goForward();
  await finishSharedIntro(page);
  await expect(details(page, "L-2")).toBeVisible();
  await expectRoomTurn(page, room2, 720);
  await expect(frame).toHaveAttribute("data-history-retained", "true");
  expect(await moveIds(page)).toEqual([
    room4.sweep,
    room2.sweep,
    room4.sweep,
    room2.sweep,
  ]);
  await page.reload();
  await finishSharedIntro(page);
  await expect(details(page, "L-2")).toBeVisible();
  await expectRoomTurn(page, room2);
  expect(await moveIds(page)).toEqual([room2.sweep]);
});

test("reduced motion and unresolved shared spaces prevent an unrequested turn", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page);
  await page.goto(share("L-4"));
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.clock.runFor(32_000);
  expect(await degrees(page, room4.sweep)).toBe(0);
  expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
    room4.sweep,
  );
  await expect(
    page.getByRole("button", {
      name: "Play animated look-around",
      exact: true,
    }),
  ).toBeVisible();
  await page.goto(share(unmapped.number));
  await expect(
    page.getByText("3D preview unavailable for this location.", {
      exact: false,
    }),
  ).toBeVisible();
  await page.clock.runFor(32_000);
  expect(await moveIds(page)).toEqual([]);
  expect((await readLookAroundCalls(page)) ?? []).toEqual([]);
  await page.goto(share("L-99"));
  await expect(
    page.getByText("This shared location is no longer available.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.clock.runFor(32_000);
  expect(await moveIds(page)).toEqual([]);
  expect((await readLookAroundCalls(page)) ?? []).toEqual([]);
});
