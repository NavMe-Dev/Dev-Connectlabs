import { test, expect, type Page } from "@playwright/test";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";
import { mockMatterport } from "./fixtures/matterport";

// Exercise real WebGL through the local Chrome Metal backend.
test.use({
  launchOptions: {
    channel: "chrome",
    args: ["--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"],
  },
});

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
      id: "l12",
      building_id: PEARL_BUILDING_ID,
      floor_id: "f7",
      office_number: "L-12",
      name: "Small Lab",
      type: "Small Lab",
      category: "Lab",
      published_status: "Available",
      photos: [],
    },
  ],
  markers: [],
  room_viewpoints: [],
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
  polygons: [],
  equipment: [],
  building_experiences: [],
};

async function setup(
  page: Page,
  delayed = false,
  liveMap = false,
  liveSdk = false,
  playIntro = true,
  publishedGate?: Promise<void>,
) {
  if (!liveSdk) await mockMatterport(page);
  if (delayed)
    await page.addInitScript(() => {
      Object.assign(window, { __testDelaySdk: true });
    });
  await page.route(
    "**/rest/v1/rpc/spatial_public_experience",
    async (route) => {
      await publishedGate;
      await route.fulfill({ json: published });
    },
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  // Deterministic map data, real MapLibre renderer/camera; external tile service
  // health is checked separately, not inferred from this fixture.
  if (!liveMap)
    await page.route("https://tiles.openfreemap.org/styles/liberty", (route) =>
      route.fulfill({
        json: {
          version: 8,
          sources: {
            empty: {
              type: "geojson",
              data: { type: "FeatureCollection", features: [] },
            },
          },
          layers: [
            {
              id: "background",
              type: "background",
              paint: { "background-color": "#d5dce0" },
            },
            {
              id: "buildings",
              type: "fill-extrusion",
              source: "empty",
              paint: { "fill-extrusion-height": 0 },
            },
          ],
        },
      }),
    );
  await page.goto("/experience");
  // The cinematic is an explicit choice. Initial visits now open reception
  // immediately while the same live viewer connects in the background.
  if (playIntro) {
    await page
      .locator(".reception-home")
      .getByRole("button", { name: "Explore the 3D Space", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Replay Intro", exact: true })
      .click();
  }
}

for (const [width, height] of [
  [390, 844],
  [1440, 900],
]) {
  test(`reception is visible before data and the live viewer loads behind it at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height });
    let release!: () => void;
    const publishedGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      await setup(page, true, false, false, false, publishedGate);
      const reception = page.locator(".reception-backdrop img");
      await expect(reception).toBeVisible();
      await expect
        .poll(() =>
          reception.evaluate(
            (image: HTMLImageElement) => image.complete && image.naturalHeight,
          ),
        )
        .toBe(941);
      await reception.evaluate((image: HTMLImageElement) => image.decode());
      await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
      await expect(page.locator(".viewer-frame > iframe")).toHaveCount(0);
      const status = page.getByText("Loading published building…", {
        exact: true,
      });
      await expect(status).toHaveClass("sr-only");
      await expect(status).toHaveCSS("clip", "rect(0px, 0px, 0px, 0px)");
      await expect(
        page.getByRole("link", { name: "Admin", exact: true }),
      ).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath("reception-data-loading.png"),
      });
      release();

      const frame = page.locator(".viewer-frame > iframe");
      await expect(frame).toHaveCount(1);
      await frame.evaluate((element) =>
        element.setAttribute("data-reception-startup", "retained"),
      );
      const home = page.locator(".reception-home");
      await expect(home).toBeVisible();
      await expect(
        home.getByRole("heading", { name: "Connect Labs by Wexford" }),
      ).toBeVisible();
      await expect(
        home.getByRole("button", { name: "View Available Spaces" }),
      ).toBeEnabled();
      await home
        .getByRole("button", { name: "Explore the 3D Space", exact: true })
        .click();
      const cover = page.locator(
        '.viewer-presentation-cover[data-state="preparing"]',
      );
      await expect(cover.locator(".reception-backdrop img")).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Replay Intro", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Search spaces", exact: true }),
      ).toBeVisible();
      await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
      await page.getByRole("button", { name: "2D", exact: true }).click();
      await expect(page.locator(".public-floorplan")).toBeVisible();
      await page.getByRole("button", { name: "3D", exact: true }).click();
      await expect(frame).toHaveAttribute("data-reception-startup", "retained");
      await expect(cover).toBeVisible();
      await page.evaluate(() => (window as any).__testResolveSdk());
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
      );
      await expect(cover).toHaveCount(0);
      await expect(frame).toHaveAttribute("data-reception-startup", "retained");
      expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
        1,
      );
    } finally {
      release();
    }
  });
}

for (const [width, height] of [
  [390, 844],
  [1440, 900],
]) {
  test(`homepage retains the reception and masks provider loading at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height });
    await setup(page, true, false, false, false);
    const home = page.locator(".reception-home");
    const frame = page.locator(".viewer-frame > iframe");
    await expect(home).toBeVisible();
    await expect(
      home.getByRole("button", { name: "Explore the 3D Space", exact: true }),
    ).toBeEnabled();
    await expect(
      home.getByRole("button", { name: "View Available Spaces" }),
    ).toBeEnabled();
    await expect(
      page.getByRole("button", { name: "Replay Intro" }),
    ).toHaveCount(0);
    await expect(frame).toHaveCount(1);
    await frame.evaluate((element) =>
      element.setAttribute("data-home-frame", "retained"),
    );
    const provider = page
      .frames()
      .find((candidate) =>
        candidate.url().startsWith("https://my.matterport.com/"),
      )!;
    await provider.evaluate(() => {
      document.body.textContent = "Powered by Matterport";
      document.body.style.background = "magenta";
    });
    expect(
      await page.evaluate(() =>
        Boolean(
          document
            .elementFromPoint(innerWidth / 2, innerHeight / 2)
            ?.closest(".reception-home"),
        ),
      ),
    ).toBe(true);
    await page.waitForFunction(
      () => typeof (window as any).__testResolveSdk === "function",
    );
    await page.evaluate(() => (window as any).__testResolveSdk());
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await expect(home).toBeVisible();
    await expect(
      home.getByText("Your space is ready to explore.", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".experience-view-controls")).toBeHidden();
    await page.screenshot({
      path: testInfo.outputPath("reception-home-ready.png"),
    });
    await page.getByRole("button", { name: "Ask Craig", exact: true }).click();
    const enquiry = page.getByRole("dialog", { name: "Ask Craig" });
    await expect(enquiry).toBeVisible();
    await enquiry.getByRole("button", { name: "Close", exact: true }).click();
    await expect(home).toBeVisible();
    await provider.evaluate(() => {
      document.body.textContent = "Live photographic walkthrough";
      document.body.style.background = "";
    });
    await home
      .getByRole("button", { name: "Explore the 3D Space", exact: true })
      .click();
    await expect(home).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Search spaces", exact: true }),
    ).toBeVisible();
    await expect(frame).toHaveAttribute("data-home-frame", "retained");
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
  });

  test(`homepage opens available spaces before the 3D connection at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await setup(page, true, false, false, false);
    const frame = page.locator(".viewer-frame > iframe");
    await expect(frame).toHaveCount(1);
    await frame.evaluate((element) =>
      element.setAttribute("data-home-frame", "retained"),
    );
    await page
      .locator(".reception-home")
      .getByRole("button", { name: "View Available Spaces" })
      .click();
    const spaces = page.getByRole("complementary", {
      name: "Published spaces",
    });
    await expect(spaces).toBeVisible();
    await expect(
      spaces.getByRole("combobox", { name: "Occupancy status" }),
    ).toHaveValue("Available");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "Connecting SDK…",
    );
    await expect(frame).toHaveAttribute("data-home-frame", "retained");
    await page.waitForFunction(
      () => typeof (window as any).__testResolveSdk === "function",
    );
    await page.evaluate(() => (window as any).__testResolveSdk());
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await expect(spaces).toBeVisible();
    await expect(page.locator(".reception-home")).toHaveCount(0);
  });
}

test("live Matterport readiness after direct entry", async ({ page }) => {
  test.skip(
    !process.env.CINEMATIC_LIVE_SDK,
    "Opt-in provider check; requires live model/SDK access.",
  );
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page, false, false, true, false);
  try {
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
      { timeout: 50_000 },
    );
    await expect(
      page.getByRole("button", { name: "Walkthrough", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
  } finally {
    await page.screenshot({
      path: "docs/cinematic-screenshots/live-matterport-check.png",
    });
  }
});

test("Skip keeps the viewer covered until the photographic camera reaches its enabled scan point", async ({
  page,
}) => {
  await setup(page, true);
  const frame = page.locator(".viewer-frame > iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-panorama-frame", "original"),
  );
  await page.getByRole("button", { name: "Skip Intro", exact: true }).click();
  await page.evaluate(() => {
    const fixture = window as any;
    fixture.__testCamera({ position: { x: 100, y: 5, z: 6 } });
    fixture.__testResolveSdk();
  });
  const cover = page.locator(
    '.viewer-presentation-cover[data-state="preparing"]',
  );
  await expect(cover).toBeVisible();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "Connecting SDK…",
  );
  await page.evaluate(() =>
    (window as any).__testCamera({ position: { x: 4, y: 5, z: 6 } }),
  );
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect(cover).toHaveCount(0);
  await expect(frame).toHaveAttribute("data-panorama-frame", "original");
});

test("early Skip Intro defers floor plan media while reception remains available", async ({
  page,
}) => {
  const assets: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() !== "image") return;
    const name = new URL(request.url()).pathname.split("/").at(-1) || "";
    if (/^pearl-l7\.webp/.test(name)) assets.push(name);
  });
  await page.clock.install();
  await setup(page);
  const intro = page.locator(".cinematic-arrival");
  await expect(intro).toHaveAttribute("data-scene", "globe");
  await page.getByRole("button", { name: "Skip Intro", exact: true }).click();
  await expect(intro).toHaveCount(0);
  await page.clock.runFor(4_000);
  expect(assets).toEqual([]);
  const plan = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/pearl-l7.webp"),
  );
  await page.getByRole("button", { name: "2D", exact: true }).click();
  expect((await plan).ok()).toBe(true);
  expect(assets).toContain("pearl-l7.webp");
});

for (const [width, height] of [
  [390, 844],
  [375, 812],
  [768, 1024],
  [1440, 900],
]) {
  test(`cinematic entry and replay preserve one viewer at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await setup(page);
    const intro = page.getByRole("region", {
      name: "ConnectLabs introduction",
    });
    await expect(intro).toHaveAttribute("data-scene", "globe");
    await page.getByRole("button", { name: "Pause Animation" }).click();
    await expect(
      page.getByRole("button", { name: "Resume Animation" }),
    ).toBeVisible();
    await expect(page.locator(".arrival-earth canvas")).toBeVisible();
    const frame = page.locator("iframe");
    await expect(frame).toHaveCount(1);
    await frame.evaluate((element) =>
      element.setAttribute("data-identity", "original"),
    );
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (window as unknown as { __testConnections: number })
              .__testConnections,
        ),
      )
      .toBe(1);
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __testModes: string[] }).__testModes,
        ),
      )
      .toContain("mode.inside");
    await page.screenshot({
      path: `docs/cinematic-screenshots/globe-${width}.png`,
    });
    const geometry = await page.evaluate(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      height: innerHeight,
      documentHeight: document.documentElement.scrollHeight,
    }));
    expect(geometry.document).toBeLessThanOrEqual(geometry.viewport);
    expect(geometry.documentHeight).toBeLessThanOrEqual(geometry.height);
    await page.getByRole("button", { name: "Skip Intro" }).click();
    await expect(intro).toHaveCount(0);
    await expect(frame).toHaveAttribute("data-identity", "original");
    for (const control of [
      page.getByRole("button", { name: "Replay Intro", exact: true }),
      page.getByRole("link", { name: "Admin", exact: true }),
    ]) {
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    await page.screenshot({
      path: `docs/cinematic-release-verification/controls-${width}.png`,
    });
    await page.getByRole("button", { name: "Replay Intro" }).click();
    await expect(intro).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(intro).toHaveCount(0);
    await expect(frame).toHaveAttribute("data-identity", "original");
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { __testConnections: number })
            .__testConnections,
      ),
    ).toBe(1);
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Replay Intro" }),
    ).toBeVisible();
    await expect(intro).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Back to Building", exact: true }),
    ).toHaveCount(0);
    for (const name of ["Replay Intro"]) {
      const box = await page
        .getByRole("button", { name, exact: true })
        .boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
  });
}

test("all stages finish in 15 seconds; reception appears while SDK readiness stays explicit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.install();
  await setup(page, true);
  const intro = page.locator(".cinematic-arrival");
  await expect(intro).toHaveAttribute("data-scene", "globe");
  await expect(page.locator(".arrival-floorplan")).toHaveAttribute(
    "data-ready",
    "false",
  );
  await page.clock.runFor(3100);
  await expect(intro).toHaveAttribute("data-scene", "charlotte");
  await page.clock.runFor(3000);
  await expect(intro).toHaveAttribute("data-scene", "city");
  await page.getByRole("button", { name: "Pause Animation" }).click();
  const value = await page.locator("progress").getAttribute("value");
  await page.clock.runFor(3000);
  expect(await page.locator("progress").getAttribute("value")).toBe(value);
  await page.getByRole("button", { name: "Resume Animation" }).click();
  await page.clock.runFor(3000);
  await expect(intro).toHaveAttribute("data-scene", "building");
  await page.clock.runFor(2200);
  await expect(intro).toHaveAttribute("data-scene", "floorplan");
  await expect(page.locator(".arrival-floorplan")).toHaveAttribute(
    "data-ready",
    "true",
  );
  await page.getByRole("button", { name: "Pause Animation" }).click();
  const planStyle = await page
    .locator(".arrival-floorplan")
    .getAttribute("style");
  await page.clock.runFor(1000);
  expect(await page.locator(".arrival-floorplan").getAttribute("style")).toBe(
    planStyle,
  );
  await page.getByRole("button", { name: "Resume Animation" }).click();
  await page.clock.runFor(2100);
  await expect(intro).toHaveAttribute("data-scene", "matterport");
  await expect(intro).toHaveAttribute("data-reception-visible", "true");
  await page.clock.runFor(3000);
  await expect(intro).toHaveAttribute("data-scene", "complete");
  await expect(
    page.getByText("Preparing your 3D experience…", { exact: true }),
  ).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { __testResolveSdk: () => void }).__testResolveSdk(),
  );
  await expect(intro).toHaveAttribute("data-reception-visible", "true");
  await page.getByRole("button", { name: "View Available Spaces" }).click();
  await expect(
    page.getByRole("complementary", { name: "Published spaces" }),
  ).toBeVisible();
  await expect(page.getByText("L-12", { exact: true }).first()).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __testConnections: number }).__testConnections,
    ),
  ).toBe(1);
});

test("reduced motion opens reception directly and failed explicit playback permits entry", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await setup(page, false, false, false, false);
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  await expect(page.locator(".arrival-renderer")).toHaveCount(0);
  await expect(page.locator(".reception-home")).toBeVisible();
  await page
    .locator(".reception-home")
    .getByRole("button", { name: "Explore the 3D Space", exact: true })
    .click();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.route("**/cinematic/earth.jpg", (route) => route.abort());
  await page.getByRole("button", { name: "Replay Intro" }).click();
  await expect(
    page.getByText(
      "The introduction could not load. You can enter the 3D experience directly.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Explore the 3D Space" }).click();
  await expect(page.locator(".cinematic-arrival")).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __testConnections: number }).__testConnections,
    ),
  ).toBe(1);
});

for (const [width, height] of [
  [390, 844],
  [1440, 900],
]) {
  test(`live Pearl orbit and floor handoff at ${width}px`, async ({ page }) => {
    test.skip(
      !process.env.CINEMATIC_LIVE_MAP,
      "Opt-in external map service check; SDK/data remain isolated fixtures.",
    );
    await page.setViewportSize({ width, height });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await setup(page, false, true);
    await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
      "data-scene",
      "city",
      { timeout: 12_000 },
    );
    await page.waitForFunction(
      () => (document.querySelector("progress")?.value || 0) >= 8400,
    );
    await page.getByRole("button", { name: "Pause Animation" }).click();
    await expect(page.locator("[data-map-ready=true]")).toHaveCount(1, {
      timeout: 15_000,
    });
    await expect(
      page.getByRole("button", { name: "Retry introduction" }),
    ).toHaveCount(0);
    await page.screenshot({
      path: `docs/cinematic-screenshots/live-map-${width}.png`,
    });
    await page.getByRole("button", { name: "Resume Animation" }).click();
    await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
      "data-scene",
      "building",
    );
    await page.getByRole("button", { name: "Pause Animation" }).click();
    await expect(page.locator(".arrival-map")).toHaveCSS("opacity", "1");
    await expect(
      page.locator('.arrival-pearl-pin[data-floor-selected="true"]'),
    ).toHaveText("Pearl - Floor 7 - Connect Labs Charlotte");
    await expect(page.locator(".arrival-building")).toHaveCount(0);
    await expect(page.locator(".arrival-floor-label")).toHaveText("Floor 7");
    await page.screenshot({
      path: `docs/cinematic-screenshots/pearl-orbit-${width}.png`,
    });
    await page.getByRole("button", { name: "Resume Animation" }).click();
    await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
      "data-scene",
      "floorplan",
    );
    await page.waitForFunction(
      () => (document.querySelector("progress")?.value || 0) >= 11300,
    );
    await page.getByRole("button", { name: "Pause Animation" }).click();
    const plan = page.locator(".arrival-floorplan");
    await expect(plan).toHaveAttribute("data-ready", "true");
    await expect(plan).toHaveCSS("opacity", "1");
    await expect(plan.locator("image")).toHaveAttribute(
      "href",
      "/blueprints/pearl-l7.webp",
    );
    const card = await plan.boundingBox();
    const panel = await page.locator(".arrival-panel").boundingBox();
    expect(card!.y + card!.height).toBeLessThanOrEqual(panel!.y);
    expect(card!.x).toBeGreaterThanOrEqual(0);
    expect(card!.x + card!.width).toBeLessThanOrEqual(width);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `docs/cinematic-screenshots/floorplan-handoff-${width}.png`,
    });
    expect(errors).toEqual([]);
    await page.getByRole("button", { name: "Skip Intro" }).click();
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { __testConnections: number })
            .__testConnections,
      ),
    ).toBe(1);
  });
}

test("missing floorplan image does not stall the handoff or replace Matterport", async ({
  page,
}) => {
  await page.route("**/blueprints/pearl-l7.webp", (route) => route.abort());
  await page.clock.install();
  await setup(page);
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "globe",
  );
  const frame = page.locator(".viewer-frame > iframe");
  await frame.evaluate((node) => node.setAttribute("data-retained", "yes"));
  await page.clock.runFor(11500);
  await expect(
    page.getByText("FloorPlan unavailable. Continuing to the 3D experience.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".arrival-floorplan")).toHaveCSS("opacity", "0");
  await page.clock.runFor(4000);
  await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
    "data-scene",
    "complete",
  );
  await page
    .getByRole("button", { name: "Explore the 3D Space", exact: true })
    .click();
  await expect(frame).toHaveAttribute("data-retained", "yes");
});

for (const [width, height] of [
  [390, 844],
  [1440, 900],
]) {
  test(`final landing shows reception over the retained viewer at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.clock.install();
    await setup(page);
    const intro = page.locator(".cinematic-arrival");
    await expect(intro).toHaveAttribute("data-scene", "globe");
    const frame = page.locator(".viewer-frame > iframe");
    await frame.evaluate((node) =>
      node.setAttribute("data-landing-frame", "original"),
    );
    await page.clock.runFor(15100);
    await expect(intro).toHaveAttribute("data-scene", "complete");
    await expect(intro).toHaveAttribute("data-reception-visible", "true");
    await expect(page.locator(".arrival-reception")).toHaveCSS("opacity", "1");
    await expect(
      intro.getByRole("heading", { name: "Connect Labs by Wexford" }),
    ).toBeVisible();
    await expect(page.locator(".arrival-panel")).toHaveCSS(
      "background-color",
      "rgba(0, 0, 0, 0)",
    );
    await expect(
      page.getByRole("button", { name: "Skip Intro", exact: true }),
    ).toHaveCount(0);
    for (const name of ["Explore the 3D Space", "View Available Spaces"]) {
      const button = page.getByRole("button", { name, exact: true });
      const box = await button.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(height);
    }
    await expect(
      intro.getByRole("link", { name: "View map location" }),
    ).toHaveCount(0);
    await expect(
      page.locator(".experience-explorer .experience-view-controls"),
    ).toHaveCSS("visibility", "hidden");
    await expect(
      page.locator(".experience-explorer .viewer-toolbar"),
    ).toHaveCSS("visibility", "hidden");
    await expect(
      page.locator(".experience-explorer .viewer-control-dock"),
    ).toHaveCSS("visibility", "hidden");
    const ask = intro.getByRole("button", { name: "Ask Craig", exact: true });
    const askBox = await ask.boundingBox();
    expect(width - askBox!.x - askBox!.width).toBeLessThanOrEqual(24);

    const credit = await intro
      .getByLabel("Platform credit", { exact: true })
      .boundingBox();
    const header = await page.locator(".experience-header").boundingBox();
    expect(credit!.y).toBeGreaterThanOrEqual(header!.y + header!.height);
    expect(height - credit!.y - credit!.height).toBeLessThanOrEqual(24);
    expect(askBox!.y + askBox!.height + 8).toBeCloseTo(credit!.y, 0);
    await expect(
      intro.getByText("MetaDigi Labs INC.", { exact: true }),
    ).toBeVisible();
    const logo = await intro
      .getByRole("img", { name: "NavMe", exact: true })
      .boundingBox();
    expect(logo!.width).toBe(36);
    expect(logo!.height).toBe(36);
    const hero = await page.locator(".arrival-panel").boundingBox();
    expect(hero!.height).toBeLessThan(height * 0.24);
    expect(hero!.y + hero!.height).toBeLessThanOrEqual(askBox!.y);
    await ask.click();
    await expect(
      page.getByRole("dialog", { name: "Ask Craig", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("dialog", { name: "Ask Craig", exact: true }),
    ).toHaveCount(0);
    await expect(intro).toHaveAttribute("data-scene", "complete");
    await expect(frame).toHaveAttribute("data-landing-frame", "original");
    await page.screenshot({
      path: `docs/cinematic-screenshots/final-landing-${width}.png`,
    });
    await page
      .getByRole("button", { name: "Explore the 3D Space", exact: true })
      .click();
    await expect(frame).toHaveAttribute("data-landing-frame", "original");
    await expect(intro).toHaveCount(0);
    await expect(
      page.locator(".experience-explorer .experience-view-controls"),
    ).toHaveCSS("visibility", "visible");
    await expect(
      page.getByRole("button", { name: "Ask Craig", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          (window as unknown as { __testConnections: number })
            .__testConnections,
      ),
    ).toBe(1);
  });
}

test("failed reception image keeps direct entry and the existing viewer available", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install();
  await page.route(/\/reception-[^/]+$/, (route) =>
    route.request().resourceType() === "image"
      ? route.abort()
      : route.continue(),
  );
  await setup(page);
  await page.clock.runFor(15_100);
  const intro = page.locator(".cinematic-arrival");
  await expect(intro).toHaveAttribute("data-reception-visible", "false");
  await expect(
    page.getByText(
      "The introduction could not load. You can enter the 3D experience directly.",
      { exact: true },
    ),
  ).toBeVisible();
  const frame = page.locator(".viewer-frame > iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-image-fallback", "retained"),
  );
  await page
    .getByRole("button", { name: "Explore the 3D Space", exact: true })
    .click();
  await expect(intro).toHaveCount(0);
  await expect(frame).toHaveAttribute("data-image-fallback", "retained");
});

for (const theme of ["light", "dark"])
  test(`globe never flashes white while its texture is delayed in ${theme} mode`, async ({
    page,
  }) => {
    await page.addInitScript(
      (theme) => localStorage.setItem("connectlabs-theme", theme),
      theme,
    );
    let release!: () => void;
    const textureGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/cinematic/earth.jpg", async (route) => {
      await textureGate;
      await route.continue();
    });
    await setup(page);
    await page
      .getByRole("button", { name: "Pause Animation", exact: true })
      .click();
    const globe = page.locator(".arrival-earth .arrival-renderer");
    await expect(globe).toHaveAttribute("data-ready", "false");
    await expect(globe.locator("canvas")).toHaveCSS("visibility", "hidden");
    // Check the actual rendered viewport while the texture is still in flight.
    const png = await page.screenshot({
      clip: { x: 500, y: 250, width: 250, height: 200 },
    });
    const whiteFraction = await page.evaluate(async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let white = 0;
      for (let i = 0; i < pixels.length; i += 4)
        if (pixels[i] > 235 && pixels[i + 1] > 235 && pixels[i + 2] > 235)
          white++;
      image.close();
      return white / (pixels.length / 4);
    }, png.toString("base64"));
    expect(whiteFraction).toBeLessThan(0.05);
    release();
    await expect(globe).toHaveAttribute("data-ready", "true");
    await expect(globe.locator("canvas")).toBeVisible();
    await page.setViewportSize({ width: 900, height: 700 });
    await expect(globe.locator("canvas")).toHaveCSS(
      "background-color",
      "rgb(11, 20, 32)",
    );
    await expect(page.locator(".cinematic-arrival")).toHaveAttribute(
      "data-graphics-failed",
      "false",
    );
  });

test("CL-060 Pause Animation freezes the globe without jumping to the street map", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.install();
  await setup(page, true);
  const intro = page.locator(".cinematic-arrival");
  await expect(intro).toHaveAttribute("data-scene", "globe");
  await page.clock.runFor(1000);
  await page
    .getByRole("button", { name: "Pause Animation", exact: true })
    .click();
  const progress = await intro.locator("progress").getAttribute("value");
  await page.clock.runFor(6000);
  await expect(intro).toHaveAttribute("data-scene", "globe");
  await expect(intro.locator("progress")).toHaveAttribute("value", progress!);
  await page
    .getByRole("button", { name: "Resume Animation", exact: true })
    .click();
  await page.clock.runFor(2500);
  await expect(intro).not.toHaveAttribute("data-scene", "globe");
});
