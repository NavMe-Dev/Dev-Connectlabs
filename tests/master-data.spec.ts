import { test, expect, type Page } from "@playwright/test";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import { masterTables, type MasterField } from "../src/lib/master-data";
const user = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "master@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
};
const field = (
  name: string,
  type = "text",
  required = false,
  reference?: string,
): MasterField => ({
  name,
  type,
  required,
  reference,
  nullable: !required,
  editable: !["id", "building_id", "owner_id"].includes(name),
  default: null,
});
const schema = {
  version: 1,
  tables: Object.keys(masterTables).map((name) => ({
    name,
    fields: [
      field("id"),
      field("building_id"),
      ...(name === "space_types"
        ? [field("category_id", "uuid", true, "space_categories")]
        : []),
      field("name", "text", true),
      { ...field("is_active", "boolean"), default: "true" },
      { ...field("sort_order", "integer"), default: "0" },
    ],
  })),
};
async function fixture(page: Page) {
  const data: Record<string, any[]> = {
    buildings: [{ id: "b1", name: "ConnectLabs", owner_id: user.id }],
    space_categories: [
      {
        id: "cat1",
        building_id: "b1",
        name: "Lab",
        is_active: true,
        sort_order: 0,
      },
    ],
    space_types: [
      {
        id: "type1",
        building_id: "b1",
        category_id: "cat1",
        name: "Core Lab",
        is_active: true,
        sort_order: 0,
      },
    ],
    spaces: [
      {
        id: "room1",
        building_id: "b1",
        office_number: "L-1",
        name: "Room one",
        category: "Lab",
        type: "Core Lab",
      },
    ],
    amenities: [],
  };
  await page.addInitScript(
    ({ user, key }) => {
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
    { user, key: supabaseAuthStorageKey },
  );
  await page.route("**/auth/v1/**", (r) => r.fulfill({ json: user }));
  await page.route("**/rest/v1/**", async (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const req = route.request(),
      url = new URL(req.url());
    const table = url.pathname.split("/").pop()!.replace("spatial_", "");
    if (table === "master_data_schema") return route.fulfill({ json: schema });
    if (table === "seed_master_data") return route.fulfill({ json: null });
    const rows = data[table] || [];
    const id = url.searchParams.get("id")?.replace("eq.", "");
    if (req.method() === "POST") {
      const body = req.postDataJSON();
      if (
        rows.some((row) => row.name?.toLowerCase() === body.name?.toLowerCase())
      )
        return route.fulfill({
          status: 409,
          json: { code: "23505", message: "Duplicate option name" },
        });
      const row = {
        id: crypto.randomUUID(),
        is_active: true,
        sort_order: 0,
        ...body,
      };
      data[table] = [...rows, row];
      return route.fulfill({ json: row });
    }
    if (req.method() === "PATCH") {
      const row = rows.find((row) => row.id === id);
      Object.assign(row, req.postDataJSON());
      return route.fulfill({ json: row });
    }
    if (req.method() === "DELETE") {
      data[table] = rows.filter((row) => row.id !== id);
      return route.fulfill({
        json: rows
          .filter((row) => row.id === id)
          .map((row) => ({ id: row.id })),
      });
    }
    return route.fulfill({ json: rows });
  });
  return data;
}
for (const width of [390, 1440])
  test(`owner manages category and type CRUD and SQL exports at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const data = await fixture(page);
    await page.goto("/master-data");
    await expect(
      page.getByRole("heading", { name: "Master Data", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Add record", exact: true }).click();
    let dialog = page.getByRole("dialog", { name: "Add record", exact: true });
    await dialog.getByLabel("Name", { exact: true }).fill("Research");
    await dialog.getByRole("button", { name: /^Save changes$/i }).click();
    await expect(
      page.getByRole("button", { name: "Edit Research", exact: true }),
    ).toBeVisible();
    expect(data.space_categories.some((r) => r.name === "Research")).toBe(true);
    await page
      .getByRole("button", { name: "Edit Research", exact: true })
      .click();
    dialog = page.getByRole("dialog", { name: "Edit record", exact: true });
    await dialog.getByLabel("Name", { exact: true }).fill("Research rooms");
    await dialog.getByRole("button", { name: /^Save changes$/i }).click();
    await page
      .getByRole("button", { name: "Space types", exact: true })
      .click();
    await page.getByRole("button", { name: "Add record", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Add record", exact: true });
    await dialog
      .getByLabel("Category", { exact: false })
      .selectOption(
        data.space_categories.find((r) => r.name === "Research rooms").id,
      );
    await dialog.getByLabel("Name", { exact: true }).fill("Research suite");
    await dialog.getByRole("button", { name: /^Save changes$/i }).click();
    await expect(
      page.getByRole("button", { name: "Edit Research suite", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Delete Research suite", exact: true })
      .click();
    dialog = page.getByRole("dialog", { name: "Delete record", exact: true });
    await expect(
      dialog.getByRole("button", { name: "Delete", exact: true }),
    ).toBeDisabled();
    await dialog.getByLabel("Type DELETE to confirm").fill("DELETE");
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Edit Research suite", exact: true }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Categories", exact: true }).click();
    await page
      .getByRole("button", { name: "Delete Research rooms", exact: true })
      .click();
    dialog = page.getByRole("dialog", { name: "Delete record", exact: true });
    await dialog.getByLabel("Type DELETE to confirm").fill("DELETE");
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await page
      .getByText("SQL scripts and data exports", { exact: true })
      .click();
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Download DML", exact: true })
      .click();
    expect((await download).suggestedFilename()).toBe(
      "space_categories_dml.sql",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: `test-results/master-data-${width}.png` });
  });
test("owner-created catalog values appear in the room editor", async ({
  page,
}) => {
  const data = await fixture(page);
  data.space_categories.push({
    id: "newcat",
    building_id: "b1",
    name: "Research",
    is_active: true,
  });
  data.space_types.push({
    id: "newtype",
    building_id: "b1",
    category_id: "newcat",
    name: "Research suite",
    is_active: true,
  });
  await page.goto("/spaces");
  await page
    .getByRole("button", { name: "Add space", exact: false })
    .first()
    .click();
  const dialog = page.getByRole("dialog").filter({
    has: page.getByRole("button", { name: "Category", exact: true }),
  });
  await dialog.getByRole("button", { name: "Category", exact: true }).click();
  await dialog.getByRole("button", { name: "Research", exact: true }).click();
  await dialog.getByRole("button", { name: "Space type", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Research suite", exact: true }),
  ).toBeVisible();
});

test("admin language changes translate catalogs and forms while preserving source records", async ({
  page,
}) => {
  const data = await fixture(page);
  const original = JSON.stringify(data);
  await page.goto("/master-data");
  await page.getByRole("button", { name: "Space types", exact: true }).click();
  const catalogs = {
    en: (
      await import("../src/i18n/locales/en.json", { with: { type: "json" } })
    ).default,
    es: (
      await import("../src/i18n/locales/es.json", { with: { type: "json" } })
    ).default,
    fr: (
      await import("../src/i18n/locales/fr.json", { with: { type: "json" } })
    ).default,
    ar: (
      await import("../src/i18n/locales/ar.json", { with: { type: "json" } })
    ).default,
    "zh-CN": (
      await import("../src/i18n/locales/zh-CN.json", { with: { type: "json" } })
    ).default,
    ja: (
      await import("../src/i18n/locales/ja.json", { with: { type: "json" } })
    ).default,
    pt: (
      await import("../src/i18n/locales/pt.json", { with: { type: "json" } })
    ).default,
  };
  const language = page.locator(".language-selector select");
  for (const [code, catalog] of Object.entries(catalogs)) {
    await language.selectOption(code);
    await expect(page.locator(".master-main tbody")).toContainText(
      catalog["Core Lab"],
    );
    await expect(page.locator(".master-main thead")).toContainText(
      catalog["Name"],
    );
    await expect(page.locator(".master-main thead")).toContainText(
      catalog["Actions"],
    );
    await expect(
      page.getByRole("heading", { name: catalog["Master Data"], exact: true }),
    ).toBeVisible();
  }
  await language.selectOption("en");
  await page.getByRole("button", { name: "Add record", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Unsaved source name");
  await language.selectOption("es");
  await expect(dialog).toContainText("Añadir registro");
  await expect(
    dialog.locator('input[value="Unsaved source name"]'),
  ).toHaveValue("Unsaved source name");
  expect(JSON.stringify(data)).toBe(original);
});
