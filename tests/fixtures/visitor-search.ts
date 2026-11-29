import { expect, type Page } from "@playwright/test";
import inventory from "../../data/pearl-discovery-inventory.json" with { type: "json" };
import en from "../../src/i18n/locales/en.json" with { type: "json" };
import ar from "../../src/i18n/locales/ar.json" with { type: "json" };
import es from "../../src/i18n/locales/es.json" with { type: "json" };
import fr from "../../src/i18n/locales/fr.json" with { type: "json" };
import pt from "../../src/i18n/locales/pt.json" with { type: "json" };
import ja from "../../src/i18n/locales/ja.json" with { type: "json" };
import zhCN from "../../src/i18n/locales/zh-CN.json" with { type: "json" };
import { mockMatterport } from "./matterport";

const locales = { en, ar, es, fr, pt, ja, "zh-CN": zhCN };
export const entries = Object.entries(inventory.categories).flatMap(
  ([category, ids]) =>
    ids.map((number) => ({
      id: number,
      office_number: number,
      name: inventory.labels[number as keyof typeof inventory.labels] || number,
      category,
      type: number === "C-7" ? "Wellness" : category,
      building_id: "b1",
      floor_id: "f1",
      published_status:
        Object.entries(inventory.occupancy).find(([, ids]) =>
          (ids as string[]).includes(number),
        )?.[0] || inventory.defaultOccupancy,
      photos: [],
    })),
);
export async function openVisitorSearch(
  page: Page,
  theme: string,
  language: keyof typeof locales = "en",
) {
  await page.addInitScript(
    (theme) => localStorage.setItem("connectlabs-theme", theme),
    theme,
  );
  await page.addInitScript(() => {
    localStorage.setItem("connectlabs-arrival-v1", "1");
  });
  await page.addInitScript((language) => {
    sessionStorage.setItem("connectlabs-language", language);
  }, language);
  await mockMatterport(page);
  await page.route("**/auth/v1/**", (r) => r.abort());
  await page.route("**/rest/v1/spatial_equipment*", (r) =>
    r.fulfill({ json: [] }),
  );
  await page.route("**/rest/v1/rpc/spatial_public_experience", (r) =>
    r.fulfill({
      json: {
        buildings: [{ id: "b1", name: "ConnectLabs" }],
        floors: [
          { id: "f1", building_id: "b1", name: "Level 7", floor_number: 7 },
        ],
        scans: [
          {
            id: "s1",
            building_id: "b1",
            name: "Tour",
            model_id: "3fQTGVuERsL",
            original_url: "https://my.matterport.com/show/?m=3fQTGVuERsL",
          },
        ],
        scan_floors: [
          { id: "sf1", building_id: "b1", scan_id: "s1", floor_id: "f1" },
        ],
        spaces: entries,
        markers: entries.map((s, i) => ({
          id: "m" + i,
          building_id: "b1",
          scan_id: "s1",
          floor_id: "f1",
          space_id: s.id,
          title: s.id,
          position_x: i,
          position_y: 0,
          position_z: 1,
          visible: true,
        })),
        room_viewpoints: [],
        blueprints: [
          {
            id: "p1",
            building_id: "b1",
            scan_id: "s1",
            asset_path: "/blueprints/pearl-l7.webp",
            width: 3024,
            height: 2160,
          },
        ],
        polygons: entries.map((s, i) => ({
          id: "p" + i,
          blueprint_id: "p1",
          space_id: s.id,
          points: [
            [i * 3, 0],
            [i * 3 + 2, 0],
            [i * 3 + 2, 2],
          ],
        })),
        building_experiences: [],
      },
    }),
  );
  await page.goto("/experience?tourPreview=1");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    locales[language]["SDK connected"],
  );
  await page
    .locator('[aria-controls="public-space-navigator"]')
    .first()
    .click();
}
