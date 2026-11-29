import { expect, test, type Page } from "@playwright/test";
import { mockMatterport } from "./fixtures/matterport";

const panelModules =
  /\/src\/components\/(AccessibilityCenter|GuidedTours|TourPreviewPlayer)\.tsx(?:\?.*)?$/;
const publication = {
  buildings: [{ id: "building", name: "Connect Labs" }],
  floors: [
    { id: "floor", building_id: "building", name: "Level 7", floor_number: 7 },
  ],
  scans: [
    {
      id: "scan",
      building_id: "building",
      name: "Connect Labs",
      model_id: "model123456",
      original_url: "https://my.matterport.com/show/?m=model123456",
    },
  ],
  scan_floors: [
    { scan_id: "scan", floor_id: "floor", building_id: "building" },
  ],
  spaces: [],
  room_viewpoints: [],
  markers: [],
  blueprints: [],
  polygons: [],
  equipment: [],
  building_experiences: [],
};

function deferred() {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => (release = resolve));
  return { ready, release };
}

async function setup(page: Page, preview = true) {
  const requested: string[] = [];
  page.on("request", (request) => {
    if (panelModules.test(request.url()))
      requested.push(new URL(request.url()).pathname.split("/").at(-1)!);
  });
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({ json: publication }),
  );
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto(`/experience?tourPreview=${preview ? 1 : 0}`);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame > iframe");
  await expect(frame).toHaveCount(1);
  await frame.evaluate((node) =>
    node.setAttribute("data-panel-viewer", "same"),
  );
  const bounds = await frame.boundingBox();
  const retainedViewer = async () => {
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute("data-panel-viewer", "same");
    await expect(frame).toBeVisible();
    expect(await frame.boundingBox()).toEqual(bounds);
    expect(await page.evaluate(() => (window as any).__testConnections)).toBe(
      1,
    );
    await expect(
      page.getByText("Something interrupted your workspace", { exact: true }),
    ).toHaveCount(0);
  };
  expect(requested).toEqual([]);
  return { requested, retainedViewer };
}

for (const panel of [
  {
    module: "TourPreviewPlayer",
    launcher: "Guided tours",
    title: "Guided tours",
    preview: true,
    intent: "focus",
  },
  {
    module: "GuidedTours",
    launcher: "Guided tours",
    title: "Guided tours",
    preview: false,
    intent: "pointer",
  },
  {
    module: "AccessibilityCenter",
    launcher: "Accessibility",
    title: "Accessibility Center",
    preview: true,
    intent: "focus",
  },
] as const) {
  test(`${panel.module} loads only on intent and keeps the live viewer usable while delayed`, async ({
    page,
  }) => {
    const gate = deferred();
    await page.route(
      new RegExp(`/src/components/${panel.module}\\.tsx(?:\\?.*)?$`),
      async (route) => {
        await gate.ready;
        await route.continue();
      },
    );
    try {
      const { requested, retainedViewer } = await setup(page, panel.preview);
      const launcher = page.getByRole("button", {
        name: panel.launcher,
        exact: true,
      });
      if (panel.intent === "focus") await launcher.focus();
      else await launcher.hover();
      await expect.poll(() => requested).toEqual([`${panel.module}.tsx`]);
      await expect(page.locator(".deferred-viewer-panel")).toHaveCount(0);
      await launcher.press("Enter");
      const loading = page.locator(".deferred-viewer-panel");
      await expect(loading).toHaveAttribute("data-panel-state", "loading");
      await expect(loading.getByRole("status")).toHaveText("Loading…");
      await retainedViewer();
      await page
        .getByRole("button", { name: "Walkthrough", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: "Walkthrough", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await retainedViewer();
      gate.release();
      const dialog = page.getByRole("dialog", {
        name: panel.title,
        exact: true,
      });
      await expect(dialog).toBeVisible();
      await expect(loading).toHaveCount(0);
      expect(requested).toEqual([`${panel.module}.tsx`]);
      await retainedViewer();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(launcher).toBeFocused();
      await retainedViewer();
    } finally {
      gate.release();
    }
  });
}

test("a failed panel chunk offers local retry and close while preserving the viewer", async ({
  page,
}) => {
  const gate = deferred();
  let failed = false;
  let attempts = 0;
  await page.route(
    /\/src\/components\/AccessibilityCenter\.tsx(?:\?.*)?$/,
    async (route) => {
      attempts++;
      if (!failed) {
        await gate.ready;
        failed = true;
        return route.fulfill({
          status: 503,
          contentType: "application/javascript",
          body: "",
        });
      }
      return route.continue();
    },
  );
  try {
    const { retainedViewer } = await setup(page);
    const launcher = page.getByRole("button", {
      name: "Accessibility",
      exact: true,
    });
    await launcher.focus();
    await expect.poll(() => attempts).toBe(1);
    await launcher.press("Enter");
    const fallback = page.locator(".deferred-viewer-panel");
    await expect(fallback).toHaveAttribute("data-panel-state", "loading");
    gate.release();
    await expect(fallback).toHaveAttribute("data-panel-state", "unavailable");
    await expect(fallback.getByRole("alert")).toHaveText("Try again");
    await retainedViewer();
    await fallback.getByRole("button", { name: "Retry", exact: true }).click();
    const dialog = page.getByRole("dialog", {
      name: "Accessibility Center",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    expect(attempts).toBe(2);
    await retainedViewer();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(launcher).toBeFocused();
    await retainedViewer();
  } finally {
    gate.release();
  }
});

test("closing a panel during chunk loading keeps the viewer mounted and prevents a late opening", async ({
  page,
}) => {
  const gate = deferred();
  await page.route(
    /\/src\/components\/TourPreviewPlayer\.tsx(?:\?.*)?$/,
    async (route) => {
      await gate.ready;
      return route.continue();
    },
  );
  try {
    const { retainedViewer } = await setup(page);
    const launcher = page.getByRole("button", {
      name: "Guided tours",
      exact: true,
    });
    await launcher.click();
    const fallback = page.locator(".deferred-viewer-panel");
    await expect(fallback).toHaveAttribute("data-panel-state", "loading");
    await fallback.getByRole("button", { name: "Close", exact: true }).click();
    await expect(fallback).toHaveCount(0);
    await expect(launcher).toHaveAttribute("aria-expanded", "false");
    await expect(launcher).toBeFocused();
    await retainedViewer();
    const loaded = page.waitForResponse(
      /\/src\/components\/TourPreviewPlayer\.tsx(?:\?.*)?$/,
    );
    gate.release();
    await loaded;
    await expect(
      page.getByRole("dialog", { name: "Guided tours", exact: true }),
    ).toHaveCount(0);
    await retainedViewer();
  } finally {
    gate.release();
  }
});
