import { test, expect } from "@playwright/test";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import { mockMatterport } from "./fixtures/matterport";

test("saved admin edits refresh the corresponding Experience room across tabs and views", async ({
  context,
  page: admin,
}) => {
  test.setTimeout(60000);
  const user = {
    id: "owner",
    email: "owner@test.invalid",
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
  };
  const room: Record<string, any> = {
    id: "room1",
    building_id: "b1",
    floor_id: "f1",
    office_number: "O-8",
    name: "Original room",
    category: "Office",
    type: "Office",
    status: "Available",
    area: 10,
    capacity: 2,
    description: "Original description",
    amenities: [],
    public_published: true,
    public_description: true,
    public_occupancy: true,
  };
  const data: Record<string, any[]> = {
    buildings: [{ id: "b1", owner_id: "owner", name: "ConnectLabs" }],
    floors: [
      { id: "f1", building_id: "b1", name: "ConnectLabs", floor_number: 7 },
    ],
    scans: [
      {
        id: "s1",
        building_id: "b1",
        name: "Tour",
        model_id: "3fQTGVuERsL",
        original_url: "https://my.matterport.com/show/?m=3fQTGVuERsL",
      },
    ],
    scan_floors: [
      { id: "sf1", building_id: "b1", scan_id: "s1", floor_id: "f1" },
    ],
    spaces: [room],
    space_categories: [
      { id: "cat1", building_id: "b1", name: "Office", is_active: true },
    ],
    space_types: [
      {
        id: "type1",
        building_id: "b1",
        category_id: "cat1",
        name: "Office",
        is_active: true,
      },
    ],
    amenities: [],
    blueprints: [
      {
        id: "p1",
        building_id: "b1",
        scan_id: "s1",
        asset_path: "/blueprints/pearl-l7.webp",
        width: 3024,
        height: 2160,
      },
    ],
    room_polygons: [
      {
        id: "poly1",
        building_id: "b1",
        blueprint_id: "p1",
        space_id: "room1",
        points: [
          [100, 100],
          [200, 100],
          [200, 200],
        ],
        approved: true,
      },
    ],
  };
  const fields = [
    "id",
    "building_id",
    "name",
    "office_number",
    "category",
    "type",
    "status",
    "area",
    "capacity",
    "description",
  ].map((name) => ({
    name,
    type: ["area", "capacity"].includes(name) ? "numeric" : "text",
    required: ["name", "office_number"].includes(name),
    nullable: false,
    editable: !["id", "building_id"].includes(name),
    default: null,
  }));
  let publicReads = 0;
  let latestPublishedCapacity: unknown;
  let rejectSave = false;
  await context.addInitScript(
    ({ key, user }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: "test-access",
          refresh_token: "test-refresh",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user,
        }),
      );
    },
    { key: supabaseAuthStorageKey, user },
  );
  await context.route("**/auth/v1/**", (route) =>
    route.fulfill({ json: user }),
  );
  await context.route("**/rest/v1/**", (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const req = route.request(),
      url = new URL(req.url());
    const key = url.pathname.split("/").pop()!.replace("spatial_", "");
    if (key === "master_data_schema")
      return route.fulfill({
        json: { version: 1, tables: [{ name: "spaces", fields }] },
      });
    if (key === "public_experience") {
      publicReads++;
      const spaces = data.spaces
        .filter((r) => r.public_published)
        .map((r) => ({
          ...r,
          published_status: r.public_occupancy ? r.status : null,
          published_company: null,
        }));
      latestPublishedCapacity = spaces.find(
        (space) => space.id === room.id,
      )?.capacity;
      return route.fulfill({
        json: {
          buildings: data.buildings,
          floors: data.floors,
          scans: data.scans,
          scan_floors: data.scan_floors,
          spaces,
          markers: [],
          room_viewpoints: [],
          blueprints: data.blueprints,
          polygons: spaces.length ? data.room_polygons : [],
          building_experiences: [],
        },
      });
    }
    if (req.method() === "PATCH") {
      if (rejectSave)
        return route.fulfill({
          status: 400,
          json: { code: "23514", message: "Rejected fixture save" },
        });
      Object.assign(room, req.postDataJSON());
      return route.fulfill({ json: room });
    }
    return route.fulfill({ json: data[key] || [] });
  });
  await admin.goto("/master-data");
  await admin.getByRole("button", { name: "Spaces", exact: true }).click();
  const visitor = await context.newPage();
  await mockMatterport(visitor);
  await visitor.goto("/experience");
  await visitor.getByRole("button", { name: "2D", exact: true }).click();
  await visitor
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const card = visitor.locator('[data-space-id="room1"]');
  await expect(card).toContainText("108 sq ft");
  const frame = visitor.locator(".viewer-frame iframe");
  await expect(frame).toHaveCount(1);
  await frame.evaluate((el) => el.setAttribute("data-sync-retained", "yes"));
  const plan = visitor.locator(".blueprint-room");
  await expect(plan).toHaveAttribute("aria-label", /Available/);

  await admin
    .getByRole("button", { name: "Edit Original room", exact: true })
    .click();
  let dialog = admin.getByRole("dialog", { name: "Edit record", exact: true });
  await dialog.getByLabel("Name", { exact: true }).fill("Updated studio");
  await dialog.getByLabel("Space number", { exact: true }).fill("O-8A");
  await dialog.getByLabel("Status", { exact: true }).fill("Occupied");
  await dialog.getByLabel("Area", { exact: true }).fill("20");
  await dialog.getByLabel("Capacity", { exact: true }).fill("8");
  await dialog
    .getByLabel("Description", { exact: true })
    .fill("Freshly saved details");
  await dialog.getByRole("button", { name: /^Save changes$/i }).click();
  await expect(
    admin.getByRole("button", { name: "Edit Updated studio", exact: true }),
  ).toBeVisible();
  await expect(card).toContainText("O-8A");
  await expect(card).toContainText("215 sq ft");
  await expect(plan).toHaveAttribute("aria-label", /Occupied/);
  await card.getByRole("button", { name: /O-8A/ }).click();
  const details = visitor.locator(".experience-room-facts");
  await expect(details).toContainText("Updated studio");
  await expect.poll(() => latestPublishedCapacity).toBe(8);
  await expect(
    visitor
      .getByRole("region", { name: "About the Space", exact: true })
      .getByText("Freshly saved details", { exact: true }),
  ).toBeVisible();
  await expect(frame).toHaveAttribute("data-sync-retained", "yes");
  await visitor.getByRole("button", { name: "3D", exact: true }).click();
  await expect(
    visitor.getByLabel("Published spaces", { exact: true }),
  ).toBeHidden();
  await visitor
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await card.getByRole("button", { name: /O-8A/ }).click();
  await expect.poll(() => latestPublishedCapacity).toBe(8);
  await expect(
    visitor.getByRole("region", { name: "About the Space", exact: true }),
  ).toContainText("Freshly saved details");
  await expect(frame).toHaveAttribute("data-sync-retained", "yes");
  await visitor.getByRole("button", { name: "2D", exact: true }).click();
  expect(data.spaces).toHaveLength(1);
  expect(room.id).toBe("room1");

  // A rejected write must neither signal a refresh nor change the saved record.
  rejectSave = true;
  await admin
    .getByRole("button", { name: "Edit Updated studio", exact: true })
    .click();
  dialog = admin.getByRole("dialog", { name: "Edit record", exact: true });
  await dialog.getByLabel("Name", { exact: true }).fill("Rejected change");
  const before = publicReads;
  await dialog.getByRole("button", { name: /^Save changes$/i }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await admin.waitForTimeout(400);
  expect(room.name).toBe("Updated studio");
  expect(publicReads).toBe(before);

  // A change made in another browser has no storage event; periodic refresh sees it.
  room.status = "Reserved";
  await expect(plan).toHaveAttribute("aria-label", /Reserved/, {
    timeout: 20000,
  });
  room.public_occupancy = false;
  await visitor.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(plan).toHaveAttribute("aria-label", /Unknown/);
  await visitor.reload();
  await visitor
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  const publicStatuses = visitor.getByRole("combobox", {
    name: "Occupancy status",
    exact: true,
  });
  await expect(publicStatuses.locator("option")).toHaveText([
    "All statuses",
    "Available",
    "Occupied",
    "Reserved",
  ]);

  await publicStatuses.selectOption("Reserved");
  await expect(visitor.locator('[data-space-id="room1"]')).toHaveCount(0);
  await publicStatuses.selectOption("all");
  const roomWithoutPublicStatus = visitor.locator('[data-space-id="room1"]');
  await expect(roomWithoutPublicStatus).toContainText("O-8A");
  await expect(roomWithoutPublicStatus).not.toContainText(
    /Available|Occupied|Reserved/,
  );
  // Unpublishing removes both list entries and 2D geometry on the next refresh.
  room.public_published = false;
  await visitor.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(visitor.locator('[data-space-id="room1"]')).toHaveCount(0);
  await expect(visitor.locator(".blueprint-room")).toHaveCount(0);
});
