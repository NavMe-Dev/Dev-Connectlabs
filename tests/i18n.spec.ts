import { expect, test } from "@playwright/test";
import { mockMatterport } from "./fixtures/matterport";
import en from "../src/i18n/locales/en.json" with { type: "json" };
import es from "../src/i18n/locales/es.json" with { type: "json" };
import fr from "../src/i18n/locales/fr.json" with { type: "json" };
import ar from "../src/i18n/locales/ar.json" with { type: "json" };
import zh from "../src/i18n/locales/zh-CN.json" with { type: "json" };
import ja from "../src/i18n/locales/ja.json" with { type: "json" };
import pt from "../src/i18n/locales/pt.json" with { type: "json" };
const catalogs = { en, es, fr, ar, "zh-CN": zh, ja, pt };
const description =
  "Creates three-dimensional objects from digital designs.\nSupports rapid prototyping and product development.";
test("all seven languages translate room and equipment data and preserve brands and viewer state", async ({
  page,
}) => {
  await mockMatterport(page);
  const equipment = [
    {
      id: "equipment",
      building_id: "b",
      scan_id: "s",
      model_id: "dAEG5d4UhFo",
      space_id: "r",
      matterport_tag_id: "native-printer",
      name: "Bambu 3D Printer",
      description,
      manufacturer: "Bambu",
      equipment_model: "H2D",
      review_status: "Approved",
      public_published: true,
    },
  ];
  await page.route("**/rest/v1/spatial_equipment*", (route) =>
    route.fulfill({ json: equipment }),
  );
  await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
    route.fulfill({
      json: {
        buildings: [{ id: "b", name: "ConnectLabs" }],
        floors: [
          { id: "f", building_id: "b", name: "Level 7", floor_number: 7 },
        ],
        scans: [
          {
            id: "s",
            building_id: "b",
            floor_id: "f",
            model_id: "dAEG5d4UhFo",
            original_url: "https://my.matterport.com/show/?m=dAEG5d4UhFo",
          },
        ],
        scan_floors: [{ scan_id: "s", floor_id: "f" }],
        spaces: [
          {
            id: "r",
            building_id: "b",
            floor_id: "f",
            office_number: "L-1",
            name: "Core Lab",
            type: "Core Lab",
            category: "Equipment",
            published_status: "Occupied",
            published_company: "Tract Bio",
          },
        ],
        markers: [],
        blueprints: [],
        room_viewpoints: [],
        polygons: [],
      },
    }),
  );
  await page.goto("/experience");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const languages = page.locator(".language-selector select");
  await page.locator(".experience-spaces-toggle").click();
  await page.locator(".space-card button").first().click();
  const frame = page.locator(".viewer-frame iframe");
  await frame.evaluate((n) => n.setAttribute("data-preserved", "true"));
  const brand = await page
    .locator(".viewer-platform-brand img")
    .getAttribute("src");
  for (const [code, catalog] of Object.entries(catalogs)) {
    await languages.selectOption(code);
    await expect(page.locator("html")).toHaveAttribute("lang", code);
    await expect(page.locator("html")).toHaveAttribute(
      "dir",
      code === "ar" ? "rtl" : "ltr",
    );
    const card = page.locator(".experience-room-details");
    await expect(card).toContainText(catalog["Core Lab"]);
    await expect(card).toContainText(catalog["Bambu 3D Printer"]);
    await expect(card).toContainText(catalog[description]);
    await expect(card).toContainText("Tract Bio");
    await expect(card).toContainText("H2D");
    await expect(frame).toHaveAttribute("data-preserved", "true");
    await expect(page.locator(".viewer-platform-brand img")).toHaveAttribute(
      "src",
      brand!,
    );
  }
  await page.locator(".experience-spaces-close").click();
  await page.locator(".experience-spaces-toggle").click();
  for (const [code, catalog] of Object.entries(catalogs)) {
    await languages.selectOption(code);
    const search = page.locator(".visitor-space-search");
    const type = search.getByRole("combobox", {
      name: catalog["Space type"],
      exact: true,
    });
    const occupancy = search.getByRole("combobox", {
      name: catalog["Occupancy status"],
      exact: true,
    });
    await expect(occupancy).toHaveValue("all");
    await type.selectOption("equipment");
    await expect(type.locator("option")).toHaveText([
      catalog["All spaces"],
      catalog["Labs"],
      catalog["Equipment spaces"],
      catalog["Offices"],
      catalog["Shared spaces"],
      catalog["Amenities"],
    ]);
    await expect(type.locator("option:checked")).toHaveText(
      catalog["Equipment spaces"],
    );
    await expect(occupancy.locator("option")).toHaveText([
      catalog["All statuses"],
      catalog["Available"],
      catalog["Occupied"],
      catalog["Reserved"],
    ]);
    await expect(page.locator(".discovery-results-heading")).toContainText(
      catalog["All equipment spaces"],
    );
    await page
      .locator(".discovery-results-toolbar")
      .getByRole("button", { name: catalog["Clear"], exact: true })
      .click();
    await expect(frame).toHaveAttribute("data-preserved", "true");
    await expect(page.locator(".space-card")).toHaveCount(1);
  }
  await languages.selectOption("es");
  await page.locator(".experience-spaces-close").click();
  await page.locator(".experience-spaces-toggle").click();
  await page.locator(".discovery-views button").nth(1).click();
  await page.locator(".discovery-search input").fill(es["Bambu 3D Printer"]);
  await expect(page.locator(".global-search-result")).toHaveCount(1);
  await page.locator(".global-search-result").click();
  await expect(page.locator(".native-equipment-select")).toHaveCount(1);
  await page.locator(".native-equipment-select").click();
  const overlay = page.locator(".equipment-info-card");
  for (const [code, catalog] of Object.entries(catalogs)) {
    await languages.selectOption(code);
    await expect(overlay).toContainText(catalog["Bambu 3D Printer"]);
    await expect(overlay).toContainText(catalog[description]);
    await expect(overlay).toContainText("Bambu");
    await expect(overlay).toContainText("H2D");
  }
  await languages.selectOption("ar");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.reload();
  await expect(languages).toHaveValue("ar");
  await page.goto("/editor");
  const email = page.locator("input[type=email]");
  const password = page.locator("input[type=password]").first();
  await email.fill("owner@example.test");
  await password.fill("unsaved-form-value");
  await page.locator(".language-selector select").selectOption("ja");
  await expect(email).toHaveValue("owner@example.test");
  await expect(password).toHaveValue("unsaved-form-value");
});
