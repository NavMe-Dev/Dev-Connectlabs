import { expect, test, type Page } from "@playwright/test";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";
import { mockMatterport, readLookAroundCalls } from "./fixtures/matterport";

test.use({
  launchOptions: {
    channel: "chrome",
    args: ["--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"],
  },
});

const l3Id = "4214f154-eec1-4985-a0e0-4404e62e6426";
type Visit = {
  p_space_id: string;
  p_session_id: string;
  p_event: "inspection" | "arrival";
  p_country: string | null;
  p_language?: string | null;
};
const published = {
  buildings: [
    {
      id: PEARL_BUILDING_ID,
      name: "Connect Labs by Wexford",
      address: "905 Pearl Park Way",
      city: "Charlotte",
    },
  ],
  floors: [
    {
      id: "f7",
      building_id: PEARL_BUILDING_ID,
      name: "Level 7",
      floor_number: 7,
    },
  ],
  scans: [
    {
      id: "scan7",
      building_id: PEARL_BUILDING_ID,
      model_id: "dAEG5d4UhFo",
      original_url: "https://my.matterport.com/show/?m=dAEG5d4UhFo",
    },
  ],
  scan_floors: [
    {
      id: "sf7",
      building_id: PEARL_BUILDING_ID,
      scan_id: "scan7",
      floor_id: "f7",
    },
  ],
  spaces: [
    {
      id: l3Id,
      building_id: PEARL_BUILDING_ID,
      floor_id: "f7",
      office_number: "L-3",
      name: "L-3",
      type: "Medium Lab",
      category: "Lab",
      published_status: "Available",
      photos: [],
    },
  ],
  markers: [],
  room_viewpoints: [
    {
      id: "v3",
      building_id: PEARL_BUILDING_ID,
      scan_id: "scan7",
      space_id: l3Id,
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
      id: "pearl-plan",
      scan_id: "scan7",
      building_id: PEARL_BUILDING_ID,
      asset_path: "/blueprints/pearl-l7.webp",
      width: 3024,
      height: 2160,
    },
  ],
  polygons: [
    {
      id: "p3",
      blueprint_id: "pearl-plan",
      space_id: l3Id,
      points: [
        [1646.4, 1186.4],
        [1835.4, 1186.4],
        [1835.4, 1378.2],
        [1646.4, 1378.2],
      ],
    },
  ],
  equipment: [],
  building_experiences: [],
};

async function setup(
  page: Page,
  options: {
    query?: string;
    delayed?: boolean;
    delayedSweeps?: boolean;
    unpublished?: boolean;
    traceUnavailable?: boolean;
    legacyAnalytics?: boolean;
  } = {},
) {
  await mockMatterport(page);
  await page.addInitScript(({ delayed, delayedSweeps }) => {
    localStorage.setItem("connectlabs-arrival-v1", "1");
    Object.assign(window, {
      __testDelaySdk: delayed,
      __testDelaySweeps: delayedSweeps,
      ...(delayedSweeps
        ? {
            __testSweeps: [
              {
                id: "sweep-1",
                sid: "sweep-1",
                enabled: true,
                position: { x: 4, y: 5, z: 6 },
              },
              {
                id: "sweep-l3",
                sid: "sweep-l3",
                enabled: true,
                position: { x: 40, y: 5, z: 60 },
              },
            ],
          }
        : {}),
    });
  }, options);
  const data = structuredClone(published);
  if (options.delayedSweeps) {
    data.room_viewpoints[0].sweep_id = "sweep-l3";
    data.room_viewpoints[0].position_x = 40;
    data.room_viewpoints[0].position_z = 60;
  }
  if (options.unpublished) {
    data.spaces = [];
    data.room_viewpoints = [];
    data.polygons = [];
  }
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: data }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  const visits: Visit[] = [];
  const visitRequests: Visit[] = [];
  const traceRequests: string[] = [];
  await page.route("**/cdn-cgi/trace", (route) => {
    traceRequests.push(route.request().url());
    return route.fulfill({
      status: options.traceUnavailable ? 404 : 200,
      contentType: "text/plain",
      body: options.traceUnavailable ? "Unavailable" : "loc=US\nip=192.0.2.1\n",
    });
  });
  await page.route("**/rest/v1/rpc/spatial_record_space_visit", (route) => {
    const request = route.request().postDataJSON() as Visit;
    visitRequests.push(request);
    if (options.legacyAnalytics && "p_language" in request)
      return route.fulfill({
        status: 404,
        json: {
          code: "PGRST202",
          message: "Function not found in schema cache",
        },
      });
    visits.push(request);
    return route.fulfill({ json: true });
  });
  await page.route("**/auth/v1/**", (route) => route.abort());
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
  await page.goto(`/experience?${options.query || "room=L-3"}`);
  return { visits, visitRequests, traceRequests };
}

test("space analytics counts L-3 inspection once and 3D arrival only after the saved pose", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const geolocation = () => {
      Object.assign(window, { __testGeolocationRequested: true });
    };
    Object.defineProperty(navigator, "geolocation", {
      value: { getCurrentPosition: geolocation, watchPosition: geolocation },
    });
  });
  const { visits, traceRequests } = await setup(page, {
    query: "tourPreview=1",
    delayedSweeps: true,
  });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          typeof (window as unknown as { __testResolveSweeps?: () => void })
            .__testResolveSweeps,
      ),
    )
    .toBe("function");
  await page.evaluate(() =>
    (
      window as unknown as { __testResolveSweeps: () => void }
    ).__testResolveSweeps(),
  );
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const searchResults = page.getByRole("region", { name: "Search results" });
  await expect(searchResults).toBeVisible();
  await expect(
    searchResults.getByText("Space analytics", { exact: true }),
  ).toHaveCount(0);
  await expect(
    searchResults.getByText(/Space analytics count browsing sessions/i),
  ).toHaveCount(0);
  await page.getByLabel("Space type", { exact: true }).selectOption("labs");
  const result = page.locator(`[data-space-id="${l3Id}"] .experience-space`);
  await expect(result).toBeVisible();
  expect(visits).toEqual([]);
  expect(traceRequests).toEqual([]);
  await result.click();
  const card = page.getByLabel("Details for L-3", { exact: true });
  await expect(card).toBeVisible();
  await expect(
    card.getByText(/Space analytics count browsing sessions/i),
  ).toHaveCount(0);
  await expect
    .poll(() => visits)
    .toEqual([
      {
        p_space_id: l3Id,
        p_session_id: expect.stringMatching(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        ),
        p_event: "inspection",
        p_country: "US",
        p_language: "en",
      },
    ]);
  await card.getByRole("button", { name: "Back to Spaces" }).click();
  await result.click();

  await page.evaluate(() => {
    Object.assign(window, { __testDelayEquipmentPose: true });
  });
  await card.getByRole("button", { name: "Take Me There" }).click();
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
  expect(visits.map((visit) => visit.p_event)).toEqual(["inspection"]);
  await expect(card.getByRole("button", { name: /look around/i })).toHaveCount(
    0,
  );
  await page.evaluate(() =>
    (
      window as unknown as { __testResolveEquipmentPose: () => void }
    ).__testResolveEquipmentPose(),
  );
  await expect(
    card.getByRole("button", { name: /look around/i }),
  ).toBeVisible();
  await expect
    .poll(() => visits)
    .toEqual([
      {
        p_space_id: l3Id,
        p_session_id: visits[0].p_session_id,
        p_event: "inspection",
        p_country: "US",
        p_language: "en",
      },
      {
        p_space_id: l3Id,
        p_session_id: visits[0].p_session_id,
        p_event: "arrival",
        p_country: "US",
      },
    ]);
  expect(
    await page.evaluate(() => "__testGeolocationRequested" in window),
  ).toBe(false);
  expect(traceRequests).toEqual([new URL("/cdn-cgi/trace", page.url()).href]);
});

test("space analytics keeps the interface language at the first inspection", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { visits } = await setup(page, { query: "tourPreview=1" });
  let resolveCountry!: () => void;
  const countryReady = new Promise<void>((resolve) => {
    resolveCountry = resolve;
  });
  await page.route("**/cdn-cgi/trace", async (route) => {
    await countryReady;
    await route.fulfill({ contentType: "text/plain", body: "loc=US\n" });
  });

  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const languages = page.locator(
    ".experience-header .language-selector select",
  );
  await languages.selectOption("ja");
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  const result = page.locator(`[data-space-id="${l3Id}"] .experience-space`);
  const countryRequest = page.waitForRequest("**/cdn-cgi/trace");
  try {
    await result.click();
    await countryRequest;
    await languages.selectOption("en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  } finally {
    resolveCountry();
  }

  await expect
    .poll(() => visits)
    .toMatchObject([
      { p_space_id: l3Id, p_event: "inspection", p_language: "ja" },
    ]);
  const card = page.getByLabel("Details for L-3", { exact: true });
  await card.getByRole("button", { name: "Back to Spaces" }).click();
  await result.click();
  await card.getByRole("button", { name: "Take Me There" }).click();
  await expect
    .poll(() => visits)
    .toMatchObject([
      { p_space_id: l3Id, p_event: "inspection", p_language: "ja" },
      { p_space_id: l3Id, p_event: "arrival" },
    ]);
  expect(visits[1]).not.toHaveProperty("p_language");
});

test("space analytics can still count one inspection with the original RPC", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { visits, visitRequests } = await setup(page, {
    query: "category=L-3&tourPreview=1",
    legacyAnalytics: true,
  });
  await expect
    .poll(() => visits.map(({ p_event }) => p_event))
    .toEqual(["inspection", "arrival"]);
  const inspection = visits[0];
  expect(inspection).not.toHaveProperty("p_language");
  expect(
    visitRequests.filter(({ p_event }) => p_event === "inspection"),
  ).toEqual([{ ...inspection, p_language: "en" }, inspection]);
});

test("space analytics counts a shared L-3 link when the country lookup fails", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { visits } = await setup(page, {
    query: "category=L-3&tourPreview=1",
    traceUnavailable: true,
  });
  await expect
    .poll(() =>
      visits.map(({ p_space_id, p_event, p_country }) => [
        p_space_id,
        p_event,
        p_country,
      ]),
    )
    .toEqual([
      [l3Id, "inspection", null],
      [l3Id, "arrival", null],
    ]);
  expect(visits[1].p_session_id).toBe(visits[0].p_session_id);
});

for (const mode of [
  "owner preview",
  "Do Not Track",
  "Global Privacy Control",
]) {
  test(`space analytics ignores L-3 inspection and arrival in ${mode}`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((mode) => {
      if (mode === "Do Not Track")
        Object.defineProperty(navigator, "doNotTrack", { value: "1" });
      if (mode === "Global Privacy Control")
        Object.defineProperty(navigator, "globalPrivacyControl", {
          value: true,
        });
    }, mode);
    const { visits, traceRequests } = await setup(page, {
      query:
        mode === "owner preview" ? "tourPreview=1&preview=1" : "tourPreview=1",
    });
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page.locator(`[data-space-id="${l3Id}"] .experience-space`).click();
    const card = page.getByLabel("Details for L-3", { exact: true });
    await card.getByRole("button", { name: "Take Me There" }).click();
    await expect(
      card.getByRole("button", { name: /look around/i }),
    ).toBeVisible();
    expect(visits).toEqual([]);
    expect(traceRequests).toEqual([]);
  });
}

const moves = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __testMoves: {
            id: string;
            options: {
              rotation: { x: number; y: number };
              transition: string;
              transitionTime?: number;
            };
          }[];
        }
      ).__testMoves || [],
  );

const rotations = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __testRotations: { rotation: { x: number; y: number } }[];
        }
      ).__testRotations || [],
  );

const cameraPose = (page: Page) =>
  page.evaluate(() =>
    structuredClone(
      (
        window as unknown as {
          __testPose: {
            mode: string;
            sweep: string;
            position: { x: number; y: number; z: number };
            rotation: { x: number; y: number };
          };
        }
      ).__testPose,
    ),
  );

async function expectL3Arrival(page: Page, moveCount = 1) {
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expect(
    page.getByLabel("Details for L-3", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => moves(page))
    .toEqual(
      Array.from({ length: moveCount }, () => ({
        id: "sweep-1",
        options: {
          rotation: { x: 10, y: 20 },
          transition: "fly",
          transitionTime: 1265,
        },
      })),
    );
  await expect
    .poll(() => cameraPose(page))
    .toMatchObject({
      mode: "mode.inside",
      sweep: "sweep-1",
      position: { x: 4, y: 5, z: 6 },
      rotation: { x: 10, y: 20 },
    });
  await expect(page.locator(".viewer-frame > iframe")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Take Me There", exact: true }),
  ).toHaveCount(0);
}

test("L-3 shared link replays the globe for returning visitors and Escape lands at L-3", async ({
  page,
}) => {
  await setup(page);
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "globe",
  );
  await expect(page.locator(".arrival-panel")).toContainText("L-3");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame > iframe");
  await frame.evaluate((node) => node.setAttribute("data-share-frame", "same"));
  await page.keyboard.press("Escape");
  await expectL3Arrival(page);
  await expect(frame).toHaveAttribute("data-share-frame", "same");
  await page.getByRole("button", { name: "Replay Intro", exact: true }).click();
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "globe",
  );
  await page.keyboard.press("Escape");
  await expectL3Arrival(page, 2);
  await expect(frame).toHaveAttribute("data-share-frame", "same");
});

test("L-3 Share location copies a readable category URL that returns to the same saved room", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    Object.assign(window, { __copiedLocation: "" });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          Object.assign(window, { __copiedLocation: text });
        },
      },
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
  });
  await setup(page);
  const card = page.getByLabel("Details for L-3", { exact: true });
  await expect(card).toBeVisible();
  await card
    .locator(".experience-detail-actions")
    .getByRole("button", { name: "Share location", exact: true })
    .click();
  await expect(
    card.locator(".experience-detail-actions .share-location-status"),
  ).toHaveCount(0);
  const sharedUrl = await page.evaluate(
    () => (window as unknown as { __copiedLocation: string }).__copiedLocation,
  );
  expect(sharedUrl).toBe(
    `${new URL(page.url()).origin}/experience?category=L-3`,
  );

  await page.goto(sharedUrl);
  await expect(card).toBeVisible();
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expect
    .poll(() => moves(page))
    .toEqual([
      {
        id: "sweep-1",
        options: { rotation: { x: 10, y: 20 }, transition: "instant" },
      },
    ]);
  await expect(
    card.getByRole("button", { name: "Take Me There", exact: true }),
  ).toHaveCount(0);
});

test("L-3 shared link completes the cinematic and enters its saved room automatically", async ({
  page,
}) => {
  await page.clock.install();
  await page.addInitScript(() =>
    Object.assign(window, { __testEnableCameraRotate: true }),
  );
  await setup(page);
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "globe",
  );
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.clock.runFor(9000);
  await expect(page.locator(".cinematic-arrival")).toHaveCount(1);
  await page.clock.runFor(2500);
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "floorplan",
  );
  await expect(page.locator(".arrival-floorplan polygon")).toHaveAttribute(
    "points",
    "1646.4,1186.4 1835.4,1186.4 1835.4,1378.2 1646.4,1378.2",
  );
  await expect(page.locator(".arrival-floorplan svg text")).toContainText(
    "L-3",
  );
  const overview = await page
    .locator(".arrival-floorplan svg")
    .getAttribute("viewBox");
  await page.clock.runFor(3000);
  const focused = await page
    .locator(".arrival-floorplan svg")
    .getAttribute("viewBox");
  expect(focused).not.toBe(overview);
  expect(Number(focused!.split(" ")[2])).toBeLessThan(
    Number(overview!.split(" ")[2]),
  );
  await page.clock.runFor(2000);
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "matterport",
  );
  await page.clock.runFor(3000);
  expect(await rotations(page)).toEqual([]);
  const savedView = await cameraPose(page);
  expect(savedView).toMatchObject({
    mode: "mode.inside",
    sweep: "sweep-1",
    position: { x: 4, y: 5, z: 6 },
    rotation: { x: 10, y: 20 },
  });
  const arrivedMoves = await moves(page);
  expect(arrivedMoves.length).toBeLessThanOrEqual(1);
  await page.clock.runFor(9500);
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expect.poll(() => readLookAroundCalls(page)).not.toHaveLength(0);
  expect(await moves(page)).toEqual(arrivedMoves);
  expect(await cameraPose(page)).toMatchObject({ sweep: "sweep-1" });
});

test("skipping while Matterport connects retains the L-3 target until SDK readiness", async ({
  page,
}) => {
  await setup(page, { delayed: true });
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "globe",
  );
  await page.getByRole("button", { name: "Skip Intro", exact: true }).click();
  expect(await moves(page)).toEqual([]);
  await expect(
    page.getByRole("button", { name: "Take Me There", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          typeof (window as unknown as { __testResolveSdk?: () => void })
            .__testResolveSdk,
      ),
    )
    .toBe("function");
  await page.evaluate(() =>
    (window as unknown as { __testResolveSdk: () => void }).__testResolveSdk(),
  );
  await expectL3Arrival(page);
});

test("mobile reduced-motion shared link opens L-3 directly without animated graphics", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page);
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expect(page.locator(".arrival-renderer")).toHaveCount(0);
  await page
    .getByRole("button", { name: "L-3 · Space details", exact: true })
    .click();
  await expect(
    page.getByLabel("Details for L-3", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() => moves(page))
    .toEqual([
      {
        id: "sweep-1",
        options: { rotation: { x: 10, y: 20 }, transition: "instant" },
      },
    ]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(await rotations(page)).toEqual([]);
  await expect(
    page.getByRole("button", { name: "Take Me There", exact: true }),
  ).toHaveCount(0);
});

test("Matterport waits for delayed sweep data before confirming readiness and navigating to L-3", async ({
  page,
}) => {
  await setup(page, { delayedSweeps: true });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __testConnections: number })
            .__testConnections,
      ),
    )
    .toBe(1);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "Connecting SDK…",
  );
  await page.getByRole("button", { name: "Skip Intro", exact: true }).click();
  await expect(
    page.getByLabel("Details for L-3", { exact: true }),
  ).toBeVisible();
  // The SDK transport is connected, but the initial photographic capture and
  // the different L-3 destination cannot be validated until Sweep.data arrives.
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __testPose: { sweep: string } }).__testPose
          .sweep,
    ),
  ).toBe("sweep-1");
  expect(await moves(page)).toEqual([]);
  await page.evaluate(() =>
    (
      window as unknown as { __testResolveSweeps: () => void }
    ).__testResolveSweeps(),
  );
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect
    .poll(() => moves(page))
    .toEqual([
      {
        id: "sweep-l3",
        options: {
          rotation: { x: 10, y: 20 },
          transition: "fadeout",
          transitionTime: 650,
        },
      },
    ]);
  await expect
    .poll(() => cameraPose(page))
    .toMatchObject({
      mode: "mode.inside",
      sweep: "sweep-l3",
      position: { x: 40, y: 5, z: 60 },
      rotation: { x: 10, y: 20 },
    });
  await expect(page.locator(".viewer-frame > iframe")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Take Me There", exact: true }),
  ).toHaveCount(0);
});

test("unsupported rooms, owner preview, and unpublished L-3 do not navigate the public pilot", async ({
  page,
}) => {
  for (const options of [
    { query: "room=L-30" },
    { query: "room=L-3&preview=1" },
    { unpublished: true },
  ]) {
    await setup(page, options);
    await expect(page.locator(".experience-header")).toBeVisible();
    await expect(page.locator(".experience-state")).toHaveCount(0);
    await expect(
      page.getByLabel("Details for L-3", { exact: true }),
    ).toHaveCount(0);
    await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
    expect(await moves(page)).toEqual([]);
  }
});

test("saved room panorama stays steady through introduction Pause, Resume and Skip", async ({
  page,
}) => {
  await page.clock.install();
  await setup(page);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.clock.runFor(18000);
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "matterport",
  );
  expect(await rotations(page)).toEqual([]);
  const arrivedMoves = await moves(page);
  expect(arrivedMoves).toHaveLength(1);
  const savedView = await cameraPose(page);
  expect(savedView).toMatchObject({
    mode: "mode.inside",
    sweep: "sweep-1",
    position: { x: 4, y: 5, z: 6 },
    rotation: { x: 10, y: 20 },
  });
  await page
    .getByRole("button", { name: "Pause Animation", exact: true })
    .click();
  await page.clock.runFor(200);
  await page.clock.runFor(3000);
  expect(await rotations(page)).toEqual([]);
  expect(await moves(page)).toEqual(arrivedMoves);
  expect(await cameraPose(page)).toEqual(savedView);
  await page
    .getByRole("button", { name: "Resume Animation", exact: true })
    .click();
  await page.clock.runFor(1200);
  expect(await rotations(page)).toEqual([]);
  expect(await moves(page)).toEqual(arrivedMoves);
  expect(await cameraPose(page)).toEqual(savedView);
  await page.getByRole("button", { name: "Skip Intro", exact: true }).click();
  await expectL3Arrival(page);
  await page.clock.runFor(200);
  await page.clock.runFor(5000);
  expect(await rotations(page)).toEqual([]);
  expect(await moves(page)).toEqual(arrivedMoves);
  expect(await cameraPose(page)).toEqual(savedView);
});

test("ordinary space browsing offers navigation until confirmed arrival", async ({
  page,
}) => {
  await setup(page, { query: "room=L-30" });
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page
    .locator(`.space-card[data-space-id="${l3Id}"]`)
    .getByRole("button")
    .first()
    .click();
  const button = page
    .getByLabel("Details for L-3", { exact: true })
    .getByRole("button", { name: "Take Me There", exact: true });
  await expect(button).toBeVisible();
  await button.click();
  await expect.poll(() => moves(page)).toHaveLength(1);
  await expect(button).toHaveCount(0);
  expect(await rotations(page)).toEqual([]);
});
