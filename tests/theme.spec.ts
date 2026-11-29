import { expect, test } from "@playwright/test";

test("theme toggles between Light and Dark, persists a choice, and survives navigation", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/experience");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect
    .poll(() =>
      page
        .locator(".experience-header")
        .evaluate((element) => getComputedStyle(element).backgroundColor),
    )
    .toMatch(/^rgba?\(255, 255, 255/);
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(page.getByRole("menu", { name: "Theme" })).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect
    .poll(() =>
      page
        .locator(".experience-header")
        .evaluate((element) => getComputedStyle(element).backgroundColor),
    )
    .toBe("rgb(37, 42, 48)");
  await expect
    .poll(() =>
      page
        .getByRole("link", { name: "Admin" })
        .evaluate((element) => getComputedStyle(element).color),
    )
    .toBe("rgb(245, 245, 244)");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("connectlabs-theme")))
    .toBe("dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.goto("/editor");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("theme toggle is usable by keyboard on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/experience");
  const toggle = page.getByRole("button", { name: "Switch to dark mode" });
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("button", { name: "Switch to light mode" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Space");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("menu", { name: "Theme" })).toHaveCount(0);
});

test("an older System choice becomes an explicit theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() =>
    localStorage.setItem("connectlabs-theme", "system"),
  );
  await page.goto("/experience");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("connectlabs-theme")))
    .toBe("dark");
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
