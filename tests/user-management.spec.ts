import { expect, test, type Page } from "@playwright/test";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import { interfaceCatalogs } from "./fixtures/i18n";

const owner = {
  id: "a9000000-0000-4000-8000-000000000020",
  email: "owner@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
};
const buildingId = "b9000000-0000-4000-8000-000000000020";
const viewSections = {
  analytics: "view",
  spaces: "none",
  companies: "none",
  equipment: "none",
  enquiries: "none",
};

test("all languages translate owner account controls without losing unsaved form values", async ({
  page,
}) => {
  await fixture(page);
  await page.goto("/user-management");
  const email = page.locator('input[type="email"]');
  const password = page.locator('input[type="password"]').first();
  await email.fill("draft@example.test");
  await password.fill("Unsaved-password-2026");
  for (const [code, catalog] of Object.entries(interfaceCatalogs)) {
    await page.locator(".language-selector select").selectOption(code);
    await expect(
      page.getByRole("heading", {
        name: catalog["User Management"],
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: catalog["Add user"], exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(
        catalog["Choose the properties and sections each user can access."],
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: catalog["Create user"], exact: true }),
    ).toBeVisible();
    await expect(email).toHaveValue("draft@example.test");
    await expect(password).toHaveValue("Unsaved-password-2026");
  }
});
async function fixture(page: Page) {
  const users: Record<string, unknown>[] = [];
  const requests: { operation: string; values: Record<string, any> }[] = [];
  await page.addInitScript(
    ({ key, user }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: "owner-token",
          refresh_token: "owner-refresh",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user,
        }),
      );
    },
    { key: supabaseAuthStorageKey, user: owner },
  );
  await page.route("**/auth/v1/**", (route) => route.fulfill({ json: owner }));
  await page.route("**/rest/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/rpc/spatial_workspace_access"))
      return route.fulfill({
        json: {
          analytics_only: false,
          managed_user: false,
          sections: {
            analytics: "view",
            spaces: "manage",
            companies: "manage",
            equipment: "manage",
            enquiries: "manage",
          },
        },
      });
    if (path.endsWith("/rpc/spatial_list_managed_users"))
      return route.fulfill({ json: users });
    if (path.endsWith("/rpc/spatial_save_user_access")) {
      const values = route.request().postDataJSON();
      requests.push({ operation: "save", values });
      Object.assign(
        users.find((user) => user.id === values.p_user_id)!,
        {
          building_ids: values.p_building_ids,
          sections: values.p_sections,
          disabled: false,
        },
      );
      return route.fulfill({ json: { saved: true } });
    }
    if (path.endsWith("/rpc/spatial_revoke_user_access")) {
      const values = route.request().postDataJSON();
      requests.push({ operation: "revoke", values });
      Object.assign(
        users.find((user) => user.id === values.p_user_id)!,
        { disabled: true, building_ids: [] },
      );
      return route.fulfill({ json: { revoked: true } });
    }
    if (path.endsWith("/spatial_buildings"))
      return route.fulfill({
        json: [
          {
            id: buildingId,
            name: "ConnectLabs test property",
            owner_id: owner.id,
          },
        ],
      });
    return route.fulfill({
      status: 403,
      json: { message: "Unexpected private request." },
    });
  });
  await page.route("**/functions/v1/create-managed-user", (route) => {
    expect(route.request().headers().authorization).toBe("Bearer owner-token");
    const values = route.request().postDataJSON();
    requests.push({ operation: "create", values });
    users.push({
      id: "managed-user-id",
      email: values.email,
      created_at: "2026-11-23T10:00:00Z",
      building_ids: values.buildingIds,
      sections: values.sections,
      disabled: false,
    });
    return route.fulfill({
      status: 201,
      json: { userId: "managed-user-id", email: values.email },
    });
  });
  return { users, requests };
}

test("expired server session asks the owner to sign in again and retains the form", async ({
  page,
}) => {
  const source = await fixture(page);
  await page.route("**/functions/v1/create-managed-user", (route) =>
    route.fulfill({
      status: 401,
      json: {
        error: "Your sign-in has expired. Sign in again to create a user.",
        code: "reauthentication_required",
      },
    }),
  );
  await page.goto("/user-management");
  await page
    .getByLabel("Email address", { exact: true })
    .fill("client@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("Sample-client-password-2026");
  await page
    .getByLabel("Confirm password", { exact: true })
    .fill("Sample-client-password-2026");
  await page.getByRole("button", { name: "Create user", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Your sign-in has expired. Sign in again to create a user.",
  );
  await expect(
    page.getByRole("button", { name: "Sign in again", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Email address", { exact: true })).toHaveValue(
    "client@example.test",
  );
  expect(source.users).toEqual([]);
});

for (const width of [390, 1440])
  test(`owner creates, edits and revokes section access at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const source = await fixture(page);
    await page.goto("/user-management");
    await expect(
      page.getByRole("heading", { name: "User Management", exact: true }),
    ).toBeVisible();
    await page
      .getByLabel("Email address", { exact: true })
      .fill("client@example.test");
    await page
      .getByLabel("Password", { exact: true })
      .fill("Sample-client-password-2026");
    await page
      .getByLabel("Confirm password", { exact: true })
      .fill("Different-password-2026");
    await page
      .getByRole("button", { name: "Create user", exact: true })
      .click();
    await expect(page.getByRole("alert")).toHaveText(
      "The passwords do not match.",
    );
    expect(source.requests).toEqual([]);
    await page
      .getByLabel("Confirm password", { exact: true })
      .fill("Sample-client-password-2026");
    await page
      .getByRole("combobox", { name: "Spaces access", exact: true })
      .selectOption("manage");
    await page
      .getByRole("button", { name: "Create user", exact: true })
      .click();
    await expect(page.locator(".user-management-user-card")).toHaveCount(1);
    expect(source.requests[0]).toEqual({
      operation: "create",
      values: {
        email: "client@example.test",
        password: "Sample-client-password-2026",
        buildingIds: [buildingId],
        sections: { ...viewSections, spaces: "manage" },
      },
    });
    await expect(page.getByRole("status")).toContainText(
      "User created: client@example.test",
    );
    await page
      .getByRole("button", { name: "Edit access", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Edit user access", exact: true }),
    ).toBeFocused();
    await expect(
      page.getByLabel("Email address", { exact: true }),
    ).toBeDisabled();
    await page
      .getByRole("combobox", { name: "Equipment access", exact: true })
      .selectOption("view");
    await page
      .getByRole("button", { name: "Save access", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Access updated for client@example.test",
    );
    expect(source.requests[1]).toEqual({
      operation: "save",
      values: {
        p_user_id: "managed-user-id",
        p_building_ids: [buildingId],
        p_sections: { ...viewSections, spaces: "manage", equipment: "view" },
      },
    });
    await page
      .getByRole("button", { name: "Revoke access", exact: true })
      .click();
    expect(source.requests).toHaveLength(2);
    await page
      .getByRole("button", { name: "Confirm revoke", exact: true })
      .click();
    await expect(page.locator(".user-management-state")).toHaveText(
      "Access revoked",
    );
    expect(source.requests[2]).toEqual({
      operation: "revoke",
      values: { p_user_id: "managed-user-id" },
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `/private/tmp/connectlabs-user-management-${width}.png`,
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Switch to dark mode", exact: true })
      .click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.screenshot({
      path: `/private/tmp/connectlabs-user-management-${width}-dark.png`,
      fullPage: true,
    });
  });
