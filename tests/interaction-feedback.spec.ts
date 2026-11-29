import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockMatterport } from "./fixtures/matterport";

for (const [width, theme] of [
  [390, "light"],
  [390, "dark"],
  [1440, "light"],
  [1440, "dark"],
] as const) {
  test(`consistent inset interaction feedback at ${width}px ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockMatterport(page);
    await page.addInitScript((theme) => {
      localStorage.setItem("connectlabs-theme", theme);
      localStorage.setItem("connectlabs-arrival-v1", "1");
    }, theme);
    await page.route("**/auth/v1/**", (r) => r.abort());
    await page.route("**/rest/v1/spatial_equipment*", (r) =>
      r.fulfill({ json: [] }),
    );
    await page.route("**/rest/v1/rpc/spatial_public_experience", (r) =>
      r.fulfill({
        json: {
          buildings: [{ id: "b", name: "ConnectLabs" }],
          floors: [
            { id: "f", building_id: "b", floor_number: 7, name: "Level 7" },
          ],
          scans: [
            {
              id: "s",
              building_id: "b",
              model_id: "dAEG5d4UhFo",
              original_url: "https://my.matterport.com/show/?m=dAEG5d4UhFo",
            },
          ],
          scan_floors: [{ scan_id: "s", floor_id: "f" }],
          spaces: ["Available", "Occupied", "Reserved"].map((status, i) => ({
            id: `r${i}`,
            building_id: "b",
            floor_id: "f",
            office_number: `L-${i + 1}`,
            name: `L-${i + 1}`,
            type: "Lab",
            category: "Lab",
            published_status: status,
          })),
          room_viewpoints: [],
          polygons: [],
          blueprints: [],
          markers: [],
          desks: [],
        },
      }),
    );
    await page.goto("/experience");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    const language = page.locator(".language-selector select");
    const wrapper = page.locator(".language-selector");
    const before = await wrapper.boundingBox();
    await language.focus();
    await expect(language).toHaveCSS("outline-style", "none");
    await expect(language).toHaveCSS("box-shadow", "none");
    await expect(wrapper).toHaveCSS("outline-style", "none");
    await expect(wrapper).toHaveCSS("box-shadow", /inset/);
    expect(await wrapper.boundingBox()).toEqual(before);
    await expect(wrapper).toHaveCSS("box-shadow", /-3px/);
    await page.screenshot({
      path: `test-results/inset-language-${width}-${theme}.png`,
    });
    const themeButton = page.locator(".theme-switcher-button");
    await themeButton.focus();
    await expect(themeButton).toHaveCSS("outline-style", "none");
    await expect(themeButton).toHaveCSS("box-shadow", /inset/);
    await page.getByRole("link", { name: "Admin", exact: true }).focus();
    await expect(
      page.getByRole("link", { name: "Admin", exact: true }),
    ).toHaveCSS("box-shadow", /inset/);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const panel = page.getByLabel("Published spaces", { exact: true });
    const type = panel.getByRole("combobox", {
      name: "Space type",
      exact: true,
    });
    const occupancy = panel.getByRole("combobox", {
      name: "Occupancy status",
      exact: true,
    });
    const clear = panel.getByRole("button", { name: "Clear", exact: true });
    const fields = panel.locator(".visitor-space-search-field");
    const clearBounds = await clear.boundingBox();
    await page.keyboard.press("Tab");
    await type.focus();
    await expect(fields.first()).toHaveCSS("box-shadow", /inset/);
    await occupancy.focus();
    await expect(fields.nth(1)).toHaveCSS("box-shadow", /inset/);
    await clear.focus();
    await expect(clear).toHaveCSS("box-shadow", /inset/);
    expect(await clear.boundingBox()).toEqual(clearBounds);
    await panel
      .getByRole("button", { name: "Close spaces", exact: true })
      .click();
    await page.getByRole("button", { name: "Ask Craig", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Ask Craig", exact: true });
    const firstName = dialog.locator('[name="firstName"]');
    const inputBounds = await firstName.boundingBox();
    await firstName.focus();
    await expect(firstName).toHaveCSS("outline-style", "none");
    await expect(firstName).toHaveCSS("box-shadow", /inset/);
    expect(await firstName.boundingBox()).toEqual(inputBounds);
    const audit = await new AxeBuilder({ page })
      .include(".ask-craig-drawer")
      .analyze();
    expect(
      audit.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      ),
    ).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.locator(".viewer-contact-dock button")).toBeFocused();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await language.focus();
    expect(
      await wrapper.evaluate((n) =>
        getComputedStyle(n)
          .transitionDuration.split(",")
          .every((value) => parseFloat(value) <= 0.001),
      ),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}
