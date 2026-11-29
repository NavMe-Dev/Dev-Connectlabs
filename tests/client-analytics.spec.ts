import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import { interfaceCatalogs } from "./fixtures/i18n";

const user = {
  id: "a8000000-0000-4000-8000-000000000001",
  email: "client@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  // User-editable metadata must never grant owner routes or actions.
  user_metadata: { role: "Superadmin" },
};
const propertyId = "b8000000-0000-4000-8000-000000000001";
const secondPropertyId = "b8000000-0000-4000-8000-000000000002";
const generatedAt = "2026-11-23T08:30:00Z";
const firstRecordedAt = "2026-11-10T08:30:00Z";
const propertyName = "ConnectLabs Client Property";
const secondPropertyName = "Second shared property";
type Period = 7 | 30 | 90;
type Status = "Occupied" | "Available" | "Reserved" | "Common" | "Unknown";
const daysBefore = (days: number) =>
  new Date(Date.parse(generatedAt) - days * 86_400_000).toISOString();
function space(index: number, status: Status, count: number) {
  return {
    id: `c8000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    number: `${status[0]}-${String(count).padStart(2, "0")}`,
    name: `${status} ${status === "Common" ? "amenity" : "lab"} ${count}`,
    category: status === "Common" ? "Common" : count <= 8 ? "Lab" : "Office",
    type: status === "Common" ? "Meeting room" : "Private office",
    status,
    area_sf: status === "Common" ? null : 500,
    published: true,
    has_viewpoint: status !== "Common",
    inspections: status === "Available" ? (count === 1 ? 14 : 2) : 0,
    previous_inspections: 0,
    arrivals: status === "Available" && count === 1 ? 3 : 0,
    previous_arrivals: 0,
    enquiries_period: status === "Available" && count === 1 ? 2 : 0,
  };
}
function snapshot(days: Period = 30) {
  let index = 0;
  const spaces = (
    [
      ["Occupied", 27],
      ["Available", 13],
      ["Reserved", 9],
      ["Common", 27],
    ] as const
  ).flatMap(([status, count]) =>
    Array.from({ length: count }, (_, i) => space(++index, status, i + 1)),
  );
  if (days === 7)
    spaces.forEach((room) => {
      room.inspections =
        room.status === "Available" && room.number === "A-01" ? 4 : 0;
      room.arrivals = room.inspections ? 1 : 0;
      room.enquiries_period = room.inspections ? 1 : 0;
    });
  const inspections = spaces.reduce((sum, room) => sum + room.inspections, 0);
  const arrivals = spaces.reduce((sum, room) => sum + room.arrivals, 0);
  const currentEnquiries = days === 7 ? 1 : days === 90 ? 5 : 3;
  const makeEnquiries = (empty = false) => ({
    current: empty ? 0 : currentEnquiries,
    previous: empty ? 0 : 1,
    new_backlog: empty ? 0 : 2,
    new_older_7d: empty ? 0 : 1,
    oldest_new_at: empty ? null : "2026-07-26T08:30:00Z",
    current_new: empty ? 0 : 1,
    current_contacted: empty ? 0 : currentEnquiries - (days === 90 ? 2 : 1),
    current_closed: !empty && days === 90 ? 1 : 0,
    by_interest: empty
      ? []
      : [{ label: "Leasing Information", count: currentEnquiries }],
    by_referral: empty
      ? []
      : [{ label: "Internet Search", count: currentEnquiries }],
  });
  return {
    generated_at: generatedAt,
    days,
    since: daysBefore(days),
    previous_since: daysBefore(days * 2),
    first_recorded_at: firstRecordedAt,
    modules: { equipment: true, desks: true, enquiries: true, visits: true },
    buildings: [
      {
        id: propertyId,
        name: propertyName,
        first_recorded_at: firstRecordedAt,
        activity: {
          inspections,
          previous_inspections: 0,
          arrivals,
          previous_arrivals: 0,
        },
        spaces,
        desks: {
          total: 6,
          occupied: 2,
          available: 1,
          reserved: 1,
          unconfirmed: 2,
        },
        equipment: { total: 8, approved: 5, published: 4, pending: 3 },
        enquiries: makeEnquiries(),
        daily: Array.from({ length: days + 1 }, (_, index) => {
          const date = new Date(
            Date.parse(daysBefore(days).slice(0, 10) + "T00:00:00Z") +
              index * 86_400_000,
          )
            .toISOString()
            .slice(0, 10);
          return {
            date,
            inspections:
              date === "2026-11-10" ? 34 : date === "2026-11-22" ? 4 : 0,
            arrivals: date === "2026-11-10" ? 2 : date === "2026-11-22" ? 1 : 0,
            enquiries: [
              "2026-08-29",
              "2026-09-30",
              "2026-11-01",
              "2026-11-15",
              "2026-11-22",
            ].includes(date)
              ? 1
              : 0,
          };
        }),
        countries: [{ code: "IN", count: inspections }] as {
          code: string | null;
          count: number;
        }[],
        languages: [{ code: "fr", count: inspections }] as {
          code: string | null;
          count: number;
        }[],
      },
      {
        id: secondPropertyId,
        name: secondPropertyName,
        first_recorded_at: null,
        activity: {
          inspections: 0,
          previous_inspections: 0,
          arrivals: 0,
          previous_arrivals: 0,
        },
        spaces: [space(++index, "Unknown", 1)],
        desks: {
          total: 0,
          occupied: 0,
          available: 0,
          reserved: 0,
          unconfirmed: 0,
        },
        equipment: { total: 2, approved: 2, published: 1, pending: 0 },
        enquiries: makeEnquiries(true),
        daily: [],
        countries: [],
        languages: [],
      },
    ],
  };
}
const onlyAnalytics = {
  analytics_only: false,
  managed_user: true,
  sections: {
    analytics: "view",
    spaces: "none",
    companies: "none",
    equipment: "none",
    enquiries: "none",
  },
};
type FixtureOptions = {
  access?: unknown;
  change?: (payload: ReturnType<typeof snapshot>) => void;
};
async function fixture(page: Page, options: FixtureOptions = {}) {
  let revoked = false,
    denied = false,
    accessDenied = false;
  const rawRequests: string[] = [],
    mutations: string[] = [],
    periods: number[] = [];
  await page.addInitScript(
    ({ key, user }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: "test-client-access",
          refresh_token: "test-client-refresh",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user,
        }),
      );
    },
    { key: supabaseAuthStorageKey, user },
  );
  await page.route("**/auth/v1/**", (route) => route.fulfill({ json: user }));
  await page.route("**/functions/v1/**", (route) => {
    const request = route.request();
    const operation = `${request.method()} ${new URL(request.url()).pathname}`;
    rawRequests.push(operation);
    mutations.push(operation);
    return route.fulfill({
      status: 403,
      json: { message: "Analytics must not invoke a write function." },
    });
  });
  await page.route("**/rest/v1/**", (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname;
    if (path.endsWith("/rpc/spatial_workspace_access"))
      return accessDenied
        ? route.fulfill({
            status: 503,
            json: { message: "Access service unavailable." },
          })
        : route.fulfill({ json: options.access ?? onlyAnalytics });
    if (path.endsWith("/rpc/spatial_management_insights")) {
      if (request.method() !== "GET")
        mutations.push(`${request.method()} ${path}`);
      const days = Number(url.searchParams.get("p_days") || 30) as Period;
      periods.push(days);
      const payload = snapshot(days);
      options.change?.(payload);
      if (revoked) payload.buildings = [];
      return denied
        ? route.fulfill({
            status: 403,
            json: { code: "42501", message: "Analytics access was revoked." },
          })
        : route.fulfill({ json: payload });
    }
    if (path.endsWith("/rpc/spatial_user_section")) {
      const data = snapshot();
      return route.fulfill({
        json: {
          section: "analytics",
          access: "view",
          configured: true,
          buildings: data.buildings.map(({ id, name }) => ({ id, name })),
          records: data.buildings.flatMap((building) =>
            building.spaces.map((room) => ({
              id: room.id,
              building_id: building.id,
              office_number: room.number,
              name: room.name,
              category: room.category,
              type: room.type,
              status: room.status,
              capacity: 4,
            })),
          ),
        },
      });
    }
    if (path.endsWith("/rpc/spatial_space_visit_analytics")) {
      const data = snapshot();
      options.change?.(data);
      const requestedProperty =
        request.method() === "GET"
          ? url.searchParams.get("p_building_id")
          : request.postDataJSON()?.p_building_id;
      const building = data.buildings.find(
        ({ id }) => id === requestedProperty,
      )!;
      return route.fulfill({
        json: {
          days: 30,
          since: daysBefore(30),
          spaces: building.spaces.map((room) => ({
            space_id: room.id,
            office_number: room.number,
            name: room.name,
            inspections: room.inspections,
            countries: room.inspections
              ? [{ country: "IN", inspections: room.inspections }]
              : [],
            inspection_breakdown: room.inspections
              ? [
                  {
                    country: "IN",
                    language: "fr",
                    inspections: room.inspections,
                  },
                ]
              : [],
          })),
        },
      });
    }
    rawRequests.push(`${request.method()} ${path}`);
    if (!["GET", "HEAD"].includes(request.method()))
      mutations.push(`${request.method()} ${path}`);
    return route.fulfill({
      status: 403,
      json: { code: "42501", message: "Private data unavailable." },
    });
  });
  return {
    rawRequests,
    mutations,
    periods,
    revoke() {
      revoked = true;
    },
    deny() {
      denied = true;
    },
    denyAccess() {
      accessDenied = true;
    },
  };
}
const kpi = (page: Page, name: string) =>
  page
    .locator(".client-analytics-stat")
    .filter({ has: page.getByText(name, { exact: true }) });

test("all interface languages translate management insights and preserve filters", async ({
  page,
}) => {
  const source = await fixture(page);
  await open(page);
  await page
    .getByRole("combobox", { name: "Property", exact: true })
    .selectOption(propertyId);
  await page
    .getByRole("combobox", { name: "Activity period", exact: true })
    .selectOption("7");
  await page.getByRole("button", { name: "Metric guide", exact: true }).click();
  for (const [code, catalog] of Object.entries(interfaceCatalogs)) {
    await page.locator(".language-selector select").selectOption(code);
    await expect(page.locator("html")).toHaveAttribute("lang", code);
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      code === "ar" ? "rtl" : "ltr",
    );
    for (const title of [
      "Management insights",
      "How to read this dashboard",
      "Needs attention",
      "Audience signals",
    ])
      await expect(
        page.getByRole("heading", { name: catalog[title], exact: true }),
      ).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: catalog["Property"], exact: true }),
    ).toHaveValue(propertyId);
    await expect(
      page.getByRole("combobox", {
        name: catalog["Activity period"],
        exact: true,
      }),
    ).toHaveValue("7");
    await expect(
      page.getByText(
        catalog["Where space, interest and follow-up need your attention."],
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.locator(".client-analytics-stat").first()).toContainText(
      catalog["Occupied space share"],
    );
    if (code === "ar") {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.screenshot({
        path: "/private/tmp/connectlabs-multilingual-analytics-ar.png",
        fullPage: true,
      });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.reload();
  await expect(page.locator(".language-selector select")).toHaveValue("pt");
  expect(source.mutations).toEqual([]);
});
const demand = (page: Page) =>
  page.getByRole("table", { name: "Digital engagement by space", exact: true });

test("recorded-area share uses square feet while occupied-space share stays count based", async ({
  page,
}) => {
  await fixture(page, {
    change(payload) {
      payload.buildings[0].spaces = [
        { ...space(1, "Occupied", 1), area_sf: 900 },
        { ...space(2, "Available", 1), area_sf: 100 },
        { ...space(3, "Reserved", 1), area_sf: 1000 },
      ];
    },
  });
  await page.goto("/analytics");
  await page
    .getByRole("combobox", { name: "Property", exact: true })
    .selectOption(propertyId);
  await expect(kpi(page, "Occupied space share")).toContainText("33%");
  await expect(kpi(page, "Recorded-area occupied share")).toContainText("45%");
  await expect(kpi(page, "Recorded-area occupied share")).toContainText(
    "Area coverage: 3 of 3 classified spaces",
  );
  await page.getByText("Recorded area basis", { exact: true }).click();
  await expect(
    page
      .getByText("Recorded occupied area (sq ft)", { exact: true })
      .locator(".."),
  ).toContainText("900");
  await expect(
    page
      .getByText("Recorded classified area (sq ft)", { exact: true })
      .locator(".."),
  ).toContainText("2,000");
  const basis = page.getByRole("region", {
    name: "Reporting basis",
    exact: true,
  });
  await expect(basis).toContainText(daysBefore(30));
  await expect(basis).toContainText(generatedAt.replace("Z", ".000Z"));
  await expect(basis).toContainText("not certified rentable-area occupancy");
});

for (const issue of [
  "missing area",
  "unknown status",
  "no classified spaces",
] as const) {
  test(`recorded-area share is unavailable with ${issue}`, async ({ page }) => {
    await fixture(page, {
      change(payload) {
        payload.buildings[0].spaces =
          issue === "no classified spaces"
            ? [space(1, "Common", 1)]
            : [
                { ...space(1, "Occupied", 1), area_sf: 900 },
                {
                  ...space(2, "Available", 1),
                  area_sf: issue === "missing area" ? null : 100,
                },
                ...(issue === "unknown status"
                  ? [{ ...space(3, "Unknown", 1), area_sf: 500 }]
                  : []),
              ];
      },
    });
    await page.goto("/analytics");
    await page
      .getByRole("combobox", { name: "Property", exact: true })
      .selectOption(propertyId);
    const area = kpi(page, "Recorded-area occupied share");
    await expect(area.locator("strong")).toHaveText("—");
    await expect(area).toContainText(
      issue === "no classified spaces"
        ? "No classified spaces"
        : "Area-based share withheld: missing area or unknown status.",
    );
    if (issue === "unknown status")
      await expect(area).toContainText("Unknown-status records: 1");
  });
}

async function open(page: Page) {
  await page.goto("/analytics");
  await expect(
    page.getByRole("heading", { name: "Management insights", exact: true }),
  ).toBeVisible();
  await expect(kpi(page, "Occupied space share")).toContainText("55%");
}

async function darkMode(page: Page) {
  await page
    .getByRole("button", {
      name: "Switch to dark mode",
      exact: true,
    })
    .click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // The shared interaction stylesheet transitions control and tabindex surfaces.
  // Wait for their final theme colors before contrast checks or screenshots.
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

test("management overview distinguishes assignable occupancy, current backlog and recorded activity", async ({
  page,
}) => {
  const source = await fixture(page);
  await open(page);
  await expect(
    page.getByText("Analytics-only access", { exact: true }),
  ).toBeVisible();
  await expect(kpi(page, "Available space records")).toContainText("13");
  await expect(kpi(page, "Reserved space records")).toContainText("9");
  await expect(kpi(page, "New inquiries awaiting action")).toContainText("2");
  await page
    .getByRole("combobox", { name: "Property", exact: true })
    .selectOption(propertyId);
  await expect(kpi(page, "Occupied space share")).toContainText("55%");
  await expect(kpi(page, "Occupied space share")).toContainText("49");
  for (const name of [
    "Needs attention",
    "Availability by category",
    "Inquiry status",
    "Audience signals",
  ])
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: `View selection analytics for ${secondPropertyName}`,
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.locator(
      'a[href="/editor"],a[href="/master-data"],a[href="/user-management"],a[href*="section=enquiries"],a[href*="section=spaces"]',
    ),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /^(?:Edit|Publish|Add space)(?:\s|$)/i }),
  ).toHaveCount(0);
  expect(source.rawRequests).toEqual([]);
  expect(source.mutations).toEqual([]);
});

function audienceColumn(page: Page, name: string) {
  return page.locator(".client-analytics-audience-grid > div").filter({
    has: page.getByRole("heading", { name, exact: true }),
  });
}

test("viewing languages shows recorded selections without Unknown and uses known-language percentages", async ({
  page,
}) => {
  const source = await fixture(page, {
    change(payload) {
      payload.buildings[0].languages = [
        { code: "en", count: 2 },
        { code: "es", count: 1 },
        { code: null, count: 20 },
        { code: "unknown", count: 15 },
      ];
      payload.buildings[0].countries = [
        { code: "IN", count: 30 },
        { code: null, count: 8 },
      ];
    },
  });
  await open(page);
  const viewing = audienceColumn(page, "Viewing languages");
  await expect(viewing.getByRole("listitem")).toHaveCount(7);
  await expect(viewing.getByText("Unknown", { exact: true })).toHaveCount(0);
  const english = viewing
    .getByRole("listitem")
    .filter({ has: page.getByText("English", { exact: true }) });
  const spanish = viewing
    .getByRole("listitem")
    .filter({ has: page.getByText("Español", { exact: true }) });
  await expect(english.locator("strong")).toHaveText("2");
  await expect(english.locator("small")).toHaveText("67%");
  await expect(spanish.locator("strong")).toHaveText("1");
  await expect(spanish.locator("small")).toHaveText("33%");
  const countryUnknown = audienceColumn(page, "Countries")
    .getByRole("listitem")
    .filter({ has: page.getByText("Unknown", { exact: true }) });
  await expect(countryUnknown.locator("strong")).toHaveText("8");
  await expect(countryUnknown.locator("small")).toHaveText("21%");
  await expect(
    page.getByText(/Language shares use recorded interface languages only/),
  ).toBeVisible();
  expect(source.rawRequests).toEqual([]);
  expect(source.mutations).toEqual([]);
});

test("missing language history has a truthful empty state without assigning a default language", async ({
  page,
}) => {
  await fixture(page, {
    change(payload) {
      payload.buildings[0].languages = [
        { code: null, count: 38 },
        { code: "en", count: 0 },
      ];
    },
  });
  await open(page);
  const viewing = audienceColumn(page, "Viewing languages");
  await expect(viewing).toContainText(
    "No recorded language selections in this period.",
  );
  await expect(viewing.getByRole("listitem")).toHaveCount(7);
  await expect(viewing.getByRole("listitem").locator("strong")).toHaveText(
    Array(7).fill("0"),
  );
  await expect(viewing.getByRole("listitem").locator("small")).toHaveText(
    Array(7).fill("—"),
  );
  await expect(viewing.getByText("Unknown", { exact: true })).toHaveCount(0);
  await expect(viewing.getByText("English", { exact: true })).toBeVisible();
  await expect(
    audienceColumn(page, "Countries").getByText("India", { exact: true }),
  ).toBeVisible();
});

test("recorded language selections follow the property and activity period", async ({
  page,
}) => {
  const source = await fixture(page, {
    change(payload) {
      payload.buildings[0].languages =
        payload.days === 7
          ? [{ code: "es", count: 4 }]
          : [{ code: "en", count: 38 }];
    },
  });
  await open(page);
  const viewing = audienceColumn(page, "Viewing languages");
  await page
    .getByRole("combobox", { name: "Property", exact: true })
    .selectOption(propertyId);
  await expect(viewing.getByText("English", { exact: true })).toBeVisible();
  await page
    .getByRole("combobox", { name: "Activity period", exact: true })
    .selectOption("7");
  const spanish = viewing
    .getByRole("listitem")
    .filter({ has: page.getByText("Español", { exact: true }) });
  await expect(spanish.locator("strong")).toHaveText("4");
  await expect(spanish.locator("small")).toHaveText("100%");
  await expect(
    viewing
      .getByRole("listitem")
      .filter({ has: page.getByText("English", { exact: true }) })
      .locator("strong"),
  ).toHaveText("0");
  await page
    .getByRole("combobox", { name: "Property", exact: true })
    .selectOption(secondPropertyId);
  await expect(viewing).toContainText(
    "No recorded language selections in this period.",
  );
  await expect(viewing.getByText("Unknown", { exact: true })).toHaveCount(0);
  expect(source.rawRequests).toEqual([]);
  expect(source.mutations).toEqual([]);
});

test("viewing languages lists every selector language separately with native labels and real counts", async ({
  page,
}) => {
  const choices = [
    { code: "en", name: "English", count: 2 },
    { code: "es", name: "Español", count: 1 },
    { code: "fr", name: "Français", count: 1 },
    { code: "ar", name: "العربية", count: 2 },
    { code: "zh-CN", name: "简体中文", count: 3 },
    { code: "ja", name: "日本語", count: 4 },
    { code: "pt", name: "Português", count: 5 },
  ];
  await fixture(page, {
    change(payload) {
      payload.buildings[0].languages = [
        ...choices.map(({ code, count }) => ({ code, count })),
        { code: null, count: 20 },
      ];
    },
  });
  await open(page);
  const viewing = audienceColumn(page, "Viewing languages");
  const rows = viewing.getByRole("listitem");
  await expect(rows).toHaveCount(7);
  await expect(rows.locator("bdi")).toHaveText(choices.map(({ name }) => name));
  await expect(rows.locator("strong")).toHaveText(
    choices.map(({ count }) => String(count)),
  );
  for (let index = 0; index < choices.length; index++)
    await expect(rows.nth(index).locator("bdi")).toHaveAttribute(
      "lang",
      choices[index].code,
    );
  await expect(viewing.getByText("Other", { exact: true })).toHaveCount(0);
  await expect(viewing.getByText("Unknown", { exact: true })).toHaveCount(0);
});

test("period selects 7, 30 and 90 day activity without changing current inventory or new backlog", async ({
  page,
}) => {
  const source = await fixture(page);
  await open(page);
  const period = page.getByRole("combobox", {
    name: "Activity period",
    exact: true,
  });
  await expect(period).toHaveValue("30");
  for (const days of [7, 90, 30]) {
    await period.selectOption(String(days));
    await expect.poll(() => source.periods.at(-1)).toBe(days);
    await expect(kpi(page, "Space selections")).toContainText(
      days === 7 ? "4" : "38",
    );
    await expect(kpi(page, "Occupied space share")).toContainText("55%");
    await expect(kpi(page, "Available space records")).toContainText("13");
    await expect(kpi(page, "New inquiries awaiting action")).toContainText("2");
  }
  expect(source.periods).toEqual(expect.arrayContaining([7, 30, 90]));
  expect(source.mutations).toEqual([]);
});

test("demand defaults to available inventory and filters current status and room search", async ({
  page,
}) => {
  await fixture(page);
  await open(page);
  const table = demand(page),
    status = page.getByRole("combobox", { name: "Space status", exact: true });
  await expect(status).toHaveValue("Available");
  await expect(table.getByRole("row")).toHaveCount(14);
  await expect(table.getByRole("rowheader", { name: /^A-01\b/ })).toBeVisible();
  await page.getByLabel("Search spaces", { exact: true }).fill("A-01");
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(table).toContainText("14");
  await page.getByLabel("Search spaces", { exact: true }).fill("");
  await status.selectOption("Reserved");
  await expect(table.getByRole("row")).toHaveCount(10);
  await expect(table.getByRole("rowheader", { name: /^A-01\b/ })).toHaveCount(
    0,
  );
  await page
    .getByRole("combobox", { name: "Property", exact: true })
    .selectOption(secondPropertyId);
  await status.selectOption("Unknown");
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(kpi(page, "Occupied space share")).not.toContainText("0%");
});

test("metric guide and filter descriptions explain definitions, period scope and incomplete history", async ({
  page,
}) => {
  await fixture(page);
  await open(page);
  for (const name of ["Property", "Activity period", "Space status"])
    await expect(
      page.getByRole("combobox", { name, exact: true }),
    ).toHaveAccessibleDescription(/\S/);
  await expect(
    page.getByLabel("Search spaces", { exact: true }),
  ).toHaveAccessibleDescription(/\S/);
  const guide = page.getByRole("button", { name: "Metric guide", exact: true });
  await expect(guide).toHaveAttribute("aria-expanded", "false");
  await guide.focus();
  await page.keyboard.press("Enter");
  await expect(guide).toHaveAttribute("aria-expanded", "true");
  const guideId = await guide.getAttribute("aria-controls");
  expect(guideId).toBeTruthy();
  const definitions = page.locator(`[id="${guideId}"]`);
  await expect(definitions).toBeVisible();
  for (const text of [
    /Common|amenities/i,
    /browser-tab session/i,
    /language/i,
    /current|snapshot/i,
  ])
    await expect(definitions).toContainText(text);
  await expect(
    page.getByText(/partial|incomplete|baseline/i).first(),
  ).toBeVisible();
  await expect(page.getByText(/\+\s*\d+(?:\.\d+)?%/)).toHaveCount(0);
  await expect(guide).toBeFocused();
  await page.keyboard.press("Space");
  await expect(guide).toHaveAttribute("aria-expanded", "false");
  await expect(definitions).not.toBeVisible();
});

test("management dashboard has no serious accessibility violations in light or dark mode", async ({
  page,
}) => {
  await fixture(page);
  await open(page);
  for (const mode of ["light", "dark"]) {
    if (mode === "dark") await darkMode(page);
    const audit = await new AxeBuilder({ page })
      .include(".client-analytics")
      .analyze();
    expect(
      audit.violations.filter((violation) =>
        ["serious", "critical"].includes(violation.impact || ""),
      ),
      `${mode} management dashboard`,
    ).toEqual([]);
  }
});

test("visitor detail uses scoped analytics metadata without loading raw workspace records", async ({
  page,
}) => {
  const source = await fixture(page, { access: { analytics_only: true } });
  await open(page);
  await page
    .getByRole("button", {
      name: `View selection analytics for ${propertyName}`,
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Space analytics",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("combobox", { name: "Date range", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("heading", { name: "Viewing languages", exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole("rowheader", { name: "India", exact: true }).first(),
  ).toBeVisible();
  expect(source.rawRequests).toEqual([]);
  expect(source.mutations).toEqual([]);
});

test("a space with only unknown country selections has no top known country and retains its breakdown", async ({
  page,
}) => {
  await fixture(page);
  const room = snapshot().buildings[0].spaces.find(
    (space) => space.number === "A-01",
  )!;
  await page.route("**/rest/v1/rpc/spatial_space_visit_analytics*", (route) =>
    route.fulfill({
      json: {
        days: 30,
        since: daysBefore(30),
        generated_at: generatedAt,
        spaces: [
          {
            space_id: room.id,
            office_number: room.number,
            name: room.name,
            inspections: 3,
            countries: [{ country: null, inspections: 3 }],
            inspection_breakdown: [
              { country: null, language: "en", inspections: 3 },
            ],
          },
        ],
      },
    }),
  );
  await open(page);
  await page
    .getByRole("button", {
      name: `View selection analytics for ${propertyName}`,
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Space analytics",
    exact: true,
  });
  const row = dialog.locator(".space-analytics-spaces tbody > tr").first();
  await expect(row.locator("td").nth(1)).toHaveText("—");
  await row.getByRole("button").click();
  const detail = dialog.locator(".space-analytics-spaces tbody > tr").nth(1);
  await expect(detail).toBeVisible();
  await expect(detail).toContainText("Unknown");
  await expect(detail).toContainText("3");
});

test("owner detail classifies a legacy Inactive record as Unknown instead of Reserved", async ({
  page,
}) => {
  await fixture(page, {
    access: { analytics_only: false, managed_user: false },
  });
  const room = snapshot().buildings[0].spaces.find(
    (space) => space.number === "A-01",
  )!;
  await page.route("**/rest/v1/rpc/spatial_user_section*", (route) =>
    route.fulfill({
      json: {
        section: "analytics",
        access: "view",
        configured: true,
        buildings: [{ id: propertyId, name: propertyName }],
        records: [
          {
            id: room.id,
            building_id: propertyId,
            office_number: room.number,
            name: room.name,
            category: "Lab",
            type: "Core Lab",
            status: "Inactive",
          },
        ],
      },
    }),
  );
  await open(page);
  await page
    .getByRole("button", {
      name: `View selection analytics for ${propertyName}`,
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Space analytics",
    exact: true,
  });
  await dialog
    .getByRole("combobox", { name: "Status", exact: true })
    .selectOption("Unknown");
  const row = dialog.getByRole("rowheader").filter({ hasText: "A-01" });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Unknown");
  await expect(row).not.toContainText("Reserved");
  await dialog
    .getByRole("combobox", { name: "Status", exact: true })
    .selectOption("Reserved");
  await expect(
    dialog.getByRole("rowheader").filter({ hasText: "A-01" }),
  ).toHaveCount(0);
});

test("owner access has an accurate badge", async ({ page }) => {
  const source = await fixture(page, {
    access: { analytics_only: false, managed_user: false },
  });
  await open(page);
  await expect(
    page.getByText("Owner dashboard", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Analytics-only access", { exact: true }),
  ).toHaveCount(0);
  expect(source.rawRequests).toEqual([]);
});

test("visitor drilldown preserves Unknown status instead of presenting it as Reserved", async ({
  page,
}) => {
  const source = await fixture(page, {
    change(payload) {
      payload.buildings[1].spaces[0].inspections = 2;
      payload.buildings[1].activity.inspections = 2;
    },
  });
  await open(page);
  await page
    .getByRole("button", {
      name: `View selection analytics for ${secondPropertyName}`,
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Space analytics",
    exact: true,
  });
  const row = dialog.getByRole("rowheader").filter({ hasText: "U-01" });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Unknown");
  await expect(row).not.toContainText("Reserved");
  expect(source.rawRequests).toEqual([]);
  expect(source.mutations).toEqual([]);
});

test("managed section navigation contains granted sections and excludes ungranted sections", async ({
  page,
}) => {
  await fixture(page, {
    access: {
      analytics_only: false,
      managed_user: true,
      sections: {
        analytics: "view",
        spaces: "view",
        companies: "none",
        equipment: "none",
        enquiries: "manage",
      },
    },
  });
  await open(page);
  await expect(
    page.getByText("Shared workspace", { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('a[href="/sections?section=spaces"]').first(),
  ).toBeVisible();
  await expect(
    page.locator('a[href="/sections?section=enquiries"]').first(),
  ).toBeVisible();
  await expect(
    page.locator(
      'a[href*="section=companies"],a[href*="section=equipment"],a[href="/user-management"],a[href="/admin"]',
    ),
  ).toHaveCount(0);
});

test("CSV export is scoped and neutralizes spreadsheet formulas without private fields", async ({
  page,
}) => {
  const source = await fixture(page, {
    change(payload) {
      payload.buildings[0].spaces.find((room) => room.number === "A-01")!.name =
        "=SUM(1+1)";
    },
  });
  await open(page);
  await page
    .getByRole("combobox", { name: "Property", exact: true })
    .selectOption(propertyId);
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV", exact: true }).click();
  const file = await downloaded,
    path = await file.path();
  expect(path).toBeTruthy();
  const csv = await readFile(path!, "utf8");
  expect(csv).toContain(propertyName);
  expect(csv).not.toContain(secondPropertyName);
  expect(csv).toContain("Snapshot at (UTC)");
  expect(csv).toContain("Period start (UTC)");
  expect(csv).toContain("Period (days)");
  expect(csv).toContain(new Date(generatedAt).toISOString());
  expect(csv).toContain(daysBefore(30));
  expect(csv).toContain("'=SUM(1+1)");
  expect(csv).not.toMatch(
    /client@example|first_name|last_name|contact_email|phone|message|monthly_rent|session_key|access_token/i,
  );
  expect(source.rawRequests).toEqual([]);
  expect(source.mutations).toEqual([]);
});

for (const path of ["/editor", "/master-data", "/publishing", "/settings"]) {
  test(`analytics client cannot open ${path} even with forged user metadata`, async ({
    page,
  }) => {
    const source = await fixture(page);
    await page.goto(path);
    await expect(page).toHaveURL(/\/analytics$/);
    await expect(
      page.getByRole("heading", { name: "Management insights", exact: true }),
    ).toBeVisible();
    expect(source.rawRequests).toEqual([]);
    expect(source.mutations).toEqual([]);
  });
}

test("revocation removes previously permitted figures and property rows", async ({
  page,
}) => {
  const source = await fixture(page);
  await open(page);
  source.revoke();
  await page
    .getByRole("button", { name: "Refresh analytics", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "No properties shared yet",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".client-analytics-stat")).toHaveCount(0);
  await expect(demand(page)).toHaveCount(0);
  expect(source.rawRequests).toEqual([]);
});

test("failed analytics refresh clears cached figures and offers retry", async ({
  page,
}) => {
  const source = await fixture(page);
  await open(page);
  source.deny();
  await page
    .getByRole("button", { name: "Refresh analytics", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Analytics unavailable", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Retry", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".client-analytics-stat")).toHaveCount(0);
  await expect(demand(page)).toHaveCount(0);
});

test("missing optional modules display unavailable rather than measured zero", async ({
  page,
}) => {
  await fixture(page, {
    change(payload) {
      payload.modules = {
        equipment: false,
        desks: false,
        enquiries: false,
        visits: false,
      };
    },
  });
  await open(page);
  await expect(kpi(page, "Space selections")).toContainText(
    /unavailable|not configured/i,
  );
  await expect(kpi(page, "New inquiries awaiting action")).toContainText(
    /unavailable|not configured/i,
  );
});

test("failed access classification never mounts analytics or raw admin workspace", async ({
  page,
}) => {
  const source = await fixture(page);
  source.denyAccess();
  await page.goto("/editor");
  await expect(
    page.getByRole("heading", {
      name: "Your access could not be verified",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Management insights", exact: true }),
  ).toHaveCount(0);
  expect(source.rawRequests).toEqual([]);
});

for (const viewport of [
  { width: 1440, height: 1000 },
  { width: 1024, height: 600 },
  { width: 390, height: 844 },
]) {
  test(`management insights remain readable without page overflow at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const source = await fixture(page);
    await open(page);
    const noOverflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
    expect(await noOverflow()).toBe(true);
    await page.screenshot({
      path: `/tmp/connectlabs-management-insights-${viewport.width}.png`,
      fullPage: true,
    });
    await darkMode(page);
    await page.screenshot({
      path: `/tmp/connectlabs-management-insights-${viewport.width}-dark.png`,
      fullPage: true,
    });
    expect(await noOverflow()).toBe(true);
    const title = page.getByRole("heading", {
      name: "Management insights",
      exact: true,
    });
    const before = await title.evaluate((node) =>
      Number.parseFloat(getComputedStyle(node).fontSize),
    );
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--a11y-text-scale", "2");
    });
    await expect
      .poll(() =>
        title.evaluate((node) =>
          Number.parseFloat(getComputedStyle(node).fontSize),
        ),
      )
      .toBe(before * 2);
    const overflow = await page.evaluate(() => ({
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
          if (!parent || parent.closest(".client-analytics-table-scroll"))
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
      offenders: [...document.querySelectorAll(".client-analytics *")]
        .filter(
          (node) =>
            !node.closest(".client-analytics-table-scroll") &&
            node.getBoundingClientRect().right > innerWidth + 1,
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
    expect(overflow.scroll, JSON.stringify(overflow)).toBeLessThanOrEqual(
      overflow.viewport,
    );
    await expect(
      page.getByRole("button", { name: "Metric guide", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: `/tmp/connectlabs-management-insights-${viewport.width}-200pct.png`,
      fullPage: true,
    });
    expect(source.rawRequests).toEqual([]);
    expect(source.mutations).toEqual([]);
  });
}
