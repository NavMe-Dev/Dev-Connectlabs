import { test, expect, type Page } from "@playwright/test";
import { openSpaceDetailsIfCollapsed } from "./fixtures/compact-viewer";
import { mkdirSync, readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { mockMatterport } from "./fixtures/matterport";
import { showBuildingExterior } from "../src/lib/experience-features";

const buildingId = "11111111-1111-4111-8111-111111111111";
const floorId = "22222222-2222-4222-8222-222222222222";
const scanId = "33333333-3333-4333-8333-333333333333";
const spaceId = "44444444-4444-4444-8444-444444444444";
const published = {
  buildings: [
    { id: buildingId, name: "ConnectLabs · The Pearl", city: "Charlotte" },
  ],
  floors: [
    {
      id: floorId,
      building_id: buildingId,
      name: "ConnectLabs",
      floor_number: 7,
    },
  ],
  scans: [
    {
      id: scanId,
      building_id: buildingId,
      name: "ConnectLabs",
      model_id: "3fQTGVuERsL",
      original_url: "https://my.matterport.com/show/?m=3fQTGVuERsL",
    },
  ],
  scan_floors: [
    { id: "link", building_id: buildingId, scan_id: scanId, floor_id: floorId },
  ],
  spaces: [
    {
      id: spaceId,
      building_id: buildingId,
      floor_id: floorId,
      office_number: "L-2",
      name: "L-2",
      category: "Lab",
      type: "Small Lab",
      description: "A flexible laboratory for your next discovery.",
      published_status: "Available",
      photos: [],
    },
  ],
  markers: [
    {
      id: "marker",
      building_id: buildingId,
      scan_id: scanId,
      space_id: spaceId,
      floor_id: floorId,
      visible: true,
      title: "L-2",
      position_x: 1,
      position_y: 2,
      position_z: 3,
    },
  ],
  room_viewpoints: [
    {
      id: "viewpoint",
      building_id: buildingId,
      scan_id: scanId,
      space_id: spaceId,
      model_id: "3fQTGVuERsL",
      sweep_id: "sweep-1",
      position_x: 4,
      position_y: 5,
      position_z: 6,
      rotation_x: 10,
      rotation_y: 20,
    },
  ],
  blueprints: [],
  polygons: [],
  building_experiences: [],
};

async function experience(page: Page, theme = "light") {
  await page.addInitScript(
    (theme) => localStorage.setItem("connectlabs-theme", theme),
    theme,
  );
  await page.route("**/rest/v1/**", (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/rpc/spatial_public_experience"))
      return route.fulfill({ json: published });
    if (path.endsWith("/rpc/spatial_record_space_visit"))
      return route.fulfill({ json: true });
    if (path.endsWith("/spatial_equipment")) return route.fulfill({ json: [] });
    return route.fulfill({
      status: 403,
      json: { message: "No private visitor reads" },
    });
  });
  await page.route("**/auth/v1/**", (route) => route.abort());
  await mockMatterport(page);
  await page.goto("/experience");
  if (showBuildingExterior)
    await page.getByRole("button", { name: "Explore the 3D Space" }).click();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await expect(
    page.getByRole("button", { name: "Ask Craig", exact: true }),
  ).toBeVisible();
}

async function fillEnquiry(page: Page) {
  const form = page.getByRole("dialog", { name: "Ask Craig", exact: true });
  await form.getByLabel("First Name", { exact: false }).fill("Alex");
  await form.getByLabel("Last Name", { exact: false }).fill("Morgan");
  await form.getByLabel("Company", { exact: false }).fill("Example Research");
  await form.getByLabel("Email", { exact: false }).fill("alex@example.test");
  await form
    .getByLabel("I'm Interested in", { exact: false })
    .selectOption("Leasing Information");
  await form
    .getByLabel("How did you hear about us?", { exact: false })
    .selectOption("Internet Search");
  await form
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Could you share more information about this laboratory?");
}

for (const { width, theme } of [
  { width: 1440, theme: "light" },
  { width: 390, theme: "light" },
  { width: 390, theme: "dark" },
]) {
  test(`Ask Craig reference fields, keyboard and layout at ${width}px ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await experience(page, theme);
    const credit = page.getByLabel("Platform credit", { exact: true });
    const logoBefore = await credit
      .getByRole("img", { name: "NavMe", exact: true })
      .boundingBox();
    const ask = page.getByRole("button", { name: "Ask Craig", exact: true });
    const buttonBox = await ask.boundingBox();
    expect(buttonBox!.x).toBeGreaterThanOrEqual(0);
    expect(buttonBox!.height).toBeGreaterThanOrEqual(44);
    expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(width);
    expect(width - buttonBox!.x - buttonBox!.width).toBeLessThanOrEqual(24);
    const creditBox = (await credit.boundingBox())!;
    if (width === 390) {
      await expect(credit).toHaveClass(/viewer-platform-brand-header/);
      expect(buttonBox!.y).toBeGreaterThan(creditBox.y + creditBox.height);
      const tools = await page
        .getByRole("button", { name: "Open viewer tools" })
        .boundingBox();
      expect(tools!.y + tools!.height).toBeLessThanOrEqual(buttonBox!.y);
    } else {
      expect(1000 - creditBox.y - creditBox.height).toBeLessThanOrEqual(24);
      expect(buttonBox!.y + buttonBox!.height + 8).toBeCloseTo(creditBox.y, 0);
      expect(buttonBox!.x + buttonBox!.width).toBeCloseTo(
        creditBox.x + creditBox.width,
        0,
      );
    }
    await expect(ask).toHaveCSS("background-color", "rgb(243, 107, 33)");
    mkdirSync("test-results/ask-craig-screenshots", { recursive: true });
    await page.screenshot({
      path: `test-results/ask-craig-screenshots/launcher-${width}-${theme}.png`,
    });
    await ask.click();
    const dialog = page.getByRole("dialog", { name: "Ask Craig", exact: true });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/experience$/);
    await expect(dialog.getByLabel(/Location/i)).toHaveCount(0);
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    const interest = dialog.getByLabel("I'm Interested in", { exact: false });
    const referral = dialog.getByLabel("How did you hear about us?", {
      exact: false,
    });
    await expect(interest.locator("option")).toHaveText([
      "Select Option",
      "General Information",
      "Leasing Information",
      "Taking a Tour",
      "Media Inquiry",
    ]);
    await expect(referral.locator("option")).toHaveText([
      "Select Option",
      "Broker",
      "Event",
      "Internet Search",
      "Social Media",
      "Word of Mouth",
      "Other",
    ]);
    for (const label of ["First Name", "Last Name", "Email", "Message"])
      await expect(dialog.getByLabel(label, { exact: false })).toHaveAttribute(
        "required",
        "",
      );
    await expect(
      dialog.getByLabel("Company", { exact: false }),
    ).not.toHaveAttribute("required");
    await expect(
      dialog.getByLabel("Phone", { exact: false }),
    ).not.toHaveAttribute("required");
    await dialog.getByRole("button", { name: "Send", exact: true }).click();
    await expect(
      dialog.getByLabel("First Name", { exact: false }),
    ).toHaveAttribute("aria-invalid", "true");
    await fillEnquiry(page);
    await expect(dialog.getByLabel("Phone", { exact: false })).toHaveValue("");
    const sizing = await dialog.evaluate((node) => ({
      width: node.getBoundingClientRect().width,
      overflow: node.scrollWidth > node.clientWidth,
      right: node.getBoundingClientRect().right,
    }));
    expect(sizing.width).toBeLessThanOrEqual(width);
    expect(sizing.overflow).toBe(false);
    expect(sizing.right).toBeLessThanOrEqual(width);
    await dialog.getByLabel("First Name", { exact: false }).focus();
    await page.keyboard.press("Shift+Tab");
    expect(
      await page.evaluate(() =>
        Boolean(document.activeElement?.closest('[role="dialog"]')),
      ),
    ).toBe(true);
    mkdirSync("test-results/ask-craig-screenshots", { recursive: true });
    await dialog.evaluate((node) => {
      const scroll = node.querySelector(".ask-craig-scroll");
      if (scroll) scroll.scrollTop = 0;
      node.scrollTop = 0;
    });
    await page.mouse.move(0, 0);
    await expect(
      dialog.getByRole("button", { name: "Send", exact: true }),
    ).toHaveCSS("background-color", "rgb(243, 107, 33)");
    await page.screenshot({
      path: `test-results/ask-craig-screenshots/form-${width}-${theme}.png`,
    });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(ask).toBeFocused();
    expect(
      await credit
        .getByRole("img", { name: "NavMe", exact: true })
        .boundingBox(),
    ).toEqual(logoBefore);
  });
}

test("Ask Craig safe retry preserves input and enquiry ID without remounting or moving Matterport", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const submissions: any[] = [];
  await page.route("**/functions/v1/submit-enquiry", async (route) => {
    submissions.push(route.request().postDataJSON());
    if (submissions.length === 1)
      return route.fulfill({
        status: 503,
        json: { error: "Please retry your enquiry." },
      });
    return route.fulfill({ json: { enquiryId: "receipt" } });
  });
  await experience(page);
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page.locator(".experience-space").click();
  await page.locator(".experience-take-me-there").click();
  await expect(page.locator(".experience-space")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.length))
    .toBeGreaterThan(0);
  await page.locator(".viewer-frame iframe").evaluate((node) => {
    node.setAttribute("data-retained", "original");
  });
  const camera = await page.evaluate(() =>
    JSON.stringify({
      pose: (window as any).__testPose,
      moves: (window as any).__testMoves,
      modes: (window as any).__testModes,
      fits: (window as any).__testFitCalls,
      connections: (window as any).__testConnections,
    }),
  );
  await page
    .getByRole("button", { name: "Ask Craig about this space", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Ask Craig", exact: true });
  await expect(dialog).toContainText("L-2");
  await expect(dialog.locator(`input[value='${spaceId}']`)).toHaveCount(0);
  await fillEnquiry(page);
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Please retry your enquiry.",
  );
  await expect(dialog.getByLabel("Email", { exact: false })).toHaveValue(
    "alex@example.test",
  );
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog).toContainText("Thank you for contacting Craig!");
  await expect(dialog).toContainText(
    "Your enquiry has been submitted successfully. Our team will get back to you soon.",
  );
  expect(submissions).toHaveLength(2);
  expect(submissions[0].submissionId).toBe(submissions[1].submissionId);
  expect(submissions[0].context).toEqual({
    buildingId,
    scanId,
    spaceId,
    deskId: null,
    source: "space",
  });
  expect(JSON.stringify(submissions)).not.toMatch(
    /locationPreference|service_role/,
  );
  await page.keyboard.press("Escape");
  await expect(page.locator(".viewer-frame iframe")).toHaveAttribute(
    "data-retained",
    "original",
  );
  await expect(page.locator(".experience-space")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(
    await page.evaluate(() =>
      JSON.stringify({
        pose: (window as any).__testPose,
        moves: (window as any).__testMoves,
        modes: (window as any).__testModes,
        fits: (window as any).__testFitCalls,
        connections: (window as any).__testConnections,
      }),
    ),
  ).toBe(camera);
  await page.getByRole("button", { name: "Ask Craig", exact: true }).click();
  await expect(dialog).not.toContainText("Thank you for contacting Craig!");
  await expect(dialog.getByLabel("Email", { exact: false })).toHaveValue(
    "alex@example.test",
  );
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(dialog).toContainText("Thank you for contacting Craig!");
  expect(submissions).toHaveLength(3);
  expect(submissions[2].submissionId).not.toBe(submissions[1].submissionId);
  expect(submissions[2].context).toEqual({
    buildingId,
    scanId,
    spaceId: null,
    deskId: null,
    source: "general",
  });
});

for (const [width, height, theme] of [
  [320, 640, "light"],
  [390, 844, "dark"],
  [768, 1024, "light"],
  [844, 390, "dark"],
  [1024, 768, "dark"],
  [1440, 900, "light"],
  [2560, 1440, "dark"],
  [3840, 2160, "light"],
] as const) {
  test(`compact Ask Craig preserves fields and viewer at ${width}x${height} ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await experience(page, theme);
    const submissions: any[] = [];
    await page.route("**/functions/v1/submit-enquiry", (route) => {
      submissions.push(route.request().postDataJSON());
      return route.fulfill({ json: { enquiryId: "compact-test" } });
    });
    const frame = page.locator(".viewer-frame iframe");
    await frame.evaluate((node) =>
      node.setAttribute("data-retained", "compact-test"),
    );
    const ask = page.getByRole("button", { name: "Ask Craig", exact: true });
    await ask.click();
    const dialog = page.getByRole("dialog", { name: "Ask Craig", exact: true });
    await expect(dialog).toBeVisible();
    const initial = (await dialog.boundingBox())!;
    expect(initial.width).toBeLessThanOrEqual(480);
    expect(initial.height).toBeLessThanOrEqual(680);
    expect(initial.x).toBeGreaterThanOrEqual(8);
    expect(initial.y).toBeGreaterThanOrEqual(8);
    expect(initial.x + initial.width).toBeLessThanOrEqual(width - 8);
    expect(initial.y + initial.height).toBeLessThanOrEqual(height - 8);
    if (height >= 640) {
      const header = (await page.locator(".experience-header").boundingBox())!;
      expect(initial.y).toBeGreaterThanOrEqual(header.y + header.height + 8);
    }
    await expect(page.locator(".ask-craig-overlay")).toHaveCSS(
      "backdrop-filter",
      "none",
    );
    expect(
      await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true);
    expect(
      await dialog
        .locator("input,select,textarea")
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("name"))),
    ).toEqual([
      "firstName",
      "lastName",
      "company",
      "email",
      "phone",
      "interest",
      "referral",
      "message",
      "website",
    ]);
    await expect(dialog.locator('[name="company"]')).not.toHaveAttribute(
      "required",
    );
    await expect(dialog.locator('[name="phone"]')).not.toHaveAttribute(
      "required",
    );
    await expect(dialog.locator('[name="interest"] option')).toHaveCount(5);
    await expect(dialog.locator('[name="referral"] option')).toHaveCount(7);
    const send = dialog.getByRole("button", { name: "Send", exact: true });
    const sendBefore = (await send.boundingBox())!;
    await send.click();
    await expect(dialog.locator('[name="firstName"]')).toBeFocused();
    await expect(dialog.locator('[name="firstName"]')).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await fillEnquiry(page);
    expect((await send.boundingBox())!.y).toBeCloseTo(sendBefore.y, 0);
    await dialog
      .locator(".ask-craig-scroll")
      .evaluate((node) => (node.scrollTop = 0));
    await page.screenshot({
      path: `test-results/compact-ask-craig-${width}-${theme}.png`,
    });
    if (width === 390) {
      await page.evaluate(() => {
        Object.defineProperty(visualViewport!, "height", {
          configurable: true,
          get: () => 320,
        });
        visualViewport!.dispatchEvent(new Event("resize"));
      });
      await expect
        .poll(async () => {
          const bounds = (await dialog.boundingBox())!;
          return bounds.y + bounds.height;
        })
        .toBeLessThanOrEqual(312);
      await dialog.locator('[name="message"]').focus();
      await expect(send).toBeInViewport();
      await page.evaluate(() => {
        delete (visualViewport as any).height;
        visualViewport!.dispatchEvent(new Event("resize"));
      });
    }
    await page.keyboard.press("Escape");
    await expect(ask).toBeFocused();
    await expect(frame).toHaveAttribute("data-retained", "compact-test");
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page.locator(".experience-space").click();
    await openSpaceDetailsIfCollapsed(page, "L-2");
    await page
      .getByRole("button", { name: "Ask Craig about this space", exact: true })
      .click();
    await expect(dialog).toContainText("Enquiry about space L-2");
    await expect(dialog.locator('[name="email"]')).toHaveValue(
      "alex@example.test",
    );
    await send.click();
    await expect(dialog.getByRole("status")).toContainText(
      "Thank you for contacting Craig!",
    );
    expect(submissions).toHaveLength(1);
    expect(submissions[0].context.spaceId).toBe(spaceId);
    await dialog.getByRole("button", { name: "Continue exploring" }).click();
    await expect(dialog).toBeHidden();
    await expect(frame).toHaveAttribute("data-retained", "compact-test");
  });
}

test("compact Ask Craig supports all languages, RTL and enlarged text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() =>
    sessionStorage.setItem(
      "connectlabs-accessibility-v1",
      JSON.stringify({ scale: 2 }),
    ),
  );
  await experience(page, "dark");
  for (const language of ["en", "es", "fr", "ar", "zh-CN", "ja", "pt"]) {
    const catalog: Record<string, string> = JSON.parse(
      readFileSync(
        new URL(`../src/i18n/locales/${language}.json`, import.meta.url),
        "utf8",
      ),
    );
    await page.locator(".language-selector select").selectOption(language);
    await page.locator(".viewer-contact-dock button").click();
    const dialog = page.locator(".ask-craig-drawer");
    await expect(dialog).toBeVisible();
    const bounds = (await dialog.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(8);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(382);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(836);
    expect(await dialog.evaluate((n) => n.scrollWidth <= n.clientWidth)).toBe(
      true,
    );
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      language === "ar" ? "rtl" : "ltr",
    );
    if (language === "ar") expect(bounds.x).toBeLessThanOrEqual(16);
    await expect(
      dialog.getByRole("textbox", {
        name: catalog["First Name"],
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("textbox", { name: catalog["Last Name"], exact: true }),
    ).toBeAttached();
    await expect(dialog.locator('[name="interest"] option')).toHaveText([
      catalog["Select Option"],
      catalog["General Information"],
      catalog["Leasing Information"],
      catalog["Taking a Tour"],
      catalog["Media Inquiry"],
    ]);
    if (language !== "en")
      await expect(dialog.locator('[name="firstName"]')).toHaveValue(
        "Input Kept",
      );
    await dialog.locator('[name="firstName"]').fill("Input Kept");
    await dialog
      .locator('[name="message"]')
      .fill("A question about the space.");
    await dialog
      .getByRole("button", { name: catalog["Send"], exact: true })
      .click();
    await expect(
      dialog.getByText(catalog["Last Name is required."], { exact: true }),
    ).toBeVisible();
    await expect(dialog.locator('[name="message"]')).toHaveValue(
      "A question about the space.",
    );
    const audit = await new AxeBuilder({ page })
      .include(".ask-craig-drawer")
      .analyze();
    expect(
      audit.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      ),
    ).toEqual([]);
    await page.keyboard.press("Escape");
  }
});
