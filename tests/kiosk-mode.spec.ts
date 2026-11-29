import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { PEARL_BUILDING_ID } from "../src/components/cinematic/entry";
import { mockMatterport } from "./fixtures/matterport";

const output = "/private/tmp/connectlabs-kiosk-qa";
const data = {
  buildings: [{ id: PEARL_BUILDING_ID, name: "Connect Labs" }],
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
    {
      id: "link",
      building_id: PEARL_BUILDING_ID,
      scan_id: "scan",
      floor_id: "floor",
    },
  ],
  spaces: [
    {
      id: "lab",
      building_id: PEARL_BUILDING_ID,
      floor_id: "floor",
      office_number: "L-12",
      category: "Lab",
      type: "Small Lab",
      published_status: "Available",
    },
  ],
  equipment: [],
  markers: [],
  room_viewpoints: [],
  blueprints: [],
  polygons: [],
  companies: [],
  occupancies: [],
  building_experiences: [],
};

async function setup(page: Page, query: string) {
  mkdirSync(output, { recursive: true });
  await page.clock.install();
  await page.addInitScript(() => {
    // Seed only the first entry so subsequent navigation exercises the actual
    // fresh kiosk session and its direct reception entry.
    if (!sessionStorage.getItem("kiosk-qa-initialized")) {
      sessionStorage.setItem("kiosk-qa-initialized", "1");
      localStorage.setItem("connectlabs-arrival-v1", "1");
    }
    localStorage.setItem("connectlabs-theme", "light");
  });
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
    if (["POST", "PATCH", "DELETE"].includes(route.request().method()))
      writes.push(path);
    return route.fulfill({ json: [] });
  });
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto(`/experience${query}`);
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-arrival",
    "false",
  );
  return writes;
}

function navigationCount(page: Page) {
  let navigations = 0;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) navigations++;
  });
  return () => navigations;
}

async function contextMenuPrevented(page: Page) {
  return page.locator(".experience").evaluate((root) => {
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    root.dispatchEvent(event);
    return event.defaultPrevented;
  });
}

test("kiosk mode is optional and normal visits retain Admin, standard menus and state", async ({
  page,
}) => {
  const writes = await setup(page, "?tourPreview=1");
  const navigations = navigationCount(page);
  await expect(page.locator(".experience")).not.toHaveAttribute(
    "data-kiosk-mode",
    "true",
  );
  await expect(
    page.getByRole("link", { name: "Admin", exact: true }),
  ).toBeVisible();
  expect(await contextMenuPrevented(page)).toBe(false);
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const search = page.getByLabel("Space type", { exact: true });
  await search.selectOption("labs");
  await page.clock.fastForward(240_000);
  expect(navigations()).toBe(0);
  await expect(search).toHaveValue("labs");
  await page.screenshot({ path: `${output}/normal-mode-unchanged.png` });
  expect(writes).toEqual([]);
});

test("explicit kiosk hides Admin and scopes browser menu suppression to the experience", async ({
  page,
}) => {
  await setup(page, "?kiosk=1");
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-kiosk-mode",
    "true",
  );
  await expect(
    page.getByRole("link", { name: "Admin", exact: true }),
  ).toBeHidden();
  expect(await contextMenuPrevented(page)).toBe(true);
  expect(
    await page.evaluate(() => {
      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(false);
  await expect(page.locator(".experience-header")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await page.screenshot({ path: `${output}/kiosk-optional-shell.png` });
});

test("three idle minutes restart the kiosk and clear panels, search selectors and enquiry drafts", async ({
  page,
}) => {
  const writes = await setup(
    page,
    "?kiosk=1&tourPreview=1&v=qa&search=old-person",
  );
  const navigations = navigationCount(page);
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page.getByLabel("Space type", { exact: true }).selectOption("labs");
  await page.getByRole("button", { name: "Close spaces", exact: true }).click();
  await page.getByRole("button", { name: "Ask Craig", exact: true }).click();
  const enquiry = page.getByRole("dialog", { name: "Ask Craig", exact: true });
  await enquiry
    .getByLabel("First Name", { exact: false })
    .fill("Previous visitor");
  await page.screenshot({ path: `${output}/kiosk-before-idle.png` });
  await page.clock.fastForward(179_999);
  expect(navigations()).toBe(0);
  await page.clock.fastForward(1);
  await expect.poll(navigations).toBe(1);
  await expect(page).toHaveURL(/\/experience\?kiosk=1&tourPreview=1&v=qa$/);
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-arrival",
    "false",
  );
  await expect(
    page.getByRole("dialog", { name: "Ask Craig", exact: true }),
  ).toBeHidden();
  await expect(page.getByLabel("Space type", { exact: true })).toBeHidden();
  await expect(page.getByText("Previous visitor", { exact: true })).toHaveCount(
    0,
  );
  await page.screenshot({ path: `${output}/kiosk-after-idle.png` });
  const skip = page.getByRole("button", { name: "Skip Intro", exact: true });
  if (await skip.isVisible()) await skip.click();
  const enter = page.getByRole("button", {
    name: "Explore the 3D Space",
    exact: true,
  });
  if (await enter.isVisible()) await enter.click();
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await expect(page.getByLabel("Space type", { exact: true })).toHaveValue(
    "all",
  );
  await page.getByRole("button", { name: "Close spaces", exact: true }).click();
  await page.getByRole("button", { name: "Ask Craig", exact: true }).click();
  await expect(
    page
      .getByRole("dialog", { name: "Ask Craig", exact: true })
      .getByLabel("First Name", { exact: false }),
  ).toHaveValue("");
  expect(writes).toEqual([]);
});

test("observed iframe navigation keeps a long visit active while unchanged poses cannot extend it", async ({
  page,
}) => {
  await setup(page, "?kiosk=1&tourPreview=1");
  const navigations = navigationCount(page);
  for (let step = 1; step <= 5; step++) {
    await page.clock.fastForward(45_000);
    await page.evaluate((rotation) => {
      (window as any).__testCamera({ rotation: { x: 0, y: rotation } });
    }, step * 15);
  }
  expect(navigations()).toBe(0);
  await page.clock.fastForward(120_000);
  await page.evaluate(() => {
    (window as any).__testCamera({ rotation: { x: 0, y: 75 } });
  });
  await page.clock.fastForward(60_000);
  await expect.poll(navigations).toBe(1);
});

test("an expired background kiosk clears immediately when made visible", async ({
  page,
}) => {
  await setup(page, "?kiosk=1");
  const navigations = navigationCount(page);
  await page.clock.fastForward(60_000);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.clock.fastForward(180_000);
  expect(navigations()).toBe(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(navigations).toBe(1);
});

test("the kiosk logo restarts the public visit without dropping kiosk restrictions", async ({
  page,
}) => {
  const writes = await setup(page, "?kiosk=1&tourPreview=1&v=qa");
  const navigations = navigationCount(page);
  await page.locator(".experience-brand").click();
  await expect.poll(navigations).toBe(1);
  await expect(page).toHaveURL(/\/experience\?kiosk=1&tourPreview=1&v=qa$/);
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-kiosk-mode",
    "true",
  );
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-arrival",
    "false",
  );
  await expect(
    page.getByRole("link", { name: "Admin", exact: true }),
  ).toBeHidden();
  expect(writes).toEqual([]);
});

test("an explicitly kiosk-scoped editor URL returns to the public kiosk", async ({
  page,
}) => {
  const writes = await setup(page, "?kiosk=1&tourPreview=1");
  await page.goto("/editor?kiosk=1&tourPreview=1");
  await expect(page).toHaveURL(/\/experience\?kiosk=1&tourPreview=1$/);
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Admin", exact: true }),
  ).toBeHidden();
  expect(writes).toEqual([]);
});

test("CL-006/007/013/020/044 dedicated kiosk entry enables scoped controls and blocks external navigation", async ({
  page,
}) => {
  await setup(page, "?tourPreview=1");
  await page.goto("/kiosk?tourPreview=1");
  await expect(page).toHaveURL(/\/experience\?tourPreview=1&kiosk=1$/);
  await expect(page.locator(".experience")).toHaveAttribute(
    "data-kiosk-mode",
    "true",
  );
  await expect(
    page.getByRole("link", { name: "Admin", exact: true }),
  ).toBeHidden();
  expect(await contextMenuPrevented(page)).toBe(true);
  expect(
    await page.locator(".experience").evaluate((root) => {
      const link = document.createElement("a");
      link.href = "https://www.openstreetmap.org/copyright";
      link.textContent = "© OpenStreetMap contributors";
      root.append(link);
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
      });
      link.dispatchEvent(event);
      const blocked = event.defaultPrevented;
      link.remove();
      return blocked;
    }),
  ).toBe(true);
  await page.goto("/nonexistent-tracker-route?kiosk=1");
  await expect(page).toHaveURL(/\/experience\?kiosk=1$/);
});
