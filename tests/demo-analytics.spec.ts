import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import { deriveDemoAnalytics } from "../src/lib/demo-analytics";
import { interfaceCatalogs } from "./fixtures/i18n";

const user = {
  id: "a9000000-0000-4000-8000-000000000001",
  email: "owner@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: { role: "Superadmin" },
};
const ownerAccess = { analytics_only: false, managed_user: false };

test("demo analytics opens in each selected interface language", async ({
  page,
}) => {
  await fixture(page);
  await openLive(page);
  for (const [code, catalog] of Object.entries(interfaceCatalogs)) {
    await page.locator(".language-selector select").selectOption(code);
    await page
      .getByRole("button", {
        name: catalog["Explore demo analytics"],
        exact: true,
      })
      .click();
    const modal = page.getByRole("dialog", {
      name: catalog["Demo analytics"],
      exact: true,
    });
    await expect(modal).toBeVisible();
    await expect(
      modal.getByText(catalog["Sample data only"], { exact: true }),
    ).toBeVisible();
    await expect(modal.getByRole("combobox").first()).toBeVisible();
    await modal
      .getByRole("button", { name: catalog["Close"], exact: true })
      .click();
  }
});
const managedAccess = {
  analytics_only: false,
  managed_user: true,
  sections: {
    analytics: "view",
    spaces: "manage",
    companies: "view",
    equipment: "none",
    enquiries: "view",
  },
};
const generatedAt = "2026-11-23T14:00:00Z";
const propertyA = "b9000000-0000-4000-8000-000000000001";
const propertyB = "b9000000-0000-4000-8000-000000000002";
function liveSnapshot(days: number) {
  const building = (id: string, name: string, prefix: string) => ({
    id,
    name,
    first_recorded_at: "2026-01-01T00:00:00Z",
    activity: {
      inspections: days,
      previous_inspections: 10,
      arrivals: 3,
      previous_arrivals: 2,
    },
    spaces: ["Occupied", "Available"].map((status, index) => ({
      id: `${prefix}-space-${index + 1}`,
      number: `${prefix}-${index + 1}`,
      name: `Live ${prefix} room ${index + 1}`,
      category: "Lab",
      type: "Lab",
      status,
      area_sf: 500,
      published: true,
      has_viewpoint: true,
      inspections: index ? days : 0,
      previous_inspections: index ? 10 : 0,
      arrivals: index ? 3 : 0,
      previous_arrivals: index ? 2 : 0,
      enquiries_period: 0,
    })),
    desks: { total: 4, occupied: 2, available: 2, reserved: 0, unconfirmed: 0 },
    equipment: { total: 3, approved: 2, published: 2, pending: 1 },
    enquiries: {
      current: 0,
      previous: 0,
      new_backlog: 1,
      new_older_7d: 1,
      oldest_new_at: "2026-11-01T00:00:00Z",
      current_new: 0,
      current_contacted: 0,
      current_closed: 0,
      by_interest: [],
      by_referral: [],
    },
    daily: [
      { date: "2026-11-23", inspections: days, arrivals: 3, enquiries: 0 },
    ],
    countries: [{ code: "IN", count: days }],
    languages: [{ code: "en", count: days }],
  });
  return {
    generated_at: generatedAt,
    days,
    since: new Date(Date.parse(generatedAt) - days * 86_400_000).toISOString(),
    previous_since: new Date(
      Date.parse(generatedAt) - days * 2 * 86_400_000,
    ).toISOString(),
    first_recorded_at: "2026-01-01T00:00:00Z",
    modules: { visits: true, enquiries: true, desks: true, equipment: true },
    buildings: [
      building(propertyA, "Real property Alpha", "A"),
      building(propertyB, "Real property Beta", "B"),
    ],
  };
}
async function fixture(
  page: Page,
  access: unknown = ownerAccess,
  rejectAccess = false,
) {
  const backendRequests: string[] = [],
    demoAssets: string[] = [];
  await page.addInitScript(
    ({ key, user }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: "test-demo-owner-access",
          refresh_token: "test-demo-owner-refresh",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user,
        }),
      );
    },
    { key: supabaseAuthStorageKey, user },
  );
  page.on("request", (request) => {
    if (/DemoAnalytics[-./]/.test(request.url()))
      demoAssets.push(request.url());
  });
  await page.route("**/auth/v1/**", (route) => route.fulfill({ json: user }));
  await page.route("**/functions/v1/**", (route) => {
    backendRequests.push(
      `${route.request().method()} ${new URL(route.request().url()).pathname}`,
    );
    return route.fulfill({
      status: 403,
      json: { message: "Unexpected function call" },
    });
  });
  await page.route("**/rest/v1/**", (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    backendRequests.push(`${request.method()} ${path}${url.search}`);
    if (path.endsWith("/rpc/spatial_workspace_access"))
      return rejectAccess
        ? route.fulfill({
            status: 503,
            json: { message: "Cannot verify access" },
          })
        : route.fulfill({ json: access });
    if (path.endsWith("/rpc/spatial_management_insights"))
      return route.fulfill({
        json: liveSnapshot(Number(url.searchParams.get("p_days") || 30)),
      });
    return route.fulfill({
      status: 403,
      json: { message: "Unexpected raw or mutation access" },
    });
  });
  return { backendRequests, demoAssets };
}
async function openLive(page: Page) {
  await page.goto("/analytics");
  await expect(
    page.getByRole("heading", { name: "Management insights", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".client-analytics-stat").first()).toContainText(
    "50%",
  );
}
const launcher = (page: Page) =>
  page.getByRole("button", { name: "Explore demo analytics", exact: true });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Demo analytics", exact: true });
async function openDemo(page: Page) {
  await launcher(page).click();
  const modal = dialog(page);
  await expect(modal).toBeVisible();
  await expect(
    modal.getByText("Sample data only", { exact: true }),
  ).toBeVisible();
  return modal;
}
async function storage(page: Page) {
  return page.evaluate(() => ({
    local: Object.fromEntries(Object.entries(localStorage)),
    session: Object.fromEntries(Object.entries(sessionStorage)),
  }));
}
async function settleTheme(page: Page) {
  await page.evaluate(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
    await Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => undefined)),
    );
  });
}

test("authorized owner opens an explicitly synthetic visual demo and retains the real dashboard state", async ({
  page,
}) => {
  const source = await fixture(page);
  await openLive(page);
  await page
    .getByRole("combobox", { name: "Property", exact: true })
    .selectOption(propertyB);
  await page
    .getByRole("combobox", { name: "Activity period", exact: true })
    .selectOption("7");
  await expect(
    page
      .locator(".client-analytics-stat")
      .filter({ has: page.getByText("Space selections", { exact: true }) }),
  ).toContainText("7");
  await page
    .getByRole("searchbox", { name: "Search spaces", exact: true })
    .fill("B-2");
  const originalUrl = page.url(),
    originalStorage = await storage(page),
    baselineRequests = [...source.backendRequests];
  expect(source.demoAssets).toEqual([]);
  await expect(launcher(page)).toHaveAttribute("aria-haspopup", "dialog");
  const modal = await openDemo(page);
  await expect(modal).not.toContainText("Real property Alpha");
  await expect(modal).not.toContainText("Real property Beta");
  expect(await modal.getByRole("img").count()).toBeGreaterThanOrEqual(6);
  expect(source.demoAssets.length).toBeGreaterThan(0);
  expect(page.url()).toBe(originalUrl);
  await modal
    .getByRole("button", { name: "Back to live insights", exact: true })
    .first()
    .click();
  await expect(modal).not.toBeVisible();
  await expect(launcher(page)).toBeFocused();
  await expect(
    page.getByRole("combobox", { name: "Property", exact: true }),
  ).toHaveValue(propertyB);
  await expect(
    page.getByRole("combobox", { name: "Activity period", exact: true }),
  ).toHaveValue("7");
  await expect(
    page.getByRole("searchbox", { name: "Search spaces", exact: true }),
  ).toHaveValue("B-2");
  expect(await storage(page)).toEqual(originalStorage);
  expect(source.backendRequests).toEqual(baselineRequests);
});

test("demo property, period and metric controls change only synthetic visual analytics", async ({
  page,
}) => {
  const source = await fixture(page);
  await openLive(page);
  const baselineRequests = [...source.backendRequests],
    baselineStorage = await storage(page);
  const modal = await openDemo(page);
  const property = modal.getByRole("combobox", {
    name: "Demo property",
    exact: true,
  });
  const period = modal.getByRole("combobox", {
    name: "Demo activity period",
    exact: true,
  });
  const before = await modal.innerText();
  const choices = await property.locator("option").evaluateAll((options) =>
    options.map((option) => ({
      value: (option as HTMLOptionElement).value,
      label: option.textContent || "",
    })),
  );
  expect(choices.length).toBeGreaterThan(2);
  await property.selectOption(choices[1].value);
  await expect(property).toHaveValue(choices[1].value);
  expect(await modal.innerText()).not.toBe(before);
  for (const value of ["7", "90", "30"]) {
    await period.selectOption(value);
    await expect(period).toHaveValue(value);
  }
  for (const name of [
    "Virtual-tour arrivals",
    "Inquiry submissions",
    "Space selections",
  ]) {
    const control = modal.getByRole("button", { name, exact: true });
    await control.click();
    await expect(control).toHaveAttribute("aria-pressed", "true");
  }
  await modal
    .getByRole("button", { name: "Back to live insights", exact: true })
    .first()
    .click();
  expect(source.backendRequests).toEqual(baselineRequests);
  expect(await storage(page)).toEqual(baselineStorage);
  // Reopening starts an independent sample session, never retaining demo selection in live filters or storage.
  const reopened = await openDemo(page);
  await expect(
    reopened.getByRole("combobox", {
      name: "Demo activity period",
      exact: true,
    }),
  ).toHaveValue("30");
  await expect(
    page.locator(".client-analytics").getByRole("combobox", {
      name: "Activity period",
      exact: true,
      includeHidden: true,
    }),
  ).toHaveValue("30");
});

test("the visual overview brings readable charts into view and uses the assignable occupancy denominator", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await fixture(page);
  await openLive(page);
  const modal = await openDemo(page);
  const activity = modal.locator(".demo-analytics-line-chart");
  const occupancy = modal.getByRole("img", {
    name: /Demo occupied space share/,
  });
  await expect(activity).toBeInViewport({ ratio: 1 });
  await expect(occupancy).toBeInViewport({ ratio: 1 });
  const occupancyPanel = modal.locator("section").filter({
    has: page.getByRole("img", { name: /Demo occupied space share/ }),
  });
  await expect(occupancyPanel).toContainText("61%");
  await expect(occupancyPanel).toContainText(
    /113\s*(?:occupied)?\s*[\/÷]\s*184|113\s+of\s+184/,
  );
  await expect(occupancyPanel).toContainText(/Common\s*54|54\s*Common/i);
  await expect(occupancyPanel).toContainText(/Unknown\s*6|6\s*Unknown/i);
  const dataDetails = occupancyPanel.locator("details");
  await dataDetails.locator("summary").click();
  const table = dataDetails.getByRole("table");
  for (const [status, expected] of [
    ["Occupied", "113"],
    ["Available", "52"],
    ["Reserved", "19"],
    ["Common", "54"],
    ["Unknown", "6"],
  ]) {
    const row = table.getByRole("row").filter({
      has: page.getByRole("rowheader", {
        name: new RegExp(`^${status}\\b`),
      }),
    });
    await expect(
      row.getByRole("cell", { name: expected, exact: true }),
    ).toBeVisible();
  }
});

test("simplified activity buckets preserve complete dates and exact current and prior totals", async ({
  page,
}) => {
  const source = await fixture(page);
  await openLive(page);
  const baselineRequests = [...source.backendRequests];
  const modal = await openDemo(page);
  const details = modal
    .locator("details")
    .filter({ hasText: "View activity figures" });
  await details.locator("summary").click();
  const table = details.getByRole("table");
  const dayMs = 86_400_000;
  const readCount = (value: string) => Number(value.replaceAll(",", ""));
  for (const days of [7, 30, 90] as const) {
    await modal
      .getByRole("combobox", { name: "Demo activity period", exact: true })
      .selectOption(String(days));
    const expected = deriveDemoAnalytics({ days });
    await expect(table).toContainText(expected.daily[0].date);
    const rows = await table
      .locator("tbody tr")
      .evaluateAll((nodes) =>
        nodes.map((row) =>
          [...row.querySelectorAll("th,td")].map(
            (cell) => cell.textContent?.trim() || "",
          ),
        ),
      );
    expect(rows).toHaveLength(days === 7 ? 7 : 10);
    let selectedCursor = Date.parse(expected.daily[0].date);
    let previousCursor = Date.parse(expected.previousDaily[0].date);
    let selectedTotal = 0;
    let previousTotal = 0;
    for (const cells of rows) {
      expect(cells).toHaveLength(6);
      const [start, end, count, previousStart, previousEnd, previousCount] =
        cells;
      for (const date of [start, end, previousStart, previousEnd])
        expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Date.parse(start)).toBe(selectedCursor);
      expect(Date.parse(previousStart)).toBe(previousCursor);
      expect(Date.parse(end)).toBeGreaterThanOrEqual(Date.parse(start));
      expect(Date.parse(previousEnd)).toBeGreaterThanOrEqual(
        Date.parse(previousStart),
      );
      const selectedSum = expected.daily
        .filter((day) => day.date >= start && day.date <= end)
        .reduce((sum, day) => sum + day.inspections, 0);
      const previousSum = expected.previousDaily
        .filter((day) => day.date >= previousStart && day.date <= previousEnd)
        .reduce((sum, day) => sum + day.inspections, 0);
      expect(readCount(count)).toBe(selectedSum);
      expect(readCount(previousCount)).toBe(previousSum);
      selectedTotal += readCount(count);
      previousTotal += readCount(previousCount);
      selectedCursor = Date.parse(end) + dayMs;
      previousCursor = Date.parse(previousEnd) + dayMs;
    }
    expect(selectedTotal).toBe(expected.totals.inspections);
    expect(previousTotal).toBe(expected.totals.previousInspections);
    expect(selectedCursor).toBe(Date.parse(expected.period.until));
    expect(previousCursor).toBe(Date.parse(expected.period.since));
  }
  expect(source.backendRequests).toEqual(baselineRequests);
});

for (const [label, access] of [
  ["legacy Analytics-only", { analytics_only: true, managed_user: false }],
  [
    "managed Analytics-only",
    {
      ...managedAccess,
      sections: {
        ...managedAccess.sections,
        spaces: "none",
        companies: "none",
        enquiries: "none",
      },
    },
  ],
  ["managed workspace", managedAccess],
] as const) {
  test(`${label} with Analytics view can open sample analytics without admin access`, async ({
    page,
  }) => {
    const source = await fixture(page, access);
    await openLive(page);
    expect(source.demoAssets).toEqual([]);
    const baselineRequests = [...source.backendRequests];
    const modal = await openDemo(page);
    await modal
      .getByRole("button", { name: "Back to live insights", exact: true })
      .first()
      .click();
    await expect(modal).not.toBeVisible();
    await expect(
      page.getByRole("link", { name: "Back to admin", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Publishing", exact: true }),
    ).toHaveCount(0);
    expect(source.backendRequests).toEqual(baselineRequests);
    expect(
      source.backendRequests.every(
        (request) =>
          request.includes("/rpc/spatial_workspace_access") ||
          request.includes("/rpc/spatial_management_insights"),
      ),
    ).toBe(true);
  });
}

test("an account without Analytics view cannot expose the demo through profile metadata", async ({
  page,
}) => {
  const source = await fixture(page, {
    ...managedAccess,
    sections: { ...managedAccess.sections, analytics: "none" },
  });
  await page.goto("/analytics");
  await expect(page).toHaveURL(/\/sections\?section=spaces$/);
  await expect(launcher(page)).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  expect(source.demoAssets).toEqual([]);
  expect(
    source.backendRequests.some((request) =>
      request.includes("spatial_management_insights"),
    ),
  ).toBe(false);
});

test("failed access verification never exposes demo code or launcher", async ({
  page,
}) => {
  const source = await fixture(page, ownerAccess, true);
  await page.goto("/analytics");
  await expect(
    page.getByRole("heading", {
      name: "Your access could not be verified",
      exact: true,
    }),
  ).toBeVisible();
  await expect(launcher(page)).toHaveCount(0);
  expect(source.demoAssets).toEqual([]);
});

test("a failed demo module leaves the real insights and filters usable", async ({
  page,
}) => {
  const source = await fixture(page);
  await openLive(page);
  await page
    .getByRole("combobox", { name: "Property", exact: true })
    .selectOption(propertyB);
  await page
    .getByRole("searchbox", { name: "Search spaces", exact: true })
    .fill("B-2");
  const before = [...source.backendRequests];
  await page.route("**/DemoAnalytics.tsx*", (route) => route.abort("failed"));
  // Also matches hashed production chunks when this focused regression is used for a deployed asset check.
  await page.route("**/DemoAnalytics-*.js", (route) => route.abort("failed"));
  await launcher(page).click();
  const failed = dialog(page);
  await expect(failed).toBeVisible();
  await failed
    .getByRole("button", { name: "Return to live insights", exact: true })
    .click();
  await expect(failed).not.toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Property", exact: true }),
  ).toHaveValue(propertyB);
  await expect(
    page.getByRole("searchbox", { name: "Search spaces", exact: true }),
  ).toHaveValue("B-2");
  expect(source.backendRequests).toEqual(before);
  await page
    .getByRole("button", { name: "Refresh analytics", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Refresh analytics", exact: true }),
  ).toBeEnabled();
  expect(source.backendRequests.length).toBe(before.length + 1);
  expect(source.backendRequests.at(-1)).toContain(
    "GET /rest/v1/rpc/spatial_management_insights",
  );
});

test("demo supports keyboard exit, chart figures and light/dark accessibility", async ({
  page,
}) => {
  await fixture(page);
  await openLive(page);
  for (const theme of ["light", "dark"]) {
    if (theme === "dark") {
      await page
        .getByRole("button", { name: "Switch to dark mode", exact: true })
        .click();
      await settleTheme(page);
    }
    await launcher(page).focus();
    await page.keyboard.press("Enter");
    const modal = dialog(page);
    await expect(modal).toBeVisible();
    const details = modal.locator("details");
    expect(await details.count()).toBeGreaterThanOrEqual(6);
    await details.first().locator("summary").click();
    await expect(details.first().getByRole("table")).toBeVisible();
    const result = await new AxeBuilder({ page })
      .include(".demo-analytics-dialog")
      .analyze();
    expect(
      result.violations.filter(
        ({ impact }) => impact === "serious" || impact === "critical",
      ),
      `${theme} demo accessibility`,
    ).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(modal).not.toBeVisible();
    await expect(launcher(page)).toBeFocused();
  }
});

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 1024, height: 600 },
  { width: 390, height: 844 },
]) {
  test(`demo visuals fit ${viewport.width}px with contained scrolling and readable text`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await fixture(page);
    await openLive(page);
    const modal = await openDemo(page);
    const beforeFont = await modal
      .locator(".demo-analytics-intro h3")
      .evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const bounds = await modal.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(
      await modal
        .locator(".demo-analytics")
        .evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    await modal.screenshot({
      path: `/tmp/connectlabs-demo-analytics-${viewport.width}.png`,
    });
    await modal.locator(".demo-analytics").evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await modal.screenshot({
      path: `/tmp/connectlabs-demo-analytics-${viewport.width}-bottom.png`,
    });
    await page.keyboard.press("Escape");
    await expect(launcher(page)).toBeFocused();
    await page
      .getByRole("button", { name: "Switch to dark mode", exact: true })
      .click();
    await settleTheme(page);
    const dark = await openDemo(page);
    await dark.screenshot({
      path: `/tmp/connectlabs-demo-analytics-${viewport.width}-dark.png`,
    });
    await page.evaluate(() =>
      document.documentElement.style.setProperty("--a11y-text-scale", "2"),
    );
    await expect
      .poll(() =>
        dark
          .locator(".demo-analytics-intro h3")
          .evaluate((node) =>
            Number.parseFloat(getComputedStyle(node).fontSize),
          ),
      )
      .toBe(beforeFont * 2);
    const pageOverflow = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      viewport: innerWidth,
      texts: (() => {
        const out = [];
        const walk = document.createTreeWalker(
          document.body,
          NodeFilter.SHOW_TEXT,
        );
        let text;
        while ((text = walk.nextNode())) {
          const parent = text.parentElement;
          if (
            !parent ||
            parent.closest(
              ".client-analytics-table-scroll, .demo-analytics-table-scroll",
            )
          )
            continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          const bounds = range.getBoundingClientRect();
          if (bounds.right > innerWidth + 1)
            out.push({
              tag: parent.tagName,
              class: parent.className.toString(),
              text: text.textContent?.slice(0, 90),
              right: bounds.right,
              wrap: getComputedStyle(parent).overflowWrap,
            });
        }
        return out.slice(0, 20);
      })(),
      offenders: [
        ...document.querySelectorAll(".client-analytics *, .demo-analytics *"),
      ]
        .filter(
          (node) =>
            !node.closest(
              ".client-analytics-table-scroll, .demo-analytics-table-scroll",
            ) && node.getBoundingClientRect().right > innerWidth + 1,
        )
        .slice(0, 20)
        .map((node) => ({
          tag: node.tagName,
          class: node.className.toString(),
          text: node.textContent?.slice(0, 90),
          right: node.getBoundingClientRect().right,
          width: node.getBoundingClientRect().width,
          wrap: getComputedStyle(node).overflowWrap,
          minWidth: getComputedStyle(node).minWidth,
        })),
    }));
    expect(
      pageOverflow.scroll,
      JSON.stringify(pageOverflow),
    ).toBeLessThanOrEqual(pageOverflow.viewport);
    const demoWidth = await dark
      .locator(".demo-analytics")
      .evaluate((node) => ({
        client: node.clientWidth,
        scroll: node.scrollWidth,
        offenders: [...node.querySelectorAll("*")]
          .filter(
            (element) =>
              element.getBoundingClientRect().right >
              node.getBoundingClientRect().right + 1,
          )
          .slice(0, 8)
          .map((element) => ({
            tag: element.tagName,
            class: element.className?.toString(),
            width: element.getBoundingClientRect().width,
            text: element.textContent?.slice(0, 70),
          })),
      }));
    expect(demoWidth.scroll, JSON.stringify(demoWidth)).toBeLessThanOrEqual(
      demoWidth.client + 1,
    );
    const metricValues = await dark
      .locator(".demo-analytics-metric")
      .evaluateAll((cards) =>
        cards.map((card) => {
          const value = card.querySelector("strong")!;
          const range = document.createRange();
          range.selectNodeContents(value);
          const text = range.getBoundingClientRect();
          const bounds = card.getBoundingClientRect();
          return {
            value: value.textContent,
            textLeft: text.left,
            textRight: text.right,
            cardLeft: bounds.left,
            cardRight: bounds.right,
          };
        }),
      );
    for (const value of metricValues) {
      expect(value.textLeft, JSON.stringify(value)).toBeGreaterThanOrEqual(
        value.cardLeft - 1,
      );
      expect(value.textRight, JSON.stringify(value)).toBeLessThanOrEqual(
        value.cardRight + 1,
      );
    }
    await dark.screenshot({
      path: `/tmp/connectlabs-demo-analytics-${viewport.width}-200pct.png`,
    });
    await expect(
      dark
        .getByRole("button", { name: "Back to live insights", exact: true })
        .first(),
    ).toBeVisible();
  });
}
