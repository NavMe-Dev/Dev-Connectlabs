import { expect, test, type Locator, type Page } from "@playwright/test";
import { openViewerTools } from "./fixtures/compact-viewer";
import { mockMatterport } from "./fixtures/matterport";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";

async function setup(
  page: Page,
  options: {
    delaySdk?: boolean;
    failSdk?: boolean;
    holdTravel?: boolean;
    arrival?: boolean;
  } = {},
) {
  const buildingId = options.arrival ? PEARL_BUILDING_ID : "building";
  const spaces = [
    { id: "lounge", office_number: "C-1", name: "Lounge", type: "Lounge" },
    { id: "cafe", office_number: "C-2", name: "Cafe", type: "Cafe" },
  ].map((space) => ({
    ...space,
    building_id: buildingId,
    floor_id: "floor",
    category: "Amenities",
    published_status: "Common",
    public_published: true,
    public_occupancy: true,
  }));
  const sweeps = [
    {
      id: "sweep-1",
      sid: "sweep-1",
      enabled: true,
      neighbors: ["sweep-2"],
      position: { x: 4, y: 5, z: 6 },
    },
    {
      id: "sweep-2",
      sid: "sweep-2",
      enabled: true,
      neighbors: ["sweep-1"],
      position: { x: 5, y: 5, z: 6 },
    },
  ];
  const data = {
    buildings: [
      { id: buildingId, name: "Connect Labs", public_published: true },
    ],
    floors: [
      {
        id: "floor",
        building_id: buildingId,
        floor_number: 7,
        name: "Level 7",
        public_published: true,
      },
    ],
    scans: [
      {
        id: "scan",
        building_id: buildingId,
        model_id: "model123456",
        name: "Connect Labs",
        original_url: "https://my.matterport.com/show/?m=model123456",
      },
    ],
    scan_floors: [
      { scan_id: "scan", floor_id: "floor", building_id: buildingId },
    ],
    spaces,
    room_viewpoints: spaces.map((space, index) => ({
      id: `view-${space.id}`,
      building_id: buildingId,
      scan_id: "scan",
      model_id: "model123456",
      space_id: space.id,
      sweep_id: sweeps[index].id,
      position_x: sweeps[index].position.x,
      position_y: sweeps[index].position.y,
      position_z: sweeps[index].position.z,
      rotation_x: 0,
      rotation_y: 20,
    })),
    equipment: [],
    markers: [],
    blueprints: [],
    polygons: [],
    companies: [],
    occupancies: [],
    building_experiences: [],
  };
  await page.addInitScript(
    ({ options, sweeps }) => {
      localStorage.setItem("connectlabs-arrival-v1", "1");
      localStorage.setItem("connectlabs-theme", "dark");
      (window as any).__testDelaySdk = Boolean(options.delaySdk);
      (window as any).__testFailSdk = Boolean(options.failSdk);
      (window as any).__testSweeps = sweeps;
      (window as any).__testDelayTourMove = Boolean(options.holdTravel);
      (window as any).__testPanoramaSnapshots = Boolean(options.holdTravel);
    },
    { options, sweeps },
  );
  const writes: string[] = [];
  await page.route("**/rest/v1/**", (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/rpc/spatial_public_experience"))
      return route.fulfill({ json: data });
    if (["POST", "PATCH", "DELETE"].includes(request.method()))
      writes.push(path);
    return route.fulfill({ json: [] });
  });
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  // The provider fixture deliberately paints its mark in the same corner as the
  // real viewer. Coverage assertions check the app surface above this region.
  await page.route("https://my.matterport.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<html><body style="margin:0;background:#eee"><div style="position:absolute;top:10px;left:10px;width:170px;height:55px;background:#f0f;color:#000">Matterport<br>Connect Labs</div></body></html>',
    }),
  );
  await page.goto("/experience?tourPreview=1");
  return { writes, frame: page.locator(".viewer-frame > iframe") };
}

async function expectOpaque(surface: Locator) {
  expect(
    await surface.evaluate((node) => {
      const css = getComputedStyle(node);
      return (
        css.opacity === "1" &&
        css.backgroundColor !== "transparent" &&
        !css.backgroundColor.endsWith(", 0)")
      );
    }),
  ).toBe(true);
}

async function expectPaintedLogo(logo: Locator) {
  // Bounds alone cannot prove that a composited image was painted. Read the
  // actual browser screenshot pixels inside the logo's own rectangle.
  const screenshot = await logo.screenshot();
  const orangePixels = await logo.page().evaluate(
    async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(
        0,
        0,
        canvas.width,
        canvas.height,
      ).data;
      let count = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        const [red, green, blue] = pixels.subarray(index, index + 3);
        if (
          red > 150 &&
          green > 45 &&
          green < 180 &&
          blue < 110 &&
          red > green * 1.3
        )
          count++;
      }
      return count;
    },
    `data:image/png;base64,${screenshot.toString("base64")}`,
  );
  expect(
    orangePixels,
    "Connect Labs logo is painted, not only laid out",
  ).toBeGreaterThan(100);
}

async function expectStaticBrand(page: Page) {
  const brand = page.getByTestId("viewer-identity");
  await expect(brand).toBeVisible();
  await expect(
    brand.getByRole("img", { name: "Connect Labs by Wexford", exact: true }),
  ).toBeVisible();
  await expectOpaque(brand);
  await expectPaintedLogo(
    brand.getByRole("img", { name: "Connect Labs by Wexford", exact: true }),
  );
  const bounds = (await brand.boundingBox())!;
  expect(bounds.x).toBe(0);
  expect(bounds.y).toBe(0);
  expect(bounds.width).toBeGreaterThanOrEqual(180);
  expect(bounds.height).toBeGreaterThanOrEqual(75);
  // The brand panel covers the provider's native top-left identity without
  // resizing the camera canvas or attempting cross-origin DOM mutation.
  expect(
    await page.evaluate(() => {
      const node = document.elementFromPoint(150, 25);
      return Boolean(node?.closest(".viewer-identity"));
    }),
  ).toBe(true);
  return bounds;
}

for (const [width, height] of [
  [390, 740],
  [844, 390],
  [768, 1024],
  [1366, 768],
  [1080, 1920],
]) {
  test(`tour identity stays fixed with retained camera geometry at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const { frame, writes } = await setup(page);
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const before = (await frame.boundingBox())!;
    const originalLogo = await page
      .locator(".experience-header .connectlabs-logo")
      .boundingBox();
    await frame.evaluate((node) =>
      node.setAttribute("data-branding-retained", "true"),
    );
    await expect(
      page.locator(".experience-header .connectlabs-logo"),
    ).toBeVisible();
    await openViewerTools(page);
    await page
      .getByRole("button", { name: "Guided tours", exact: true })
      .click();
    const guide = page.getByRole("dialog", {
      name: "Guided tours",
      exact: true,
    });
    await guide
      .getByRole("button", { name: "Start Tour", exact: true })
      .click();
    await expect(guide).toHaveAttribute("data-phase", "exploring");
    const fixed = await expectStaticBrand(page);
    if (typeof originalLogo !== "undefined")
      expect(
        await page.getByTestId("viewer-identity").locator("img").boundingBox(),
      ).toEqual(originalLogo);
    await expect(page.locator(".experience-header nav")).toBeHidden();
    await expect(page.locator(".experience-view-controls")).toBeHidden();
    await expect(page.locator(".viewer-control-dock")).toBeHidden();
    const duration = guide.getByRole("group", {
      name: "Tour duration",
      exact: true,
    });
    await expect(duration).toBeVisible();
    await guide
      .getByRole("button", { name: "Pause tour", exact: true })
      .click();
    const pausedDuration = await duration.textContent();
    await page.waitForTimeout(1100);
    await expect(duration).toHaveText(pausedDuration!);
    expect(await expectStaticBrand(page)).toEqual(fixed);
    await guide.getByRole("button", { name: "Next stop", exact: true }).click();
    await expect(guide).toHaveAttribute("data-phase", "exploring");
    expect(await expectStaticBrand(page)).toEqual(fixed);
    expect(await frame.boundingBox()).toEqual(before);
    await expect(frame).toHaveAttribute("data-branding-retained", "true");
    await page.screenshot({
      path: test.info().outputPath(`tour-branding-${width}x${height}.png`),
    });
    await guide
      .getByRole("button", { name: "Close guided tour", exact: true })
      .click();
    await expect(page.getByTestId("viewer-identity")).toBeHidden();
    await expect(
      page.locator(".experience-header .connectlabs-logo"),
    ).toBeVisible();
    expect(await frame.boundingBox()).toEqual(before);
    expect(writes).toEqual([]);
  });
}

test("logo remains visible during live native travel and outer Full View", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 740 });
  const { frame, writes } = await setup(page, { holdTravel: true });
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const initial = await frame.boundingBox();
  const initialCaptures = await page.evaluate(
    () => (window as any).__testPanoramaCaptures?.length ?? 0,
  );
  // Chrome's native macOS fullscreen promise can stay pending in headless
  // mode. Exercise the app's real click/ownership flow with the same boundary
  // stub used by the existing visitor Full View regression; live QA separately
  // checks actual native entry and exit.
  await page.evaluate(() => {
    let fullscreenRoot: HTMLElement | null = null;
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      get: () => fullscreenRoot,
    });
    HTMLElement.prototype.requestFullscreen = async function () {
      fullscreenRoot = this;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
    document.exitFullscreen = async () => {
      fullscreenRoot = null;
      document.dispatchEvent(new Event("fullscreenchange"));
    };
  });
  await openViewerTools(page);
  await page
    .getByRole("button", { name: "Open Full View", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.fullscreenElement?.classList.contains("experience"),
      ),
    )
    .toBe(true);
  await page.getByRole("button", { name: "Guided tours", exact: true }).click();
  const guide = page.getByRole("dialog", { name: "Guided tours", exact: true });
  await guide.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(guide).toHaveAttribute("data-phase", "traveling");
  const fixed = await expectStaticBrand(page);
  await expect(frame).toBeVisible();
  await expect(page.locator(".panorama-transition-photo")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => (window as any).__testPanoramaCaptures?.length ?? 0,
    ),
  ).toBe(initialCaptures);
  await expect(
    guide.getByRole("group", { name: "Tour duration", exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => typeof (window as any).__testResolveTourMove),
    )
    .toBe("function");
  await page.evaluate(() => (window as any).__testResolveTourMove());
  await expect(guide).toHaveAttribute("data-phase", "exploring");
  await expect(page.locator(".panorama-transition-photo")).toHaveCount(0);
  expect(await expectStaticBrand(page)).toEqual(fixed);
  expect(await frame.boundingBox()).toEqual(initial);
  expect(await frame.getAttribute("allowfullscreen")).toBeNull();
  expect((await frame.getAttribute("allow")) || "").not.toMatch(
    /(?:^|;)\s*fullscreen(?:;|$)/,
  );
  await guide
    .getByRole("button", { name: "Close guided tour", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Exit Full View", exact: true })
    .click();
  await expect
    .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
    .toBe(false);
  expect(writes).toEqual([]);
});

for (const state of ["preparing", "unavailable"] as const) {
  test(`reception stays visible while the live walkthrough is ${state}`, async ({
    page,
  }) => {
    if (state === "preparing")
      await page.setViewportSize({ width: 1440, height: 900 });
    const { frame, writes } = await setup(page, {
      delaySdk: state === "preparing",
      failSdk: state === "unavailable",
    });
    const surface = page.locator(
      `.viewer-presentation-cover[data-state="${state}"]`,
    );
    await expect(surface).toBeVisible();
    const reception = surface.locator(".reception-backdrop img");
    await expect(reception).toBeVisible();
    await expect
      .poll(() =>
        reception.evaluate(
          (node: HTMLImageElement) => node.complete && node.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await expect(reception).toHaveCSS("object-fit", "cover");
    await expect(surface.getByRole("progressbar")).toHaveCount(0);
    if (state === "preparing") {
      const status = surface.getByRole("status");
      await expect(status).toHaveText("Preparing your 3D walkthrough…");
      await expect(status).toHaveClass("sr-only");
      const statusBounds = (await status.boundingBox())!;
      expect(statusBounds.width).toBeLessThanOrEqual(1);
      expect(statusBounds.height).toBeLessThanOrEqual(1);
    }
    await expectOpaque(surface);
    const frameBounds = (await frame.boundingBox())!;
    const coverBounds = (await surface.boundingBox())!;
    expect(coverBounds.x).toBe(frameBounds.x);
    expect(coverBounds.y).toBe(frameBounds.y);
    expect(coverBounds.width).toBe(frameBounds.width);
    expect(coverBounds.height).toBe(frameBounds.height);
    if (state === "preparing") {
      await page.screenshot({
        path: "/private/tmp/connectlabs-reception-startup-desktop.png",
      });
      await expect(page.getByTestId("matterport-connection")).not.toHaveText(
        "SDK connected",
      );
      await page.evaluate(() => (window as any).__testResolveSdk());
      await expect(page.getByTestId("matterport-connection")).toHaveText(
        "SDK connected",
        { timeout: 2500 },
      );
      await expect(surface).toHaveCount(0, { timeout: 2500 });
      await expect(page.locator(".viewer-preparation-progress")).toHaveCount(0);
    } else {
      await expect(surface.getByRole("progressbar")).toHaveCount(0);
      await expect(page.locator(".viewer-load-error")).toBeVisible();
      await expect(
        page
          .locator(".viewer-load-error")
          .getByRole("button", { name: "Retry experience", exact: true }),
      ).toBeVisible();
    }
    expect(writes).toEqual([]);
  });
}

test("reception remains still and visible while background setup runs with reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { frame, writes } = await setup(page, { delaySdk: true });
  const reception = page.locator(
    ".viewer-reception-cover .reception-backdrop img",
  );
  await expect(reception).toBeVisible();
  await expect(reception).toHaveCSS("animation-name", "none");
  expect(
    await reception.evaluate((node) =>
      parseFloat(getComputedStyle(node).transitionDuration),
    ),
  ).toBeLessThanOrEqual(0.001);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  const imageBounds = (await reception.boundingBox())!;
  const frameBounds = (await frame.boundingBox())!;
  expect(imageBounds).toEqual(frameBounds);
  expect(writes).toEqual([]);
});

test("reception stays visible for a blank initial renderer and hands off as soon as real output is available", async ({
  page,
}) => {
  const { writes } = await setup(page, { delaySdk: true });
  const image = async (blank: boolean) =>
    page.evaluate((blank) => {
      const canvas = document.createElement("canvas");
      canvas.width = 192;
      canvas.height = 108;
      const context = canvas.getContext("2d")!;
      context.fillStyle = blank ? "#171719" : "#e8e5da";
      context.fillRect(0, 0, canvas.width, canvas.height);
      if (!blank) {
        context.fillStyle = "#5a422d";
        context.fillRect(0, 0, 85, 75);
      }
      (window as any).__testRenderHealthImage = canvas.toDataURL("image/png");
    }, blank);
  await image(true);
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).__testResolveSdk))
    .toBe("function");
  await page.evaluate(() => (window as any).__testResolveSdk());
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__testRenderHealthCaptures || 0),
    )
    .toBeGreaterThan(0);
  const cover = page.locator(".viewer-reception-cover");
  await expect(cover.locator(".reception-backdrop img")).toBeVisible();
  await expect(page.getByTestId("matterport-connection")).not.toHaveText(
    "SDK connected",
  );
  await image(false);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
    { timeout: 2500 },
  );
  await expect(cover).toHaveCount(0, { timeout: 2500 });
  await expect(page.locator(".viewer-load-error")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("a transient provider failure retains its cause and restores controls without replacing the iframe", async ({
  page,
}) => {
  const { frame, writes } = await setup(page);
  const connection = page.getByTestId("matterport-connection");
  await expect(connection).toHaveText("SDK connected");
  await frame.evaluate((node) =>
    node.setAttribute("data-baseline-frame", "true"),
  );
  await page.evaluate(() =>
    (window as any).__testEmitAppPhase("appphase.error"),
  );
  const error = page.locator(".viewer-load-error");
  await expect(error).toContainText("The 3D walkthrough could not continue.");
  await expect(
    page.locator(".viewer-reception-cover .reception-backdrop img"),
  ).toBeVisible();
  await page.waitForTimeout(3200);
  await expect(error).toContainText("The 3D walkthrough could not continue.");
  await page.evaluate(() =>
    (window as any).__testEmitAppPhase("appphase.playing"),
  );
  await expect(connection).toHaveText("SDK connected", { timeout: 2500 });
  await expect(page.locator(".viewer-presentation-cover")).toHaveCount(0, {
    timeout: 2500,
  });
  await expect(error).toHaveCount(0);
  await expect(frame).toHaveAttribute("data-baseline-frame", "true");
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
  expect(writes).toEqual([]);
});

test("retry keeps reception visible and reconnects controls after a walkthrough fails", async ({
  page,
}) => {
  const { writes } = await setup(page);
  const cover = page.locator(".viewer-presentation-cover");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect(cover).toHaveCount(0);
  await page.evaluate(() => {
    (window as any).__testDelaySdk = true;
    (window as any).__testEmitAppPhase("appphase.error");
  });
  await expect(cover).toHaveAttribute("data-state", "unavailable");
  await expect(cover.getByRole("progressbar")).toHaveCount(0);
  await page
    .locator(".viewer-load-error")
    .getByRole("button", { name: "Retry experience", exact: true })
    .click();
  await expect(cover).toHaveAttribute("data-state", "preparing");
  await expect(cover.locator(".reception-backdrop img")).toBeVisible();
  await expect(cover.getByRole("progressbar")).toHaveCount(0);
  await page.evaluate(() => (window as any).__testResolveSdk());
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect(cover).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("public accessibility copy stays readable without provider implementation names", async ({
  page,
}) => {
  const { writes } = await setup(page);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page
    .getByRole("button", { name: "Accessibility", exact: true })
    .click();
  const center = page.getByRole("dialog", {
    name: "Accessibility Center",
    exact: true,
  });
  await expect(center).not.toContainText("Matterport");
  await expect(center).toContainText(
    "3D walkthrough language is controlled separately.",
  );
  await expect(center).toContainText("confirmed tour location");
  expect(writes).toEqual([]);
});

test("a model that becomes unavailable restores reception without replacing its frame", async ({
  page,
}) => {
  const { frame, writes } = await setup(page);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const before = await frame.boundingBox();
  await frame.evaluate((node) =>
    node.setAttribute("data-runtime-frame-retained", "true"),
  );
  await page.evaluate(() =>
    (window as any).__testEmitAppPhase("appphase.error"),
  );
  const cover = page.locator(
    '.viewer-presentation-cover[data-state="unavailable"]',
  );
  await expect(cover).toBeVisible();
  await expect(cover.locator(".reception-backdrop img")).toBeVisible();
  await expectOpaque(cover);
  await expect(page.locator(".viewer-load-error")).toBeVisible();
  await expect(frame).toHaveAttribute("data-runtime-frame-retained", "true");
  expect(await frame.boundingBox()).toEqual(before);
  await page.evaluate(() =>
    (window as any).__testEmitAppPhase("appphase.playing"),
  );
  await expect(cover).toHaveCount(0);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  expect(writes).toEqual([]);
});

test("phone header keeps both brands visible without a duplicate footer badge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { frame } = await setup(page, { arrival: true });
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await frame.evaluate((node) =>
    node.setAttribute("data-brand-retained", "true"),
  );
  const header = page.locator(".experience-header");
  const credit = page.getByLabel("Platform credit", { exact: true });
  for (const [width, height] of [
    [320, 640],
    [375, 812],
    [390, 844],
    [430, 932],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(header.locator(".viewer-platform-brand-header")).toBeVisible();
    await expect(credit).toHaveCount(1);
    const brand = header.locator(".experience-brand .connectlabs-logo");
    const navMe = credit.getByRole("img", { name: "NavMe", exact: true });
    await expect(brand).toBeVisible();
    await expect(navMe).toBeVisible();
    await expect(credit).toContainText("Powered by");
    await expect(credit).toContainText("MetaDigi Labs INC.");
    const [brandBox, creditBox] = await Promise.all([
      brand.boundingBox(),
      credit.boundingBox(),
    ]);
    expect(brandBox!.x + brandBox!.width).toBeLessThan(creditBox!.x);
    expect(
      Math.min(
        brandBox!.y + brandBox!.height,
        creditBox!.y + creditBox!.height,
      ),
    ).toBeGreaterThan(Math.max(brandBox!.y, creditBox!.y));
    expect(creditBox!.x + creditBox!.width).toBeLessThanOrEqual(width);
    for (const name of ["Replay Intro", "Admin"])
      await expect(
        header.getByRole(name === "Admin" ? "link" : "button", {
          name,
          exact: true,
        }),
      ).toBeVisible();
    await expect(
      header.getByRole("combobox", { name: "Language", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Ask Craig", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(header.locator(".viewer-platform-brand-header")).toHaveCount(0);
  await expect(
    page
      .locator(".viewer-contact-dock")
      .getByLabel("Platform credit", { exact: true }),
  ).toBeVisible();
  await expect(credit).toHaveCount(1);
  await expect(frame).toHaveAttribute("data-brand-retained", "true");
});
