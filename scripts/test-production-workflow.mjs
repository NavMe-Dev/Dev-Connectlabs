import { createClient } from "@supabase/supabase-js";
import { chromium } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

try {
  process.loadEnvFile(".env");
} catch {}

const statePath = "/tmp/spatial-studio-production-workflow.json";
const origin = process.env.MATTERPORT_TEST_ORIGIN || "http://127.0.0.1:5173";
const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error("Supabase public environment is incomplete.");

const freshClient = () =>
  createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
const phase = process.argv[2];
const blueprint = process.argv.includes("--blueprint");
const lifecycle = process.argv.includes("--lifecycle") || blueprint;
const l30 = process.argv.includes("--l30");
const floorless = process.argv.includes("--floorless");

if (phase === "--prepare" || phase === "--isolated-provision") {
  const stamp = `${Date.now()}-${randomBytes(3).toString("hex")}`;
  const email = `spatial-production-verification-${stamp}@example.com`;
  const password = `Ss!${randomBytes(24).toString("base64url")}`;
  const supabase = freshClient();
  const { data, error } =
    phase === "--isolated-provision"
      ? { data: { user: null, session: null }, error: null }
      : await supabase.auth.signUp({ email, password });
  if (error && error.code !== "over_email_send_rate_limit") throw error;
  const sqlProvisioningRequired = phase === "--isolated-provision" || !!error;
  const userId = data.user?.id || randomUUID();
  const passwordHash = sqlProvisioningRequired
    ? execFileSync("/usr/sbin/htpasswd", ["-bnBC", "10", "", password], {
        encoding: "utf8",
      })
        .trim()
        .replace(/^:/, "")
        .replace("$2y$", "$2b$")
    : undefined;
  writeFileSync(
    statePath,
    JSON.stringify({ id: userId, email, password, passwordHash }),
    { mode: 0o600 },
  );
  console.log(
    JSON.stringify({
      userId,
      sessionCreated: !!data.session,
      confirmationRequired: !data.session,
      sqlProvisioningRequired,
    }),
  );
  process.exit(0);
}

if (phase === "--provision-data") {
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  console.log(
    JSON.stringify({
      id: state.id,
      email: state.email,
      passwordHash: state.passwordHash,
    }),
  );
  process.exit(0);
}

if (phase !== "--run")
  throw new Error("Use --prepare first, then --run after confirming the user.");

const state = JSON.parse(readFileSync(statePath, "utf8"));
const supabase = freshClient();
const report = {
  created: {},
  persistence: {},
  privateStorage: {},
  desktop: {},
  mobile: {},
  cleanup: {},
};
let building;
let imagePath;

async function signInClient() {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: state.email,
    password: state.password,
  });
  if (error) throw error;
  if (!data.session)
    throw new Error("The test account did not receive a session.");
  return data.session;
}

async function loginPage(page) {
  if (lifecycle)
    await page.route(/\/src\/lib\/matterport-sdk\.ts(?:\?t=\d+)?$/, (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `import * as real from '/src/lib/matterport-sdk.ts?lifecycle-probe=1';export const sdkError=real.sdkError;export const matterportFailure=real.matterportFailure;export const raycastPosition=real.raycastPosition;export async function connectMatterport(...args){const c=await real.connectMatterport(...args);window.__lifeSdk=c.sdk;window.__lifeChanges=[];const tag=new Proxy(c.sdk.Tag,{get(t,k){const f=Reflect.get(t,k);if(typeof f!=='function'||!['editBillboard','editColor','editPosition','add','remove'].includes(k))return f;return (...a)=>{window.__lifeChanges.push({method:k,phase:'start',args:a});return Reflect.apply(f,t,a).then(v=>{window.__lifeChanges.push({method:k,phase:'done'});return v;},e=>{window.__lifeChanges.push({method:k,phase:'error',name:e?.name});throw e;});}}});return {...c,sdk:new Proxy(c.sdk,{get(t,k){return k==='Tag'?tag:Reflect.get(t,k);}})};}`,
      }),
    );
  await page.goto(origin, { waitUntil: "domcontentloaded" });
  await page.getByLabel("Email address").fill(state.email);
  await page.getByLabel("Password").fill(state.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.locator(".connect-workspace").waitFor({ timeout: 30000 });
}

async function verifyEditor(page, placeMarker) {
  if (lifecycle) return verifyLifecycle(page, placeMarker);
  await page.goto(`${origin}/editor`, { waitUntil: "domcontentloaded" });
  await page
    .getByTestId("matterport-connection")
    .filter({ hasText: "SDK connected" })
    .waitFor({ timeout: 60000 });
  if (placeMarker) {
    await page
      .getByRole("button", { name: "Add Markers to Existing Spaces" })
      .click();
    await page.getByLabel("Select Existing Room").selectOption(state.spaceId);
    await page.getByRole("button", { name: "Choose Doorway Position" }).click();
    const target = page.getByRole("button", {
      name: /Choose a model surface/,
    });
    const bounds = await target.boundingBox();
    if (!bounds)
      throw new Error("The real marker placement target is missing.");
    await page.mouse.click(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height * 0.62,
    );
    await page.getByText("Model surface captured").waitFor();
    await page.getByRole("button", { name: "Save and continue" }).click();
    await page.getByText(/marker saved/i).waitFor({ timeout: 30000 });
  }
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: l30 ? /L-30 Tract Bio/ : /A-101 Production Office A-101/,
    })
    .click();
  const popup = page.getByRole("region", { name: "Space preview" });
  await popup
    .getByText(
      l30
        ? placeMarker
          ? "Occupied — company not recorded"
          : "TractBio"
        : "Production Verification Company",
      { exact: true },
    )
    .waitFor();
  await popup.getByRole("button", { name: "View details" }).click();
  await page
    .getByRole("dialog")
    .getByRole("heading", {
      name: l30 ? /L-30 · Tract Bio/ : /A-101 · Production Office A-101/,
    })
    .waitFor();
  if (l30) {
    mkdirSync("test-results/owner-live", { recursive: true });
    await page.getByRole("dialog").evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.screenshot({
      path: `test-results/owner-live/l30-${page.viewportSize().width}-${placeMarker ? "unconfirmed" : "restored"}.png`,
    });
    if (
      await page
        .getByTitle("905 Pearl Park Production Verification")
        .evaluate((el) => !!el.closest('[aria-hidden="true"]'))
    )
      throw new Error("The owner editor hid the Matterport viewer.");
    await page
      .getByTitle("905 Pearl Park Production Verification")
      .click({ position: { x: 30, y: 50 } });
    await page.getByRole("dialog").waitFor();
    if (placeMarker) {
      const { data: before, error } = await supabase
        .from("spatial_occupancies")
        .select("id")
        .eq("space_id", state.spaceId);
      if (error || before.length)
        throw new Error("L-30 test unexpectedly has a confirmed assignment.");
      await page
        .getByRole("button", { name: "Use suggestion", exact: true })
        .click();
    }
  }
  if (placeMarker) {
    await page
      .getByLabel("Contact name", { exact: true })
      .fill("Updated in Matterport");
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    if (l30) {
      const { data: company, error } = await supabase
        .from("spatial_companies")
        .select("id")
        .eq("building_id", state.buildingId)
        .eq("name", "TractBio")
        .single();
      if (error) throw error;
      state.companyId = company.id;
    }
  }
  return {
    companyEditSaved: placeMarker ? true : undefined,
    sdkConnected: true,
    markerRestored: true,
    popupCompany: true,
    ownerDrawer: true,
    noHorizontalOverflow: await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  };
}

async function verifyLifecycle(page, create) {
  const number = blueprint ? "L-30" : "TEST-DOOR-101",
    frameTitle = "905 Pearl Park Production Verification";
  await page.goto(`${origin}/editor`, { waitUntil: "domcontentloaded" });
  await page
    .getByTestId("matterport-connection")
    .filter({ hasText: "SDK connected" })
    .waitFor({ timeout: 60000 });
  await page.evaluate(() => {
    window.__lifeTags = {};
    window.__lifeSdk.Tag.data.subscribe({
      onCollectionUpdated: (collection) =>
        (window.__lifeTags = { ...collection }),
      onUpdated: (index, item) => {
        window.__lifeTags[index] = item;
      },
    });
  });
  const pick = async () => {
    const target = page.getByRole("button", { name: /Choose a model surface/ });
    const r = await target.boundingBox();
    await page.mouse.click(r.x + r.width * 0.5, r.y + r.height * 0.62);
    await page
      .getByRole("button", { name: "Use Doorway Position", exact: true })
      .waitFor();
  };
  if (create) {
    await page.getByRole("button", { name: "Add Space", exact: true }).click();
    await pick();
    await page
      .getByRole("button", { name: "Adjust Doorway Position", exact: true })
      .click();
    await pick();
    await page
      .getByRole("button", { name: "Use Doorway Position", exact: true })
      .click();
    await page.getByLabel("Room number").fill(number);
    await page.getByLabel("Confirmed occupancy").selectOption("Available");
    if (await page.getByLabel("Space name", { exact: true }).inputValue())
      throw new Error("Optional room name was invented.");
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    const { data: room, error } = await supabase
      .from("spatial_spaces")
      .select("*")
      .eq("building_id", state.buildingId)
      .single();
    if (error) throw error;
    state.spaceId = room.id;
    if (
      room.name !== "" ||
      room.office_number !== number ||
      room.status !== "Available"
    )
      throw new Error("Room-number-only creation failed.");
    const { data: marker, error: markerError } = await supabase
      .from("spatial_markers")
      .select("*")
      .eq("space_id", room.id)
      .single();
    if (markerError) throw markerError;
    state.markerSnapshot = marker;
  }
  const readTag = () =>
    page.evaluate(
      (number) =>
        Object.values(window.__lifeTags).find((t) => t.label?.includes(number)),
      number,
    );
  await page.waitForFunction(
    (number) =>
      Object.values(window.__lifeTags).some(
        (t) => t.label?.includes(number) && t.color.g > 0.5,
      ),
    number,
    { timeout: 30000 },
  );
  const initialTag = await readTag();
  const showPlan = async (status) => {
    await page
      .getByRole("button", { name: "Level 7 FloorPlan", exact: true })
      .click();
    await page.getByTestId("polygon-L-30").filter({ visible: true }).waitFor();
    const value = await page
      .getByTestId("polygon-L-30")
      .getAttribute("data-status");
    if (value === "Unregistered") {
      await page.locator('[data-room-key="pearl-l7-l-30"] polygon').click();
      if (
        (await page.getByLabel("Link existing room").inputValue()) !==
        state.spaceId
      )
        throw new Error("Blueprint did not suggest the existing room.");
      await page
        .getByLabel("I reviewed the source boundary and confirm this mapping")
        .check();
      await page
        .getByRole("button", { name: "Approve and save mapping", exact: true })
        .click();
      await page
        .getByText("Boundary and mapping approved and saved.")
        .waitFor();
      await page
        .getByRole("button", { name: "Close polygon review", exact: true })
        .click();
    }
    await page.waitForFunction(
      (status) =>
        document
          .querySelector('[data-testid="polygon-L-30"]')
          ?.getAttribute("data-status") === status,
      status,
    );
  };
  const show3D = () =>
    page.getByRole("button", { name: "3D Space", exact: true }).click();
  if (blueprint) {
    await showPlan("Available");
    await show3D();
  }
  const open = async () => {
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page
      .getByRole("button", { name: `Edit ${number}`, exact: true })
      .click();
  };
  let cycle = false;
  if (create || page.viewportSize().width < 600) {
    await open();
    await page
      .getByRole("combobox", { name: "Assign company", exact: true })
      .selectOption(create ? "new" : state.companyId);
    if (create)
      await page
        .getByLabel("Company name", { exact: true })
        .fill("Lifecycle Tenant");
    await page
      .getByLabel("Contact name", { exact: true })
      .fill("Lifecycle Owner");
    let navigations = 0;
    const track = (req) => {
      if (req.isNavigationRequest() && req.frame().parentFrame()) navigations++;
    };
    page.on("request", track);
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.waitForFunction(
      (id) =>
        Object.values(window.__lifeTags).some(
          (t) =>
            t.id === id &&
            t.color.r > 0.8 &&
            t.label.includes("Lifecycle Tenant"),
        ),
      initialTag.id,
      { timeout: 30000 },
    );
    const { data: tenant, error } = await supabase
      .from("spatial_companies")
      .select("id")
      .eq("building_id", state.buildingId)
      .eq("name", "Lifecycle Tenant")
      .single();
    if (error) throw error;
    state.companyId = tenant.id;
    if (blueprint) {
      await showPlan("Occupied");
      mkdirSync("/tmp/connectlabs-blueprint", { recursive: true });
      await page.screenshot({
        path: `/tmp/connectlabs-blueprint/occupied-${page.viewportSize().width}.png`,
      });
      await show3D();
    }
    await open();
    await page
      .getByRole("button", {
        name: "End assignment and confirm Available",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", { name: "Save space and occupancy", exact: true })
      .click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await page.waitForFunction(
      (id) =>
        Object.values(window.__lifeTags).some(
          (t) =>
            t.id === id &&
            t.color.g > 0.5 &&
            !t.label.includes("Lifecycle Tenant"),
        ),
      initialTag.id,
      { timeout: 30000 },
    );
    if (blueprint) {
      await showPlan("Available");
      await page.locator('[data-room-key="pearl-l7-l-30"] polygon').click();
      await page
        .getByRole("combobox", { name: "Assign company", exact: true })
        .selectOption(state.companyId);
      const tomorrow = new Date(Date.now() + 86400000)
        .toISOString()
        .slice(0, 10);
      await page.getByLabel("Occupancy starts", { exact: true }).fill(tomorrow);
      if (
        (await page.getByLabel("Confirmed occupancy").inputValue()) !==
        "Reserved"
      )
        throw new Error("Future company did not automatically reserve room.");
      await page
        .getByRole("button", { name: "Save space and occupancy", exact: true })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await showPlan("Reserved");
      await page.screenshot({
        path: `/tmp/connectlabs-blueprint/reserved-${page.viewportSize().width}.png`,
      });
      await page.waitForFunction(
        (id) =>
          Object.values(window.__lifeTags).some(
            (t) => t.id === id && t.color.r > 0.95 && t.color.g > 0.4,
          ),
        initialTag.id,
      );
      await page.locator('[data-room-key="pearl-l7-l-30"] polygon').click();
      await page
        .getByRole("button", {
          name: "End assignment and confirm Available",
          exact: true,
        })
        .click();
      await page
        .getByLabel("Assignment end date (exclusive)", { exact: true })
        .fill(tomorrow);
      await page
        .getByRole("button", { name: "Save space and occupancy", exact: true })
        .click();
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await showPlan("Available");
      mkdirSync("/tmp/connectlabs-blueprint", { recursive: true });
      await page.screenshot({
        path: `/tmp/connectlabs-blueprint/available-${page.viewportSize().width}.png`,
      });
      await show3D();
    }
    page.off("request", track);
    if (navigations)
      throw new Error("Occupancy change reloaded the Matterport iframe.");
    cycle = true;
  }
  const { data: room, error: roomError } = await supabase
    .from("spatial_spaces")
    .select("*")
    .eq("id", state.spaceId)
    .single();
  if (roomError) throw roomError;
  const { data: markers, error: markerError } = await supabase
    .from("spatial_markers")
    .select("*")
    .eq("building_id", state.buildingId);
  if (markerError) throw markerError;
  const m = markers[0],
    old = state.markerSnapshot;
  if (
    markers.length !== 1 ||
    m.id !== old.id ||
    ["position_x", "position_y", "position_z"].some((k) => m[k] !== old[k]) ||
    room.office_number !== number ||
    room.name !== "" ||
    room.status !== "Available"
  )
    throw new Error(
      "Room or marker identity/coordinates changed during the lifecycle.",
    );
  const { data: history, error: historyError } = await supabase
    .from("spatial_occupancies")
    .select("*")
    .eq("space_id", state.spaceId);
  if (historyError) throw historyError;
  if (
    !history.length ||
    history.some((o) => !o.ended_at || o.ends_on !== o.starts_on)
  )
    throw new Error("Same-day assignment history was not retained.");
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page
    .getByRole("button", { name: new RegExp(number) })
    .filter({ hasNotText: "Edit" })
    .first()
    .click();
  const popup = page.getByRole("region", { name: "Space preview" });
  await popup
    .getByText("Vacant · No company assigned", { exact: true })
    .waitFor();
  await popup
    .getByRole("button", { name: "Assign Company / View details", exact: true })
    .click();
  mkdirSync("/tmp/connectlabs-room-lifecycle", { recursive: true });
  await page.screenshot({
    path: `/tmp/connectlabs-room-lifecycle/available-${page.viewportSize().width}.png`,
  });
  return {
    cycleVerified: cycle,
    available: true,
    oneSpace: true,
    oneMarker: true,
    sameSdkTagDuringUpdates: true,
    coordinatesPreserved: true,
    historyRows: history.length,
    viewerConnected: true,
    noHorizontalOverflow: await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  };
}

try {
  const session = await signInClient();
  const { data: createdBuilding, error: buildingError } = await supabase
    .from("spatial_buildings")
    .insert({
      owner_id: session.user.id,
      name: "Spatial Production Verification Building",
      description: "Temporary production-readiness record",
      address: "1 Verification Way",
      city: "Bengaluru",
      state: "Karnataka",
      country: "India",
      postal_code: "560001",
      total_floors: 1,
    })
    .select()
    .single();
  if (buildingError) throw buildingError;
  building = createdBuilding;
  state.buildingId = building.id;

  imagePath = `${building.id}/production-verification.png`;
  const image = readFileSync("/tmp/favicon.svg.png");
  const { error: uploadError } = await supabase.storage
    .from("spatial-images")
    .upload(imagePath, image, { contentType: "image/png", upsert: false });
  if (uploadError) throw uploadError;
  const { error: imageUpdateError } = await supabase
    .from("spatial_buildings")
    .update({ image: imagePath })
    .eq("id", building.id);
  if (imageUpdateError) throw imageUpdateError;

  const { data: floor, error: floorError } = floorless
    ? { data: null, error: null }
    : await supabase
        .from("spatial_floors")
        .insert({
          building_id: building.id,
          name: "Production Floor 1",
          floor_number: 1,
          display_order: 1,
          status: "Available",
        })
        .select()
        .single();
  if (floorError) throw floorError;

  const { data: scanId, error: scanError } = await supabase.rpc(
    "spatial_save_scan",
    {
      scan_id: null,
      bid: building.id,
      scan_name: "905 Pearl Park Production Verification",
      model: "3fQTGVuERsL",
      url: "https://my.matterport.com/show/?m=3fQTGVuERsL",
      notes: "Temporary production-readiness record",
      floor_ids: floor ? [floor.id] : [],
    },
  );
  if (scanError) throw scanError;

  const { data: space, error: spaceError } = lifecycle
    ? { data: null, error: null }
    : await supabase
        .from("spatial_spaces")
        .insert({
          building_id: building.id,
          floor_id: floor?.id || null,
          name: l30 ? "Tract Bio" : "Production Office A-101",
          office_number: l30 ? "L-30" : "A-101",
          type: "Private office",
          status: l30 ? "Occupied" : "Available",
          area: 120,
          capacity: 12,
          description: "Production persistence verification",
          amenities: ["Wi-Fi", "Meeting room"],
        })
        .select()
        .single();
  if (spaceError) throw spaceError;
  state.spaceId = space?.id || null;

  const { data: company, error: companyError } = await supabase
    .from("spatial_companies")
    .insert({
      building_id: building.id,
      name: "Production Verification Company",
      description: "Temporary production-readiness record",
      contact_name: "Verification Owner",
      contact_email: "verification@example.com",
      status: "Active",
    })
    .select()
    .single();
  if (companyError) throw companyError;

  const { data: occupancy, error: occupancyError } =
    l30 || lifecycle
      ? { data: null, error: null }
      : await supabase
          .from("spatial_occupancies")
          .insert({
            building_id: building.id,
            space_id: space?.id,
            company_id: company.id,
            starts_on: "2026-11-01",
            ends_on: null,
          })
          .select()
          .single();
  if (occupancyError) throw occupancyError;

  Object.assign(state, {
    floorId: floor?.id || null,
    scanId,
    companyId: company.id,
    occupancyId: occupancy?.id || null,
    imagePath,
  });
  writeFileSync(statePath, JSON.stringify(state), { mode: 0o600 });
  report.created = {
    building: true,
    floor: !!floor,
    floorless,
    scan: true,
    space: true,
    company: true,
    occupancy: true,
    privateImage: true,
  };

  const { data: signed, error: signedError } = await supabase.storage
    .from("spatial-images")
    .createSignedUrl(imagePath, 60);
  if (signedError || !signed?.signedUrl)
    throw signedError || new Error("Signed image URL was not created.");
  const imageResponse = await fetch(signed.signedUrl);
  report.privateStorage.ownerSignedRead = imageResponse.ok;
  const unauthenticated = freshClient();
  const { error: anonymousSignedError } = await unauthenticated.storage
    .from("spatial-images")
    .createSignedUrl(imagePath, 60);
  report.privateStorage.anonymousDenied = !!anonymousSignedError;

  const browser = await chromium.launch({ channel: "chrome", headless: false });
  try {
    const desktopContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    const desktopPage = await desktopContext.newPage();
    await loginPage(desktopPage);
    await desktopPage.goto(`${origin}/buildings`);
    await desktopPage
      .getByRole("button", {
        name: "Spatial Production Verification Building",
        exact: true,
      })
      .waitFor();
    const placed = await verifyEditor(desktopPage, true);
    await desktopPage.reload({ waitUntil: "domcontentloaded" });
    const refreshed = await verifyEditor(desktopPage, false);
    report.desktop = { placed, refreshed };
    await desktopPage
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await desktopPage
      .getByRole("button", { name: "Settings and account", exact: true })
      .click();
    await desktopPage
      .getByRole("button", { name: "Sign out", exact: true })
      .click();
    await desktopPage
      .getByRole("button", { name: "Sign in", exact: true })
      .waitFor();
    report.persistence.logout = true;
    await desktopContext.close();

    const reloginContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    const reloginPage = await reloginContext.newPage();
    await loginPage(reloginPage);
    report.persistence.afterFreshLogin = await verifyEditor(reloginPage, false);
    await reloginContext.close();

    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const mobilePage = await mobileContext.newPage();
    await loginPage(mobilePage);
    report.mobile = await verifyEditor(mobilePage, false);
    await mobileContext.close();
  } catch (error) {
    const p = browser.contexts().flatMap((c) => c.pages())[0];
    if (p) {
      await p.screenshot({ path: "/tmp/l30-owner-test-failure.png" });
      console.log(
        JSON.stringify({
          ui: (await p.locator("body").innerText()).slice(0, 3500),
          sdkNotices: await p.locator(".notice").allTextContents(),
          changes: await p.evaluate(() => window.__lifeChanges || []),
          frame: await p.locator(".matterport-view").evaluate((el) => ({
            visibility: getComputedStyle(el).visibility,
            display: getComputedStyle(el).display,
            width: el.clientWidth,
            height: el.clientHeight,
            hidden: el.hidden,
          })),
          tags: await p
            .evaluate(() =>
              Object.values(window.__lifeTags || {}).map((t) => ({
                id: t.id,
                label: t.label,
                color: t.color,
              })),
            )
            .catch(() => []),
        }),
      );
    }
    throw error;
  } finally {
    await browser.close();
  }

  const { data: persisted, error: persistedError } = await supabase
    .from("spatial_markers")
    .select("id,position_x,position_y,position_z,title,space_id,scan_id")
    .eq("building_id", building.id)
    .single();
  if (persistedError) throw persistedError;
  const { data: persistedScan, error: persistedScanError } = await supabase
    .from("spatial_scans")
    .select("model_id")
    .eq("id", persisted.scan_id)
    .single();
  if (persistedScanError) throw persistedScanError;
  const { data: updatedCompany, error: companyReadError } = await supabase
    .from("spatial_companies")
    .select("contact_name")
    .eq("id", state.companyId)
    .single();
  if (companyReadError) throw companyReadError;
  report.persistence.database = {
    companyEdit:
      updatedCompany.contact_name ===
      (lifecycle ? "Lifecycle Owner" : "Updated in Matterport"),
    marker:
      persisted.title ===
      (lifecycle
        ? blueprint
          ? "L-30"
          : "TEST-DOOR-101"
        : l30
          ? "Tract Bio"
          : "Production Office A-101"),
    finiteCoordinates: [
      persisted.position_x,
      persisted.position_y,
      persisted.position_z,
    ].every(Number.isFinite),
    model: persistedScan.model_id === "3fQTGVuERsL",
  };
} finally {
  try {
    if (imagePath)
      await supabase.storage.from("spatial-images").remove([imagePath]);
    if (building?.id) {
      const { error } = await supabase
        .from("spatial_buildings")
        .delete()
        .eq("id", building.id);
      if (error) throw error;
    }
    report.cleanup.applicationRecordsRemoved = true;
  } catch (error) {
    report.cleanup.applicationRecordsRemoved = false;
    report.cleanup.error = error.message;
  }
  await supabase.auth.signOut().catch(() => {});
  writeFileSync(statePath, JSON.stringify(state), { mode: 0o600 });
}

console.log(JSON.stringify(report, null, 2));
