import { expect, test, type Locator, type Page } from "@playwright/test";
import { openSpaceDetailsIfCollapsed } from "./fixtures/compact-viewer";
import { mockMatterport, readLookAroundCalls } from "./fixtures/matterport";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";
import { mockConversationalVoices } from "./fixtures/speech";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import { DRAFT_TOUR_STOPS } from "../src/lib/draft-tour-content";

const sweeps = [
  {
    id: "sweep-1",
    sid: "sweep-1",
    enabled: true,
    position: { x: 4, y: 5, z: 6 },
    neighbors: ["sweep-2"],
  },
  {
    id: "sweep-2",
    sid: "sweep-2",
    enabled: true,
    position: { x: 6, y: 5, z: 6 },
    neighbors: ["sweep-1", "sweep-3"],
  },
  {
    id: "sweep-3",
    sid: "sweep-3",
    enabled: true,
    position: { x: 8, y: 5, z: 6 },
    neighbors: ["sweep-2"],
  },
];

/** Check the action's actual visible geometry without scrolling it into view. */
async function expectTourActionInsidePanel(action: Locator) {
  await expect
    .poll(() =>
      action.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const panel = element
          .closest(".narrated-tour-player")!
          .getBoundingClientRect();
        const points = [
          [bounds.left + 8, bounds.top + 8],
          [bounds.right - 8, bounds.top + 8],
          [bounds.left + 8, bounds.bottom - 8],
          [bounds.right - 8, bounds.bottom - 8],
        ];
        return {
          inside:
            bounds.top >= panel.top + 1 &&
            bounds.bottom <= panel.bottom - 1 &&
            bounds.left >= panel.left + 1 &&
            bounds.right <= panel.right - 1 &&
            bounds.top >= 0 &&
            bounds.bottom <= innerHeight,
          fullTouchTarget: bounds.height >= 44 && bounds.width >= 44,
          unobstructed: points.every(([x, y]) => {
            const hit = document.elementFromPoint(x, y);
            return hit === element || Boolean(hit && element.contains(hit));
          }),
        };
      }),
    )
    .toEqual({ inside: true, fullTouchTarget: true, unobstructed: true });
}

async function fixture(
  page: Page,
  options: {
    preview?: boolean;
    delayPose?: boolean;
    pearlArrival?: boolean;
    saveData?: boolean;
    textScale?: 2;
    secondEquipment?: boolean;
    guidedEquipmentIds?: string[];
    disconnectedSweeps?: boolean;
    lookAround?: boolean;
    narrated?: boolean;
    reviewedNarrated?: boolean;
    oppositeNarrated?: boolean;
  } = {},
) {
  const spaces = [
    { id: "cafe", office_number: "C-2", name: "Cafe", category: "Common" },
    {
      id: "lounge",
      office_number: "C-10",
      name: "Lounge",
      category: "Amenities",
    },
    {
      id: "private",
      office_number: "C-3",
      name: "Private amenity",
      category: "Common",
      public_published: false,
    },
    {
      id: "lab",
      office_number: "L-1",
      name: "Cafe research lab",
      category: "Lab",
    },
  ].map((space) => ({
    building_id: "building",
    floor_id: "floor",
    public_published: true,
    public_occupancy: true,
    published_status: "Common",
    status: "Common",
    type: "Lounge",
    description: `Discover ${space.name}, a shared space to pause and connect.`,
    ...space,
  }));
  if (options.narrated) {
    const cafeStop = spaces.find((space) => space.id === "private");
    if (cafeStop) cafeStop.public_published = true;
    const labStop = spaces.find((space) => space.id === "lab");
    if (labStop) labStop.office_number = "L-3";
  }
  const equipment = [
    {
      id: "microscope",
      name: "Microscope",
      matterport_tag_id: "native-microscope",
      position_x: 8,
      position_y: 5,
      position_z: 4,
    },
    ...(options.secondEquipment
      ? [
          {
            id: "vortex-mixer",
            name: "Vortex Mixer",
            matterport_tag_id: "native-vortex",
            position_x: 4,
            position_y: 5,
            position_z: 4,
          },
        ]
      : []),
    {
      id: "private-equipment",
      name: "Private equipment",
      matterport_tag_id: "native-private",
      position_x: 8,
      position_y: 5,
      position_z: 4,
      public_published: false,
    },
  ].map((item) => ({
    building_id: "building",
    floor_id: "floor",
    scan_id: "scan",
    model_id: "model123456",
    review_status: "Approved",
    public_published: true,
    visible: true,
    description: "Look closely at the microscope used for laboratory research.",
    ...item,
  }));
  const data: Record<string, any[]> = {
    buildings: [
      { id: "building", name: "Connect Labs", public_published: true },
    ],
    floors: [
      {
        id: "floor",
        building_id: "building",
        name: "Level 7",
        floor_number: 7,
        public_published: true,
      },
    ],
    scans: [
      {
        id: "scan",
        building_id: "building",
        model_id: "model123456",
        name: "Connect Labs",
        original_url: "https://my.matterport.com/show/?m=model123456",
        guided_equipment_ids: options.guidedEquipmentIds,
      },
    ],
    scan_floors: [
      { scan_id: "scan", floor_id: "floor", building_id: "building" },
    ],
    spaces,
    equipment,
    room_viewpoints: spaces.map((space) => {
      const target = space.id === "lounge" ? sweeps[2] : sweeps[0];
      return {
        id: `view-${space.id}`,
        building_id: "building",
        scan_id: "scan",
        model_id: "model123456",
        space_id: space.id,
        sweep_id: target.id,
        position_x: target.position.x,
        position_y: target.position.y,
        position_z: target.position.z,
        rotation_x: 0,
        // Preserve the saved final composition at the photographic capture.
        rotation_y: space.id === "lounge" ? -90 : 0,
      };
    }),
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
    polygons: [],
    markers: [],
    companies: [],
    occupancies: [],
    room_polygons: [],
    building_experiences: [],
    space_categories: [],
    space_types: [],
  };
  if (options.pearlArrival) {
    data.buildings[0].id = PEARL_BUILDING_ID;
    for (const rows of Object.values(data))
      for (const row of rows)
        if (row.building_id === "building") row.building_id = PEARL_BUILDING_ID;
  }
  const writes: string[] = [];
  await page.addInitScript(
    ({ points, delayPose, saveData, textScale, lookAround }) => {
      (window as any).__testSweeps = points;
      (window as any).__testEnableCameraRotate = lookAround;
      (window as any).__testConfirmEquipmentFocus = true;
      (window as any).__testDelayEquipmentPose = delayPose;
      (window as any).__previewSpeech = [];
      Object.defineProperty(navigator, "deviceMemory", {
        configurable: true,
        value: 8,
      });
      if (saveData)
        Object.defineProperty(navigator, "connection", {
          configurable: true,
          value: {
            saveData: true,
            effectiveType: "4g",
            addEventListener() {},
            removeEventListener() {},
          },
        });
      if (window.speechSynthesis)
        window.speechSynthesis.speak = (utterance) => {
          (window as any).__previewSpeech.push(utterance.text);
        };
      localStorage.setItem("connectlabs-arrival-v1", "1");
      if (textScale)
        sessionStorage.setItem(
          "connectlabs-accessibility-v1",
          JSON.stringify({ scale: textScale }),
        );
    },
    {
      points: options.disconnectedSweeps
        ? sweeps.map((sweep) => ({ ...sweep, neighbors: [] }))
        : sweeps,
      delayPose: options.delayPose || false,
      saveData: options.saveData || false,
      textScale: options.textScale,
      lookAround: options.lookAround || options.narrated,
    },
  );
  await page.route("**/rest/v1/**", (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const key = new URL(route.request().url()).pathname
      .split("/")
      .pop()!
      .replace("spatial_", "");
    if (key === "public_experience")
      return route.fulfill({
        json: {
          ...data,
          spaces: spaces.filter((space) => space.public_published),
        },
      });
    if (["POST", "PATCH", "DELETE"].includes(route.request().method())) {
      writes.push(key);
      return route.fulfill({ status: 403, json: { message: "No writes" } });
    }
    return route.fulfill({ json: data[key] || [] });
  });
  await mockMatterport(page);
  if (options.reviewedNarrated) {
    const owner = {
      id: "11111111-1111-4111-8111-111111111111",
      email: "tour-review@example.test",
      aud: "authenticated",
      role: "authenticated",
      app_metadata: {},
      user_metadata: {},
      created_at: "2026-01-01T00:00:00Z",
    };
    data.buildings[0].owner_id = owner.id;
    await page.addInitScript(
      ({ owner, storageKey, stops, oppositeNarrated }) => {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            access_token: "isolated-tour-access",
            refresh_token: "isolated-tour-refresh",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            token_type: "bearer",
            user: owner,
          }),
        );
        localStorage.setItem(
          `connectlabs:narrated-tour-draft:${owner.id}:scan:model123456`,
          JSON.stringify({
            order: [],
            stops: Object.fromEntries(
              stops.map((id) => [
                id,
                {
                  roomId: "private",
                  locationReviewed: true,
                  camera: { pauseMs: 0, transitionDurationMs: 500 },
                  ...(oppositeNarrated && id === stops[0]
                    ? {
                        oppositeViewpoint: {
                          buildingId: "building",
                          scanId: "scan",
                          modelId: "model123456",
                          floorId: "floor",
                          sweepId: "sweep-3",
                          rotationX: 0,
                          rotationY: 180,
                          positionX: 8,
                          positionY: 5,
                          positionZ: 6,
                        },
                        oppositeViewpointReviewed: true,
                      }
                    : {}),
                },
              ]),
            ),
            updatedAt: "2026-11-26T00:00:00.000Z",
          }),
        );
      },
      {
        owner,
        storageKey: supabaseAuthStorageKey,
        stops: DRAFT_TOUR_STOPS.map((stop) => stop.id),
        oppositeNarrated: options.oppositeNarrated || false,
      },
    );
    await page.route("**/auth/v1/**", (route) =>
      route.fulfill({ json: owner }),
    );
  }
  await page.goto(
    options.reviewedNarrated
      ? "/admin?guidedTourPreview=1"
      : options.narrated
        ? "/experience?guidedTourPreview=1&tourPreview=1"
        : options.preview === false
          ? "/experience"
          : "/experience?tourPreview=1",
  );
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame > iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-preview-retained", "true"),
  );
  const launcher = page.getByRole("button", {
    name: "Guided tours",
    exact: true,
  });
  return { frame, launcher, writes };
}

for (const viewport of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test(`draft narrated tour completes after voice and Matterport arrival on ${viewport.name}`, async ({
    page,
  }) => {
    await page.route("**/__guided-tour-speech/status", (route) =>
      route.fulfill({ json: { available: false } }),
    );
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    await fixture(page, { narrated: true, reviewedNarrated: true });
    await mockConversationalVoices(page);
    await page.evaluate(() => {
      window.speechSynthesis.speak = (utterance) => {
        (window as any).__previewSpeech.push(utterance.text);
        window.setTimeout(() => {
          utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
          window.setTimeout(
            () => utterance.onend?.(new Event("end") as SpeechSynthesisEvent),
            30,
          );
        }, 30);
      };
    });
    const tools = page.getByRole("button", {
      name: "Open viewer tools",
      exact: true,
    });
    if (await tools.isVisible()) await tools.click();
    await page
      .getByRole("button", { name: "Guided tours", exact: true })
      .click();
    const guide = page.getByRole("dialog", {
      name: "Draft guided tour preview",
    });
    await expect(guide).toBeVisible();
    await expect(guide).toContainText("16 tour stops · 16 mapped stops");
    await guide.evaluate((element) =>
      Promise.all(
        element.getAnimations().map((animation) => animation.finished),
      ),
    );
    const start = guide.getByRole("button", {
      name: "Start Guided Tour",
      exact: true,
    });
    if (viewport.name === "mobile") await expectTourActionInsidePanel(start);
    await page.screenshot({
      path: `docs/guided-tour/${viewport.name}-welcome.png`,
      fullPage: true,
    });
    await page.clock.install();
    await start.click();
    await page.clock.runFor(440_000);
    await expect(guide).toHaveAttribute("data-phase", "completed", {
      timeout: 15000,
    });
    expect(
      await page.evaluate(() => (window as any).__previewSpeech.length),
    ).toBeGreaterThanOrEqual(16);
    const turns = await readLookAroundCalls(page);
    expect(turns.length).toBeGreaterThanOrEqual(16 * 63);
    expect(
      turns.slice(0, 3).map((turn) => [turn.horizontal, turn.vertical]),
    ).toEqual([
      [6, 2],
      [-12, -2],
      [6, 0],
    ]);
    expect(
      turns.reduce((degrees, rotation) => degrees + rotation.horizontal, 0),
    ).toBeCloseTo(16 * 360, 5);
    expect(
      await page.evaluate(() =>
        (window as any).__testZoom.some(
          (zoom: { kind: string; level?: number }) =>
            zoom.kind === "tour" && Number(zoom.level) > 1.1,
        ),
      ),
    ).toBe(true);
    await page.screenshot({
      path: `docs/guided-tour/${viewport.name}-completed.png`,
      fullPage: true,
    });
  });
}

test("reviewed two-point stop zooms, turns 110°, moves to the opposite sweep, and turns 110° again", async ({
  page,
}) => {
  await page.route("**/__guided-tour-speech/status", (route) =>
    route.fulfill({ json: { available: false } }),
  );
  await fixture(page, {
    narrated: true,
    reviewedNarrated: true,
    oppositeNarrated: true,
  });
  await mockConversationalVoices(page);
  await page.evaluate(() => {
    window.speechSynthesis.speak = (utterance) => {
      window.setTimeout(() => {
        utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
        window.setTimeout(
          () => utterance.onend?.(new Event("end") as SpeechSynthesisEvent),
          30,
        );
      }, 20);
    };
  });
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  const guide = page.locator(".narrated-tour-player");
  await page.clock.install();
  await guide.getByRole("button", { name: "Start Guided Tour" }).click();
  await page.clock.runFor(45_000);
  const turns = await readLookAroundCalls(page);
  expect(turns.length).toBeGreaterThanOrEqual(38);
  expect(turns.slice(0, 19)).toHaveLength(19);
  expect(turns.slice(0, 19).every((turn) => turn.sweep === "sweep-1")).toBe(
    true,
  );
  expect(turns.slice(19, 38).every((turn) => turn.sweep === "sweep-3")).toBe(
    true,
  );
  expect(
    turns.slice(0, 19).reduce((sum, turn) => sum + turn.horizontal, 0),
  ).toBe(110);
  expect(
    turns.slice(19, 38).reduce((sum, turn) => sum + turn.horizontal, 0),
  ).toBe(110);
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.some(
        (move: { id: string }) => move.id === "sweep-3",
      ),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      (window as any).__testZoom.some(
        (zoom: { kind: string; level?: number }) =>
          zoom.kind === "tour" && Number(zoom.level) > 1.1,
      ),
    ),
  ).toBe(true);
  await expect(guide.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "2",
  );
});

test("the 16-stop draft shows four chapters without navigating to pending locations", async ({
  page,
}) => {
  await fixture(page, { narrated: true });
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  const guide = page.locator(".narrated-tour-player");
  await guide.getByRole("button", { name: "Start Guided Tour" }).click();
  const chapters = guide.getByRole("button", {
    name: /Tour chapters · Welcome & Community/,
  });
  await expect(chapters).toBeVisible();
  await chapters.click();
  await expect(guide.locator(".narrated-tour-chapters > ol > li")).toHaveCount(
    4,
  );
  await expect(
    guide.getByRole("button", { name: /3\. Innovation Mural/ }),
  ).toBeDisabled();
});

test("mobile pending tour keeps Start and Next fully visible without scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/__guided-tour-speech/status", (route) =>
    route.fulfill({ json: { available: false } }),
  );
  await fixture(page, { narrated: true });
  await mockConversationalVoices(page);
  const tools = page.getByRole("button", {
    name: "Open viewer tools",
    exact: true,
  });
  if (await tools.isVisible()) await tools.click();
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  const guide = page.locator(".narrated-tour-player");
  const start = guide.getByRole("button", {
    name: "Start Guided Tour",
    exact: true,
  });
  await expectTourActionInsidePanel(start);
  await start.click();
  await expect(guide).toHaveAttribute("data-phase", "pending-location");
  await expect(guide).toHaveAttribute("data-expanded", "true");
  const notice = guide
    .getByRole("status")
    .filter({ hasText: "Location confirmation pending" });
  await expect(notice).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      notice.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const panel = element
          .closest(".narrated-tour-player")!
          .getBoundingClientRect();
        return (
          bounds.top >= panel.top + 1 &&
          bounds.bottom <= panel.bottom - 1 &&
          bounds.left >= panel.left + 1 &&
          bounds.right <= panel.right - 1 &&
          bounds.top >= 0 &&
          bounds.bottom <= innerHeight
        );
      }),
    )
    .toBe(true);
  const next = guide.getByRole("button", { name: "Next stop", exact: true });
  await expectTourActionInsidePanel(next);
  await page.screenshot({
    path: "docs/guided-tour/mobile-pending.png",
    fullPage: true,
  });
  await next.click();
  await expect(guide.locator(".narrated-tour-heading strong")).toHaveText(
    "Stop 2 of 16 · Connect Labs Cafe",
  );
});

test("the required draft itinerary retains all 16 stops and pending locations never move the camera", async ({
  page,
}) => {
  await page.route("**/__guided-tour-speech/status", (route) =>
    route.fulfill({ json: { available: false } }),
  );
  await fixture(page, { narrated: true });
  await mockConversationalVoices(page);
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  const guide = page.locator(".narrated-tour-player");
  await expect(guide).toContainText("16 tour stops · 0 mapped stops");
  await expect(guide.getByRole("combobox", { name: "Tour mode" })).toHaveCount(
    0,
  );
  const cameraBefore = await page.evaluate(() => ({
    moves: (window as any).__testMoves,
    rotations: (window as any).__testRotations,
    modes: (window as any).__testModeMoves,
    pans: (window as any).__testPans || [],
    relative: (window as any).__testRelativeRotations,
  }));
  const titles = [
    "Welcome to Connect Labs",
    "Connect Labs Cafe",
    "Innovation Mural",
    "Art & Creativity",
    "Food & Shared Amenities",
    "Private Offices",
    "Wet Laboratories",
    "Dedicated Desks & Shared Workspaces",
    "Phone Booths & Wellness Room",
    "Economic Development Partners",
    "Investors & Advisors",
    "Company Ecosystem",
    "Medical Device Innovation – IRCAD",
    "Shared Equipment & Rent-by-Bench",
    "Huddle & Conference Rooms",
    "Closing – The Connect Labs Experience",
  ];
  await guide
    .getByRole("button", { name: "Start Guided Tour", exact: true })
    .click();
  for (const [index, title] of titles.entries()) {
    await expect(guide).toHaveAttribute("data-phase", "pending-location");
    await expect(guide.locator(".narrated-tour-heading strong")).toHaveText(
      `Stop ${index + 1} of 16 · ${title}`,
    );
    await expect(guide.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      String(index + 1),
    );
    await expect(guide.getByRole("progressbar")).toHaveAttribute(
      "aria-valuemax",
      "16",
    );
    if (index === 2) {
      await guide
        .getByRole("combobox", { name: "Tour language" })
        .selectOption("es");
      await expect(guide).toHaveAttribute("lang", "es-US");
      await expect(guide.getByRole("progressbar")).toHaveAttribute(
        "aria-valuenow",
        "3",
      );
      await guide
        .getByRole("combobox", { name: "Idioma de la visita" })
        .selectOption("en");
      await expect(guide.locator(".narrated-tour-heading strong")).toHaveText(
        `Stop 3 of 16 · ${title}`,
      );
    }
    if (index < titles.length - 1)
      await guide
        .getByRole("button", { name: "Next stop", exact: true })
        .click();
  }
  await expect(
    guide.getByRole("button", { name: "Next stop", exact: true }),
  ).toBeDisabled();
  await guide
    .getByRole("button", { name: "Previous stop", exact: true })
    .click();
  await expect(guide.locator(".narrated-tour-heading strong")).toHaveText(
    `Stop 15 of 16 · ${titles[14]}`,
  );
  expect(
    await page.evaluate(() => ({
      moves: (window as any).__testMoves,
      rotations: (window as any).__testRotations,
      modes: (window as any).__testModeMoves,
      pans: (window as any).__testPans || [],
      relative: (window as any).__testRelativeRotations,
    })),
  ).toEqual(cameraBefore);
  expect(await page.evaluate(() => (window as any).__previewSpeech)).toEqual(
    [],
  );
});

test("draft tour updates the visitor controls and direction when the language changes", async ({
  page,
}) => {
  await fixture(page, { narrated: true, reviewedNarrated: true });
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  const guide = page.locator(".narrated-tour-player");
  await guide
    .getByRole("combobox", { name: "Tour language" })
    .selectOption("es");
  await expect(guide).toContainText("Descubra ConnectLabs");
  await guide
    .getByRole("combobox", { name: "Idioma de la visita" })
    .selectOption("ar");
  await expect(guide).toHaveAttribute("dir", "rtl");
  await expect(guide).toContainText("اكتشف كونكت لابز");
});

test("draft tour offers only natural female and male voices for samples and narration", async ({
  page,
}) => {
  await page.route("**/__guided-tour-speech/status", (route) =>
    route.fulfill({ json: { available: false } }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page, { narrated: true, reviewedNarrated: true });
  const installVoices = () => {
    (window as any).__availableTourVoices = [];
    (window as any).__tourVoiceCalls = [];
    (window as any).__tourCancelledUtterances = [];
    (window as any).__holdNextTourSample = false;
    const timers = new Set<number>();
    let activeUtterance: SpeechSynthesisUtterance | null = null;
    const later = (callback: () => void, delay: number) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        callback();
      }, delay);
      timers.add(timer);
    };
    window.speechSynthesis.getVoices = () =>
      (window as any).__availableTourVoices;
    // Native utterance.voice accepts native voice objects only. These device
    // fixtures exercise the browser boundary without installed system voices.
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: class extends EventTarget {
        text: string;
        lang = "";
        rate = 1;
        volume = 1;
        voice: { name: string } | null = null;
        onstart: ((event: Event) => void) | null = null;
        onend: ((event: Event) => void) | null = null;
        onerror: ((event: Event) => void) | null = null;
        constructor(text: string) {
          super();
          this.text = text;
        }
      },
    });
    window.speechSynthesis.cancel = () => {
      if (activeUtterance)
        (window as any).__tourCancelledUtterances.push(activeUtterance.text);
      activeUtterance = null;
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
      // Some device engines omit onerror/onend for canceled queued speech.
      // Keep this strict so a stale sample cleanup can interrupt tour speech.
    };
    window.speechSynthesis.speak = (utterance) => {
      const hold = (window as any).__holdNextTourSample;
      (window as any).__holdNextTourSample = false;
      activeUtterance = utterance;
      (window as any).__tourVoiceCalls.push({
        voice: utterance.voice?.name,
        text: utterance.text,
      });
      later(() => {
        utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
        later(
          () => {
            if (activeUtterance === utterance) activeUtterance = null;
            utterance.onend?.(new Event("end") as SpeechSynthesisEvent);
          },
          hold ? 10000 : 30,
        );
      }, 30);
    };
  };
  const revealVoices = () => {
    (window as any).__availableTourVoices = [
      ...["Bubbles", "Whisper", "Zarvox"].map((name) => ({
        name,
        voiceURI: name.toLowerCase(),
        lang: "en-US",
        localService: true,
        default: false,
      })),
      {
        name: "Samantha",
        voiceURI: "samantha",
        lang: "en-US",
        localService: true,
        default: false,
      },
      {
        name: "Daniel",
        voiceURI: "daniel",
        lang: "en-GB",
        localService: true,
        default: false,
      },
      {
        name: "Alex",
        voiceURI: "alex",
        lang: "en-US",
        localService: true,
        default: false,
      },
      {
        name: "Thomas",
        voiceURI: "thomas",
        lang: "fr-FR",
        localService: true,
        default: false,
      },
    ];
    window.speechSynthesis.dispatchEvent(new Event("voiceschanged"));
  };
  await page.evaluate(installVoices);
  const tools = page.getByRole("button", {
    name: "Open viewer tools",
    exact: true,
  });
  if (await tools.isVisible()) await tools.click();
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  let guide = page.locator(".narrated-tour-player");
  await expect(
    guide.getByRole("combobox", { name: "Narration voice" }),
  ).toBeVisible();
  await page.evaluate(revealVoices);
  const voiceChoice = guide.getByRole("combobox", { name: "Narration voice" });
  await expect(voiceChoice.getByRole("option")).toHaveCount(2);
  await expect(voiceChoice.getByRole("option")).toHaveText([
    /Female.*Samantha/,
    /Male.*Daniel/,
  ]);
  await expect(voiceChoice).toHaveValue("female");
  await guide.getByRole("button", { name: "Listen to voice" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__tourVoiceCalls[0]?.voice))
    .toBe("Samantha");
  await expect(
    guide.getByRole("button", { name: "Listen to voice" }),
  ).toBeVisible();
  await guide
    .getByRole("combobox", { name: "Narration voice" })
    .selectOption("male");
  await guide.getByRole("button", { name: "Listen to voice" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__tourVoiceCalls[1]?.voice))
    .toBe("Daniel");
  await expect(
    guide.getByRole("button", { name: "Listen to voice" }),
  ).toBeVisible();

  // Reload makes the remembered preference observable independently of React state.
  await page.reload();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.evaluate(installVoices);
  await page.evaluate(revealVoices);
  if (await tools.isVisible()) await tools.click();
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  guide = page.locator(".narrated-tour-player");
  await expect(
    guide.getByRole("combobox", { name: "Narration voice" }),
  ).toHaveValue("male");
  await page.evaluate(() => {
    (window as any).__holdNextTourSample = true;
  });
  await guide.getByRole("button", { name: "Listen to voice" }).click();
  await expect(
    guide.getByRole("button", { name: "Stop sample" }),
  ).toBeVisible();
  // Start while the long sample is pending: its cleanup must happen before
  // narration, because cancel() above clears the active utterance's timers.
  await page.clock.install();
  await guide.getByRole("button", { name: "Start Guided Tour" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).__tourVoiceCalls[1]?.voice))
    .toBe("Daniel");
  await page.clock.runFor(900_000);
  await expect(guide).toHaveAttribute("data-phase", "completed", {
    timeout: 15000,
  });
  expect(
    await page.evaluate(() => (window as any).__tourCancelledUtterances.length),
  ).toBeGreaterThan(0);
  const expand = guide.getByRole("button", { name: "Expand tour controls" });
  if (await expand.isVisible()) await expand.click();
  await expect(
    guide.getByRole("combobox", { name: "Narration voice" }),
  ).toHaveValue("male");
});

test("English female uses Samantha for samples and tour narration while multilingual studio fallback stays available", async ({
  page,
}) => {
  const requests: { text: string; language: string; profile: string }[] = [];
  await page.route("**/__guided-tour-speech/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/status"))
      return route.fulfill({ json: { available: true } });
    if (path.endsWith("/synthesize")) {
      const body = route.request().postDataJSON();
      requests.push(body);
      return route.fulfill({
        json: {
          url: `/__guided-tour-speech/audio/${String(requests.length).padStart(64, "0")}.mp3`,
          durationMs: 1000,
          captions: [{ startMs: 0, endMs: 1000, text: body.text }],
        },
      });
    }
    return route.fulfill({ status: 404 });
  });
  await fixture(page, { narrated: true, reviewedNarrated: true });
  await mockConversationalVoices(page);
  await page.evaluate(() => {
    (window as any).__samanthaVoiceCalls = [];
    (window as any).__holdSamanthaNarration = false;
    (window as any).__studioVoiceSamples = [];
    window.speechSynthesis.cancel = () => {};
    window.speechSynthesis.speak = (utterance) => {
      (window as any).__samanthaVoiceCalls.push({
        voice: utterance.voice?.name,
        text: utterance.text,
        language: utterance.lang,
      });
      const hold = (window as any).__holdSamanthaNarration;
      window.setTimeout(() => {
        utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
        if (!hold)
          window.setTimeout(
            () => utterance.onend?.(new Event("end") as SpeechSynthesisEvent),
            30,
          );
      }, 10);
    };
    Object.defineProperty(window, "Audio", {
      configurable: true,
      value: class extends EventTarget {
        src: string;
        preload = "";
        currentTime = 0;
        volume = 1;
        muted = false;
        paused = true;
        onended: ((event: Event) => void) | null = null;
        onerror: ((event: Event) => void) | null = null;
        ontimeupdate: ((event: Event) => void) | null = null;
        constructor(src = "") {
          super();
          this.src = src;
        }
        async play() {
          this.paused = false;
          (window as any).__studioVoiceSamples.push(this.src);
          window.setTimeout(() => {
            this.currentTime = 1;
            this.paused = true;
            this.onended?.(new Event("ended"));
            this.dispatchEvent(new Event("ended"));
          }, 20);
        }
        pause() {
          this.paused = true;
        }
        removeAttribute(name: string) {
          if (name === "src") this.src = "";
        }
        load() {}
      },
    });
  });
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  const guide = page.locator(".narrated-tour-player");
  const voice = guide.locator(".tour-voice-settings select");
  const sample = guide.locator(".tour-voice-settings button");
  await expect(voice.getByRole("option")).toHaveCount(2);
  await expect(voice.getByRole("option")).toHaveText([
    /Female.*Samantha/,
    /Male.*Studio voice/,
  ]);
  await sample.click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__samanthaVoiceCalls[0]?.voice),
    )
    .toBe("Samantha");
  await expect(sample).toHaveText("Listen to voice");
  expect(requests).toEqual([]);
  await page.evaluate(() => {
    (window as any).__holdSamanthaNarration = true;
  });
  await guide.getByRole("button", { name: "Start Guided Tour" }).click();
  await expect(guide).toHaveAttribute("data-phase", "narrating");
  await expect
    .poll(() => page.evaluate(() => (window as any).__samanthaVoiceCalls[1]))
    .toMatchObject({ voice: "Samantha", language: "en-US" });
  expect(requests).toEqual([]);
  await expect(guide.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "1",
  );
  await guide.locator(".narrated-tour-close").click();
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  const language = guide
    .locator(".narrated-tour-options > label select")
    .first();
  await language.selectOption("ar");
  await expect(guide).toHaveAttribute("lang", "ar");
  await expect(voice.getByRole("option")).toHaveCount(2);
  await expect(voice.getByRole("option")).toHaveText([
    /أنثوي.*صوت استوديو/,
    /ذكوري.*صوت استوديو/,
  ]);
  for (const profile of ["female", "male"]) {
    await voice.selectOption(profile);
    await sample.click();
    await expect.poll(() => requests.length).toBe(profile === "female" ? 1 : 2);
    expect(requests.at(-1)).toMatchObject({ language: "ar", profile });
    await expect(sample).toHaveText("استمع إلى الصوت");
  }
  await page.evaluate(() => {
    window.speechSynthesis.getVoices = () => [];
    window.speechSynthesis.dispatchEvent(new Event("voiceschanged"));
  });
  await language.selectOption("en");
  await expect(voice.getByRole("option")).toHaveText([
    /Female.*Studio voice/,
    /Male.*Studio voice/,
  ]);
  await voice.selectOption("female");
  await sample.click();
  await expect.poll(() => requests.length).toBe(3);
  expect(requests.at(-1)).toMatchObject({
    language: "en-US",
    profile: "female",
  });
});

async function openGuide(page: Page) {
  const tools = page.getByRole("button", {
    name: "Open viewer tools",
    exact: true,
  });
  if (await tools.isVisible()) await tools.click();
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  const guide = page.getByRole("dialog", {
    name: "Guided tours",
    exact: true,
  });
  await expect(guide).toBeVisible();
  return guide;
}

test("the visitor sees the saved Equipment Tour itinerary without editing controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fixture(page, {
    secondEquipment: true,
    guidedEquipmentIds: ["vortex-mixer"],
  });
  const guide = await openGuide(page);
  const tour = guide.getByRole("combobox", { name: "Tour type" });
  await expect(
    tour.getByRole("option", { name: "Amenities Tour (2 stops)" }),
  ).toHaveCount(1);
  await tour.selectOption("equipment");
  await expect(
    tour.getByRole("option", { name: "Equipment Tour (1 stop)" }),
  ).toHaveCount(1);
  await guide.getByRole("button", { name: "Tour details" }).click();
  await expect(
    guide.getByRole("list", { name: "Tour itinerary" }).getByRole("button"),
  ).toHaveText([/Vortex Mixer/]);
  await expect(
    guide.getByRole("button", { name: "Edit guided tour" }),
  ).toHaveCount(0);
});

const shellSelectors = [
  ".experience-header",
  ".experience-brand",
  ".experience-brand .connectlabs-logo",
  ".experience-header nav",
  ".experience-header nav button",
  ".experience-header nav select",
  ".experience-admin-link",
  ".experience-explorer > .experience-view-controls",
  ".experience-explorer > .experience-view-controls button",
  ".viewer-control-dock",
  ".viewer-control-dock .button",
  ".viewer-contact-dock",
  ".viewer-ask-craig",
  ".viewer-platform-brand",
  ".viewer-platform-brand img",
  ".viewer-footer-surface",
];

async function shellSnapshot(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(
    (selectors) =>
      Object.fromEntries(
        selectors.map((selector) => [
          selector,
          Array.from(document.querySelectorAll<HTMLElement>(selector)).map(
            (node) => {
              const rect = node.getBoundingClientRect();
              const style = getComputedStyle(node);
              return {
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
                background: style.backgroundColor,
                color: style.color,
                border: style.borderColor,
                radius: style.borderRadius,
                font: style.fontSize,
                weight: style.fontWeight,
              };
            },
          ),
        ]),
      ),
    shellSelectors,
  );
}

async function expectCompactGuide(page: Page, guide: Locator, layout: string) {
  const viewport = page.viewportSize()!;
  await expect
    .poll(async () => {
      const measured = await guide.boundingBox();
      return measured ? measured.y + measured.height : Infinity;
    })
    .toBeLessThanOrEqual(viewport.height + 1);
  const bounds = await guide.boundingBox();
  expect(bounds, "Tour player must have measurable bounds").not.toBeNull();
  const focused =
    (await page
      .locator("main.experience")
      .getAttribute("data-tour-focused")) === "true";
  const shortLandscape =
    viewport.width > viewport.height && viewport.height < 500;
  expect(
    bounds!.height,
    "Focused tour player must leave the walkthrough visible",
  ).toBeLessThanOrEqual(
    focused ? (shortLandscape ? 88 : 100) : layout === "phone" ? 156 : 132,
  );
  if (focused) {
    expect(
      (bounds!.width * bounds!.height) / (viewport.width * viewport.height),
      "At least 80% of the viewport must remain clear while touring",
    ).toBeLessThan(0.2);
    expect(
      viewport.height - bounds!.y - bounds!.height,
      "Focused tour player must sit at the lower viewport edge",
    ).toBeLessThanOrEqual(20);
  }
  expect(bounds!.width).toBeLessThanOrEqual(Math.min(640, viewport.width - 16));
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height + 1);
  expect(
    await guide.evaluate((node) => node.scrollWidth <= node.clientWidth),
    "Tour contents must not overflow horizontally",
  ).toBe(true);
  for (const selector of [
    ".experience-header",
    ".experience-explorer > .experience-view-controls",
    ".viewer-control-dock",
    ".viewer-contact-dock",
  ]) {
    const protectedControl = page.locator(selector);
    if (!(await protectedControl.isVisible())) continue;
    const protectedBounds = await protectedControl.boundingBox();
    if (!protectedBounds) continue;
    const overlapWidth = Math.max(
      0,
      Math.min(
        bounds!.x + bounds!.width,
        protectedBounds.x + protectedBounds.width,
      ) - Math.max(bounds!.x, protectedBounds.x),
    );
    const overlapHeight = Math.max(
      0,
      Math.min(
        bounds!.y + bounds!.height,
        protectedBounds.y + protectedBounds.height,
      ) - Math.max(bounds!.y, protectedBounds.y),
    );
    expect(
      overlapWidth * overlapHeight,
      `Tour player must not cover ${selector}`,
    ).toBeLessThanOrEqual(1);
  }
  await expect(
    guide.getByRole("button", { name: "Close guided tour", exact: true }),
  ).toBeInViewport();
}

const maskedChromeSelectors = [
  ".experience-header",
  ".experience-explorer > .experience-view-controls",
  ".viewer-control-dock",
  ".viewer-contact-dock",
  ".viewer-platform-brand",
  ".connect-bottom-floating",
];

async function expectFocusedTour(page: Page, guide: Locator) {
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-tour-focused",
    "true",
  );
  for (const selector of maskedChromeSelectors) {
    for (const element of await page.locator(selector).all()) {
      await expect(
        element,
        `${selector} must leave the canvas unobstructed`,
      ).toBeHidden();
      expect(
        await element.evaluate((node) => Boolean(node.closest("[inert]"))),
        `${selector} must not retain keyboard or assistive-technology controls`,
      ).toBe(true);
    }
  }
  await expectCompactGuide(
    page,
    guide,
    (await guide.getAttribute("data-layout"))!,
  );
  await expect(
    guide.getByRole("group", { name: "Tour duration", exact: true }),
  ).toBeVisible();
}

function tourDuration(guide: Locator) {
  return guide.getByRole("group", { name: "Tour duration", exact: true });
}

const cameraRotationCalls = (page: Page) =>
  page.evaluate(
    () =>
      (window as any).__testRotations as {
        rotation: { x: number; y: number };
        options: { speed: number };
      }[],
  );
const cameraPose = (page: Page) =>
  page.evaluate(
    () =>
      structuredClone((window as any).__testPose) as {
        mode: string;
        sweep: string;
        position: { x: number; y: number; z: number };
        rotation: { x: number; y: number };
      },
  );
const expectNoQualityCover = async (page: Page) => {
  await expect(page.getByTestId("panorama-transition-cover")).toHaveCount(0);
  await expect(page.locator(".viewer-presentation-cover")).toHaveCount(0);
};

test("guided tour pauses and resumes one full turn per stop before advancing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { frame } = await fixture(page, { lookAround: true });
  await page.clock.install();
  const guide = await openGuide(page);
  const timer = guide.getByRole("timer", {
    name: "Time remaining at this stop",
    exact: true,
  });
  expect(await readLookAroundCalls(page)).toEqual([]);
  expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([]);
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toContainText("C-2 · Cafe");
  await page.clock.runFor(10_000);
  const partial = await readLookAroundCalls(page);
  expect(partial.length).toBeGreaterThan(1);
  expect(partial.every((rotation) => rotation.sweep === "sweep-1")).toBe(true);
  await expect(tourDuration(guide)).toContainText(/1:0[0-2]/);

  await guide.getByRole("button", { name: "Pause tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "paused");
  const pausedTimer = await timer.textContent();
  const pausedRotations = await readLookAroundCalls(page);
  await page.clock.runFor(45_000);
  await expect(timer).toHaveText(pausedTimer!);
  expect(await readLookAroundCalls(page)).toEqual(pausedRotations);
  await expect(guide).toContainText("C-2 · Cafe");

  await guide.getByRole("button", { name: "Resume tour", exact: true }).click();
  await page.clock.runFor(19_000);
  await expect(guide).toContainText("C-2 · Cafe");
  await page.clock.runFor(4000);
  await expect(guide).toContainText("C-10 · Lounge");
  const first = (await readLookAroundCalls(page)).filter(
    (rotation) => rotation.sweep === "sweep-1",
  );
  expect(
    first.reduce((degrees, rotation) => degrees + rotation.horizontal, 0),
  ).toBeCloseTo(360, 5);
  await page.clock.runFor(32_000);
  await expect(guide).toContainText(/tour complete/i);
  const second = (await readLookAroundCalls(page)).filter(
    (rotation) => rotation.sweep === "sweep-3",
  );
  expect(
    second.reduce((degrees, rotation) => degrees + rotation.horizontal, 0),
  ).toBeCloseTo(360, 5);
  for (const rotation of [...first, ...second])
    expect(rotation).toMatchObject({
      vertical: 0,
      options: { speed: 12 },
      mode: "mode.inside",
    });
  expect(
    await page.evaluate(() => (window as any).__testMaxConcurrentRotations),
  ).toBe(1);
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect((await cameraPose(page)).sweep).toBe("sweep-3");
});

test("guided tour skips a pending turn without issuing a stale second rotation", async ({
  page,
}) => {
  await fixture(page, { lookAround: true });
  await page.clock.install();
  const guide = await openGuide(page);
  await page.evaluate(() => {
    (window as any).__testHoldCameraRotate = true;
  });
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await page.clock.runFor(2000);
  await expect.poll(() => readLookAroundCalls(page)).toHaveLength(1);
  await page.clock.runFor(35_000);
  await expect(guide).toContainText("C-2 · Cafe");
  expect(await readLookAroundCalls(page)).toHaveLength(1);

  await guide
    .getByRole("button", { name: "Next stop", exact: true })
    .last()
    .click();
  await page.evaluate(() => {
    (window as any).__testHoldCameraRotate = false;
    (window as any).__testResolveCameraRotate();
  });
  await page.clock.runFor(2000);
  await expect(guide).toContainText("C-10 · Lounge");
  const skipped = await readLookAroundCalls(page);
  expect(
    skipped.filter((rotation) => rotation.sweep === "sweep-1"),
  ).toHaveLength(1);
  expect(skipped.some((rotation) => rotation.sweep === "sweep-3")).toBe(true);
  await guide
    .getByRole("button", { name: "Previous stop", exact: true })
    .click();
  await page.clock.runFor(2000);
  await expect(guide).toContainText("C-2 · Cafe");
  await guide
    .getByRole("button", { name: "Close guided tour", exact: true })
    .click();
  const completed = await readLookAroundCalls(page);
  await page.clock.runFor(60_000);
  expect(await readLookAroundCalls(page)).toEqual(completed);
  expect(
    await page.evaluate(() => (window as any).__testMaxConcurrentRotations),
  ).toBe(1);
});

test("one native destination dissolve stays visible and starts destination time only after arrival", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const { frame, writes } = await fixture(page);
  const guide = await openGuide(page);
  await guide
    .getByRole("combobox", { name: "Tour type", exact: true })
    .selectOption("equipment");
  await page.clock.install();
  await page.evaluate(() => {
    (window as any).__testDelayTourMove = true;
  });
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "traveling");
  await expect(guide.getByRole("timer")).toHaveText("···");
  await expectNoQualityCover(page);
  await page.clock.runFor(5000);
  await expect(guide).toHaveAttribute("data-phase", "traveling");
  await expect(tourDuration(guide)).toContainText(/0:00\s*\/\s*0:18/);
  expect(await cameraRotationCalls(page)).toEqual([]);
  expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([
    expect.objectContaining({
      id: "sweep-3",
      // Skip the connected intermediate sweep and its reconstructed geometry.
      options: expect.objectContaining({
        transition: "fadeout",
        transitionTime: 650,
      }),
    }),
  ]);
  await page.evaluate(() => (window as any).__testResolveTourMove());
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await expect(guide.getByRole("timer")).toHaveText("0:18");
  await expect(tourDuration(guide)).toContainText(/0:00\s*\/\s*0:18/);
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.map((move: any) => [
        move.id,
        move.options.transition,
      ]),
    ),
  ).toEqual([["sweep-3", "fadeout"]]);
  expect(await cameraRotationCalls(page)).toEqual([]);
  expect(await cameraPose(page)).toMatchObject({
    mode: "mode.inside",
    sweep: "sweep-3",
    position: { x: 8, y: 5, z: 6 },
  });
  await expectNoQualityCover(page);
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("intentional native Dollhouse selection stays visible without an application quality cover", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { frame, writes } = await fixture(page, { pearlArrival: true });
  const dollhouse = page.getByRole("button", {
    name: "Dollhouse",
    exact: true,
  });
  await dollhouse.click();
  await expect(dollhouse).toHaveAttribute("aria-pressed", "true");
  await page.clock.install();
  await page.clock.runFor(2000);
  await expectNoQualityCover(page);
  await expect(dollhouse).toHaveAttribute("aria-pressed", "true");
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("a native Dollhouse request queued during SDK connection remains selected without a quality cover", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    (window as any).__testDelaySdk = true;
  });
  const setup = fixture(page, { pearlArrival: true });
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "Connecting SDK…",
  );
  await expect
    .poll(() =>
      page.evaluate(
        () => typeof (window as any).__testResolveSdk === "function",
      ),
    )
    .toBe(true);
  const dollhouse = page.getByRole("button", {
    name: "Dollhouse",
    exact: true,
  });
  await dollhouse.click();
  await expect(dollhouse).toHaveAttribute("aria-busy", "true");
  await page.evaluate(() => (window as any).__testResolveSdk());
  const { frame, writes } = await setup;
  await expect(dollhouse).toHaveAttribute("aria-pressed", "true");
  await expectNoQualityCover(page);
  await page.clock.install();
  await page.clock.runFor(2000);
  await expectNoQualityCover(page);
  await expect(dollhouse).toHaveAttribute("aria-pressed", "true");
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

for (const [width, height] of [
  [1440, 900],
  [390, 844],
] as const) {
  test(`arrived tour views stay under visitor control without automatic rotation at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const { frame, writes } = await fixture(page);
    const guide = await openGuide(page);
    await page.clock.install();
    await guide
      .getByRole("button", { name: "Start Tour", exact: true })
      .click();
    await expect(guide).toHaveAttribute("data-phase", "exploring");
    const arrived = await cameraPose(page);
    await page.clock.runFor(10000);
    expect(await cameraRotationCalls(page)).toEqual([]);
    expect(await cameraPose(page)).toEqual(arrived);
    await page.evaluate(() =>
      (window as any).__testCamera({ rotation: { x: 3, y: -120 } }),
    );
    await page.clock.runFor(2000);
    expect(await cameraPose(page)).toMatchObject({
      mode: "mode.inside",
      position: arrived.position,
      sweep: arrived.sweep,
      rotation: { x: 3, y: -120 },
    });
    expect(await cameraRotationCalls(page)).toEqual([]);
    await expectNoQualityCover(page);
    await guide
      .getByRole("button", { name: "Close guided tour", exact: true })
      .click();
    const movesAfterClose = await page.evaluate(
      () => (window as any).__testMoves.length,
    );
    await page.clock.runFor(30000);
    expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(
      movesAfterClose,
    );
    expect(await cameraRotationCalls(page)).toEqual([]);
    await expect(frame).toHaveAttribute("data-preview-retained", "true");
    expect(writes).toEqual([]);
  });
}

test("tour countdown pauses for details, manual view and hidden tabs without taking over the camera", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const { frame, writes } = await fixture(page);
  const guide = await openGuide(page);
  const timer = guide.getByRole("timer", {
    name: "Time remaining at this stop",
    exact: true,
  });
  await page.clock.install();
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await page.clock.runFor(3200);
  await guide.getByRole("button", { name: "Pause tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "paused");
  const paused = await cameraPose(page);
  const pausedTimer = await timer.textContent();
  await page.clock.runFor(5000);
  await expect(timer).toHaveText(pausedTimer!);
  expect(await cameraPose(page)).toEqual(paused);
  await page.evaluate(() =>
    (window as any).__testCamera({ rotation: { x: 3, y: -120 } }),
  );
  await guide.getByRole("button", { name: "Resume tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await page.clock.runFor(300);
  expect((await cameraPose(page)).rotation).toEqual({ x: 3, y: -120 });
  await guide
    .getByRole("button", { name: "Tour details", exact: true })
    .click();
  await expect(guide).toHaveAttribute("data-phase", "paused");
  const detailsTimer = await timer.textContent();
  await page.clock.runFor(5000);
  await expect(timer).toHaveText(detailsTimer!);
  await guide
    .getByRole("button", { name: "Tour details", exact: true })
    .click();
  await guide.getByRole("button", { name: "Resume tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await page.clock.runFor(300);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(guide).toHaveAttribute("data-phase", "paused");
  const hiddenTimer = await timer.textContent();
  await page.clock.runFor(5000);
  await expect(timer).toHaveText(hiddenTimer!);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await guide.getByRole("button", { name: "Resume tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await page.clock.runFor(300);
  await frame.evaluate((node) => {
    node.focus();
    window.dispatchEvent(new Event("blur"));
  });
  await expect(guide).toHaveAttribute("data-phase", "paused");
  const manualTimer = await timer.textContent();
  await page.clock.runFor(5000);
  await expect(timer).toHaveText(manualTimer!);
  expect(await cameraRotationCalls(page)).toEqual([]);
  await expectNoQualityCover(page);
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("preview countdown preserves remaining time and dissolves directly between saved captures", async ({
  page,
}) => {
  const { frame, writes } = await fixture(page);
  const guide = await openGuide(page);
  const timer = guide.getByRole("timer", {
    name: "Time remaining at this stop",
    exact: true,
  });
  await page.clock.install();
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await expect(timer).toHaveText("0:18");
  await expect(tourDuration(guide)).toContainText(/0:00\s*\/\s*0:36/);
  await page.clock.runFor(3200);
  await expect(timer).toHaveText("0:15");
  await expect(tourDuration(guide)).toContainText(/0:03\s*\/\s*0:36/);
  await expect(tourDuration(guide)).toContainText("0:33");
  await expect(
    guide.getByRole("progressbar", {
      name: "Overall tour progress",
      exact: true,
    }),
  ).not.toHaveAttribute("aria-valuenow", "0");
  await guide.getByRole("button", { name: "Pause tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "paused");
  await page.clock.runFor(20000);
  await expect(timer).toHaveText("0:15");
  await expect(tourDuration(guide)).toContainText(/0:03\s*\/\s*0:36/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.runFor(32);
  await expect(guide).toHaveAttribute("data-layout", "phone");
  await expectCompactGuide(page, guide, "phone");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.clock.runFor(32);
  await expect(guide).toHaveAttribute("data-orientation", "landscape");
  await expectCompactGuide(page, guide, "phone");
  await expect(timer).toHaveText("0:15");
  await page.setViewportSize({ width: 1366, height: 768 });
  await guide.getByRole("button", { name: "Resume tour", exact: true }).click();
  await page.clock.runFor(3000);
  await expect(timer).toHaveText("0:12");
  await expect(tourDuration(guide)).toContainText(/0:06\s*\/\s*0:36/);
  await guide
    .getByRole("button", { name: "Next stop", exact: true })
    .last()
    .click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  const moves = await page.evaluate(() => (window as any).__testMoves);
  expect(moves.map((move: any) => move.id)).toEqual(["sweep-1", "sweep-3"]);
  // A small reframe at the current capture may fly; changing captures dissolves.
  expect(moves[0].options.transition).toBe("fly");
  expect(moves[1].options).toMatchObject({
    transition: "fadeout",
    transitionTime: 650,
  });
  expect(moves[0].options.rotation).toEqual({ x: 0, y: 0 });
  expect(moves[1].options.rotation).toEqual({ x: 0, y: -90 });
  expect(await page.evaluate(() => (window as any).__testPose)).toMatchObject({
    mode: "mode.inside",
    sweep: "sweep-3",
    position: { x: 8, y: 5, z: 6 },
    rotation: { x: 0, y: -90 },
  });
  await expect(guide).toContainText("C-10 · Lounge");
  await expect(timer).toHaveText("0:18");
  await expect(tourDuration(guide)).toContainText(/0:18\s*\/\s*0:36/);
  await guide
    .getByRole("button", { name: "Previous stop", exact: true })
    .click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await expect(guide).toContainText("C-2 · Cafe");
  await expect(timer).toHaveText("0:18");
  await expect(tourDuration(guide)).toContainText(/0:00\s*\/\s*0:36/);
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await page.clock.runFor(60000);
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.map((move: any) => [
        move.id,
        move.options.transition,
      ]),
    ),
  ).toEqual([
    ["sweep-1", "fly"],
    ["sweep-3", "fadeout"],
    ["sweep-1", "fadeout"],
  ]);
  expect(await cameraRotationCalls(page)).toEqual([]);
  await expectNoQualityCover(page);
  expect(await page.evaluate(() => (window as any).__previewSpeech)).toEqual(
    [],
  );
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("disconnected destinations use one native fade without inventing a walking route", async ({
  page,
}) => {
  const { frame, writes } = await fixture(page, { disconnectedSweeps: true });
  const guide = await openGuide(page);
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await guide.getByRole("button", { name: "Next stop", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.map((move: any) => [
        move.id,
        move.options.transition,
      ]),
    ),
  ).toEqual([
    ["sweep-1", "fly"],
    ["sweep-3", "fadeout"],
  ]);
  await expectNoQualityCover(page);
  expect(await cameraRotationCalls(page)).toEqual([]);
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("equipment preview dissolves directly to the saved capture and anchor without a native-tag jump", async ({
  page,
}) => {
  const { frame, writes } = await fixture(page);
  const guide = await openGuide(page);
  await guide
    .getByRole("combobox", { name: "Tour type", exact: true })
    .selectOption("equipment");
  await guide
    .getByRole("button", { name: "Tour details", exact: true })
    .click();
  const itinerary = guide.getByRole("list", {
    name: "Tour itinerary",
    exact: true,
  });
  await expect(itinerary.locator("li")).toHaveCount(1);
  await expect(itinerary).toContainText("Microscope");
  await expect(itinerary).not.toContainText("Private equipment");
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.map((move: any) => move.id),
    ),
  ).toEqual(["sweep-3"]);
  expect(
    await page.evaluate(() => (window as any).__testMoves[0].options),
  ).toMatchObject({ transition: "fadeout", transitionTime: 650 });
  expect(
    await page.evaluate(() => (window as any).__testEquipmentMoves || []),
  ).toEqual([]);
  expect(
    await page.evaluate(() => (window as any).__testFitCalls.at(-1).position),
  ).toEqual({ x: 8, y: 5, z: 4 });
  if (
    (await guide
      .getByRole("button", { name: "Tour details", exact: true })
      .getAttribute("aria-expanded")) === "false"
  )
    await guide
      .getByRole("button", { name: "Tour details", exact: true })
      .click();
  await expect(guide).toContainText("Look closely at the microscope");
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("returning from native Dollhouse re-enters the saved stop before resuming its remaining countdown", async ({
  page,
}) => {
  const { frame, writes } = await fixture(page);
  const guide = await openGuide(page);
  const timer = guide.getByRole("timer", {
    name: "Time remaining at this stop",
    exact: true,
  });
  await page.clock.install();
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await page.clock.runFor(3200);
  await expect(timer).toHaveText("0:15");
  await page.evaluate(() => (window as any).__testEmitMode("mode.dollhouse"));
  await expect(guide).toHaveAttribute("data-phase", "paused");
  await page.clock.runFor(6000);
  await expect(timer).toHaveText("0:15");
  await guide.getByRole("button", { name: "Resume tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.map((move: any) => move.id),
    ),
  ).toEqual(["sweep-1", "sweep-1"]);
  await expect(timer).toHaveText("0:15");
  await page.clock.runFor(3000);
  await expect(timer).toHaveText("0:12");
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("closing during a destination dissolve ignores late arrival and restores focus", async ({
  page,
}) => {
  const { launcher, frame, writes } = await fixture(page);
  const guide = await openGuide(page);
  await guide
    .getByRole("combobox", { name: "Tour type", exact: true })
    .selectOption("equipment");
  await page.clock.install();
  await page.evaluate(() => {
    (window as any).__testDelayTourMove = true;
  });
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "traveling");
  await expect(guide.getByRole("timer")).toHaveText("···");
  await expect(tourDuration(guide)).toContainText(/0:00\s*\/\s*0:18/);
  await page.clock.runFor(2000);
  await expect(guide).toHaveAttribute("data-phase", "traveling");
  await expect(guide.getByRole("timer")).toHaveText("···");
  await expect(tourDuration(guide)).toContainText(/0:00\s*\/\s*0:18/);
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBe(1);
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expect(launcher).toBeFocused();
  await page.evaluate(() => (window as any).__testResolveTourMove());
  await page.clock.runFor(30000);
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.map((move: any) => [
        move.id,
        move.options.transition,
      ]),
    ),
  ).toEqual([["sweep-3", "fadeout"]]);
  await expect(guide).toHaveCount(0);
  expect(await cameraRotationCalls(page)).toEqual([]);
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("reduced motion offers instant manual stops and never advances automatically", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { writes } = await fixture(page);
  const guide = await openGuide(page);
  await page.clock.install();
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "paused");
  await guide
    .getByRole("button", { name: "Tour details", exact: true })
    .click();
  await expect(guide).toContainText("Reduced motion is on");
  await page.clock.runFor(60000);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(1);
  expect(await cameraRotationCalls(page)).toEqual([]);
  await guide
    .getByRole("button", { name: "Next stop", exact: true })
    .last()
    .click();
  await expect(guide).toHaveAttribute("data-phase", "paused");
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.map((move: any) => [
        move.id,
        move.options.transition,
      ]),
    ),
  ).toEqual([
    ["sweep-1", "instant"],
    ["sweep-3", "instant"],
  ]);
  expect(await cameraRotationCalls(page)).toEqual([]);
  expect(writes).toEqual([]);
});

for (const [width, height] of [
  [360, 690],
  [844, 390],
] as const) {
  test(`focused tour masks controls and restores the exact shell on exit at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const { frame, launcher, writes } = await fixture(page, {
      pearlArrival: true,
    });
    const originalTabIndex = await frame.getAttribute("tabindex");
    const chrome = page.locator(maskedChromeSelectors.slice(0, 4).join(","));
    const guide = await openGuide(page);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const original = await chrome.evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          right: rect.right,
          y: rect.y,
          width: node.matches(".viewer-contact-dock") ? null : rect.width,
          height: rect.height,
          color: style.color,
          background: style.backgroundColor,
        };
      }),
    );
    await expect(page.locator(".experience-header")).toBeVisible();
    await guide
      .getByRole("button", { name: "Start Tour", exact: true })
      .click();
    await expect(guide).toHaveAttribute("data-phase", "exploring");
    await expectFocusedTour(page, guide);
    await expect(frame).toHaveAttribute("tabindex", "-1");
    const pause = guide.getByRole("button", {
      name: "Pause tour",
      exact: true,
    });
    expect(
      (await pause.boundingBox())!.width,
      "Active playback should use a compact icon button",
    ).toBeLessThanOrEqual(52);
    for (let tab = 0; tab < 12; tab++) {
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate(
          (selectors) =>
            Boolean(document.activeElement?.closest(selectors.join(","))),
          maskedChromeSelectors,
        ),
      ).toBe(false);
    }
    await pause.click();
    await expect(guide).toHaveAttribute("data-phase", "paused");
    await expectFocusedTour(page, guide);
    await guide
      .getByRole("button", { name: "Tour details", exact: true })
      .click();
    await expect(
      guide.getByRole("list", { name: "Tour itinerary", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".experience-header")).toBeHidden();
    await guide
      .getByRole("button", { name: "Tour details", exact: true })
      .click();
    await page.screenshot({
      path: `test-results/tour-focused-${width}x${height}.png`,
    });
    await guide
      .getByRole("button", { name: "Close guided tour", exact: true })
      .click();
    await expect(guide).toHaveCount(0);
    await expect(page.locator("main.experience")).not.toHaveAttribute(
      "data-tour-focused",
      "true",
    );
    await expect(launcher).toBeFocused();
    if (originalTabIndex === null)
      await expect(frame).not.toHaveAttribute("tabindex");
    else await expect(frame).toHaveAttribute("tabindex", originalTabIndex);
    for (const selector of maskedChromeSelectors.slice(0, 4)) {
      await expect(page.locator(selector)).toBeVisible();
      expect(
        await page
          .locator(selector)
          .evaluate((node) => Boolean(node.closest("[inert]"))),
      ).toBe(false);
    }
    const restored = await chrome.evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return {
          right: rect.right,
          y: rect.y,
          width: node.matches(".viewer-contact-dock") ? null : rect.width,
          height: rect.height,
          color: style.color,
          background: style.backgroundColor,
        };
      }),
    );
    expect(restored).toEqual(original);
    await expect(frame).toHaveAttribute("data-preview-retained", "true");
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    expect(writes).toEqual([]);
  });
}

test("tour completion restores controls with full duration visible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  const { frame, writes } = await fixture(page);
  const guide = await openGuide(page);
  await page.clock.install();
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await page.clock.runFor(36500);
  await expect(guide).toHaveAttribute("data-phase", "complete");
  await expect(tourDuration(guide)).toContainText(/0:36\s*\/\s*0:36/);
  await expect(page.locator("main.experience")).not.toHaveAttribute(
    "data-tour-focused",
    "true",
  );
  for (const selector of maskedChromeSelectors.slice(0, 4)) {
    await expect(page.locator(selector)).toBeVisible();
    expect(
      await page
        .locator(selector)
        .evaluate((node) => Boolean(node.closest("[inert]"))),
    ).toBe(false);
  }
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("opening tour details pauses the countdown without revealing surrounding options", async ({
  page,
}) => {
  const { writes } = await fixture(page);
  const guide = await openGuide(page);
  await page.clock.install();
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await page.clock.runFor(3200);
  await guide
    .getByRole("button", { name: "Tour details", exact: true })
    .click();
  await expect(guide).toHaveAttribute("data-phase", "paused");
  await page.clock.runFor(20000);
  await expect(
    guide.getByRole("timer", {
      name: "Time remaining at this stop",
      exact: true,
    }),
  ).toHaveText("0:15");
  await expect(tourDuration(guide)).toContainText(/0:03\s*\/\s*0:36/);
  await expect(page.locator(".experience-header")).toBeHidden();
  expect(writes).toEqual([]);
});

test("focused mobile tour supports doubled accessibility text without clipped controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 690 });
  const { frame, writes } = await fixture(page, { textScale: 2 });
  const guide = await openGuide(page);
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-tour-focused",
    "true",
  );
  const bounds = await guide.boundingBox();
  expect(bounds!.height).toBeLessThanOrEqual(200);
  expect(
    await guide.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  for (const name of [
    "Pause tour",
    "Next stop",
    "Tour details",
    "Close guided tour",
  ]) {
    const button = guide.getByRole("button", { name, exact: true }).last();
    await expect(button).toBeInViewport();
    const target = await button.boundingBox();
    expect(target!.width).toBeGreaterThanOrEqual(44);
    expect(target!.height).toBeGreaterThanOrEqual(44);
  }
  await expect(
    guide.getByRole("timer", {
      name: "Time remaining at this stop",
      exact: true,
    }),
  ).toBeInViewport();
  await expect(tourDuration(guide)).toBeInViewport();
  await page.screenshot({
    path: "test-results/tour-focused-360x690-text200.png",
  });
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("focused mobile tour keeps controls inside portrait and landscape safe areas", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  const { frame, writes } = await fixture(page);
  const experience = page.locator("main.experience");
  await experience.evaluate((node) => {
    node.style.setProperty("--tour-safe-top", "44px");
    node.style.setProperty("--tour-safe-bottom", "34px");
    node.style.setProperty("--tour-safe-left", "0px");
    node.style.setProperty("--tour-safe-right", "0px");
  });
  const guide = await openGuide(page);
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await expect
    .poll(async () => {
      const bounds = await guide.boundingBox();
      return 740 - bounds!.y - bounds!.height;
    })
    .toBeGreaterThanOrEqual(34);
  expect((await guide.boundingBox())!.y).toBeGreaterThanOrEqual(44);
  await expect(
    guide.getByRole("timer", {
      name: "Time remaining at this stop",
      exact: true,
    }),
  ).toBeInViewport();
  await expect(tourDuration(guide)).toBeInViewport();
  await page.screenshot({
    path: "test-results/tour-focused-390x740-safe-area.png",
  });
  await page.setViewportSize({ width: 844, height: 390 });
  await experience.evaluate((node) => {
    node.style.setProperty("--tour-safe-top", "0px");
    node.style.setProperty("--tour-safe-bottom", "21px");
    node.style.setProperty("--tour-safe-left", "44px");
    node.style.setProperty("--tour-safe-right", "44px");
  });
  await expect(guide).toHaveAttribute("data-orientation", "landscape");
  await expect
    .poll(async () => {
      const bounds = await guide.boundingBox();
      return 390 - bounds!.y - bounds!.height;
    })
    .toBeGreaterThanOrEqual(21);
  const landscape = await guide.boundingBox();
  expect(landscape!.x).toBeGreaterThanOrEqual(44);
  expect(landscape!.x + landscape!.width).toBeLessThanOrEqual(844 - 44);
  await expect(
    guide.getByRole("timer", {
      name: "Time remaining at this stop",
      exact: true,
    }),
  ).toBeInViewport();
  await expect(tourDuration(guide)).toBeInViewport();
  await page.screenshot({
    path: "test-results/tour-focused-844x390-safe-area.png",
  });
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("full image quality is preserved across phone and desktop without extra display options", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { writes } = await fixture(page);
  const experience = page.locator("main.experience-redesign-preview");
  await expect(experience).toHaveAttribute("data-image-quality", "high");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.locator(".public-floorplan svg image")).toHaveAttribute(
    "href",
    /\/blueprints\/pearl-l7\.webp$/,
  );
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(experience).toHaveAttribute("data-image-quality", "high");
  await expect(page.locator(".public-floorplan svg image")).toHaveAttribute(
    "href",
    /\/blueprints\/pearl-l7\.webp$/,
  );
  await expect(
    page.getByRole("combobox", { name: "Photo detail", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Preview guide", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".experience-preview-bar")).toHaveCount(0);
  await page.goto("/experience");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect(page).toHaveURL(/\/experience$/);
  await expect(experience).toHaveAttribute("data-image-quality", "high");
  const productionGuide = await openGuide(page);
  await expect(
    productionGuide.getByRole("combobox", { name: "Tour type", exact: true }),
  ).toHaveCount(1);
  await page.goto("/experience?tourPreview=0");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect(page).toHaveURL(/\/experience\?tourPreview=0$/);
  await expect(page.locator(".experience-redesign-preview")).toHaveCount(0);
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Guided tours", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Tour type", exact: true }),
  ).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("data saver preserves final image fidelity while allowing deferred work", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const { writes } = await fixture(page, { saveData: true });
  await expect(
    page.locator("main.experience-redesign-preview"),
  ).toHaveAttribute("data-image-quality", "high");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(page.locator(".public-floorplan svg image")).toHaveAttribute(
    "href",
    /\/blueprints\/pearl-l7\.webp$/,
  );
  await expect(
    page.getByRole("combobox", { name: "Photo detail", exact: true }),
  ).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("compact guide follows the existing light and dark palettes", async ({
  page,
}) => {
  const { frame, writes } = await fixture(page);
  const guide = await openGuide(page);
  for (const theme of ["light", "dark"] as const) {
    if (theme === "dark")
      await page
        .getByRole("button", { name: "Switch to dark mode", exact: true })
        .click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect
      .poll(
        () =>
          guide.evaluate((node) => {
            const reference = document.createElement("span");
            reference.style.backgroundColor = "var(--surface-card)";
            reference.style.color = "var(--text-primary)";
            node.append(reference);
            const palette = getComputedStyle(reference);
            const guideStyle = getComputedStyle(node);
            const result = {
              surface: guideStyle.backgroundColor === palette.backgroundColor,
              text: guideStyle.color === palette.color,
            };
            reference.remove();
            return result;
          }),
        {
          message: `${theme} guide must follow the original palette after the theme transition`,
        },
      )
      .toEqual({ surface: true, text: true });
  }
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("published Pearl phone header keeps Replay Intro and all navigation actions on one row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { frame, writes } = await fixture(page, { pearlArrival: true });
  const header = page.locator(".experience-header");
  const replay = header.getByRole("button", {
    name: "Replay Intro",
    exact: true,
  });
  await expect(replay).toBeVisible();
  await expect(
    header.getByRole("link", { name: "Admin", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/tour-preview-pearl-phone-header.png",
  });
  const headerBounds = await header.boundingBox();
  for (const control of await header
    .locator(
      ".experience-brand, nav button, nav select, .experience-admin-link",
    )
    .all()) {
    if (!(await control.isVisible())) continue;
    const bounds = await control.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(headerBounds!.x);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
      headerBounds!.x + headerBounds!.width + 1,
    );
    expect(bounds!.y).toBeGreaterThanOrEqual(headerBounds!.y);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(
      headerBounds!.y + headerBounds!.height + 1,
    );
  }
  expect(
    await header.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  await replay.click();
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-arrival",
    "true",
  );
  await page.getByRole("button", { name: "Skip Intro", exact: true }).click();
  await expect(page.locator("main.experience")).toHaveAttribute(
    "data-arrival",
    "false",
  );
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

for (const [width, height, layout, orientation] of [
  [360, 690, "phone", "portrait"],
  [390, 740, "phone", "portrait"],
  [412, 780, "phone", "portrait"],
  [390, 844, "phone", "portrait"],
  [844, 390, "phone", "landscape"],
  [768, 1024, "tablet", "portrait"],
  [1024, 768, "tablet", "landscape"],
  [1366, 768, "laptop", "landscape"],
  [1920, 1080, "kiosk", "landscape"],
  [1080, 1920, "kiosk", "portrait"],
] as const) {
  test(`compact tour preserves production layout and palette at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    // Keep the original idle animation from changing contact-dock geometry
    // between the production and preview snapshots.
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { writes } = await fixture(page, {
      preview: false,
      pearlArrival: true,
    });
    const production = await shellSnapshot(page);
    await page.goto("/experience?tourPreview=1");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const frame = page.locator(".viewer-frame > iframe");
    await frame.evaluate((node) =>
      node.setAttribute("data-preview-retained", "true"),
    );
    const preview = await shellSnapshot(page);
    for (const selector of shellSelectors) {
      expect(
        preview[selector],
        `${selector} must preserve production element count`,
      ).toHaveLength(production[selector].length);
      for (let index = 0; index < production[selector].length; index++) {
        const original = production[selector][index];
        const current = preview[selector][index];
        if (!selector.startsWith(".viewer-control-dock"))
          for (const dimension of ["x", "y", "width", "height"] as const)
            expect(
              Math.abs(current[dimension] - original[dimension]),
              `${selector}[${index}] ${dimension} must preserve production alignment`,
            ).toBeLessThanOrEqual(1);
        for (const style of [
          "background",
          "color",
          "border",
          "radius",
          "font",
          "weight",
        ] as const)
          if (!(
            layout === "phone" &&
            selector.startsWith(".viewer-control-dock") &&
            style === "radius"
          ))
            expect(
              current[style],
              `${selector}[${index}] ${style} must preserve production styling`,
            ).toBe(original[style]);
      }
    }
    if (layout !== "phone") {
      const original = production[".viewer-control-dock"][0];
      const current = preview[".viewer-control-dock"][0];
      expect(Math.abs(current.x - original.x)).toBeLessThanOrEqual(1);
      expect(
        Math.abs(current.y + current.height - original.y - original.height),
      ).toBeLessThanOrEqual(1);
      await expect(
        page.locator(".viewer-control-dock .viewer-control-label").first(),
      ).toBeHidden();
    }
    const experience = page.locator("main.experience-redesign-preview");
    await expect(experience).toHaveAttribute("data-device-layout", layout);
    await expect(experience).toHaveAttribute(
      "data-device-orientation",
      orientation,
    );
    await expect(
      page.getByRole("combobox", { name: "Photo detail", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Preview guide", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.locator(
        ".experience-preview-bar, .preview-toolbar-actions, .preview-header-location",
      ),
    ).toHaveCount(0);
    await expect(
      page.getByRole("combobox", { name: "Language", exact: true }),
    ).toBeVisible();
    const guide = await openGuide(page);
    await test.info().attach(`tour-layout-${width}x${height}`, {
      body: JSON.stringify(
        await page.evaluate(() =>
          Object.fromEntries(
            [
              ".tour-preview-player",
              ".experience-header",
              ".experience-explorer > .experience-view-controls",
              ".viewer-control-dock",
              ".viewer-contact-dock",
              ".viewer-footer-surface",
            ].map((selector) => {
              const rect = document
                .querySelector(selector)
                ?.getBoundingClientRect();
              return [
                selector,
                rect
                  ? {
                      x: rect.x,
                      y: rect.y,
                      width: rect.width,
                      height: rect.height,
                    }
                  : null,
              ];
            }),
          ),
        ),
        null,
        2,
      ),
      contentType: "application/json",
    });
    await expect(guide).toHaveAttribute("data-layout", layout);
    await expect(
      guide.getByRole("combobox", { name: "Tour type", exact: true }),
    ).toBeVisible();
    await expect(
      guide.getByRole("combobox", { name: "Tour pace", exact: true }),
    ).toHaveCount(0);
    await expect(
      guide.locator(".tour-preview-selector, .tour-preview-scene"),
    ).toHaveCount(0);
    await expectCompactGuide(page, guide, layout);
    await page.screenshot({
      path: `test-results/tour-preview-${width}x${height}-ready.png`,
    });
    const detailsButton = guide.getByRole("button", {
      name: "Tour details",
      exact: true,
    });
    await expect(detailsButton).toHaveAttribute("aria-expanded", "false");
    await detailsButton.click();
    const itinerary = guide.getByRole("list", {
      name: "Tour itinerary",
      exact: true,
    });
    await expect(itinerary).toBeVisible();
    await expect(itinerary).not.toContainText("Private amenity");
    await expect(itinerary).not.toContainText("Cafe research lab");
    await expect(itinerary.locator("li")).toHaveCount(2);
    await page.screenshot({
      path: `test-results/tour-preview-${width}x${height}-details.png`,
    });
    const details = guide.locator(".tour-preview-details");
    const detailsBounds = await details.boundingBox();
    expect(detailsBounds).not.toBeNull();
    expect(
      detailsBounds!.x,
      "Tour details must stay inside the visible viewport",
    ).toBeGreaterThanOrEqual(0);
    expect(
      detailsBounds!.y,
      "Tour details must not clip above the screen",
    ).toBeGreaterThanOrEqual(0);
    expect(detailsBounds!.x + detailsBounds!.width).toBeLessThanOrEqual(
      width + 1,
    );
    expect(detailsBounds!.y + detailsBounds!.height).toBeLessThanOrEqual(
      height + 1,
    );
    for (const selector of [
      ".experience-header",
      ".experience-explorer > .experience-view-controls",
      ".viewer-control-dock",
      ".viewer-contact-dock",
      ".tour-preview-player",
    ]) {
      const control = await page.locator(selector).boundingBox();
      if (!control) continue;
      const overlapWidth = Math.max(
        0,
        Math.min(
          detailsBounds!.x + detailsBounds!.width,
          control.x + control.width,
        ) - Math.max(detailsBounds!.x, control.x),
      );
      const overlapHeight = Math.max(
        0,
        Math.min(
          detailsBounds!.y + detailsBounds!.height,
          control.y + control.height,
        ) - Math.max(detailsBounds!.y, control.y),
      );
      expect(
        overlapWidth * overlapHeight,
        `Expanded tour details must leave ${selector} usable`,
      ).toBeLessThanOrEqual(1);
    }
    expect(
      await details.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    await detailsButton.click();
    await expect(detailsButton).toHaveAttribute("aria-expanded", "false");
    await guide
      .getByRole("button", { name: "Start Tour", exact: true })
      .click();
    await expect(guide).toHaveAttribute("data-phase", "paused");
    await expectFocusedTour(page, guide);
    await expect(tourDuration(guide)).toContainText(/0:00\s*\/\s*0:36/);
    await page.screenshot({
      path: `test-results/tour-preview-${width}x${height}.png`,
    });
    await expect(
      guide.getByRole("timer", {
        name: "Time remaining at this stop",
        exact: true,
      }),
    ).toBeVisible();
    await expect(guide).toContainText("C-2");
    await expect(guide).toContainText(/1.*2/);
    const viewer = await frame.boundingBox();
    expect(viewer!.width).toBeGreaterThanOrEqual(width - 2);
    expect(viewer!.height).toBeGreaterThan(height / 2);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await expect(frame).toHaveAttribute("data-preview-retained", "true");
    expect(await page.evaluate(() => (window as any).__previewSpeech)).toEqual(
      [],
    );
    expect(writes).toEqual([]);
  });
}

for (const [width, height] of [
  [390, 844],
  [1920, 1080],
] as const) {
  test(`preview visitor search, details, plan, enquiry and accessibility stay usable at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const { frame, writes } = await fixture(page);
    const guide = await openGuide(page);
    await page
      .getByRole("button", { name: "Accessibility", exact: true })
      .click();
    await expect(guide).toHaveCount(0);
    const accessibility = page.getByRole("dialog", {
      name: "Accessibility Center",
      exact: true,
    });
    await expect(accessibility).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(accessibility).toHaveCount(0);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const panel = page.getByLabel("Published spaces", { exact: true });
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: /^Space type\b/ }).click();
    const typeOptions = page.getByRole("dialog", { name: "Space type" });
    await typeOptions.getByRole("checkbox", { name: "Amenities" }).check();
    await typeOptions.getByRole("button", { name: "Close" }).last().click();
    const card = panel.locator('.space-card[data-space-id="cafe"]');
    await expect(card).toBeVisible();
    await card.getByRole("button").click();
    await openSpaceDetailsIfCollapsed(page, "C-2");
    const details = panel.getByRole("region", {
      name: "Details for C-2",
      exact: true,
    });
    await expect(details).toContainText("Discover Cafe");
    expect(
      await panel.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    const panelBounds = await panel.boundingBox();
    const dock = page.locator(".viewer-control-dock");
    const dockBounds = await dock.boundingBox();
    await page.screenshot({
      path: `test-results/tour-preview-visitor-details-${width}.png`,
    });
    if (await dock.isVisible())
      expect(panelBounds!.y + panelBounds!.height).toBeLessThanOrEqual(
        dockBounds!.y + 1,
      );
    else {
      // Mobile details use a bottom sheet while the viewer tools are collapsed.
      await expect(dock).toHaveAttribute("data-mobile-rail", "true");
      await expect(panel).toHaveAttribute("data-mobile-details-sheet", "true");
      expect(panelBounds!.y + panelBounds!.height).toBeLessThanOrEqual(
        height + 1,
      );
    }
    await panel
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await expect(
      page.getByRole("region", { name: "Published 2D FloorPlan", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "2D", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({
      path: `test-results/tour-preview-visitor-plan-${width}.png`,
    });
    const viewButton = page.getByRole("button", { name: "3D", exact: true });
    expect(
      await viewButton.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        const hit = document.elementFromPoint(
          rect.x + rect.width / 2,
          rect.y + rect.height / 2,
        );
        return {
          receivesPointer: hit === node || node.contains(hit),
          blocker: hit?.className,
          button: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },
        };
      }),
    ).toMatchObject({ receivesPointer: true });
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(frame).toBeVisible();
    await expect(frame).toHaveAttribute("data-preview-retained", "true");
    if (width === 390) {
      await openSpaceDetailsIfCollapsed(page, "C-2");
      await details
        .getByRole("button", {
          name: "Ask Craig about this space",
          exact: true,
        })
        .click();
    } else {
      await page
        .getByRole("button", { name: "Ask Craig", exact: true })
        .click();
    }
    const enquiry = page.getByRole("dialog", {
      name: "Ask Craig",
      exact: true,
    });
    await expect(enquiry).toBeVisible();
    await enquiry
      .getByLabel("First Name", { exact: false })
      .fill("Preview Visitor");
    expect(
      await enquiry.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(enquiry).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    expect(writes).toEqual([]);
  });
}

for (const [width, height] of [
  [360, 690],
  [390, 740],
  [844, 390],
] as const) {
  test(`mobile browsing uses reachable right-side icons without covering other controls at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { frame, writes } = await fixture(page, { pearlArrival: true });
    const rail = page.locator(".viewer-control-dock[data-mobile-rail='true']");
    const tools = page.getByRole("button", {
      name: "Open viewer tools",
      exact: true,
    });
    await expect(rail).toBeHidden();
    await tools.click();
    await expect(rail).toBeVisible();
    const railBounds = await page
      .locator(".mobile-viewer-tools-panel")
      .boundingBox();
    expect(railBounds!.width).toBeLessThanOrEqual(64);
    expect(width - railBounds!.x - railBounds!.width).toBeLessThanOrEqual(20);
    expect(railBounds!.x).toBeGreaterThan(width / 2);
    for (const selector of [
      ".experience-header",
      ".experience-explorer > .experience-view-controls",
      ".viewer-contact-dock",
    ]) {
      const control = await page.locator(selector).boundingBox();
      if (!control) continue;
      const overlapWidth = Math.max(
        0,
        Math.min(railBounds!.x + railBounds!.width, control.x + control.width) -
          Math.max(railBounds!.x, control.x),
      );
      const overlapHeight = Math.max(
        0,
        Math.min(
          railBounds!.y + railBounds!.height,
          control.y + control.height,
        ) - Math.max(railBounds!.y, control.y),
      );
      expect(
        overlapWidth * overlapHeight,
        `Icon rail must leave ${selector} usable`,
      ).toBeLessThanOrEqual(1);
    }
    const names = [
      "Dollhouse",
      "Walkthrough",
      "View Floor Plan",
      "Accessibility",
      "Guided tours",
      "Open Full View",
    ];
    const buttonPositions = await rail.locator("button").evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x, y: rect.y };
      }),
    );
    for (let index = 1; index < buttonPositions.length; index++) {
      expect(
        Math.abs(buttonPositions[index].x - buttonPositions[0].x),
      ).toBeLessThanOrEqual(1);
      expect(
        buttonPositions[index].y - buttonPositions[index - 1].y,
      ).toBeGreaterThanOrEqual(44);
    }
    for (const name of names) {
      const button = rail.getByRole("button", { name, exact: true });
      await expect(button).toHaveAccessibleName(name);
      await expect(button).not.toHaveAttribute("title");
      await expect(button.locator(".viewer-control-label")).toBeHidden();
      const bounds = await button.boundingBox();
      expect(bounds!.width).toBeGreaterThanOrEqual(44);
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport({ ratio: 0.95 });
    }
    await rail.getByRole("button", { name: "Dollhouse", exact: true }).click();
    await expect(
      rail.getByRole("button", { name: "Dollhouse", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await rail
      .getByRole("button", { name: "Walkthrough", exact: true })
      .click();
    await expect(
      rail.getByRole("button", { name: "Walkthrough", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await rail
      .getByRole("button", { name: "View Floor Plan", exact: true })
      .click();
    await expect(
      page.getByRole("region", { name: "Published 2D FloorPlan", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "2D", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(frame).toHaveAttribute("data-preview-retained", "true");
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(rail).toBeVisible();
    await rail
      .getByRole("button", { name: "Walkthrough", exact: true })
      .click();
    await rail
      .getByRole("button", { name: "Accessibility", exact: true })
      .click();
    const accessibility = page.getByRole("dialog", {
      name: "Accessibility Center",
      exact: true,
    });
    await expect(accessibility).toBeVisible();
    await accessibility
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await expect(accessibility).toHaveCount(0);
    await rail
      .getByRole("button", { name: "Dollhouse", exact: true })
      .scrollIntoViewIfNeeded();
    await page.screenshot({
      path: `test-results/mobile-icon-rail-${width}x${height}.png`,
    });
    const guide = await openGuide(page);
    await expectCompactGuide(page, guide, "phone");
    await guide
      .getByRole("button", { name: "Start Tour", exact: true })
      .click();
    await expect(guide).toHaveAttribute("data-phase", "paused");
    await expectFocusedTour(page, guide);
    await expect(rail).toBeHidden();
    await guide
      .getByRole("button", { name: "Close guided tour", exact: true })
      .click();
    await expect(rail).toBeVisible();
    await expect(frame).toHaveAttribute("data-preview-retained", "true");
    expect(writes).toEqual([]);
  });
}

test("equipment tour identifies only the arrived object and updates its marker through pause, navigation and rotation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const { frame, writes } = await fixture(page, { secondEquipment: true });
  const guide = await openGuide(page);
  await guide
    .getByRole("combobox", { name: "Tour type", exact: true })
    .selectOption("equipment");
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  const indication = page.locator(".tour-equipment-indicator");
  const anchor = indication.locator(".tour-equipment-anchor");
  await expect(indication).toHaveCount(1);
  await expect(indication).toHaveAttribute("data-equipment-id", "microscope");
  await expect(indication).toContainText("Selected Equipment");
  await expect(indication).toContainText("Microscope");
  await expect(indication).not.toContainText("Private equipment");
  await expect(indication).not.toContainText("Vortex Mixer");
  for (const layer of await page
    .locator(".equipment-marker-layer, .equipment-info-card")
    .all())
    await expect(layer).toBeHidden();
  const frameBounds = await frame.boundingBox();
  await expect
    .poll(
      async () => {
        const bounds = await anchor.boundingBox();
        return bounds
          ? Math.abs(bounds.x + bounds.width / 2 - frameBounds!.x - 200) +
              Math.abs(bounds.y + bounds.height / 2 - frameBounds!.y - 220)
          : Infinity;
      },
      {
        message:
          "Indication must point at the SDK world projection, not a fixed screen center",
      },
    )
    .toBeLessThanOrEqual(2);
  await guide.getByRole("button", { name: "Pause tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "paused");
  await expect(indication).toHaveAttribute("data-equipment-id", "microscope");
  await page.evaluate(() => (window as any).__testProject(280, 250));
  await expect
    .poll(async () => {
      const bounds = await anchor.boundingBox();
      return bounds
        ? Math.abs(bounds.x + bounds.width / 2 - frameBounds!.x - 280) +
            Math.abs(bounds.y + bounds.height / 2 - frameBounds!.y - 250)
        : Infinity;
    })
    .toBeLessThanOrEqual(2);
  await page.setViewportSize({ width: 390, height: 740 });
  await expect(guide).toHaveAttribute("data-layout", "phone");
  const mobileFrame = await frame.boundingBox();
  await page.evaluate(() => (window as any).__testProject(180, 250));
  await expect
    .poll(async () => {
      const bounds = await anchor.boundingBox();
      return bounds
        ? Math.abs(bounds.x + bounds.width / 2 - mobileFrame!.x - 180) +
            Math.abs(bounds.y + bounds.height / 2 - mobileFrame!.y - 250)
        : Infinity;
    })
    .toBeLessThanOrEqual(2);
  await page.screenshot({
    path: "test-results/equipment-tour-mobile-arrived.png",
  });
  await page.evaluate(() => ((window as any).__testDelayEquipmentPose = true));
  await guide.getByRole("button", { name: "Next stop", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "traveling");
  await expect(indication).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean((window as any).__testPendingEquipmentDestination),
      ),
    )
    .toBe(true);
  // Release the pending provider move with its requested heading as well as
  // its position; connected travel may still have another native point ahead.
  await page.evaluate(() => (window as any).__testResolveEquipmentPose());
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await expect(indication).toHaveAttribute("data-equipment-id", "vortex-mixer");
  await expect(indication).toContainText("Vortex Mixer");
  await expect(indication).not.toContainText("Microscope");
  await guide
    .getByRole("button", { name: "Previous stop", exact: true })
    .click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await expect(indication).toHaveAttribute("data-equipment-id", "microscope");
  await guide.getByRole("button", { name: "Pause tour", exact: true }).click();
  await expect(indication).toHaveAttribute("data-equipment-id", "microscope");
  await page.evaluate(() => (window as any).__testEmitMode("mode.dollhouse"));
  await expect(indication).toHaveCount(0);
  await guide.getByRole("button", { name: "Resume tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await expect(indication).toHaveAttribute("data-equipment-id", "microscope");
  await guide
    .getByRole("button", { name: "Close guided tour", exact: true })
    .click();
  await expect(indication).toHaveCount(0);
  for (const layer of await page.locator(".equipment-marker-layer").all())
    await expect(layer).toBeVisible();
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
  expect(
    await page.evaluate(() => (window as any).__testEquipmentMoves || []),
  ).toEqual([]);
  expect(writes).toEqual([]);
});

test("equipment tour never invents a centered marker for offscreen or behind-camera equipment", async ({
  page,
}) => {
  const { frame, writes } = await fixture(page);
  const guide = await openGuide(page);
  await guide
    .getByRole("combobox", { name: "Tour type", exact: true })
    .selectOption("equipment");
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await guide.getByRole("button", { name: "Pause tour", exact: true }).click();
  const indication = page.locator(".tour-equipment-indicator");
  await expect(indication).toHaveAttribute("data-equipment-id", "microscope");
  await page.evaluate(() => (window as any).__testProject(-100, 220));
  await expect(indication).toHaveCount(0);
  await expect(guide).toContainText("Microscope");
  await page.evaluate(() => {
    (window as any).__testProjection = { x: 200, y: 220, z: -0.5 };
    (window as any).__testFixedProjection = true;
    (window as any).__testCamera({});
  });
  await expect(indication).toHaveCount(0);
  await page.evaluate(
    (y) => (window as any).__testProject(100, y),
    page.viewportSize()!.height - 25,
  );
  await expect(indication).toHaveCount(0);
  await page.evaluate(() => (window as any).__testProject(200, 220));
  await expect(indication).toHaveAttribute("data-equipment-id", "microscope");
  await page.screenshot({
    path: "test-results/equipment-tour-desktop-arrived.png",
  });
  await guide
    .getByRole("button", { name: "Close guided tour", exact: true })
    .click();
  await expect(indication).toHaveCount(0);
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

test("manually selecting a native equipment pin pauses the guide and resumes at its confirmed stop", async ({
  page,
}) => {
  await page.clock.install();
  const { frame, writes } = await fixture(page);
  const guide = await openGuide(page);
  await guide
    .getByRole("combobox", { name: "Tour type", exact: true })
    .selectOption("equipment");
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await page.clock.runFor(3200);
  const timer = guide.getByRole("timer", {
    name: "Time remaining at this stop",
    exact: true,
  });
  const duration = guide.getByRole("group", {
    name: "Tour duration",
    exact: true,
  });
  await page.evaluate(() =>
    (window as any).__testEmitClick("native-microscope"),
  );
  await expect(guide).toHaveAttribute("data-phase", "paused");
  await expect(page.locator(".tour-equipment-indicator")).toHaveCount(0);
  const pausedTimer = await timer.textContent();
  const pausedDuration = await duration.textContent();
  await page.clock.runFor(3000);
  await expect(timer).toHaveText(pausedTimer!);
  await expect(duration).toHaveText(pausedDuration!);
  await expect(
    guide.getByRole("button", { name: "Resume tour", exact: true }),
  ).toBeEnabled();
  await guide.getByRole("button", { name: "Resume tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await expect(page.locator(".tour-equipment-indicator")).toHaveAttribute(
    "data-equipment-id",
    "microscope",
  );
  await expect(timer).toHaveText(pausedTimer!);
  await page.clock.runFor(2000);
  await expect(timer).not.toHaveText(pausedTimer!);
  await expect(frame).toHaveAttribute("data-preview-retained", "true");
  expect(writes).toEqual([]);
});

for (const viewport of [
  { name: "mobile", width: 390, height: 844 },
  { name: "tablet", width: 834, height: 1112 },
  { name: "desktop", width: 1440, height: 900 },
  { name: "kiosk", width: 1920, height: 1080 },
]) {
  test(`draft preview provides female and male speech in all seven languages without device voices on ${viewport.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    const requests: { text: string; language: string; profile: string }[] = [];
    await page.route("**/__guided-tour-speech/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/status"))
        return route.fulfill({ json: { available: true } });
      if (path.endsWith("/synthesize")) {
        const body = route.request().postDataJSON();
        requests.push(body);
        return route.fulfill({
          json: {
            url: `/__guided-tour-speech/audio/${String(requests.length).padStart(64, "0")}.mp3`,
            durationMs: 1000,
            captions: [{ startMs: 0, endMs: 1000, text: body.text }],
          },
        });
      }
      return route.fulfill({ status: 404 });
    });
    await page.addInitScript(() => {
      window.speechSynthesis.getVoices = () => [];
      (window as any).__generatedSpeechPlays = [];
      (window as any).__generatedSpeechEnds = [];
      (window as any).__generatedSpeechOverlaps = 0;
      (window as any).__holdGeneratedSpeech = false;
      const active = new Set<object>();
      (window as any).__activeGeneratedSpeech = () => active.size;
      Object.defineProperty(window, "Audio", {
        configurable: true,
        value: class extends EventTarget {
          src: string;
          preload = "";
          currentTime = 0;
          duration = 1;
          volume = 1;
          muted = false;
          paused = true;
          onended: ((event: Event) => void) | null = null;
          onerror: ((event: Event) => void) | null = null;
          onplay: ((event: Event) => void) | null = null;
          onloadedmetadata: ((event: Event) => void) | null = null;
          ontimeupdate: ((event: Event) => void) | null = null;
          private timer: number | undefined;
          constructor(src = "") {
            super();
            this.src = src;
          }
          async play() {
            this.paused = false;
            active.add(this);
            if (active.size > 1) (window as any).__generatedSpeechOverlaps++;
            (window as any).__generatedSpeechPlays.push(this.src);
            this.onplay?.(new Event("play"));
            this.dispatchEvent(new Event("play"));
            this.onloadedmetadata?.(new Event("loadedmetadata"));
            this.dispatchEvent(new Event("loadedmetadata"));
            this.currentTime = 0.05;
            this.ontimeupdate?.(new Event("timeupdate"));
            this.dispatchEvent(new Event("timeupdate"));
            if ((window as any).__holdGeneratedSpeech) return;
            this.timer = window.setTimeout(() => {
              this.currentTime = 1;
              this.paused = true;
              active.delete(this);
              (window as any).__generatedSpeechEnds.push(this.src);
              this.ontimeupdate?.(new Event("timeupdate"));
              this.dispatchEvent(new Event("timeupdate"));
              this.onended?.(new Event("ended"));
              this.dispatchEvent(new Event("ended"));
            }, 100);
          }
          pause() {
            this.paused = true;
            active.delete(this);
            window.clearTimeout(this.timer);
          }
          removeAttribute(name: string) {
            if (name === "src") this.src = "";
          }
          load() {}
        },
      });
    });
    await fixture(page, { narrated: true, reviewedNarrated: true });
    const tools = page.getByRole("button", {
      name: "Open viewer tools",
      exact: true,
    });
    if (await tools.isVisible()) await tools.click();
    await page
      .getByRole("button", { name: "Guided tours", exact: true })
      .click();
    const guide = page.locator(".narrated-tour-player");
    const language = guide
      .locator(".narrated-tour-options > label select")
      .first();
    const voice = guide.locator(".tour-voice-settings select");
    const sample = guide.locator(".tour-voice-settings button");
    const locales = [
      ["en", "en-US"],
      ["es", "es-US"],
      ["fr", "fr-FR"],
      ["ar", "ar"],
      ["zh-CN", "zh-CN"],
      ["ja", "ja-JP"],
      ["pt", "pt-BR"],
    ];
    let count = 0;
    for (const [uiLanguage, locale] of locales) {
      await language.selectOption(uiLanguage);
      await expect(voice.getByRole("option")).toHaveCount(2);
      for (const profile of ["female", "male"]) {
        await expect(voice.locator(`option[value="${profile}"]`)).toBeEnabled();
        await voice.selectOption(profile);
        await sample.click();
        count++;
        await expect.poll(() => requests.length).toBe(count);
        expect(requests.at(-1)).toMatchObject({ language: locale, profile });
        expect(requests.at(-1)?.text.trim().length).toBeGreaterThan(10);
        await expect
          .poll(() =>
            page.evaluate(() => (window as any).__generatedSpeechEnds.length),
          )
          .toBe(count);
      }
    }
    await language.selectOption("ar");
    await voice.selectOption("female");
    const arabicOpening = requests.find(
      (request) => request.language === "ar" && request.profile === "female",
    )!.text;
    await page.evaluate(() => {
      (window as any).__holdGeneratedSpeech = true;
    });
    await guide.locator(".narrated-tour-controls > .button.primary").click();
    await expect(guide).toHaveAttribute("data-phase", "narrating");
    await expect(guide.locator(".narrated-tour-caption")).toHaveText(
      arabicOpening,
    );
    await guide.locator(".narrated-tour-controls > .button.primary").click();
    await expect(guide).toHaveAttribute("data-phase", "paused");
    expect(
      await page.evaluate(() => (window as any).__activeGeneratedSpeech()),
    ).toBe(0);
    await guide.locator(".narrated-tour-controls > .button.primary").click();
    await expect(guide).toHaveAttribute("data-phase", "narrating");
    expect(
      await page.evaluate(() => (window as any).__activeGeneratedSpeech()),
    ).toBe(1);
    const expandControls = guide.getByRole("button", {
      name: "إظهار أدوات الجولة",
      exact: true,
    });
    if (await expandControls.isVisible()) await expandControls.click();
    await guide
      .getByRole("button", { name: "إعادة المحطة الحالية", exact: true })
      .click();
    await expect(guide).toHaveAttribute("data-phase", "narrating");
    await expect(guide.locator(".narrated-tour-caption")).toHaveText(
      arabicOpening,
    );
    await page.evaluate(() => {
      (window as any).__holdGeneratedSpeech = false;
    });
    await guide
      .getByRole("button", { name: "المحطة التالية", exact: true })
      .click();
    await expect(guide).toHaveAttribute("data-phase", "narrating");
    await expect(guide.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "2",
    );
    // The first stop reuses the full Arabic female clip created by its sample.
    expect(requests.slice(count)).toHaveLength(15);
    for (const request of requests.slice(count))
      expect(request).toMatchObject({ language: "ar", profile: "female" });
    expect(requests.slice(count).map((request) => request.text)).toEqual(
      DRAFT_TOUR_STOPS.slice(1).map((stop) => stop.scripts.ar),
    );
    expect(await page.evaluate(() => (window as any).__previewSpeech)).toEqual(
      [],
    );
    expect(
      await page.evaluate(() => (window as any).__generatedSpeechOverlaps),
    ).toBe(0);
    await guide.locator(".narrated-tour-close").click();
    await expect(guide).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as any).__activeGeneratedSpeech()),
    ).toBe(0);
  });
}
