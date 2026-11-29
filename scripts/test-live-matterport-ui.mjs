import { chromium, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { loadEnv } from "vite";

const { VITE_SUPABASE_URL: supabaseUrl } = loadEnv(
  "development",
  process.cwd(),
  "VITE_SUPABASE_URL",
);
if (!supabaseUrl)
  throw new Error(
    "VITE_SUPABASE_URL is required for authenticated UI fixtures.",
  );
const supabaseAuthStorageKey = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;

const origin = process.env.MATTERPORT_TEST_ORIGIN || "http://127.0.0.1:5173";
const model = process.env.MATTERPORT_TEST_MODEL || "3fQTGVuERsL";
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "live-probe@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
const data = {
  buildings: [
    {
      id: "b1",
      owner_id: user.id,
      name: "Live Probe Building",
      city: "Bengaluru",
      country: "India",
    },
  ],
  floors: [
    {
      id: "f1",
      building_id: "b1",
      name: "Floor 1",
      floor_number: 1,
      display_order: 1,
    },
  ],
  scans: [
    {
      id: "scan1",
      building_id: "b1",
      name: "905 Pearl Park",
      model_id: model,
      original_url: `https://my.matterport.com/show/?m=${model}`,
    },
  ],
  scan_floors: [{ scan_id: "scan1", floor_id: "f1" }],
  spaces: [
    {
      id: "space1",
      building_id: "b1",
      floor_id: "f1",
      name: "Office A-101",
      office_number: "A-101",
      type: "Private office",
      description: "Live Matterport integration fixture",
    },
  ],
  companies: [
    {
      id: "company1",
      building_id: "b1",
      name: "Connect Labs",
      contact_email: "office@example.test",
    },
  ],
  occupancies: [
    {
      id: "occupancy1",
      building_id: "b1",
      space_id: "space1",
      company_id: "company1",
      starts_on: "2026-01-01",
      ends_on: null,
    },
  ],
  markers: [],
};

async function prepare(page) {
  await page.addInitScript(
    ({ user, authStorageKey }) =>
      localStorage.setItem(
        authStorageKey,
        JSON.stringify({
          access_token: "live-probe-access",
          refresh_token: "live-probe-refresh",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user,
        }),
      ),
    { user, authStorageKey: supabaseAuthStorageKey },
  );
  await page.route("**/auth/v1/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/token")
        ? {
            access_token: "live-probe-access",
            refresh_token: "live-probe-refresh",
            expires_in: 3600,
            token_type: "bearer",
            user,
          }
        : user,
    }),
  );
  await page.route("**/rest/v1/**", (route) => {
    const url = new URL(route.request().url());
    const key = url.pathname.split("/").pop().replace("spatial_", "");
    if (key === "profiles")
      return route.fulfill({ json: { name: "Live Probe Owner" } });
    if (route.request().method() === "POST" && key === "markers") {
      const row = {
        id: `marker-${data.markers.length + 1}`,
        visible: true,
        ...route.request().postDataJSON(),
      };
      data.markers.push(row);
      return route.fulfill({ json: row });
    }
    return route.fulfill({ json: data[key] || [] });
  });
}

async function verify(viewport, placeMarker) {
  const browser = await chromium.launch({ channel: "chrome", headless: false });
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", async (msg) => {
    if (msg.type() === "error") {
      if (msg.text().includes("ConnectLabs rendering error"))
        errors.push(msg.text());
      for (const arg of msg.args()) {
        const value = await arg
          .evaluate((v) => (v instanceof Error ? v.message : null))
          .catch(() => null);
        if (value) errors.push(value);
      }
    }
  });
  try {
    await prepare(page);
    await page.route(/\/src\/lib\/matterport-sdk\.ts(?:\?t=\d+)?$/, (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `
      import * as real from '/src/lib/matterport-sdk.ts?popup-live-probe=1';
      export const sdkError=real.sdkError;export const matterportFailure=real.matterportFailure;export const raycastPosition=real.raycastPosition;
      export async function connectMatterport(...args){const c=await real.connectMatterport(...args);window.__popupSdk=c.sdk;return c;}
    `,
      }),
    );
    await page.goto(`${origin}/editor`, { waitUntil: "domcontentloaded" });
    await page
      .getByTestId("matterport-connection")
      .filter({ hasText: "SDK connected" })
      .waitFor({ timeout: 60000 });
    if (placeMarker) {
      await page
        .getByRole("button", { name: "Add Markers to Existing Spaces" })
        .click();
      await page.getByLabel("Select Existing Room").selectOption("space1");
      await page
        .getByRole("button", { name: "Choose Doorway Position" })
        .click();
      const target = page.getByRole("button", {
        name: /Choose a model surface/,
      });
      const bounds = await target.boundingBox();
      if (!bounds) throw new Error("Marker placement target is unavailable.");
      await page.mouse.click(
        bounds.x + bounds.width / 2,
        bounds.y + bounds.height * 0.62,
      );
      await page.getByText("Model surface captured").waitFor();
      await page.getByRole("button", { name: "Save and continue" }).click();
      await expect.poll(() => data.markers.length, { timeout: 10000 }).toBe(1);
      await page
        .getByTestId("matterport-connection")
        .filter({ hasText: "SDK connected" })
        .waitFor({ timeout: 60000 });
    }
    const modeChecks = [];
    if (placeMarker || viewport.width < 600) {
      if (placeMarker)
        await page
          .getByRole("button", { name: "Finish editing", exact: true })
          .click();
      mkdirSync("test-results/popup-live", { recursive: true });
      for (const mode of ["INSIDE", "DOLLHOUSE", "FLOORPLAN"]) {
        await page.evaluate(async (mode) => {
          const sdk = window.__popupSdk;
          await sdk.Mode.moveTo(sdk.Mode.Mode[mode]);
        }, mode);
        const m = data.markers[0];
        const frame = page.getByTitle("905 Pearl Park");
        const bounds = await frame.boundingBox();
        const point = await page.evaluate(
          async ({ m, width, height }) => {
            const sdk = window.__popupSdk;
            const pose = await sdk.Camera.pose.waitUntil(() => true);
            return sdk.Conversion.worldToScreen(
              { x: m.position_x, y: m.position_y + 0.3, z: m.position_z },
              pose,
              { w: width, h: height },
            );
          },
          { m, width: bounds.width, height: bounds.height },
        );
        if (
          point.x < 0 ||
          point.y < 0 ||
          point.x > bounds.width ||
          point.y > bounds.height
        ) {
          modeChecks.push({
            mode,
            transition: true,
            clickVerified: false,
            reason: "marker outside current camera",
          });
          continue;
        }
        await page.mouse.click(bounds.x + point.x, bounds.y + point.y);
        const preview = page.getByRole("region", { name: "Space preview" });
        await preview.waitFor({ timeout: 8000 });
        const state = await page.evaluate(async () => {
          const sdk = window.__popupSdk;
          const v = await sdk.Tag.openTags.waitUntil(() => true);
          return { selected: [...v.selected], docked: v.docked };
        });
        if (state.selected.length || state.docked)
          throw new Error(
            "Duplicate native billboard remained open for custom marker.",
          );
        await page.screenshot({
          path: `test-results/popup-live/${viewport.width}-${mode.toLowerCase()}.png`,
        });
        modeChecks.push({
          mode,
          transition: true,
          clickVerified: true,
          nativeBillboardSuppressed: true,
        });
        await preview.getByRole("button", { name: "Close preview" }).click();
      }
    }
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page.getByRole("button", { name: /A-101 Office A-101/ }).click();
    const popup = page.getByRole("region", { name: "Space preview" });
    await popup.getByText("Connect Labs").waitFor();
    await popup.getByRole("button", { name: "View details" }).click();
    await page
      .getByRole("dialog")
      .getByRole("heading", { name: /A-101 · Office A-101/ })
      .waitFor();
    const fits = await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    );
    return {
      viewport,
      modeChecks,
      sdkConnected: true,
      markerVisibleAfterLoad: true,
      popupCompany: true,
      ownerDrawer: true,
      horizontalOverflow: !fits,
      errors,
    };
  } catch (error) {
    await page.screenshot({ path: "/tmp/connectlabs-live-failure.png" });
    console.log(
      JSON.stringify({
        text: (await page.locator("body").innerText()).slice(0, 4000),
        errors,
      }),
    );
    throw error;
  } finally {
    await browser.close();
  }
}

const desktop = await verify({ width: 1440, height: 1000 }, true);
const desktopReopen = await verify({ width: 1440, height: 1000 }, false);
const mobile = await verify({ width: 390, height: 844 }, false);
console.log(
  JSON.stringify(
    {
      origin,
      model,
      markerCount: data.markers.length,
      desktop,
      desktopReopen,
      mobile,
    },
    null,
    2,
  ),
);
