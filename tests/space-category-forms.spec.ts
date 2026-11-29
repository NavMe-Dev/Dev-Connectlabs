import { showBuildingExterior } from "../src/lib/experience-features";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { mockMatterport } from "./fixtures/matterport";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import { spaceTypes } from "../src/lib/types";

const inventoryTypes = {
  Lab: [
    "Core Lab",
    "Small Lab",
    "Medium Lab",
    "Flex Lab",
    "Shared Support Lab",
    "Large Lab",
    "Glass Wash / AutoClave",
    "Equipment",
  ],
  Office: ["Office"],
  Common: ["Lobby / Management", "Conference", "Cafe", "Wellness", "Phone"],
  "Support / circulation": [
    "Women",
    "Men",
    "AV / IT",
    "Electrical",
    "Elevator Lobby",
    "Corridor",
    "Mail",
    "Gas",
    "Shared Work Space",
    "Copy",
    "IT",
    "Collaboration",
    "Closet",
    "Office",
  ],
};
const categories = ["Lab", "Office", "Common", "Support / circulation"];
async function chooseSpaceOption(form: Locator, label: string, value: string) {
  await form.getByRole("button", { name: label, exact: true }).click();
  await form
    .locator(".space-option-menu")
    .getByRole("button", { name: value, exact: true })
    .click();
}
const owner = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "owner@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

async function openAccountAction(page: Page, action: string) {
  await page
    .getByRole("button", { name: "Admin: Profile and account", exact: true })
    .click();
  await page
    .locator(".account-action-card")
    .filter({ hasText: action })
    .click();
}

async function categoryWorkspace(page: Page, missingCategory = false) {
  const data: Record<string, Record<string, unknown>[]> = {
    buildings: [
      {
        id: "b1",
        owner_id: owner.id,
        name: "Connect Labs",
        public_published: true,
      },
    ],
    floors: [
      {
        id: "f7",
        building_id: "b1",
        name: "ConnectLabs",
        floor_number: 7,
        public_published: true,
      },
    ],
    scans: [
      {
        id: "scan7",
        building_id: "b1",
        name: "Connect Labs Tour",
        model_id: "dAEG5d4UhFo",
        original_url: "https://my.matterport.com/show/?m=dAEG5d4UhFo",
      },
    ],
    spaces: [
      {
        id: "existing",
        building_id: "b1",
        floor_id: "f7",
        office_number: "L-20",
        name: "Existing room",
        category: "Office",
        type: "Private office",
        status: "Available",
        area: 30,
        capacity: 2,
        public_published: true,
        public_occupancy: true,
      },
    ],
    companies: [
      {
        id: "company1",
        building_id: "b1",
        name: "Existing Company",
        status: "Active",
      },
    ],
    markers: [],
    occupancies: [],
    scan_floors: [{ scan_id: "scan7", floor_id: "f7" }],
    blueprints: [],
    room_polygons: [],
    room_viewpoints: [],
    building_experiences: [],
    equipment: [],
    space_categories: categories.map((name, index) => ({
      id: `category-${index}`,
      building_id: "b1",
      name,
    })),
    space_types: categories.flatMap((_, categoryIndex) =>
      spaceTypes.map((name, typeIndex) => ({
        id: `type-${categoryIndex}-${typeIndex}`,
        building_id: "b1",
        category_id: `category-${categoryIndex}`,
        name,
      })),
    ),
  };
  const writes: string[] = [];
  await page.addInitScript(
    ({ user, authStorageKey }) => {
      localStorage.setItem(
        authStorageKey,
        JSON.stringify({
          access_token: "test-access",
          refresh_token: "test-refresh",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user,
        }),
      );
    },
    { user: owner, authStorageKey: supabaseAuthStorageKey },
  );
  await page.route("**/auth/v1/**", (route) => route.fulfill({ json: owner }));
  await page.route("**/rest/v1/**", async (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const url = new URL(route.request().url());
    const key = url.pathname.split("/").pop()!.replace("spatial_", "");
    const method = route.request().method();
    if (key === "public_experience")
      return route.fulfill({
        json: {
          buildings: data.buildings,
          floors: data.floors,
          scans: data.scans,
          scan_floors: data.scan_floors,
          spaces: data.spaces
            .filter((space) => space.public_published)
            .map((space) => ({
              id: space.id,
              building_id: space.building_id,
              floor_id: space.floor_id,
              office_number: space.office_number,
              name: space.office_number,
              category: space.category,
              type: space.type,
              area: space.area,
              published_status: space.status,
              photos: [],
            })),
          markers: data.markers,
          room_viewpoints: [],
          blueprints: [],
          polygons: [],
          building_experiences: [],
        },
      });
    const body = ["POST", "PATCH"].includes(method)
      ? route.request().postDataJSON()
      : {};
    if (
      missingCategory &&
      key === "spaces" &&
      ("category" in body || url.searchParams.get("select") === "category")
    )
      return route.fulfill({
        status: 400,
        json: {
          code: "PGRST204",
          message:
            "Could not find the 'category' column of 'spatial_spaces' in the schema cache",
        },
      });
    if (["POST", "PATCH"].includes(method)) {
      writes.push(key);
      if (method === "PATCH") {
        const id = url.searchParams.get("id")?.replace("eq.", "");
        const row = data[key].find((item) => item.id === id);
        Object.assign(row!, body);
        return route.fulfill({ json: row });
      }
      const row = { id: `${key}-${data[key].length + 1}`, ...body };
      data[key].push(row);
      return route.fulfill({ json: row });
    }
    if (method === "DELETE") {
      writes.push(key);
      const id = url.searchParams.get("id")?.replace("eq.", "");
      const index = data[key].findIndex((item) => item.id === id);
      return route.fulfill({
        json: index < 0 ? [] : [data[key].splice(index, 1)[0]],
      });
    }
    return route.fulfill({ json: data[key] || [] });
  });
  await mockMatterport(page);
  return {
    data,
    writes,
    enableCategory: () => {
      missingCategory = false;
    },
  };
}

async function createAtDoorway(page: Page) {
  await openAccountAction(page, "Add Space");
  await page
    .getByRole("button", { name: /Choose a model surface/ })
    .press("Enter");
  await page
    .getByRole("button", { name: "Use Doorway Position", exact: true })
    .click();
  await page.getByLabel("Space number", { exact: true }).fill("CUSTOM-1");
  await page.getByLabel("Space name", { exact: true }).fill("New shared space");
  await page.locator("select[name=floor_id]").selectOption("f7");
}

async function editExisting(page: Page) {
  await page.getByLabel("Space actions for Existing room").click();
  await page
    .getByRole("menu", { name: "Actions for Existing room", exact: true })
    .getByRole("menuitem", { name: "Edit space" })
    .click();
}

for (const { room, category, selectedType } of [
  { room: "L-12", category: null, selectedType: "Small Lab" },
  { room: "L-19", category: null, selectedType: "Medium Lab" },
  { room: "O-1", category: "Office", selectedType: "Office" },
  { room: "C-1", category: "Common", selectedType: "Conference" },
  { room: "R701", category: "Support / circulation", selectedType: "Women" },
]) {
  test(`${room} saves and reopens inventory type ${selectedType} through the real owner panel`, async ({
    page,
  }) => {
    const { data, writes } = await categoryWorkspace(page);
    Object.assign(data.spaces[0], { office_number: room, category });
    const original = structuredClone(data.spaces[0]);
    const related = JSON.stringify({
      equipment: data.equipment,
      markers: data.markers,
      occupancies: data.occupancies,
      polygons: data.room_polygons,
    });
    await page.goto("/editor");
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await editExisting(page);
    const form = page.locator("form.owner-space-form");
    await expect(form.locator('input[name="type"]')).toHaveValue(
      "Private office",
    );
    await expect(form.locator('input[name="category"]')).toHaveValue(
      category || "Lab",
    );
    await chooseSpaceOption(form, "Space type", selectedType);
    await form
      .getByRole("button", { name: "Save space and occupancy" })
      .click();
    await expect(form).toHaveCount(0);
    expect(data.spaces[0].type).toBe(selectedType);
    for (const key of [
      "id",
      "office_number",
      "status",
      "floor_id",
      "public_published",
      "public_occupancy",
    ])
      expect(data.spaces[0][key]).toEqual(original[key]);
    expect(
      JSON.stringify({
        equipment: data.equipment,
        markers: data.markers,
        occupancies: data.occupancies,
        polygons: data.room_polygons,
      }),
    ).toBe(related);
    expect(writes).toEqual(["spaces"]);
    await page.reload();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await editExisting(page);
    await expect(form.locator('input[name="type"]')).toHaveValue(selectedType);
  });
}

test("the library Create Space form requires a category separate from Space Type", async ({
  page,
}) => {
  const { data } = await categoryWorkspace(page);
  await page.goto("/spaces");
  await page
    .getByRole("button", { name: /^Add space$/i })
    .first()
    .click();
  const form = page.locator("form.entity-form");
  await expect(
    form.getByRole("button", { name: "Category", exact: true }),
  ).toHaveAttribute("aria-required", "true");
  await form.getByRole("button", { name: "Category", exact: true }).click();
  expect(
    await form
      .locator(".space-option-choice")
      .evaluateAll((options) =>
        options.map((option) => (option as HTMLElement).innerText),
      ),
  ).toEqual(categories);
  await form.locator(".space-option-menu input").press("Escape");
  await form.getByLabel("Space name").fill("New Office");
  await form.getByLabel("Office number").fill("CUSTOM-2");
  await form.getByLabel("Floor", { exact: false }).selectOption("f7");
  await form.getByRole("button", { name: "Save changes" }).click();
  expect(data.spaces).toHaveLength(1);
  await expect(form).toBeVisible();
  await chooseSpaceOption(form, "Category", "Office");
  await chooseSpaceOption(form, "Space type", "Office");
  await chooseSpaceOption(form, "Space type", "Office");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form).toHaveCount(0);
  expect(data.spaces.at(-1)).toMatchObject({
    category: "Office",
    type: "Office",
  });
});

// Exercise the actual Add Space and Edit Space owner panels, including a
// legacy saved value that must not leak into the choices for new rooms.
for (const mode of ["create", "edit"] as const)
  test(`${mode} uses exact inventory types and clears incompatible selections`, async ({
    page,
  }) => {
    const { data, writes } = await categoryWorkspace(page);
    await page.goto("/editor");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    if (mode === "create") await createAtDoorway(page);
    else {
      await page
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
      await editExisting(page);
    }
    const form = page.locator("form.owner-space-form");
    if (mode === "edit")
      await expect(form.locator('input[name="type"]')).toHaveValue(
        "Private office",
      );
    for (const [category, expected] of Object.entries(inventoryTypes)) {
      await chooseSpaceOption(form, "Category", category);
      await form
        .getByRole("button", { name: "Space type", exact: true })
        .click();
      const expectedChoices =
        mode === "edit" && category === "Office"
          ? ["Private Office", ...expected]
          : expected;
      await expect(form.locator(".space-option-choice")).toHaveText(
        expectedChoices,
      );
      await form.locator(".space-option-menu input").press("Escape");
      await chooseSpaceOption(form, "Space type", expected[0]);
    }
    // Office is valid in both Office and Support / circulation.
    await chooseSpaceOption(form, "Space type", "Office");
    await chooseSpaceOption(form, "Category", "Office");
    await chooseSpaceOption(form, "Space type", "Office");
    await expect(form.locator('input[name="type"]')).toHaveValue("Office");
    await chooseSpaceOption(form, "Category", "Lab");
    await expect(form.locator('input[name="type"]')).toHaveValue("");
    await form
      .getByRole("button", { name: "Save space and occupancy" })
      .click();
    expect(writes).toEqual([]);
    await chooseSpaceOption(form, "Space type", "Glass Wash / AutoClave");
    await form
      .getByRole("button", { name: "Save space and occupancy" })
      .click();
    await expect(form).toHaveCount(0);
    expect(data.spaces[mode === "edit" ? 0 : 1]).toMatchObject({
      category: "Lab",
      type: "Glass Wash / AutoClave",
    });
    expect(writes.every((key) => ["spaces", "markers"].includes(key))).toBe(
      true,
    );
    await page.reload();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    if (mode === "edit") await editExisting(page);
    else {
      await page.getByLabel("Space actions for New shared space").click();
      await page
        .getByRole("menuitem", { name: "Edit space", exact: true })
        .click();
    }
    await expect(form.locator('input[name="type"]')).toHaveValue(
      "Glass Wash / AutoClave",
    );
  });

test("editing other details preserves a saved legacy Space Type", async ({
  page,
}) => {
  const { data } = await categoryWorkspace(page);
  await page.goto("/editor");
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await editExisting(page);
  const form = page.locator("form.owner-space-form");
  await form.getByLabel("Space name", { exact: true }).fill("Renamed room");
  await form.getByRole("button", { name: "Save space and occupancy" }).click();
  await expect(form).toHaveCount(0);
  expect(data.spaces[0]).toMatchObject({
    category: "Office",
    type: "Private office",
    name: "Renamed room",
  });
});

for (const width of [390, 1440])
  test(`saved categories update Admin and anonymous Public filters at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const { data, writes } = await categoryWorkspace(page);
    await page.goto("/editor");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await createAtDoorway(page);
    const form = page.locator("form.owner-space-form");
    await expect(
      form.getByRole("button", { name: "Category", exact: true }),
    ).toHaveAttribute("aria-required", "true");
    await form.getByRole("button", { name: "Category", exact: true }).click();
    expect(
      await form
        .locator(".space-option-choice")
        .evaluateAll((options) =>
          options.map((option) => (option as HTMLElement).innerText),
        ),
    ).toEqual(categories);
    await form.locator(".space-option-menu input").press("Escape");
    expect(
      await form
        .getByLabel("Confirmed occupancy")
        .locator("option")
        .allTextContents(),
    ).toEqual(["Available", "Occupied", "Reserved"]);
    await form
      .getByRole("button", { name: "Save space and occupancy" })
      .click();
    expect(data.spaces).toHaveLength(1);
    await chooseSpaceOption(form, "Category", "Common");
    await chooseSpaceOption(form, "Space type", "Conference");
    await form
      .getByRole("button", { name: "Save space and occupancy" })
      .click();
    await expect(form).toHaveCount(0);
    expect(data.spaces.at(-1)).toMatchObject({
      category: "Common",
      type: "Conference",
      floor_id: "f7",
    });
    expect(data.markers).toHaveLength(1);

    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const categoryFilter = page.getByLabel("Space type");
    await categoryFilter.selectOption("Office");
    await expect(
      page.getByLabel("Space actions for Existing room"),
    ).toBeVisible();
    await expect(
      page.getByLabel("Space actions for New shared space"),
    ).toHaveCount(0);
    await editExisting(page);
    await expect(form.locator('input[name="category"]')).toHaveValue("Office");
    await chooseSpaceOption(form, "Category", "Support / circulation");
    await chooseSpaceOption(form, "Space type", "Collaboration");
    await form
      .getByRole("button", { name: "Save space and occupancy" })
      .click();
    await expect(form).toHaveCount(0);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await expect(categoryFilter).toHaveValue("Office");
    await expect(page.locator(".spaces-navigator-count")).toContainText(
      "0 of 2 registered spaces",
    );
    await categoryFilter.selectOption("Support / circulation");
    await expect(
      page.getByLabel("Space actions for Existing room"),
    ).toBeVisible();
    expect(data.spaces[0]).toMatchObject({
      category: "Support / circulation",
      type: "Collaboration",
    });

    await page.reload();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await categoryFilter.selectOption("Support / circulation");
    await editExisting(page);
    await expect(form.locator('input[name="category"]')).toHaveValue(
      "Support / circulation",
    );
    await expect(form).toContainText("Collaboration");
    await form.getByRole("button", { name: "Cancel", exact: true }).click();

    // Public details are opened from a published room marker.
    data.markers = [
      {
        id: "public-existing-marker",
        building_id: "b1",
        scan_id: "scan7",
        floor_id: "f7",
        space_id: "existing",
        title: "L-20",
        position_x: 1,
        position_y: 2,
        position_z: 3,
        visible: true,
      },
    ];
    const publicSnapshot = JSON.stringify(data);
    const writesBeforePublic = writes.length;
    await page.goto("/experience");
    if (showBuildingExterior)
      await page
        .getByRole("button", { name: "Explore the 3D Space", exact: true })
        .click();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const publicSpaces = page.getByLabel("Published spaces", { exact: true });
    const publicCategory = publicSpaces.getByRole("button", {
      name: /^Space type\b/,
    });
    const publicOccupancy = publicSpaces.getByRole("button", {
      name: /^Occupancy status\b/,
    });
    const choosePublic = async (
      field: typeof publicCategory,
      label: string,
      option: string,
    ) => {
      await field.click();
      const dropdown = page.getByRole("dialog", { name: label });
      await dropdown.getByRole("checkbox").first().check();
      if (option !== "all")
        await dropdown.getByRole("checkbox", { name: option }).check();
      await dropdown.getByRole("button", { name: "Close" }).last().click();
    };
    await expect(publicCategory).toContainText("All spaces");
    await expect(publicOccupancy).toContainText("All statuses");
    await choosePublic(publicCategory, "Space type", "Labs");
    await expect(
      publicSpaces.getByText("No spaces match this selection."),
    ).toBeVisible();
    await choosePublic(publicCategory, "Space type", "all");
    await expect(publicSpaces.locator(".experience-space")).toHaveCount(1);
    await expect(publicSpaces.locator(".experience-space")).toContainText(
      "L-20",
    );
    await choosePublic(publicOccupancy, "Occupancy status", "Occupied");
    await expect(publicSpaces.locator(".experience-space")).toHaveCount(0);
    await publicSpaces
      .getByRole("button", { name: "Clear", exact: true })
      .click();
    await expect(publicSpaces.locator(".experience-space")).toHaveCount(1);
    await page
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    await page.evaluate(() => {
      const fixture = window as any;
      fixture.__testEmitClick([...fixture.__testTags.keys()][0]);
    });
    const launcher = page.getByRole("button", {
      name: "L-20 · Space details",
      exact: true,
    });
    if (width < 640) await launcher.click();
    await expect(publicSpaces.getByLabel("Details for L-20")).toContainText(
      "Collaboration",
    );
    await publicSpaces.getByRole("button", { name: "Back to Spaces" }).click();
    await expect(
      publicSpaces.getByRole("button", { name: /L-20/ }),
    ).toBeVisible();
    await expect(publicSpaces).not.toContainText("CUSTOM-1");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(writes).toHaveLength(writesBeforePublic);
    expect(JSON.stringify(data)).toBe(publicSnapshot);
  });

test("required Category blocks all writes, preserves entries, and retries without duplicates", async ({
  page,
}) => {
  const { data, writes, enableCategory } = await categoryWorkspace(page, true);
  await page.goto("/editor");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await createAtDoorway(page);
  const form = page.getByRole("dialog");
  await chooseSpaceOption(form, "Category", "Common");
  await chooseSpaceOption(form, "Space type", "Conference");
  await form
    .getByRole("combobox", { name: "Assign company", exact: true })
    .selectOption("company1");
  await form.getByRole("button", { name: "Save space and occupancy" }).click();
  await expect(form.getByRole("alert")).toContainText(/category/i);
  await expect(form.getByRole("alert")).toContainText("Category is required");
  await expect(form.getByRole("alert")).not.toContainText(
    /migration|PGRST|schema/i,
  );
  await expect(form.getByRole("alert")).not.toContainText(
    "Some changes may already be saved",
  );
  await expect(form.locator('input[name="category"]')).toHaveValue("Common");
  expect(data.spaces).toHaveLength(1);
  expect(data.markers).toHaveLength(0);
  expect(data.occupancies).toHaveLength(0);
  expect(data.companies).toHaveLength(1);
  expect(writes).toEqual([]);
  await form.getByRole("button", { name: "Save space and occupancy" }).click();
  expect(writes).toEqual([]);
  await expect(form.getByLabel("Space number", { exact: true })).toHaveValue(
    "CUSTOM-1",
  );
  await expect(
    form.getByRole("combobox", { name: "Assign company", exact: true }),
  ).toHaveValue("company1");
  // Rehearse approved activation and retry in the same panel without reload.
  enableCategory();
  await form.getByRole("button", { name: "Save space and occupancy" }).click();
  await expect(form).toHaveCount(0);
  expect(data.spaces).toHaveLength(2);
  expect(data.spaces.at(-1)?.category).toBe("Common");
  expect(data.markers).toHaveLength(1);
  expect(data.occupancies).toHaveLength(1);
});

test("Edit Space preserves the existing record when required Category is unsupported", async ({
  page,
}) => {
  const { data, writes } = await categoryWorkspace(page, true);
  const before = JSON.stringify(data);
  await page.goto("/editor");
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await editExisting(page);
  const form = page.getByRole("dialog");
  await chooseSpaceOption(form, "Category", "Common");
  await chooseSpaceOption(form, "Space type", "Conference");
  await form.getByLabel("Space number", { exact: true }).fill("L-20-EDIT");
  await form.getByRole("button", { name: "Save space and occupancy" }).click();
  await expect(form.getByRole("alert")).toContainText("Category is required");
  await expect(form.locator('input[name="category"]')).toHaveValue("Common");
  await expect(form.getByLabel("Space number", { exact: true })).toHaveValue(
    "L-20-EDIT",
  );
  expect(writes).toEqual([]);
  expect(JSON.stringify(data)).toBe(before);
});

test("the library Create Space form also blocks before saving unsupported required Category", async ({
  page,
}) => {
  const { data, writes } = await categoryWorkspace(page, true);
  await page.goto("/spaces");
  await page
    .getByRole("button", { name: /^Add space$/i })
    .first()
    .click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Space name").fill("New Office");
  await form.getByLabel("Office number").fill("CUSTOM-2");
  await chooseSpaceOption(form, "Category", "Office");
  await chooseSpaceOption(form, "Space type", "Office");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("alert")).toContainText("Category is required");
  await expect(form.locator('input[name="category"]')).toHaveValue("Office");
  expect(writes).toEqual([]);
  expect(data.spaces).toHaveLength(1);
});

test("company profiles save website, phone and status independently of room assignments", async ({
  page,
}) => {
  const { data } = await categoryWorkspace(page);
  let logoUploads = 0;
  await page.route("**/storage/v1/object/spatial-images/**", async (route) => {
    logoUploads++;
    await route.fulfill({ json: { Key: "spatial-images/fixture.webp" } });
  });
  await page.goto("/editor");
  await openAccountAction(page, "Companies");
  const panel = page.getByRole("dialog");
  await panel.getByRole("button", { name: "Add Company", exact: true }).click();
  await panel
    .getByLabel("Company name", { exact: true })
    .fill("Compatibility Company");
  await panel
    .getByLabel("Company website", { exact: true })
    .fill("https://example.test/company");
  await panel.getByLabel("Contact phone", { exact: true }).fill("+1 555 0100");
  await panel.locator('select[name="status"]').selectOption("Inactive");
  await panel
    .getByLabel(/^Company logo$/i)
    .setInputFiles("public/connectlabs-logo.webp");
  await panel.getByRole("button", { name: /^Save company$/i }).click();
  await expect.poll(() => data.companies.length).toBe(2);
  expect(data.companies.at(-1)).toMatchObject({
    name: "Compatibility Company",
    website: "https://example.test/company",
    contact_phone: "+1 555 0100",
    status: "Inactive",
  });
  expect(data.spaces).toHaveLength(1);
  expect(data.occupancies).toHaveLength(0);
  expect(logoUploads).toBe(1);
  expect(data.companies.at(-1)?.logo).toMatch(/^b1\/.*\.webp$/);
});

test("editing a legacy status requires an explicit confirmed choice before any writes", async ({
  page,
}) => {
  const { data, writes } = await categoryWorkspace(page);
  data.spaces[0].status = "Inactive";
  await page.goto("/editor");
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await editExisting(page);
  const panel = page.getByRole("dialog");
  const status = panel.getByLabel("Confirmed occupancy");
  await expect(status).toHaveValue("");
  await panel.getByRole("button", { name: "Save space and occupancy" }).click();
  expect(writes).toEqual([]);
  expect(data.spaces[0].status).toBe("Inactive");
  await status.selectOption("Reserved");
  await panel.getByRole("button", { name: "Save space and occupancy" }).click();
  await expect(panel).toHaveCount(0);
  expect(data.spaces[0].status).toBe("Reserved");
});

test("a rejected inventory type preserves the selection and explains the pending database update", async ({
  page,
}) => {
  const { data, writes } = await categoryWorkspace(page);
  const before = JSON.stringify(data);
  let oldTypeConstraint = true;
  await page.route("**/rest/v1/spatial_spaces*", async (route) => {
    if (oldTypeConstraint && route.request().method() === "PATCH")
      return route.fulfill({
        status: 400,
        json: {
          code: "23514",
          message:
            'new row for relation "spatial_spaces" violates check constraint "spatial_spaces_type_check"',
          details: "Failing row contains the selected inventory type.",
        },
      });
    await route.fallback();
  });
  await page.goto("/editor");
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await editExisting(page);
  const form = page.locator("form.owner-space-form");
  await chooseSpaceOption(form, "Category", "Lab");
  await chooseSpaceOption(form, "Space type", "Core Lab");
  await form.getByRole("button", { name: "Save space and occupancy" }).click();
  await expect(form.getByRole("alert")).toContainText(
    "database still allows only the old Space Types",
  );
  await expect(form.getByRole("alert")).not.toContainText(
    "Some changes may already be saved",
  );
  await expect(form.locator('input[name="type"]')).toHaveValue("Core Lab");
  expect(JSON.stringify(data)).toBe(before);
  expect(writes).toEqual([]);
  // Simulate approved schema activation: retry the same panel without reload.
  oldTypeConstraint = false;
  await form.getByRole("button", { name: "Save space and occupancy" }).click();
  await expect(form).toHaveCount(0);
  expect(data.spaces[0]).toMatchObject({ category: "Lab", type: "Core Lab" });
  expect(writes).toEqual(["spaces"]);
});

test("an unfinished equipment draft never submits or blocks a space save", async ({
  page,
}) => {
  const { data, writes } = await categoryWorkspace(page);
  const consoleErrors: string[] = [];
  page.on("console", (entry) => {
    if (entry.type() === "error") consoleErrors.push(entry.text());
  });
  await page.goto("/editor");
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await editExisting(page);
  const form = page.locator("form.owner-space-form");
  await expect(form.locator("form")).toHaveCount(0);
  const equipment = form.locator(".equipment-manager-form");
  await equipment
    .getByLabel("Equipment name", { exact: true })
    .fill("Unfinished draft");
  await equipment.getByLabel("Equipment name", { exact: true }).press("Enter");
  await expect(equipment.getByRole("alert")).toContainText("Choose a 3D tag");
  expect(writes).toEqual([]);
  await equipment
    .getByRole("button", { name: "Add Equipment", exact: true })
    .click();
  expect(writes).toEqual([]);
  await form.getByLabel("Space name", { exact: true }).fill("Room update only");
  await form.getByRole("button", { name: "Save space and occupancy" }).click();
  await expect(form).toHaveCount(0);
  expect(data.spaces[0]).toMatchObject({
    name: "Room update only",
    type: "Private office",
  });
  expect(data.equipment).toEqual([]);
  expect(writes).toEqual(["spaces"]);
  expect(
    consoleErrors.filter((error) =>
      /descendant of <form>|nested <form>|cannot contain a nested/.test(error),
    ),
  ).toEqual([]);
});
