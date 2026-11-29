import { expect, test } from "@playwright/test";
import { supabaseAuthStorageKey } from "./fixtures/supabase";

test("owner provisions only the selected Analytics scope without changing their session", async ({
  page,
}) => {
  const user = {
    id: "a9000000-0000-4000-8000-000000000010",
    email: "owner@example.test",
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
  };
  const buildingId = "b9000000-0000-4000-8000-000000000010";
  const requests: unknown[] = [];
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
    { key: supabaseAuthStorageKey, user },
  );
  await page.route("**/auth/v1/**", (route) => route.fulfill({ json: user }));
  await page.route("**/rest/v1/**", (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    return route.fulfill({
      json: [{ id: buildingId, name: "Client property", owner_id: user.id }],
    });
  });
  await page.route("**/functions/v1/create-analytics-user", (route) => {
    expect(route.request().headers().authorization).toBe("Bearer owner-token");
    requests.push(route.request().postDataJSON());
    return route.fulfill({
      status: 201,
      json: { userId: "client-id", email: "client@example.test" },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/client-access");
  await expect(
    page.getByRole("heading", { name: "Client Analytics access" }),
  ).toBeVisible();
  await page
    .getByLabel("Client email", { exact: true })
    .fill("client@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("Example-test-password-42");
  await page
    .getByLabel("Confirm password", { exact: true })
    .fill("Different-test-password");
  await page
    .getByRole("button", { name: "Create Analytics-only account" })
    .click();
  await expect(page.getByRole("alert")).toHaveText(
    "The passwords do not match.",
  );
  expect(requests).toEqual([]);
  await page
    .getByLabel("Confirm password", { exact: true })
    .fill("Example-test-password-42");
  await page
    .getByRole("button", { name: "Create Analytics-only account" })
    .click();
  await expect(
    page.getByText("Client account created", { exact: true }),
  ).toBeVisible();
  expect(requests).toEqual([
    {
      email: "client@example.test",
      password: "Example-test-password-42",
      buildingIds: [buildingId],
    },
  ]);
  await expect(
    page.getByRole("link", { name: /\/analytics$/ }),
  ).toHaveAttribute("href", "/analytics");
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).user.email,
      supabaseAuthStorageKey,
    ),
  ).toBe(user.email);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
