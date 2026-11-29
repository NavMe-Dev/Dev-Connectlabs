import { createClient } from "@supabase/supabase-js";
import { chromium, expect } from "@playwright/test";
import { readFileSync, mkdirSync } from "node:fs";
process.loadEnvFile(".env");
const state = JSON.parse(
  readFileSync("/tmp/spatial-studio-production-workflow.json", "utf8"),
);
const source = JSON.parse(readFileSync("src/lib/pearl-l7.json", "utf8"));
const api = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const check = ({ data, error }) => {
  if (error) throw error;
  return data;
};
check(
  await api.auth.signInWithPassword({
    email: state.email,
    password: state.password,
  }),
);
const building = check(
  await api
    .from("spatial_buildings")
    .insert({
      owner_id: state.id,
      name: "Room Navigation Isolated Verification",
    })
    .select()
    .single(),
);
let browser;
try {
  const scanId = check(
    await api.rpc("spatial_save_scan", {
      scan_id: null,
      bid: building.id,
      scan_name: "Room Navigation Verification",
      model: "3fQTGVuERsL",
      url: "https://my.matterport.com/show/?m=3fQTGVuERsL",
      notes: "",
      floor_ids: [],
    }),
  );
  const rooms = check(
    await api
      .from("spatial_spaces")
      .insert(
        ["L-30", "L-27"].map((office_number) => ({
          building_id: building.id,
          office_number,
          name: "Isolated navigation fixture",
          type: "Private office",
          status: "Available",
        })),
      )
      .select(),
  );
  const blueprint = check(
    await api
      .from("spatial_blueprints")
      .insert({
        building_id: building.id,
        scan_id: scanId,
        source_key: "pearl-l7",
        asset_path: source.asset,
        source_sha256: source.sha256,
        width: source.width,
        height: source.height,
      })
      .select()
      .single(),
  );
  check(
    await api.from("spatial_room_polygons").insert(
      rooms.map((room) => {
        const r = source.rooms.find(
          (s) => s.room_number === room.office_number,
        );
        return {
          building_id: building.id,
          blueprint_id: blueprint.id,
          source_room_key: r.key,
          room_number: r.room_number,
          room_type: r.room_type,
          points: r.points,
          approved: true,
          rentable: true,
          space_id: room.id,
        };
      }),
    ),
  );
  browser = await chromium.launch({ channel: "chrome", headless: false });
  const report = {};
  async function open(width) {
    const context = await browser.newContext({
      viewport: { width, height: 1000 },
    });
    const page = await context.newPage();
    await page.route(/\/src\/lib\/matterport-sdk\.ts(?:\?t=\d+)?$/, (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `import * as real from '/src/lib/matterport-sdk.ts?room-nav-probe=1';export const sdkError=real.sdkError;export const matterportFailure=real.matterportFailure;export const raycastPosition=real.raycastPosition;export async function connectMatterport(...args){const c=await real.connectMatterport(...args);window.__navSdk=c.sdk;return c;}`,
      }),
    );
    await page.goto("http://127.0.0.1:5173/editor");
    await page.getByLabel("Email address").fill(state.email);
    await page.getByLabel("Password", { exact: true }).fill(state.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
      { timeout: 90000 },
    );
    return { context, page };
  }
  const { context, page } = await open(1440);
  let navs = 0;
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame().parentFrame()) navs++;
  });
  const locations = await page.evaluate(async () => {
    const sdk = window.__navSdk;
    let current;
    let sweeps = [];
    const a = sdk.Sweep.current.subscribe((v) => (current = v)),
      b = sdk.Sweep.data.subscribe({
        onCollectionUpdated: (c) => (sweeps = Object.values(c)),
      });
    await new Promise((r) => setTimeout(r, 500));
    const hit = await sdk.Renderer.getWorldPositionData({ x: 500, y: 500 });
    const other = sweeps.find(
      (s) => s.enabled && current.neighbors.includes(s.id),
    );
    a.cancel();
    b.cancel();
    return { hit: hit.position, first: current.id, second: other.id };
  });
  if (!locations.hit)
    throw new Error("No actual surface hit for isolated markers");
  check(
    await api.from("spatial_markers").insert(
      rooms.map((r) => ({
        building_id: building.id,
        scan_id: scanId,
        space_id: r.id,
        title: r.office_number,
        visible: true,
        position_x: locations.hit.x,
        position_y: locations.hit.y,
        position_z: locations.hit.z,
      })),
    ),
  );
  const originalMarkers = check(
    await api.from("spatial_markers").select().eq("scan_id", scanId),
  );
  // Capture each target via the actual owner controls. Locations are SDK test fixtures,
  // not claims that these are the owner's real L-30/L-27 entrances.
  for (const room of rooms) {
    if (room.office_number === "L-27")
      await page.evaluate(async (id) => {
        const sdk = window.__navSdk;
        await sdk.Sweep.moveTo(id, {
          transition: sdk.Sweep.Transition.INSTANT,
        });
      }, locations.second);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page
      .getByLabel("Search room, space or company")
      .fill(room.office_number);
    await page.locator(".space-result-focus").click();
    await page
      .getByRole("button", { name: "Set Room Viewpoint", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Capture Current Viewpoint", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Save Room Viewpoint", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Test Room Navigation" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Test Room Navigation" }).click();
    await expect(
      page.getByText(`Arrived at ${room.office_number}.`, { exact: true }),
    ).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: "Close preview" }).click();
  }
  const targets = check(
    await api.from("spatial_room_viewpoints").select().eq("scan_id", scanId),
  );
  if (targets.length !== 2 || targets[0].sweep_id === targets[1].sweep_id)
    throw new Error("Distinct saved sweeps were not persisted");
  async function blueprintNavigation(page, number) {
    await page
      .getByRole("button", { name: "Level 7 FloorPlan", exact: true })
      .click();
    await page
      .locator(`[data-room-key="pearl-l7-${number.toLowerCase()}"]`)
      .press("Enter");
    await page
      .getByRole("button", { name: "Go to Room in 3D", exact: true })
      .click();
    await expect(
      page.getByText(`Arrived at ${number}.`, { exact: true }),
    ).toBeVisible({ timeout: 20000 });
    const current = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const sub = window.__navSdk.Sweep.current.subscribe((v) => {
            resolve(v.id);
            setTimeout(() => sub.cancel(), 0);
          });
        }),
    );
    const room = rooms.find((r) => r.office_number === number);
    if (current !== targets.find((v) => v.space_id === room.id).sweep_id)
      throw new Error("Wrong sweep reached");
    await page.getByRole("button", { name: "Close preview" }).click();
  }
  await blueprintNavigation(page, "L-30");
  await blueprintNavigation(page, "L-27");
  await page.evaluate(async () => {
    const sdk = window.__navSdk;
    await sdk.Mode.moveTo(sdk.Mode.Mode.DOLLHOUSE);
  });
  await expect(page.locator(".room-navigation-label").first()).toBeVisible({
    timeout: 15000,
  });
  mkdirSync("/tmp/connectlabs-room-navigation", { recursive: true });
  await page.screenshot({
    path: "/tmp/connectlabs-room-navigation/dollhouse-1440.png",
  });
  report.desktop = {
    twoTargets: true,
    blueprint: true,
    dollhouseLabels: true,
    noIframeReload: navs === 0,
  };
  await page.reload();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
    { timeout: 90000 },
  );
  await blueprintNavigation(page, "L-30");
  report.refresh = true;
  await page
    .getByRole("button", { name: "Settings and account", exact: true })
    .click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await context.close();
  const mobile = await open(390);
  await blueprintNavigation(mobile.page, "L-27");
  await mobile.page.screenshot({
    path: "/tmp/connectlabs-room-navigation/room-390.png",
  });
  report.freshLoginMobile = true;
  await mobile.context.close();
  const after = check(
    await api.from("spatial_markers").select().eq("scan_id", scanId),
  );
  if (JSON.stringify(after) !== JSON.stringify(originalMarkers))
    throw new Error("Markers changed during navigation");
  report.markerIdsAndCoordinatesUnchanged = true;
  report.roomCount = check(
    await api
      .from("spatial_spaces")
      .select("id")
      .eq("building_id", building.id),
  ).length;
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  check(await api.from("spatial_buildings").delete().eq("id", building.id));
  await api.auth.signOut({ scope: "global" });
  console.log(
    "Isolated application records and sessions cleaned up; remove the temporary Auth identity next.",
  );
}
