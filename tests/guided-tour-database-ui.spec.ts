import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
// @ts-expect-error The real isolated database harness is a Node ES module.
import { startGuidedTourStagingServer } from "../scripts/lib/guided-tour-staging-server.mjs";
import { DRAFT_TOUR_STOPS } from "../src/lib/draft-tour-content";
import { trashDraftStop } from "../src/lib/guided-tour-bin";
import type { GuidedTourDraft } from "../src/lib/guided-tour-draft";
import { mockMatterport } from "./fixtures/matterport";
import { supabaseAuthStorageKey } from "./fixtures/supabase";

/** Full production UI over actual isolated SQL/RLS. Authentication and the
 * Matterport provider are fixtures; application RPC results are never mocked.
 */
let staging: Awaited<ReturnType<typeof startGuidedTourStagingServer>>;
test.setTimeout(90_000);
test.beforeEach(async () => {
  staging = await startGuidedTourStagingServer();
});
test.afterEach(async () => {
  await staging?.close();
});

async function connectApp(page: Page) {
  page.on("pageerror", (error) =>
    console.error("Staging UI page error:", error.message),
  );
  page.on("requestfailed", (request) => {
    if (request.url().includes("/rest/v1/"))
      console.error(
        "Staging REST transport failure:",
        new URL(request.url()).pathname,
        request.failure()?.errorText,
      );
  });
  const owner = {
    id: staging.ids.owner,
    email: "owner@tour-staging.test",
    aud: "authenticated",
    role: "authenticated",
    user_metadata: {},
    app_metadata: {},
    created_at: "2026-01-01T00:00:00Z",
  };
  await page.addInitScript(
    ({ owner, key }) => {
      const encode = (value: unknown) =>
        btoa(JSON.stringify(value))
          .replaceAll("=", "")
          .replaceAll("+", "-")
          .replaceAll("/", "_");
      const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: owner.id, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.isolated-fixture`;
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: token,
          refresh_token: "isolated-refresh",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user: owner,
        }),
      );
      (window as any).__testEnableCameraRotate = true;
    },
    { owner, key: supabaseAuthStorageKey },
  );
  await page.route("**/auth/v1/**", (route) => route.fulfill({ json: owner }));
  await page.routeWebSocket(/\/realtime\/v1\//, (socket) => socket.close());
  await page.route("**/__guided-tour-speech/status", (route) =>
    route.fulfill({ json: { available: false } }),
  );
  await page.route("**/functions/v1/guided-tour-generation", (route) =>
    route.fulfill({
      json: {
        enabled: false,
        configured: false,
        jobs: [],
        reason: "The local worker is disabled in this database UI fixture.",
      },
    }),
  );
  await page.route("**/rest/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const response = await fetch(
      `${staging.origin}${url.pathname}${url.search}`,
      {
        method: request.method(),
        headers: {
          Authorization: "Bearer isolated-owner",
          "Content-Type": "application/json",
        },
        ...(request.postData() ? { body: request.postData()! } : {}),
      },
    );
    if (!response.ok)
      console.error(
        "Staging database rejected request:",
        request.method(),
        url.pathname,
        response.status,
      );
    await route.fulfill({
      status: response.status,
      contentType: "application/json",
      body: await response.text(),
    });
  });
  await mockMatterport(page);
  await page.goto("/admin/guided-tours");
  await expect(
    page.getByRole("dialog", { name: "Guided Tours" }),
  ).toBeVisible();
}

function authoritativeFixture() {
  const ids = staging.ids;
  const viewpoint = {
    buildingId: ids.building,
    scanId: ids.scan,
    modelId: ids.model,
    floorId: ids.floor,
    sweepId: "sweep-1",
    rotationX: 10,
    rotationY: 20,
    positionX: 4,
    positionY: 5,
    positionZ: 6,
  };
  let draft: GuidedTourDraft = {
    order: [],
    stops: Object.fromEntries(
      DRAFT_TOUR_STOPS.map((stop) => [
        stop.id,
        { viewpoint, locationReviewed: true },
      ]),
    ),
    updatedAt: "2026-11-27T00:00:00.000Z",
  };
  for (const stop of DRAFT_TOUR_STOPS.slice(-2))
    draft = trashDraftStop(draft, stop.id);
  return JSON.stringify({
    format: "connectlabs-guided-tour-draft",
    version: 1,
    scanId: ids.scan,
    modelId: ids.model,
    exportedAt: "2026-11-27T00:00:00.000Z",
    draft,
  });
}

test("admin UI imports 14/2, isolates a stop generation failure, and reopens the same draft on a second system", async ({
  browser,
}) => {
  test.setTimeout(45_000);
  const first = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
  });
  const second = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
  });
  try {
    const left = await first.newPage();
    const right = await second.newPage();
    await connectApp(left);
    const queued: Record<string, unknown>[] = [];
    const rejected: Record<string, unknown>[] = [];
    const jobs: Record<string, unknown>[] = [];
    const blockedStop = DRAFT_TOUR_STOPS[0].id;
    await left.route(
      "**/functions/v1/guided-tour-generation",
      async (route) => {
        const body = route.request().postDataJSON();
        if (body.action === "generate") {
          if (body.stopId === blockedStop) {
            rejected.push(body);
            return route.fulfill({
              status: 422,
              json: {
                error:
                  "This stop has a provider reservation requiring administrator review.",
              },
            });
          }
          const saved = await staging.db.query(
            `select tr.narration_script from public.guided_tour_translations tr
          join public.guided_tour_stops s on s.id=tr.stop_id join public.guided_tours t on t.draft_version_id=s.version_id
          where s.stable_stop_id=$1 and tr.language_code='en-US'`,
            [body.stopId],
          );
          expect(saved.rows).toHaveLength(1);
          expect(body.sourceHash).toBe(
            createHash("sha256")
              .update(saved.rows[0].narration_script)
              .digest("hex"),
          );
          expect(body.language).toBe("en-US");
          expect(body.voice).toBe("female");
          queued.push(body);
          const job = {
            id: `job-${body.stopId}`,
            stop_id: body.stopId,
            source_hash: body.sourceHash,
            status: "queued",
            completed_units: 0,
            total_units: 2,
          };
          jobs.push(job);
          return route.fulfill({ json: { job, reused: false } });
        }
        return route.fulfill({
          json: {
            enabled: true,
            configured: true,
            worker: { online: false },
            jobs,
          },
        });
      },
    );
    const manager = left.getByRole("dialog", { name: "Guided Tours" });
    await expect(
      manager.getByRole("heading", { name: "Create your first guided tour." }),
    ).toBeVisible();
    expect(
      (
        await staging.db.query(
          "select count(*)::int as n from public.guided_tours",
        )
      ).rows[0].n,
    ).toBe(0);
    await manager.getByRole("button", { name: "Backup & recovery" }).click();
    const source = authoritativeFixture();
    await manager
      .getByLabel("Choose authoritative guided tour export")
      .setInputFiles({
        name: "confirmed-14-stops-2-deleted.json",
        mimeType: "application/json",
        buffer: Buffer.from(source),
      });
    const preview = manager.locator(".guided-tour-migration-preview");
    await expect(
      preview.getByRole("row", { name: "Active stops 14 0" }),
    ).toBeVisible();
    await expect(
      preview.getByRole("row", { name: "Deleted stops 2 0" }),
    ).toBeVisible();
    await preview.getByRole("checkbox").focus();
    await left.keyboard.press("Space");
    await expect(preview.getByRole("checkbox")).toBeChecked();
    await preview
      .getByRole("button", { name: "Import confirmed draft to server" })
      .dispatchEvent("click");
    await expect(manager.getByText("14 stops", { exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      manager.getByText("14 locations ready", { exact: true }),
    ).toBeVisible();
    await expect(
      manager.getByText("14 of 14 locations ready", { exact: true }),
    ).toBeVisible();
    await expect(
      manager.getByRole("button", { name: "Deleted bin (2)", exact: true }),
    ).toBeVisible();
    await expect.poll(() => queued.length).toBe(13);
    expect(new Set(queued.map((body) => body.stopId)).size).toBe(13);
    expect(rejected).toHaveLength(1);
    // Reconnecting retries only the failed stop and preserves its request ID.
    await expect
      .poll(async () => {
        if (rejected.length < 2)
          await left.evaluate(() => window.dispatchEvent(new Event("online")));
        return rejected.length;
      })
      .toBe(2);
    expect(rejected[0].requestId).toBe(rejected[1].requestId);
    expect(queued).toHaveLength(13);
    await connectApp(right);
    const remote = right.getByRole("dialog", { name: "Guided Tours" });
    await remote
      .getByRole("article")
      .filter({ hasText: "Imported Guided Tour" })
      .getByRole("button", { name: "Edit" })
      .click();
    await expect(remote.getByText("14 stops", { exact: true })).toBeVisible();
    await expect(
      remote.getByText("14 locations ready", { exact: true }),
    ).toBeVisible();
    await expect(
      remote.getByRole("button", { name: "Deleted bin (2)", exact: true }),
    ).toBeVisible();
    const original = await staging.db.query(
      "select source_export from public.guided_tour_versions where source_export is not null",
    );
    expect(original.rows[0].source_export).toBe(source);
  } finally {
    await Promise.all([first.close(), second.close()]);
  }
});

test("new administrator can create an empty shared guided tour without importing a template", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
  });
  try {
    const page = await context.newPage();
    await connectApp(page);
    const manager = page.getByRole("dialog", { name: "Guided Tours" });
    await expect(
      manager.getByText("Create your first guided tour."),
    ).toBeVisible();
    await manager
      .getByRole("button", { name: "Create Guided Tour" })
      .first()
      .click();
    await manager
      .getByRole("textbox", { name: "Tour name" })
      .fill("New ConnectLabs Tour");
    await manager
      .getByRole("textbox", { name: "Description" })
      .fill("A tour built from scratch.");
    await manager
      .getByRole("button", { name: "Create tour", exact: true })
      .click();
    await expect(
      manager.getByText("Synced to server", { exact: true }),
    ).toBeVisible();
    await expect(manager.getByText("0 stops", { exact: true })).toBeVisible();
    const rows = await staging.db.query(
      "select id,title,description,draft_revision from public.guided_tours",
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0].title).toBe("New ConnectLabs Tour");
    expect(rows.rows[0].description).toBe("A tour built from scratch.");
    expect(rows.rows[0].draft_revision).toBe(1);
    const stops = await staging.db.query(
      "select count(*)::int as n from public.guided_tour_stops",
    );
    expect(stops.rows[0].n).toBe(0);
    await manager
      .getByRole("button", { name: "Add tour stop", exact: true })
      .click();
    const builder = manager.getByRole("region", { name: "Tour stop builder" });
    await expect(builder).toBeVisible();
    await builder
      .getByRole("button", { name: /Custom Point of Interest/ })
      .click();
    await builder
      .getByRole("textbox", { name: "Point name" })
      .fill("New Welcome Point");
    await builder
      .getByRole("combobox", { name: "Point floor" })
      .selectOption({ label: "Level 7" });
    await builder.getByRole("button", { name: "Continue" }).click();
    await builder.getByRole("button", { name: "Continue" }).click();
    await builder.getByRole("button", { name: "Save Stop" }).click();
    await expect(manager.getByText("1 stops", { exact: true })).toBeVisible();
    const savedStops = await staging.db.query(
      "select count(*)::int as n from public.guided_tour_stops",
    );
    expect(savedStops.rows[0].n).toBe(1);
    await manager.getByRole("button", { name: "All tours" }).click();
    const card = manager
      .getByRole("article")
      .filter({ hasText: "New ConnectLabs Tour" });
    await expect(card).toContainText("A tour built from scratch.");
    await expect(card).toContainText("1 stop");
    const secondContext = await browser.newContext({
      viewport: { width: 1600, height: 1000 },
    });
    try {
      const secondPage = await secondContext.newPage();
      await connectApp(secondPage);
      const secondManager = secondPage.getByRole("dialog", {
        name: "Guided Tours",
      });
      await expect(
        secondManager
          .getByRole("article")
          .filter({ hasText: "New ConnectLabs Tour" }),
      ).toBeVisible();
      await secondManager
        .getByRole("button", { name: "Edit", exact: true })
        .click();
      await expect(
        secondManager.getByText("1 stops", { exact: true }),
      ).toBeVisible();
    } finally {
      await secondContext.close();
    }
    await card.getByRole("button", { name: "Duplicate" }).click();
    await expect(
      manager.getByText("Synced to server", { exact: true }),
    ).toBeVisible();
    await manager.getByRole("button", { name: "All tours" }).click();
    const copy = manager
      .getByRole("article")
      .filter({ hasText: "New ConnectLabs Tour copy" });
    await expect(copy).toContainText("1 stop");
    await copy.getByRole("button", { name: "Archive" }).click();
    await manager.getByText("Archived tours (1)").click();
    await expect(copy).toContainText("Archived");
    const archived = await staging.db.query(
      "select count(*)::int as n from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id where v.document->'draft'->>'tourState'='deleted'",
    );
    expect(archived.rows[0].n).toBe(1);
  } finally {
    await context.close();
  }
});

test("guided tour builder scrolls through the full editor at desktop and phone widths", async ({
  browser,
}) => {
  for (const viewport of [
    { width: 967, height: 896 },
    { width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({ viewport });
    try {
      const page = await context.newPage();
      await connectApp(page);
      const manager = page.getByRole("dialog", { name: "Guided Tours" });
      await manager
        .getByRole("button", { name: "Create Guided Tour" })
        .first()
        .click();
      await manager
        .getByRole("textbox", { name: "Tour name" })
        .fill(`Layout tour ${viewport.width}`);
      await manager
        .getByRole("button", { name: "Create tour", exact: true })
        .click();
      await manager
        .getByRole("button", { name: "Add tour stop", exact: true })
        .click();
      const builder = manager.getByRole("region", {
        name: "Tour stop builder",
      });
      await builder
        .getByRole("button", { name: /Custom Point of Interest/ })
        .click();
      await builder
        .getByRole("textbox", { name: "Point name" })
        .fill("Reception");
      await builder
        .getByRole("combobox", { name: "Point floor" })
        .selectOption({ label: "Level 7" });
      await builder.getByRole("button", { name: "Continue" }).click();
      await builder.getByRole("button", { name: "Continue" }).click();
      await builder.getByRole("button", { name: "Save Stop" }).click();
      await expect(manager.getByText("1 stops", { exact: true })).toBeVisible();
      const scroller = manager.locator(".narrated-manager-content");
      await expect
        .poll(() =>
          scroller.evaluate((el) => el.scrollHeight > el.clientHeight),
        )
        .toBe(true);
      await manager.getByRole("tab", { name: "Narration" }).click();
      await scroller.evaluate((el) => {
        el.scrollTop = 0;
      });
      const scrollBox = await scroller.boundingBox();
      expect(scrollBox).not.toBeNull();
      await page.mouse.move(
        scrollBox!.x + scrollBox!.width / 2,
        scrollBox!.y + scrollBox!.height / 2,
      );
      await page.mouse.wheel(0, 500);
      await expect
        .poll(() => scroller.evaluate((el) => el.scrollTop > 0))
        .toBe(true);
      await scroller.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await expect
        .poll(() => scroller.evaluate((el) => el.scrollTop > 100))
        .toBe(true);
      await expect(manager.locator(".narrated-manager-editor")).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
        )
        .toBe(true);
    } finally {
      await context.close();
    }
  }
});

test("a painting viewpoint with a JPG thumbnail saves to the shared tour", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  });
  try {
    const page = await context.newPage();
    await connectApp(page);
    const manager = page.getByRole("dialog", { name: "Guided Tours" });
    await manager
      .getByRole("button", { name: "Create Guided Tour" })
      .first()
      .click();
    await manager
      .getByRole("textbox", { name: "Tour name" })
      .fill("Painting capture QA");
    await manager
      .getByRole("button", { name: "Create tour", exact: true })
      .click();
    await manager
      .getByRole("button", { name: "Add tour stop", exact: true })
      .click();
    const builder = manager.getByRole("region", { name: "Tour stop builder" });
    await builder
      .getByRole("button", { name: /Custom Point of Interest/ })
      .click();
    await builder.getByRole("textbox", { name: "Point name" }).fill("Painting");
    await builder
      .getByRole("combobox", { name: "Point category" })
      .selectOption("Painting");
    await builder
      .getByRole("combobox", { name: "Point floor" })
      .selectOption({ label: "Level 7" });
    await builder.getByRole("button", { name: "Continue" }).click();
    await builder.getByRole("button", { name: "Continue" }).click();
    await builder.getByRole("button", { name: "Save and Capture" }).click();
    await page.evaluate(() => {
      (window as any).__testPhotographicFrames = true;
      (window as any).__testCaptureJpeg = true;
    });
    const capture = page.getByRole("region", {
      name: "Capture guided tour viewpoint",
    });
    await capture
      .getByRole("button", { name: "Capture Current Viewpoint" })
      .click();
    await expect(capture).not.toBeVisible();
    const saved = await staging.db
      .query(`select v.document#>>array['draft','stops',s.stable_stop_id,'cameraSequence','points','0','viewpoint','thumbnailDataUrl'] as thumbnail,
      v.document#>>array['draft','stops',s.stable_stop_id,'cameraSequence','points','0','viewpoint','sweepId'] as sweep
      from public.guided_tour_stops s join public.guided_tours t on t.draft_version_id=s.version_id
      join public.guided_tour_versions v on v.id=s.version_id`);
    expect(saved.rows[0].thumbnail).toMatch(/^data:image\/jpg;base64,/);
    expect(saved.rows[0].sweep).toBe("sweep-1");
    await page.reload();
    const card = page
      .getByRole("dialog", { name: "Guided Tours" })
      .getByRole("article")
      .filter({ hasText: "Painting capture QA" });
    await expect(card).toContainText("1 stop");
  } finally {
    await context.close();
  }
});

test("a custom Reception point captures a Matterport viewpoint and saves narration to the server", async ({
  browser,
}) => {
  test.setTimeout(45_000);
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
  });
  try {
    const page = await context.newPage();
    await connectApp(page);
    const manager = page.getByRole("dialog", { name: "Guided Tours" });
    await manager
      .getByRole("button", { name: "Create Guided Tour" })
      .first()
      .click();
    await manager
      .getByRole("textbox", { name: "Tour name" })
      .fill("Reception capture QA");
    await manager
      .getByRole("button", { name: "Create tour", exact: true })
      .click();
    await manager
      .getByRole("button", { name: "Add tour stop", exact: true })
      .click();
    const builder = manager.getByRole("region", { name: "Tour stop builder" });
    await builder
      .getByRole("button", { name: /^Custom Point of Interest/ })
      .click();
    await builder
      .getByRole("textbox", { name: "Point name" })
      .fill("Reception art");
    await builder
      .getByRole("combobox", { name: "Point floor" })
      .selectOption({ label: "Level 7" });
    await builder.getByRole("button", { name: "Continue" }).click();
    await builder.getByRole("button", { name: "Continue" }).click();
    await builder
      .getByRole("textbox", { name: "Description", exact: true })
      .fill("Welcome to our reception art.");
    await expect(
      builder.getByRole("combobox", { name: "Narration language" }),
    ).toHaveCount(0);
    await builder.getByRole("button", { name: "Save and Capture" }).click();
    const capture = page.getByRole("region", {
      name: "Capture guided tour viewpoint",
    });
    await expect(capture).toBeVisible();
    await page.evaluate(() =>
      (window as any).__testCamera({ rotation: { x: 3, y: 95 } }),
    );
    await capture
      .getByRole("button", { name: "Capture Current Viewpoint" })
      .click();
    await expect(manager.getByText("1 stops", { exact: true })).toBeVisible();
    const result = await staging.db
      .query(`select s.source_snapshot->>'type' as source_type,s.location_approved,
      (select count(*)::int from public.guided_tour_viewpoints vp where vp.stop_id=s.id) as viewpoints,
      v.document#>>array['draft','stops',s.stable_stop_id,'cameraSequence','points','0','rotation','angle'] as rotation_angle,
      v.document#>>array['draft','stops',s.stable_stop_id,'cameraSequence','points','0','viewpoint','rotationY'] as camera_yaw,
      (select count(*)::int from public.guided_tour_translations tr where tr.stop_id=s.id) as translations
      from public.guided_tour_stops s join public.guided_tours t on t.draft_version_id=s.version_id
      join public.guided_tour_versions v on v.id=s.version_id`);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      source_type: "custom_poi",
      viewpoints: 1,
      translations: 1,
      rotation_angle: "110",
      camera_yaw: "95",
      location_approved: false,
    });
    await page.reload();
    const refreshed = page.getByRole("dialog", { name: "Guided Tours" });
    const card = refreshed
      .getByRole("article")
      .filter({ hasText: "Reception capture QA" });
    await expect(card).toContainText("0/1 locations ready");
    await card.getByRole("button", { name: "Edit" }).click();
    await expect(refreshed.getByText("1 stops", { exact: true })).toBeVisible();
    await expect(
      refreshed.getByText("Review captured view", { exact: true }),
    ).toBeVisible();
    await refreshed.getByRole("tab", { name: "Camera Sequence" }).click();
    const sequence = refreshed.getByRole("region", {
      name: "Camera sequence setup",
    });
    await sequence.getByLabel("Movement type").selectOption("walkthrough");
    await sequence.getByRole("button", { name: "Add Scan Point" }).click();
    const secondCapture = page.getByRole("region", {
      name: "Capture guided tour viewpoint",
    });
    await expect(secondCapture).toBeVisible();
    await page.evaluate(() =>
      (window as any).__testMoveToSweep({
        id: "sweep-2",
        position: { x: 7, y: 2, z: 8 },
      }),
    );
    await secondCapture
      .getByRole("button", { name: "Capture Current View" })
      .click();
    await expect
      .poll(async () => {
        const twoPoints = await staging.db
          .query(`select jsonb_array_length(v.document#>array['draft','stops',s.stable_stop_id,'cameraSequence','points']) as points
        from public.guided_tour_stops s join public.guided_tours t on t.draft_version_id=s.version_id
        join public.guided_tour_versions v on v.id=s.version_id`);
        return twoPoints.rows[0]?.points;
      })
      .toBe(2);
    const original = await staging.db.query(
      "select count(*)::int as spaces from public.spatial_spaces",
    );
    expect(original.rows[0].spaces).toBe(0);
  } finally {
    await context.close();
  }
});

test("an existing room preserves its view and 360-degree action with English female narration only", async ({
  browser,
}) => {
  test.setTimeout(30_000);
  const roomId = "71111111-1111-4111-8111-111111111111";
  await staging.db.exec(`
    insert into public.spatial_spaces(id,building_id,floor_id,name,office_number,type,public_published,public_description)
    values('${roomId}','${staging.ids.building}','${staging.ids.floor}','QA Laboratory','L-31','Other',true,true);
    insert into public.spatial_room_viewpoints(building_id,scan_id,space_id,model_id,sweep_id,position_x,position_y,position_z,rotation_x,rotation_y)
    values('${staging.ids.building}','${staging.ids.scan}','${roomId}','${staging.ids.model}','sweep-1',4,5,6,10,20);
  `);
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
  });
  try {
    const page = await context.newPage();
    await connectApp(page);
    const generated: Record<string, unknown>[] = [];
    const jobs: Record<string, unknown>[] = [];
    await page.route(
      "**/functions/v1/guided-tour-generation",
      async (route) => {
        const body = route.request().postDataJSON();
        if (body.action === "generate") {
          const saved = await staging.db.query(
            `select tr.narration_script from public.guided_tour_translations tr
          join public.guided_tour_stops s on s.id=tr.stop_id join public.guided_tours t on t.draft_version_id=s.version_id
          where s.stable_stop_id=$1 and tr.language_code='en-US'`,
            [body.stopId],
          );
          expect(saved.rows).toHaveLength(1);
          expect(body.sourceHash).toBe(
            createHash("sha256")
              .update(saved.rows[0].narration_script)
              .digest("hex"),
          );
          expect(body.language).toBe("en-US");
          expect(body.voice).toBe("female");
          generated.push(body);
          const job = {
            id: `job-${body.sourceHash}`,
            stop_id: body.stopId,
            source_hash: body.sourceHash,
            status: "queued",
            completed_units: 0,
            total_units: 2,
          };
          jobs.unshift(job);
          return route.fulfill({ json: { job, reused: false } });
        }
        return route.fulfill({
          json: {
            enabled: true,
            configured: true,
            worker: { online: false },
            jobs,
          },
        });
      },
    );
    const manager = page.getByRole("dialog", { name: "Guided Tours" });
    await manager
      .getByRole("button", { name: "Create Guided Tour" })
      .first()
      .click();
    await manager
      .getByRole("textbox", { name: "Tour name" })
      .fill("Room showcase QA");
    await manager
      .getByRole("button", { name: "Create tour", exact: true })
      .click();
    await manager
      .getByRole("button", { name: "Add tour stop", exact: true })
      .click();
    const builder = manager.getByRole("region", { name: "Tour stop builder" });
    await builder.getByRole("searchbox", { name: "Search rooms" }).fill("L-31");
    await builder.getByRole("radio", { name: /^L-31/ }).check();
    await builder.getByRole("button", { name: "Continue" }).click();
    await expect(
      builder.getByRole("button", { name: /^360-Degree Room Showcase/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await builder.getByRole("button", { name: "Continue" }).click();
    await builder
      .getByRole("checkbox", {
        name: "I checked that the saved view is inside the room and suitable for this showcase.",
      })
      .check();
    await builder.getByRole("button", { name: "Save Stop" }).click();
    await expect(manager.getByText("1 stops", { exact: true })).toBeVisible();
    const result = await staging.db
      .query(`select s.room_id,s.presentation_type,s.source_snapshot->>'type' as source_type,
      (select count(*)::int from public.guided_tour_viewpoints v where v.stop_id=s.id) as viewpoints,
      (select count(*)::int from public.guided_tour_actions a where a.stop_id=s.id) as actions
      from public.guided_tour_stops s`);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      room_id: roomId,
      presentation_type: "room_360",
      source_type: "existing_space",
      viewpoints: 1,
    });
    expect(result.rows[0].actions).toBeGreaterThan(0);
    await manager.getByRole("tab", { name: "Narration" }).click();
    await manager
      .getByRole("textbox", { name: "Description", exact: true })
      .fill("Welcome to the updated QA laboratory.");
    await expect(
      manager.getByRole("combobox", { name: "Generated voices" }),
    ).toHaveCount(0);
    // The actual shared SQL save must finish before automatic generation sees
    // this script. No Save or Generate button is used in this workflow.
    const editedHash = createHash("sha256")
      .update("Welcome to the updated QA laboratory.")
      .digest("hex");
    await expect
      .poll(
        () => generated.filter((body) => body.sourceHash === editedHash).length,
      )
      .toBe(1);
    await expect(manager.getByLabel("Description saving status")).toHaveText(
      "Description saved",
    );
    await expect
      .poll(async () => {
        const saved = await staging.db
          .query(`select s.room_id,s.location_approved,
        (select count(*)::int from public.guided_tour_actions a where a.stop_id=s.id) as actions
        from public.guided_tour_stops s join public.guided_tours t on t.draft_version_id=s.version_id`);
        const row = saved.rows[0];
        return (
          row?.room_id === roomId &&
          row.location_approved === true &&
          row.actions > 0
        );
      })
      .toBe(true);
    await page.reload();
    const card = manager
      .getByRole("article")
      .filter({ hasText: "Room showcase QA" });
    await card.getByRole("button", { name: "Edit", exact: true }).click();
    await manager.getByRole("tab", { name: "Narration" }).click();
    await expect(
      manager.getByRole("combobox", { name: "Generated voices" }),
    ).toHaveCount(0);
    await expect(
      manager.getByRole("textbox", {
        name: "Description",
        exact: true,
      }),
    ).toHaveValue("Welcome to the updated QA laboratory.");
    await expect(manager.getByLabel("Audio generation status")).toContainText(
      "Generation worker offline",
    );
    const recordingReview = manager.getByRole("region", {
      name: "English female audio approval for Room showcase QA",
    });
    await expect(recordingReview.getByRole("combobox")).toHaveCount(0);
    await expect(
      manager.getByRole("textbox", { name: "Narration script", exact: true }),
    ).toHaveCount(0);
    const viewer = page.locator("iframe");
    await expect(viewer).toHaveCount(1);
    await viewer.evaluate((element) =>
      element.setAttribute("data-narration-retained", "true"),
    );
    await expect(viewer).toHaveAttribute("data-narration-retained", "true");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      manager.getByRole("textbox", { name: "Description", exact: true }),
    ).toBeVisible();
    expect(
      await manager.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await manager
      .getByRole("region", { name: "English female narration" })
      .screenshot({
        path: "artifacts/guided-tour-local-narration/sql-narration-mobile.png",
      });
    await page.setViewportSize({ width: 1440, height: 900 });
    await manager
      .getByRole("button", { name: "Check readiness to publish" })
      .click();
    await expect(
      manager.getByText(
        "Enabled narration option: English (United States) · Female.",
      ),
    ).toBeVisible();
    await expect(manager.getByText(/required assets: 1/)).toBeVisible();
    await expect(manager.getByText(/ar female ·/)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

for (const width of [1440, 390]) {
  test(`${width}px confirmed showcase survives Quick Setup and server reload`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await connectApp(page);
    const exported = JSON.parse(authoritativeFixture());
    const viewpoint = exported.draft.stops[DRAFT_TOUR_STOPS[0].id].viewpoint;
    const sequence = {
      version: 1,
      movementType: "showcase",
      maxPoints: 8,
      reviewed: true,
      actions: [],
      points: Array.from({ length: 5 }, (_, index) => ({
        id: `point-${index}`,
        name: `Story ${index + 1}`,
        reviewed: true,
        viewpoint: { ...viewpoint, rotationY: 20 + index * 20 },
        holdMs: 0,
        transition: "smooth",
      })),
    };
    exported.draft = {
      itinerary: "custom",
      playbackMode: "browser-speech",
      order: ["custom:c3", "custom:r705"],
      frozenStopIds: ["custom:c3", "custom:r705"],
      customStops: {
        "custom:c3": { ...DRAFT_TOUR_STOPS[0], id: "custom:c3", title: "C-3" },
        "custom:r705": {
          ...DRAFT_TOUR_STOPS[1],
          id: "custom:r705",
          title: "R705",
        },
      },
      stops: {
        "custom:c3": { viewpoint, locationReviewed: true },
        "custom:r705": {
          viewpoint,
          locationReviewed: false,
          cameraSequence: sequence,
        },
      },
      updatedAt: new Date().toISOString(),
    };
    let manager = page.getByRole("dialog", { name: "Guided Tours" });
    await manager.getByRole("button", { name: "Backup & recovery" }).click();
    await manager
      .getByLabel("Choose authoritative guided tour export")
      .setInputFiles({
        name: "two-location-regression.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(exported)),
      });
    const preview = manager.locator(".guided-tour-migration-preview");
    await preview.getByRole("checkbox").check();
    await preview
      .getByRole("button", { name: "Import confirmed draft to server" })
      .click();
    await expect(
      manager.getByText("2 of 2 locations ready", { exact: true }),
    ).toBeVisible();
    await manager
      .getByRole("listitem")
      .filter({ hasText: "R705" })
      .getByRole("button", { name: "Edit R705", exact: true })
      .click();
    await manager
      .getByRole("tab", { name: "Quick setup", exact: true })
      .click();
    const advanced = manager.getByRole("region", {
      name: "Custom camera sequence",
    });
    await expect(advanced).toContainText(
      "5 of 5 storytelling points confirmed.",
    );
    await expect(
      manager.getByRole("button", {
        name: "Continue quick setup",
        exact: true,
      }),
    ).toHaveCount(0);
    await advanced
      .getByRole("button", { name: "Confirm Location", exact: true })
      .click();
    await expect(
      manager.getByText(
        "Location confirmed. All storytelling viewpoints and camera settings are preserved.",
        { exact: true },
      ),
    ).toBeVisible();
    const saved = await staging.db.query(
      `select v.document from public.guided_tours t join public.guided_tour_versions v on v.id=t.draft_version_id`,
    );
    expect(
      saved.rows[0].document.draft.stops["custom:r705"].cameraSequence,
    ).toEqual(sequence);
    expect(
      saved.rows[0].document.resolved_stops.every(
        (s: any) => s.locationReviewed,
      ),
    ).toBe(true);
    await page.reload();
    manager = page.getByRole("dialog", { name: "Guided Tours" });
    const card = manager
      .getByRole("article")
      .filter({ hasText: "Imported Guided Tour" });
    await expect(card).toContainText("2/2 locations ready");
    await card.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(
      manager.getByText("2 of 2 locations ready", { exact: true }),
    ).toBeVisible();
  });
}
