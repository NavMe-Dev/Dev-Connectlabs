import { expect, test, type Page } from "@playwright/test";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import type { ManagedPermissions } from "../src/lib/managed-workspace";
import { interfaceCatalogs } from "./fixtures/i18n";

const user = {
  id: "ac230000-0000-4000-8000-000000000001",
  email: "section-client@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: { role: "Superadmin" },
};
const building = {
  id: "bc230000-0000-4000-8000-000000000001",
  name: "Shared property",
};
const defaultPermissions: ManagedPermissions = {
  analytics: "none",
  spaces: "view",
  companies: "none",
  equipment: "manage",
  enquiries: "none",
};

test("shared user sections translate controls and stored statuses in every language", async ({
  page,
}) => {
  const source = await fixture(page);
  await page.goto("/sections?section=spaces");
  for (const [code, catalog] of Object.entries(interfaceCatalogs)) {
    await page.locator(".language-selector select").selectOption(code);
    await expect(
      page.getByRole("heading", { name: catalog["Spaces"], exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(catalog["View-only access"], { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: catalog["Refresh section"],
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(catalog["Core Lab"], { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(catalog["Occupied"], { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Lab one", exact: true }),
    ).toBeVisible();
  }
  expect(source.unexpected).toEqual([]);
  expect(source.saves).toEqual([]);
});

async function fixture(page: Page, sections = defaultPermissions) {
  const unexpected: string[] = [];
  const saves: Record<string, unknown>[] = [];
  let denied = false;
  let configured = true;
  const equipment = {
    id: "ec230000-0000-4000-8000-000000000001",
    building_id: building.id,
    name: "Shared microscope",
    description: "Original equipment description",
    keywords: ["imaging"],
    visible: true,
    review_status: "Approved",
  };
  await page.addInitScript(
    ({ key, user }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: "section-token",
          refresh_token: "section-refresh",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user,
        }),
      );
    },
    { key: supabaseAuthStorageKey, user },
  );
  await page.route("**/auth/v1/**", (route) => route.fulfill({ json: user }));
  await page.route("**/rest/v1/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/rpc/spatial_workspace_access"))
      return route.fulfill({
        json: { analytics_only: false, managed_user: true, sections },
      });
    if (url.pathname.endsWith("/rpc/spatial_user_section")) {
      const section =
        url.searchParams.get("p_section") ||
        route.request().postDataJSON()?.p_section;
      if (denied || sections[section as keyof ManagedPermissions] === "none")
        return route.fulfill({
          status: 403,
          json: { code: "42501", message: "Section access unavailable." },
        });
      return route.fulfill({
        json: {
          section,
          access: sections[section as keyof ManagedPermissions],
          buildings: [building],
          records: !configured
            ? []
            : section === "equipment"
              ? [equipment]
              : section === "enquiries"
                ? [
                    {
                      id: "fc230000-0000-4000-8000-000000000001",
                      building_id: building.id,
                      first_name: "Example",
                      last_name: "Visitor",
                      email: "visitor@example.test",
                      message: "A fixture enquiry",
                      status: "new",
                    },
                  ]
                : [
                    {
                      id: "dc230000-0000-4000-8000-000000000001",
                      building_id: building.id,
                      name: "Lab one",
                      office_number: "L-1",
                      category: "Lab",
                      type: "Core Lab",
                      capacity: 4,
                      status: "Occupied",
                      area: 30,
                    },
                  ],
          configured,
        },
      });
    }
    if (url.pathname.endsWith("/rpc/spatial_save_section_record")) {
      const body = route.request().postDataJSON();
      saves.push(body);
      if (body.p_section === "equipment")
        Object.assign(equipment, body.p_values);
      return route.fulfill({ json: { id: body.p_record_id } });
    }
    unexpected.push(`${route.request().method()} ${url.pathname}`);
    return route.fulfill({
      status: 403,
      json: { message: "Raw workspace unavailable." },
    });
  });
  return {
    unexpected,
    saves,
    deny() {
      denied = true;
    },
    unconfigure() {
      configured = false;
    },
  };
}

for (const width of [390, 1440]) {
  test(`section viewer sees only assigned navigation and no editing at ${width}px`, async ({
    page,
  }) => {
    const source = await fixture(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/sections?section=spaces");
    await expect(
      page.getByRole("heading", { name: "Spaces", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("View-only access", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Lab one" })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Companies", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Enquiries", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Edit/ })).toHaveCount(0);
    await expect(
      page.locator(
        'a[href="/admin"],a[href="/master-data"],a[href="/user-management"]',
      ),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(source.unexpected).toEqual([]);
    expect(source.saves).toEqual([]);
  });
}

test("manage access edits only supported fields through a scoped RPC", async ({
  page,
}) => {
  const source = await fixture(page);
  await page.goto("/sections?section=equipment");
  await expect(page.getByText("Manage access", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit Shared microscope" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Shared microscope" });
  await dialog
    .getByLabel("Equipment name", { exact: true })
    .fill("Updated microscope");
  await dialog
    .getByLabel("Description", { exact: true })
    .fill("Verified update");
  await dialog.getByLabel("Keywords", { exact: true }).fill("imaging, optics");
  await dialog.getByLabel("Visible in inventory", { exact: true }).uncheck();
  await dialog.getByRole("button", { name: /^Save changes$/i }).click();
  await expect(
    page.getByRole("heading", { name: "Updated microscope" }),
  ).toBeVisible();
  expect(source.saves).toEqual([
    {
      p_section: "equipment",
      p_building_id: building.id,
      p_record_id: "ec230000-0000-4000-8000-000000000001",
      p_values: {
        name: "Updated microscope",
        description: "Verified update",
        keywords: ["imaging", "optics"],
        visible: false,
      },
    },
  ]);
  expect(source.unexpected).toEqual([]);
});

test("unassigned direct section URL never requests that section's data", async ({
  page,
}) => {
  const source = await fixture(page);
  await page.goto("/sections?section=companies");
  await expect(page).toHaveURL(/\/sections\?section=spaces$/);
  await expect(
    page.getByRole("heading", { name: "Spaces", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Companies", exact: true }),
  ).toHaveCount(0);
  expect(source.unexpected).toEqual([]);
  expect(source.saves).toEqual([]);
});

test("revoked section access clears prior data and editing controls", async ({
  page,
}) => {
  const source = await fixture(page);
  await page.goto("/sections?section=equipment");
  await expect(
    page.getByRole("heading", { name: "Shared microscope" }),
  ).toBeVisible();
  source.deny();
  await page
    .getByRole("button", { name: "Refresh section", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Section unavailable", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".managed-workspace-record")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Edit/ })).toHaveCount(0);
  expect(source.unexpected).toEqual([]);
});

test("enquiry managers can change status without editing the submitted message", async ({
  page,
}) => {
  const source = await fixture(page, {
    ...defaultPermissions,
    enquiries: "manage",
  });
  await page.goto("/sections?section=enquiries");
  await page.getByRole("button", { name: "Edit Example Visitor" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Example Visitor" });
  await expect(dialog.getByLabel("Message", { exact: true })).toHaveCount(0);
  await dialog.getByLabel("Status", { exact: true }).selectOption("contacted");
  await dialog.getByRole("button", { name: /^Save changes$/i }).click();
  await expect(dialog).toHaveCount(0);
  expect(source.saves).toEqual([
    {
      p_section: "enquiries",
      p_building_id: building.id,
      p_record_id: "fc230000-0000-4000-8000-000000000001",
      p_values: { status: "contacted" },
    },
  ]);
  expect(source.unexpected).toEqual([]);
});

test("missing modules show a setup state without inventing records", async ({
  page,
}) => {
  const source = await fixture(page, {
    ...defaultPermissions,
    enquiries: "view",
  });
  source.unconfigure();
  await page.goto("/sections?section=enquiries");
  await expect(
    page.getByRole("heading", { name: "Not configured", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".managed-workspace-record")).toHaveCount(0);
  expect(source.unexpected).toEqual([]);
});
