import { expect, test } from "@playwright/test";

for (const path of [
  "/not-a-connectlabs-page",
  "/experience/missing",
  "/unrecognised/",
]) {
  test(`unknown public route ${path} returns to the experience`, async ({
    page,
  }) => {
    const authCalls: string[] = [];
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({
        json: {
          buildings: [],
          floors: [],
          scans: [],
          scan_floors: [],
          spaces: [],
          equipment: [],
          markers: [],
          room_viewpoints: [],
          blueprints: [],
          polygons: [],
          building_experiences: [],
        },
      }),
    );
    page.on("request", (request) => {
      if (request.url().includes("/auth/v1/")) authCalls.push(request.url());
    });
    await page.goto(path);
    await expect(page).toHaveURL(/\/experience$/);
    await expect(page.locator("main.experience")).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Email", exact: true }),
    ).toHaveCount(0);
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    expect(authCalls).toEqual([]);
  });
}
