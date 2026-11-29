import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { openVisitorSearch } from "./fixtures/visitor-search";

for (const [width, height, theme, language] of [
  [320, 740, "light", "en"],
  [375, 812, "dark", "en"],
  [390, 844, "light", "en"],
  [768, 1024, "light", "en"],
  [1440, 900, "light", "en"],
  [390, 844, "dark", "ar"],
  [320, 740, "light", "fr"],
  [375, 812, "light", "pt"],
  [390, 844, "light", "es"],
  [390, 844, "light", "ja"],
  [390, 844, "light", "zh-CN"],
  [768, 432, "light", "en"],
] as const) {
  test(`visitor search stays reachable at ${width}×${height} in ${theme} ${language}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openVisitorSearch(page, theme, language);
    const panel = page.locator("#public-space-navigator");
    const search = panel.locator(".visitor-space-search");
    const selects = search.locator(".visitor-space-search-field");
    const selectOnly = async (index: number, optionIndex: number) => {
      await selects.nth(index).click();
      const options = page.getByRole("dialog").last();
      await options.getByRole("checkbox").first().check();
      await options.getByRole("checkbox").nth(optionIndex).check();
      await options.locator("button").last().click();
    };
    const clear = panel.locator(
      ".discovery-results-toolbar .visitor-space-search-clear",
    );
    const segments = search.locator(".visitor-space-search-field");

    await expect(search).toBeVisible();
    await expect(selects).toHaveCount(2);
    if (language === "ar")
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    for (const [control, minHeight] of [
      [selects.first(), 44],
      [selects.last(), 44],
      [clear, 32],
    ] as const) {
      await expect(control).toBeInViewport();
      const box = (await control.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
      expect(box.height).toBeGreaterThanOrEqual(minHeight);
    }
    await selects.first().focus();
    await expect(selects.first()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(selects.last()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(clear).toBeFocused();

    if (width === 1440 && language === "en") {
      const [type, occupancy] = await segments.all();
      expect((await type.boundingBox())?.width).toBeCloseTo(
        (await occupancy.boundingBox())!.width,
        0,
      );
      await selectOnly(0, 1);
      await expect(panel.locator(".discovery-results-heading")).toContainText(
        "All labs",
      );
      await selectOnly(1, 2);
      await expect(panel.locator(".discovery-results-heading")).toContainText(
        "Occupied labs",
      );
      await clear.click();
      await selectOnly(1, 2);
      await expect(panel.locator(".discovery-results-heading")).toContainText(
        "Occupied spaces",
      );
      await selectOnly(0, 1);
      await expect(panel.locator(".discovery-results-heading")).toContainText(
        "Occupied labs",
      );
      await selects.last().click();
      const options = page.getByRole("dialog").last();
      await options.getByRole("checkbox").first().check();
      await options.getByRole("button", { name: "Close" }).last().click();
    }

    await selectOnly(0, 2);
    const visibleType = search
      .locator(".visitor-space-search-field strong")
      .first();
    expect(
      await visibleType.evaluate(
        (node) => node.scrollWidth <= node.clientWidth,
      ),
    ).toBe(true);

    const cards = panel.locator(".space-card");
    if (width <= 390) {
      const first = (await cards.first().boundingBox())!;
      const second = (await cards.nth(1).boundingBox())!;
      expect(first.x).toBe(second.x);
      expect(second.y).toBeGreaterThan(first.y);
    }
    const results = panel.locator(".search-results-scroll");
    expect(await results.evaluate((node) => node.clientHeight)).toBeGreaterThan(
      64,
    );

    await selectOnly(0, 5);
    await expect(selects).toHaveCount(1);
    const bar = search.locator(".visitor-space-search-bar");
    const barBounds = (await bar.boundingBox())!;
    const typeBounds = (await segments.first().boundingBox())!;
    expect(barBounds.width - typeBounds.width).toBeLessThanOrEqual(8);
    await selects.first().focus();
    await page.keyboard.press("Tab");
    await expect(clear).toBeFocused();
    await expect(clear).toBeInViewport();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);

    if (width === 390 && language === "en") {
      const audit = await new AxeBuilder({ page })
        .include(".visitor-space-search")
        .analyze();
      expect(
        audit.violations.filter(
          (v) => v.impact === "serious" || v.impact === "critical",
        ),
      ).toEqual([]);
    }
  });
}
