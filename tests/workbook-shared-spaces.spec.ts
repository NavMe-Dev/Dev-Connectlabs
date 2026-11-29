import { test, expect } from "@playwright/test";
import { openSpaceDetailsIfCollapsed } from "./fixtures/compact-viewer";
import AxeBuilder from "@axe-core/playwright";
import inventory from "../data/pearl-workbook-inventory.json" with { type: "json" };
import { mockMatterport } from "./fixtures/matterport";
const uuid = (prefix: string, index: number) =>
  `${prefix}000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
for (const [width, height, theme] of [
  [390, 900, "dark"],
  [1440, 900, "light"],
  [1366, 768, "light"],
  [360, 640, "dark"],
  [844, 390, "dark"],
  [768, 1024, "light"],
  [2560, 1440, "light"],
  [320, 640, "light"],
] as const)
  test(`workbook Common filters and desk enquiries work at ${width}px ${theme}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await mockMatterport(page);
    await page.addInitScript(
      (theme) => localStorage.setItem("connectlabs-theme", theme),
      theme,
    );
    const spaces = inventory.spaces.map((s, i) => ({
      id: uuid("d8", i + 1),
      building_id: uuid("b8", 1),
      floor_id: uuid("f8", 1),
      office_number: s.number,
      name: s.number,
      type: s.type,
      category: s.category,
      published_status: s.status,
      area_sf: s.area_sf,
      workbook_area: true,
      published_company: s.member,
      published_company_website:
        s.member === "Trac Bio" ? "https://tractbio.com/" : null,
      photos: [],
    }));
    const desks = inventory.desks.map((d, i) => ({
      id: uuid("e8", i + 1),
      building_id: uuid("b8", 1),
      space_id: spaces.find((s) => s.office_number === d.space)!.id,
      desk_number: d.number,
      status: d.status,
      availability_verified: d.availability_verified,
      company: d.member,
      member_label: d.member,
      company_website:
        d.member === "Hippocratic AI" ? "https://hippocraticai.com/" : null,
    }));
    let submitted: any;
    await page.route("**/auth/v1/**", (r) => r.abort());
    await page.route("**/rest/v1/spatial_equipment*", (r) =>
      r.fulfill({ json: [] }),
    );
    await page.route("**/rest/v1/rpc/spatial_public_experience", (r) =>
      r.fulfill({
        json: {
          buildings: [{ id: uuid("b8", 1), name: "ConnectLabs" }],
          floors: [
            {
              id: uuid("f8", 1),
              building_id: uuid("b8", 1),
              floor_number: 7,
              name: "L7",
            },
          ],
          scans: [
            {
              id: uuid("c8", 1),
              building_id: uuid("b8", 1),
              model_id: "3fQTGVuERsL",
              original_url: "https://my.matterport.com/show/?m=3fQTGVuERsL",
            },
          ],
          scan_floors: [
            {
              id: "sf1",
              building_id: uuid("b8", 1),
              scan_id: uuid("c8", 1),
              floor_id: uuid("f8", 1),
            },
          ],
          spaces,
          desks,
          markers: [],
          room_viewpoints: [],
          blueprints: [],
          polygons: [],
          building_experiences: [],
        },
      }),
    );
    await page.route("**/functions/v1/submit-enquiry", (r) => {
      submitted = r.request().postDataJSON();
      return r.fulfill({ json: { enquiryId: uuid("e8", 99) } });
    });
    await page.goto("/experience");
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const panel = page.getByLabel("Published spaces", { exact: true }),
      statuses = panel.getByRole("combobox", {
        name: "Occupancy status",
      }),
      categories = panel.getByRole("combobox", {
        name: "Space type",
      });
    await expect(panel.locator(".discovery-results-heading")).toHaveText(
      "All spaces74",
    );
    await expect(statuses.locator("option")).toHaveCount(4);
    await expect(categories.locator("option")).toHaveCount(6);
    const scroll = panel.getByRole("region", {
      name: "Search results",
      exact: true,
    });
    await expect(panel.locator(".space-card")).toHaveCount(74);
    await expect(
      panel.getByRole("button", { name: "Next results" }),
    ).toHaveCount(0);
    const controlsTop = (await statuses.boundingBox())!.y;
    await panel.locator(".space-card").last().scrollIntoViewIfNeeded();
    expect(await scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect((await statuses.boundingBox())!.y).toBe(controlsTop);
    await expect(panel.locator(".space-card").last()).toBeInViewport();
    await statuses.selectOption("Occupied");
    const occupiedTotal = spaces.filter(
      (s) => s.published_status === "Occupied",
    ).length;
    const labTotal = spaces.filter((s) => s.category === "Lab").length;
    await expect(statuses.locator("option")).toHaveText([
      "All statuses",
      "Available",
      "Occupied",
      "Reserved",
    ]);
    await expect(panel.locator(".space-card")).toHaveCount(occupiedTotal);
    await categories.selectOption("labs");
    await expect(statuses).toHaveValue("Occupied");
    await expect(categories.locator('option[value="labs"]')).toHaveText("Labs");
    const occupiedLabs = spaces.filter(
      (s) => s.category === "Lab" && s.published_status === "Occupied",
    );
    await expect(panel.locator(".space-card")).toHaveCount(occupiedLabs.length);
    await statuses.selectOption("all");
    await expect(categories).toHaveValue("labs");
    await expect(panel.locator(".space-card")).toHaveCount(labTotal);
    expect(await scroll.evaluate((el) => el.scrollTop)).toBe(0);
    await panel.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(panel.locator(".space-card")).toHaveCount(74);
    const audit = await new AxeBuilder({ page })
      .include("#public-space-navigator")
      .analyze();
    expect(
      audit.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      ),
    ).toEqual([]);
    await page.screenshot({
      path: `test-results/search-console-${width}-${height}-${theme}.png`,
    });
    await categories.selectOption("amenities");
    await expect(panel.locator(".discovery-results-heading")).toHaveText(
      "Amenities11",
    );
    await expect(statuses).toHaveCount(0);
    await categories.selectOption("shared");
    await expect(statuses).toHaveValue("all");
    await expect(
      panel.locator(".experience-spaces-browser > .shared-desk-summary"),
    ).toContainText("Total 44");
    await expect(
      panel.locator(".experience-spaces-browser > .shared-desk-summary"),
    ).toContainText("Available 29");
    await expect(
      panel.locator(".experience-spaces-browser > .shared-desk-summary"),
    ).toContainText("Occupied 15");
    await expect(panel.locator(".discovery-results-heading")).toHaveText(
      "All shared spaces2",
    );
    const secondSpace = spaces.find((s) => s.office_number === "R721")!;
    await panel.locator(`[data-space-id="${secondSpace.id}"] button`).click();
    await openSpaceDetailsIfCollapsed(page, "R721");
    const secondDesks = panel.getByRole("region", {
      name: "Shared desk availability",
    });
    await expect(secondDesks.locator(".shared-desk-summary")).toContainText(
      "Total 18",
    );
    await expect(secondDesks.locator(".shared-desk-summary")).toContainText(
      "Available 10",
    );
    await expect(secondDesks.locator(".shared-desk-summary")).toContainText(
      "Occupied 8",
    );
    await secondDesks
      .getByRole("button", { name: "Available", exact: true })
      .click();
    await expect(secondDesks.locator(".shared-desk-card")).toHaveCount(10);
    await secondDesks
      .getByRole("button", { name: "Occupied", exact: true })
      .click();
    await expect(secondDesks.locator(".shared-desk-card")).toHaveCount(8);
    await panel
      .getByRole("button", { name: "Back to Spaces", exact: true })
      .click();
    const parent = spaces.find((s) => s.office_number === "R717")!;
    await panel
      .locator(`[data-space-id="${parent.id}"]`)
      .getByRole("button", { name: /R717/ })
      .click();
    await openSpaceDetailsIfCollapsed(page, "R717");
    const shared = panel.getByRole("region", {
      name: "Shared desk availability",
    });
    const details = panel.locator(".experience-room-details");
    await expect(details.locator(".eyebrow")).toHaveCount(0);
    await expect(
      details.getByRole("heading", { name: "R717", exact: true }),
    ).toHaveCount(1);
    const heading = (await details.locator("h2").boundingBox())!;
    const back = (await details
      .locator(".experience-details-back")
      .boundingBox())!;
    expect(heading.y - back.y - back.height).toBeLessThanOrEqual(8);
    await expect(
      details.locator("dt").filter({ hasText: /^Capacity$/ }),
    ).toHaveCount(0);
    await expect(shared.locator(".shared-desk-card")).toHaveCount(26);
    const firstDesk = shared.locator(".shared-desk-card").first();
    const rowBounds = (await firstDesk.boundingBox())!;
    const deskBounds = (await firstDesk.locator("h4").boundingBox())!;
    const actionBounds = (await firstDesk
      .locator(".shared-desk-actions")
      .boundingBox())!;
    expect(rowBounds.height).toBeLessThanOrEqual(52);
    expect(
      Math.abs(
        deskBounds.y +
          deskBounds.height / 2 -
          actionBounds.y -
          actionBounds.height / 2,
      ),
    ).toBeLessThanOrEqual(2);
    await shared.getByRole("button", { name: "Occupied", exact: true }).click();
    await expect(shared.locator(".shared-desk-card")).toHaveCount(7);
    await expect(
      shared
        .locator(".shared-desk-card")
        .getByText("Occupied", { exact: true }),
    ).toHaveCount(0);
    await expect(shared.locator(".shared-desk-card small")).toHaveCount(0);
    for (const card of await shared.locator(".shared-desk-card").all()) {
      expect((await card.boundingBox())!.height).toBeLessThanOrEqual(52);
    }
    await page.screenshot({
      path: `test-results/compact-desks-${width}-${height}-${theme}.png`,
    });

    await expect(
      shared.getByRole("link", { name: /^Visit company website/ }),
    ).toHaveCount(5);
    await shared
      .getByRole("button", { name: "Available", exact: true })
      .click();
    await expect(shared.locator(".shared-desk-card")).toHaveCount(19);
    await expect(
      shared
        .locator(".shared-desk-card")
        .getByText("Available", { exact: true }),
    ).toHaveCount(0);
    await expect(shared.locator("h3")).toHaveCSS(
      "text-transform",
      "capitalize",
    );
    await shared.getByRole("button", { name: "Reserved", exact: true }).click();
    await expect(shared.locator(".shared-desk-card")).toHaveCount(0);
    await expect(shared.getByRole("status")).toHaveText(
      "No desks match these filters.",
    );
    await shared
      .getByRole("button", { name: "Available", exact: true })
      .click();
    await shared.getByRole("searchbox").fill("19");
    await expect(shared.locator(".shared-desk-card")).toHaveCount(1);
    await shared.getByRole("searchbox").fill("");

    await expect(
      shared.getByRole("button", { name: /^Awaiting confirmation$/i }),
    ).toHaveCount(0);
    await expect(shared.locator(".shared-desk-summary")).toContainText(
      "Total 26",
    );
    await expect(shared.locator(".shared-desk-summary")).toContainText(
      "Available 19",
    );
    await expect(shared.locator(".shared-desk-summary")).toContainText(
      "Occupied 7",
    );
    const candidate = desks.find(
      (d) => d.space_id === parent.id && d.desk_number === 19,
    )!;
    await shared
      .locator(`[data-desk-id="${candidate.id}"]`)
      .getByRole("button", { name: "Ask Craig about this desk" })
      .click();
    const form = page.getByRole("dialog", { name: "Ask Craig", exact: true });
    await expect(form).toContainText("R717 · Desk 19");
    await form.getByLabel("First Name", { exact: false }).fill("Desk");
    await form.getByLabel("Last Name", { exact: false }).fill("Visitor");
    await form
      .getByLabel("Email", { exact: false })
      .fill("visitor@example.test");
    await form
      .locator('select[name="interest"]')
      .selectOption("Leasing Information");
    await form
      .locator('select[name="referral"]')
      .selectOption("Internet Search");
    await form
      .getByLabel("Message", { exact: false })
      .fill("Please confirm availability.");
    await form.getByRole("button", { name: /Send|Submit/ }).click();
    await expect(
      form.getByText("Thank you for contacting Craig!", { exact: true }),
    ).toBeVisible();
    expect(submitted.context.deskId).toBe(candidate.id);
    expect(submitted.context.spaceId).toBe(parent.id);
    expect(submitted.values.company).toBe("");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
