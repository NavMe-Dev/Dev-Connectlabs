import { expect, test, type Page } from "@playwright/test";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";
import { mockMatterport, readLookAroundCalls } from "./fixtures/matterport";

const roomId = "11111111-1111-4111-8111-111111111111";
const equipmentId = "22222222-2222-4222-8222-222222222222";
const points = [
  {
    id: "sweep-1",
    sid: "sweep-1",
    enabled: true,
    position: { x: 4, y: 5, z: 6 },
    neighbors: ["middle"],
  },
  {
    id: "middle",
    sid: "middle",
    enabled: true,
    position: { x: 6, y: 5, z: 6 },
    neighbors: ["sweep-1", "destination"],
  },
  {
    id: "destination",
    sid: "destination",
    enabled: true,
    position: { x: 8, y: 5, z: 6 },
    neighbors: ["middle"],
  },
];
const heading = { x: 3, y: -179 };
const normalize = (angle: number) =>
  ((((angle + 180) % 360) + 360) % 360) - 180;

async function setup(
  page: Page,
  options: {
    delayPose?: boolean;
    shared?: "space" | "equipment";
    lookAround?: boolean;
    direct?: boolean;
    marker?: boolean;
  } = {},
) {
  const buildingId = options.shared ? PEARL_BUILDING_ID : "building";
  const equipment = {
    id: equipmentId,
    building_id: buildingId,
    floor_id: "floor",
    scan_id: "scan",
    model_id: "model123456",
    space_id: roomId,
    matterport_tag_id: "native-instrument",
    name: "Microscope",
    description: "Published instrument",
    review_status: "Approved",
    public_published: true,
    visible: true,
    position_x: 9,
    position_y: 4,
    position_z: 6,
  };
  const data = {
    buildings: [
      { id: buildingId, name: "Connect Labs", public_published: true },
    ],
    floors: [
      {
        id: "floor",
        building_id: buildingId,
        name: "Level 7",
        floor_number: 7,
        public_published: true,
      },
    ],
    scans: [
      {
        id: "scan",
        building_id: buildingId,
        name: "Connect Labs",
        model_id: "model123456",
        original_url: "https://my.matterport.com/show/?m=model123456",
      },
    ],
    scan_floors: [
      { building_id: buildingId, scan_id: "scan", floor_id: "floor" },
    ],
    spaces: [
      {
        id: roomId,
        building_id: buildingId,
        floor_id: "floor",
        office_number: "C-1",
        name: "Lounge",
        type: "Lounge",
        category: "Common",
        published_status: "Common",
        public_published: true,
      },
    ],
    room_viewpoints: [
      {
        id: "room-view",
        building_id: buildingId,
        scan_id: "scan",
        model_id: "model123456",
        space_id: roomId,
        sweep_id: "destination",
        position_x: 8,
        position_y: 4.7,
        position_z: 6,
        rotation_x: heading.x,
        rotation_y: heading.y,
      },
    ],
    equipment: [equipment],
    blueprints: [
      {
        id: "plan",
        building_id: buildingId,
        scan_id: "scan",
        floor_id: "floor",
        asset_path: "/blueprints/pearl-l7.webp",
        width: 3024,
        height: 2160,
      },
    ],
    polygons: [
      {
        id: "polygon",
        blueprint_id: "plan",
        space_id: roomId,
        points: [
          [100, 500],
          [250, 500],
          [250, 600],
          [100, 600],
        ],
      },
    ],
    markers: options.marker
      ? [
          {
            id: "door-marker",
            scan_id: "scan",
            space_id: roomId,
            visible: true,
            position_x: 9,
            position_y: 5,
            position_z: 5,
          },
        ]
      : [],
    companies: [],
    occupancies: [],
    building_experiences: [],
  };
  await page.addInitScript(
    ({ points, delayPose, lookAround }) => {
      localStorage.setItem("connectlabs-arrival-v1", "1");
      (window as any).__testSweeps = points;
      (window as any).__testEnableCameraRotate = lookAround;
      (window as any).__testDelayEquipmentPose = Boolean(delayPose);
      (window as any).__testConfirmEquipmentFocus = true;
      (window as any).__testNativeTags = [
        {
          id: "native-instrument",
          label: "Microscope",
          anchorPosition: { x: 9, y: 4, z: 6 },
        },
      ];
    },
    {
      points: options.direct
        ? points.map((point) => ({ ...point, neighbors: [] }))
        : points,
      delayPose: options.delayPose,
      lookAround: options.lookAround,
    },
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
      return route.fulfill({ json: data });
    if (path.endsWith("/rpc/spatial_record_space_visit"))
      return route.fulfill({ json: true });
    if (route.request().method() !== "GET") {
      writes.push(path);
      return route.abort();
    }
    return route.fulfill({
      json: path.endsWith("/spatial_equipment") ? [equipment] : [],
    });
  });
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  const query = options.shared
    ? `poi=${encodeURIComponent(`${options.shared}:${options.shared === "space" ? roomId : equipmentId}`)}`
    : "tourPreview=1";
  await page.goto(`/experience?${query}`);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame > iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-cinematic-retained", "true"),
  );
  return { frame, writes };
}

async function openRoom(page: Page) {
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const panel = page.getByLabel("Published spaces", { exact: true });
  await panel.locator(".experience-space").filter({ hasText: "C-1" }).click();
  const launcher = page.getByRole("button", {
    name: "C-1 · Space details",
    exact: true,
  });
  if (await launcher.isVisible()) await launcher.click();
  return panel.getByRole("region", { name: "Details for C-1", exact: true });
}

async function openGuidedTours(page: Page) {
  const tools = page.getByRole("button", {
    name: "Open viewer tools",
    exact: true,
  });
  if (await tools.isVisible()) await tools.click();
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  return page.getByRole("dialog", { name: "Guided tours", exact: true });
}

async function expectPose(page: Page, target = heading) {
  await expect
    .poll(() => page.evaluate(() => (window as any).__testPose.sweep))
    .toBe("destination");
  await expect
    .poll(async () => {
      const rotation = await page.evaluate(
        () => (window as any).__testPose.rotation,
      );
      return Math.max(
        Math.abs(rotation.x - target.x),
        Math.abs(normalize(rotation.y - target.y)),
      );
    })
    .toBeLessThan(0.0005);
  const pose = await page.evaluate(() =>
    structuredClone((window as any).__testPose),
  );
  expect(pose.position).toEqual(points[2].position);
  expect(pose.rotation.x).toBeCloseTo(target.x, 3);
  expect(normalize(pose.rotation.y - target.y)).toBeCloseTo(0, 3);
  expect(pose.mode).toBe("mode.inside");
}

async function expectNoSpinOrZoom(page: Page) {
  expect(await page.evaluate(() => (window as any).__testRotations)).toEqual(
    [],
  );
  expect(
    await page.evaluate(() =>
      (window as any).__testZoom.filter((call: any) => call.kind === "inside"),
    ),
  ).toEqual([]);
  expect(
    await page.evaluate(() =>
      (window as any).__testModeMoves.some(
        (call: any) => call.options?.zoom !== undefined,
      ),
    ),
  ).toBe(false);
}

async function expectPublicPhotographicMoves(page: Page) {
  const commands = await page.evaluate(() => (window as any).__testMoves);
  expect(commands.length).toBeGreaterThan(0);
  let previous = points[0];
  for (const command of commands) {
    const destination = points.find((point) => point.id === command.id);
    expect(
      destination,
      "Every movement ends at a real capture point",
    ).toBeTruthy();
    expect(
      command.id,
      "Public navigation never visits an intermediate mesh point",
    ).toBe("destination");
    const translates =
      Math.hypot(
        destination!.position.x - previous.position.x,
        destination!.position.y - previous.position.y,
        destination!.position.z - previous.position.z,
      ) > 0.001;
    if (translates) {
      expect(["instant", "fadeout"]).toContain(command.options.transition);
      if (command.options.transition === "fadeout")
        expect(command.options.transitionTime).toBe(650);
    }
    if (command.options.transition === "fly") expect(translates).toBe(false);
    previous = destination!;
  }
}

for (const [view, width, height] of [
  ["3D", 1440, 900],
  ["2D", 390, 844],
] as const) {
  test(`Take Me There from ${view} waits for the saved room and makes one slow horizontal turn`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const { frame } = await setup(page, { lookAround: true, direct: true });
    await page.clock.install();
    await page.evaluate(() => {
      (window as any).__testDelayTourMove = true;
    });
    if (view === "2D")
      await page.getByRole("button", { name: "2D", exact: true }).click();
    const details = await openRoom(page);
    await details
      .getByRole("button", { name: "Take Me There", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.length))
      .toBe(1);
    await page.clock.runFor(3000);
    await expect(
      page
        .locator(
          ".panorama-transition-cover .reception-backdrop img, .viewer-presentation-cover .reception-backdrop img",
        )
        .first(),
    ).toBeVisible();
    expect(await readLookAroundCalls(page)).toEqual([]);
    expect(
      await page.evaluate(() => (window as any).__testMoves[0]),
    ).toMatchObject({
      id: "destination",
      options: { transition: "instant" },
    });
    await page.evaluate(() => {
      (window as any).__testDelayTourMove = false;
      (window as any).__testResolveTourMove();
    });
    await expectPose(page);
    await page.clock.runFor(1400);
    const stop = page.getByRole("button", {
      name: "Stop animation",
      exact: true,
    });
    await expect(stop).toBeVisible();
    await page.clock.runFor(5000);
    const earlyTurns = await readLookAroundCalls(page);
    expect(earlyTurns.length).toBeGreaterThan(0);
    expect(
      earlyTurns.reduce((sum, call) => sum + call.horizontal, 0),
    ).toBeLessThan(360);
    await expect(stop).toBeVisible();
    await page.clock.runFor(26_000);
    const rotations = await readLookAroundCalls(page);
    expect(
      rotations.reduce((sum, call) => sum + call.horizontal, 0),
    ).toBeCloseTo(360, 5);
    expect(rotations.length).toBeGreaterThan(1);
    for (const rotation of rotations)
      expect(rotation).toMatchObject({
        vertical: 0,
        options: { speed: 12 },
        sweep: "destination",
        position: points[2].position,
        pitch: heading.x,
        mode: "mode.inside",
      });
    expect(
      rotations.every(
        (rotation) => rotation.horizontal > 0 && rotation.horizontal <= 6,
      ),
    ).toBe(true);
    expect(
      await page.evaluate(() => (window as any).__testMaxConcurrentRotations),
    ).toBe(1);
    await expect(stop).toBeHidden();
    await expectPose(page);
    await expect(frame).toHaveAttribute("data-cinematic-retained", "true");
  });
}

test("Take Me There at the current destination can stop mid-turn without replaying travel", async ({
  page,
}) => {
  await setup(page, { lookAround: true });
  await page.clock.install();
  await page.evaluate(
    ({ point, heading }) => {
      (window as any).__testMoveToSweep(point);
      (window as any).__testCamera({ rotation: heading });
      (window as any).__testHoldCameraRotate = true;
    },
    { point: points[2], heading },
  );
  const details = await openRoom(page);
  await details
    .getByRole("button", { name: "Take Me There", exact: true })
    .click();
  await page.clock.runFor(1400);
  await expect.poll(() => readLookAroundCalls(page)).toHaveLength(1);
  expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([]);
  await page
    .getByRole("button", { name: "Stop animation", exact: true })
    .click();
  await page.evaluate(() => {
    (window as any).__testHoldCameraRotate = false;
    (window as any).__testResolveCameraRotate();
  });
  await page.clock.runFor(40_000);
  expect(await readLookAroundCalls(page)).toHaveLength(1);
  expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
    "destination",
  );
  expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([]);
});

test("reduced motion keeps the arrived view fixed until the visitor requests a look-around", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page, { lookAround: true });
  await page.clock.install();
  const details = await openRoom(page);
  await details
    .getByRole("button", { name: "Take Me There", exact: true })
    .click();
  await expectPose(page);
  await page.clock.runFor(32_000);
  expect(await readLookAroundCalls(page)).toEqual([]);
  const play = page.getByRole("button", {
    name: "Play animated look-around",
    exact: true,
  });
  await play.click();
  await page.clock.runFor(1000);
  expect((await readLookAroundCalls(page)).length).toBeGreaterThan(0);
  await page
    .getByRole("button", { name: "Stop animation", exact: true })
    .click();
});

for (const [width, height] of [
  [390, 844],
  [844, 330],
  [768, 1024],
  [1440, 900],
  [1920, 1080],
]) {
  test(`POI and guided arrivals preserve the authored frame and become still at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const { frame, writes } = await setup(page);
    await page.evaluate(() =>
      (window as any).__testCamera({ rotation: { x: 3, y: 179 } }),
    );
    const details = await openRoom(page);
    await details
      .getByRole("button", { name: "Take Me There", exact: true })
      .click();
    await expect(
      details.getByRole("button", { name: "Take Me There", exact: true }),
    ).toHaveCount(0);
    await expectPose(page);
    expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([
      expect.objectContaining({
        id: "destination",
        options: expect.objectContaining({
          transition: "instant",
        }),
      }),
    ]);
    const closeAfterNavigation = page.getByRole("button", {
      name: "Close spaces",
      exact: true,
    });
    if (await closeAfterNavigation.isVisible())
      await closeAfterNavigation.click();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const panel = page.getByLabel("Published spaces", { exact: true });
    await panel
      .getByRole("group", { name: "Browse spaces or equipment" })
      .getByRole("button", { name: /Equipment/ })
      .click();
    await panel.getByRole("searchbox").fill("Microscope");
    await panel
      .locator(".global-search-result")
      .filter({ hasText: "Microscope" })
      .click();
    const card = page.getByLabel("Equipment details: Microscope", {
      exact: true,
    });
    await expect(card).toBeVisible();
    await expectPose(page, { x: -45, y: -90 });
    await card
      .getByRole("button", { name: "Close equipment details", exact: true })
      .click();
    const close = page.getByRole("button", {
      name: "Close spaces",
      exact: true,
    });
    if (await close.isVisible()) await close.click();
    const guide = await openGuidedTours(page);
    const start = guide.getByRole("button", {
      name: "Start Tour",
      exact: true,
    });
    await expect(start).toBeEnabled();
    // Wait for the prior equipment navigation to finish before simulating a
    // visitor at another real capture, then test the guide's independent move.
    await page.evaluate(
      (point) => (window as any).__testMoveToSweep(point),
      points[0],
    );
    const movesBeforeGuide = await page.evaluate(
      () => (window as any).__testMoves.length,
    );
    await start.click();
    await expect(guide).toHaveAttribute("data-phase", "exploring");
    await expectPose(page);
    expect(
      await page.evaluate(
        (index) => (window as any).__testMoves.slice(index),
        movesBeforeGuide,
      ),
    ).toEqual([
      expect.objectContaining({
        id: "destination",
        options: expect.objectContaining({
          transition: "fadeout",
          transitionTime: 650,
        }),
      }),
    ]);
    await guide
      .getByRole("button", { name: "Close guided tour", exact: true })
      .click();
    await page.clock.install();
    const moves = await page.evaluate(() => (window as any).__testMoves.length);
    await page.clock.runFor(60_000);
    expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(
      moves,
    );
    await expectPose(page);
    await expectNoSpinOrZoom(page);
    await expectPublicPhotographicMoves(page);
    const commands = await page.evaluate(() => (window as any).__testMoves);
    expect(
      commands.every(
        (command: any) =>
          command.options.transition === "instant" ||
          (command.options.transitionTime >= 0 &&
            command.options.transitionTime <= 2400),
      ),
    ).toBe(true);
    await expect(frame).toHaveAttribute("data-cinematic-retained", "true");
    expect(writes).toEqual([]);
  });
}

test("a direct photographic POI waits for observed arrival and manual iframe input cancels late arrival", async ({
  page,
}) => {
  const { frame } = await setup(page, { delayPose: true });
  const details = await openRoom(page);
  await details
    .getByRole("button", { name: "Take Me There", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBe(1);
  expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
    "sweep-1",
  );
  await expect(
    details.getByRole("button", { name: "Take Me There", exact: true }),
  ).toBeVisible();
  await frame.evaluate((node) => {
    node.focus();
    window.dispatchEvent(new Event("blur"));
  });
  await page.evaluate(() => (window as any).__testResolveEquipmentPose());
  await page.clock.install();
  await page.clock.runFor(12_000);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(1);
  expect(
    await page.evaluate(() => (window as any).__testMoves[0]),
  ).toMatchObject({
    id: "destination",
    options: { transition: "instant" },
  });
  await expect(
    details.getByRole("button", { name: "Take Me There", exact: true }),
  ).toBeVisible();
  await expectNoSpinOrZoom(page);
});

test("Dollhouse selected during a deferred POI shot takes over after the issued move settles", async ({
  page,
}) => {
  await setup(page);
  await page.evaluate(() => {
    (window as any).__testDelayTourMove = true;
  });
  const details = await openRoom(page);
  await details
    .getByRole("button", { name: "Take Me There", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBe(1);
  const dollhouse = page.getByRole("button", {
    name: "Dollhouse",
    exact: true,
  });
  await dollhouse.click();
  expect(await page.evaluate(() => (window as any).__testModes)).not.toContain(
    "mode.dollhouse",
  );
  await page.evaluate(() => (window as any).__testResolveTourMove());
  await expect(dollhouse).toHaveAttribute("aria-pressed", "true");
  await page.clock.install();
  await page.clock.runFor(60_000);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).__testPose.mode)).toBe(
    "mode.dollhouse",
  );
  await expectNoSpinOrZoom(page);
});

test("unmounting a deferred POI shot prevents later SDK work and late arrival", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await setup(page);
  await page.evaluate(() => {
    (window as any).__testDelayTourMove = true;
    (window as any).__testStrictDisconnect = true;
  });
  const details = await openRoom(page);
  await details
    .getByRole("button", { name: "Take Me There", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBe(1);
  await page.evaluate(() => {
    history.pushState({}, "", "/login");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.locator(".viewer-workspace")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as any).__testLifecycle.includes("disconnect"),
      ),
    )
    .toBe(true);
  await page.evaluate(() => (window as any).__testResolveTourMove());
  await page.clock.install();
  await page.clock.runFor(60_000);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(1);
  await expectNoSpinOrZoom(page);
  expect(errors).toEqual([]);
});

test("reduced motion uses one instant POI arrival and manual guided stops", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page);
  const details = await openRoom(page);
  await details
    .getByRole("button", { name: "Take Me There", exact: true })
    .click();
  await expect(
    details.getByRole("button", { name: "Take Me There", exact: true }),
  ).toHaveCount(0);
  await expectPose(page);
  expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([
    expect.objectContaining({
      id: "destination",
      options: expect.objectContaining({ transition: "instant" }),
    }),
  ]);
  await page.getByRole("button", { name: "Close spaces", exact: true }).click();
  const guide = await openGuidedTours(page);
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "paused");
  await page.clock.install();
  const count = await page.evaluate(() => (window as any).__testMoves.length);
  await page.clock.runFor(60_000);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(
    count,
  );
  await expectNoSpinOrZoom(page);
});

test("a shared space uses the Take Me There controller for its slow 360-degree arrival", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.clock.install();
  await setup(page, { shared: "space", lookAround: true });
  await page.clock.runFor(30_000);
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expectPose(page);
  const rotations = await readLookAroundCalls(page);
  expect(rotations.reduce((sum, call) => sum + call.horizontal, 0)).toBeCloseTo(
    360,
    5,
  );
  expect(rotations.length).toBeGreaterThan(1);
  for (const rotation of rotations)
    expect(rotation).toMatchObject({
      vertical: 0,
      options: { speed: 12 },
      sweep: "destination",
      position: points[2].position,
      pitch: heading.x,
      mode: "mode.inside",
    });
  expect(
    rotations.every(
      (rotation) => rotation.horizontal > 0 && rotation.horizontal <= 6,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() => (window as any).__testMaxConcurrentRotations),
  ).toBe(1);
  await expectNoSpinOrZoom(page);
  await expectPublicPhotographicMoves(page);
});

test("a shared equipment introduction keeps its existing stationary arrival", async ({
  page,
}) => {
  await page.clock.install();
  await setup(page, { shared: "equipment" });
  await page.clock.runFor(30_000);
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expectPose(page, { x: -45, y: -90 });
  const moves = await page.evaluate(() => (window as any).__testMoves.length);
  await page.clock.runFor(60_000);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(
    moves,
  );
  await expectNoSpinOrZoom(page);
  await expectPublicPhotographicMoves(page);
});

test("a shared-space arrival respects reduced motion and offers explicit playback", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await setup(page, { shared: "space", lookAround: true });
  await page.clock.runFor(1000);
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expectPose(page);
  expect(await readLookAroundCalls(page)).toEqual([]);
  await expect(
    page.getByRole("button", {
      name: "Play animated look-around",
      exact: true,
    }),
  ).toBeVisible();
});

test("selecting a mapped space enters it and offers distinct views at the same capture", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { frame, writes } = await setup(page, {
    lookAround: true,
    direct: true,
    marker: true,
  });
  await page.clock.install();
  await openRoom(page);
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBe(1);
  await page.clock.runFor(1600);
  expect((await readLookAroundCalls(page)).length).toBeGreaterThan(0);
  await page
    .getByRole("button", { name: "Stop animation", exact: true })
    .click();
  await page.clock.runFor(1000);
  const views = page.getByRole("group", { name: "Room views", exact: true });
  await expect(views).toBeVisible();
  await expect(views.locator(".room-view-menu")).toHaveCount(0);
  const compact = await views.boundingBox();
  expect(compact?.width).toBe(56);
  expect(compact?.height).toBe(56);
  await views.getByRole("button", { name: "Room views", exact: true }).click();
  await expect(views.locator(".room-view-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(views.locator(".room-view-menu")).toHaveCount(0);
  await views.getByRole("button", { name: "Room views", exact: true }).click();
  await views.getByRole("button", { name: "Look left", exact: true }).click();
  await expect(views.locator(".room-view-menu")).toHaveCount(0);
  await page.clock.runFor(1000);
  expect((await readLookAroundCalls(page)).at(-1)?.horizontal).toBe(-90);
  await views.getByRole("button", { name: "Room views", exact: true }).click();
  await views.getByRole("button", { name: "Look right", exact: true }).click();
  await page.clock.runFor(1000);
  expect((await readLookAroundCalls(page)).at(-1)?.horizontal).toBe(90);
  expect(
    await page.evaluate(() => (window as any).__testPose.position),
  ).toEqual(points[2].position);
  await views.getByRole("button", { name: "Room views", exact: true }).click();
  await views.getByRole("button", { name: "Saved view", exact: true }).click();
  await page.clock.runFor(500);
  await expectPose(page);
  await expect(frame).toHaveAttribute("data-cinematic-retained", "true");
  expect(writes).toEqual([]);
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`photo holds through a blank destination and dissolves only after real image output at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const { frame, writes } = await setup(page, {
      lookAround: true,
      direct: true,
    });
    // A previously presented panorama can be held at its display resolution;
    // first-entry source tiles instead retain the sharp reception photograph.
    await page.waitForTimeout(1100);
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const details = await openRoom(page);
    await page.evaluate(() => {
      (window as any).__testPhotographicFrames = true;
      (window as any).__testBlankDestination = true;
      (window as any).__testDelayTourMove = true;
    });
    await details
      .getByRole("button", { name: "Take Me There", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testMoves.length))
      .toBe(1);
    const cover = page.locator(".panorama-transition-cover");
    await expect(cover).toHaveAttribute("data-phase", "holding");
    const photograph = cover.locator(":scope > img");
    await expect(photograph).toBeVisible();
    expect(
      await photograph.evaluate((img: HTMLImageElement) => img.naturalWidth),
    ).toBeGreaterThanOrEqual(viewport.width);
    expect(
      await page.evaluate(
        () => (window as any).__testMoves[0].options.transition,
      ),
    ).toBe("instant");
    await page.evaluate(() => {
      (window as any).__testDelayTourMove = false;
      (window as any).__testResolveTourMove();
    });
    await expectPose(page);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as any).__testPhotographicCaptures.filter(
              (capture: any) => capture.sweep === "destination",
            ).length,
        ),
      )
      .toBeGreaterThan(1);
    await expect(cover).toHaveAttribute("data-phase", "holding");
    expect(await readLookAroundCalls(page)).toEqual([]);
    await page
      .getByRole("button", { name: "Switch to dark mode", exact: true })
      .click();
    await expect(cover).toHaveAttribute("data-phase", "holding");
    await page.evaluate(() => ((window as any).__testBlankDestination = false));
    await expect(cover).toHaveCount(0);
    await expect
      .poll(async () => (await readLookAroundCalls(page)).length)
      .toBeGreaterThan(0);
    await page
      .getByRole("button", { name: "Stop animation", exact: true })
      .click();
    await expect(page.locator(".viewer-presentation-cover")).toHaveCount(0);
    await expect(frame).toHaveAttribute("data-cinematic-retained", "true");
    expect(writes).toEqual([]);
  });
}
