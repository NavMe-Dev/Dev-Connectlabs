import { expect, test } from "@playwright/test";
import { mockMatterport } from "./fixtures/matterport";

const spaces = [
  ["lab-occupied", "L-1", "Lab", "Occupied"],
  ["lab-available", "L-2", "Lab", "Available"],
  ["office-reserved", "O-1", "Office", "Reserved"],
  ["office-occupied", "O-2", "Office", "Occupied"],
  ["amenity", "A-1", "Amenities", "Common"],
] as const;

const publication = {
  buildings: [{ id: "building", name: "Connect Labs" }],
  floors: [
    { id: "floor", building_id: "building", name: "Level 7", floor_number: 7 },
  ],
  scans: [
    {
      id: "scan",
      building_id: "building",
      name: "Connect Labs",
      model_id: "model123456",
      original_url: "https://my.matterport.com/show/?m=model123456",
    },
  ],
  scan_floors: [
    { scan_id: "scan", floor_id: "floor", building_id: "building" },
  ],
  spaces: spaces.map(([id, office_number, category, published_status]) => ({
    id,
    office_number,
    name: office_number,
    category,
    published_status,
    building_id: "building",
    floor_id: "floor",
  })),
  blueprints: [
    {
      id: "plan",
      scan_id: "scan",
      asset_path: "/blueprints/pearl-l7.webp",
      width: 3024,
      height: 2160,
    },
  ],
  polygons: spaces.map(([id], index) => ({
    id: `polygon-${id}`,
    blueprint_id: "plan",
    space_id: id,
    points: [
      [250 + index * 300, 450],
      [450 + index * 300, 450],
      [450 + index * 300, 650],
      [250 + index * 300, 650],
    ],
  })),
  room_viewpoints: [],
  markers: [],
  equipment: [],
  building_experiences: [],
};

for (const viewport of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test(`${viewport.name}: Search dropdown multi-select and exclusive 2D status buttons`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() =>
      localStorage.setItem("connectlabs-arrival-v1", "1"),
    );
    await page.route("**/rest/v1/rpc/spatial_public_experience", (route) =>
      route.fulfill({ json: publication }),
    );
    await page.route("**/rest/v1/spatial_equipment*", (route) =>
      route.fulfill({ json: [] }),
    );
    await page.route("**/auth/v1/**", (route) => route.abort());
    await mockMatterport(page);
    await page.goto("/experience?tourPreview=1");
    await expect(page.getByTestId("matterport-connection")).toHaveText(
      "SDK connected",
    );
    if (viewport.name === "mobile")
      await page.getByRole("button", { name: "Open viewer tools" }).click();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();

    const search = page.getByRole("group", {
      name: "Search spaces",
      exact: true,
    });
    const type = search.locator(".visitor-space-search-field").first();
    const status = search.locator(".visitor-space-search-field").last();
    await expect(search.locator(".visitor-space-multi-trigger")).toHaveCount(0);
    await type.click();
    const typeOptions = page.getByRole("dialog", { name: "Space type" });
    await typeOptions.getByRole("checkbox", { name: "Labs" }).check();
    await typeOptions.getByRole("checkbox", { name: "Offices" }).check();
    await expect(
      typeOptions.getByRole("checkbox", { name: "Labs" }),
    ).toBeChecked();
    await expect(
      typeOptions.getByRole("checkbox", { name: "Offices" }),
    ).toBeChecked();
    await typeOptions.getByRole("button", { name: "Close" }).last().click();
    await status.click();
    const statusOptions = page.getByRole("dialog", {
      name: "Occupancy status",
    });
    await statusOptions.getByRole("checkbox", { name: "Available" }).check();
    await statusOptions.getByRole("checkbox", { name: "Reserved" }).check();
    await statusOptions.getByRole("button", { name: "Close" }).last().click();

    const mapped = page.locator(".public-floorplan-canvas .blueprint-room");
    await expect(mapped).toHaveCount(2);
    for (const room of await mapped.all())
      await expect(room).toHaveAttribute("aria-label", /Available|Reserved/);
    const footer = page.locator(".public-floorplan-footer");
    const filter = (name: string) =>
      footer.getByRole("button", {
        name: `Filter visible spaces: ${name}`,
        exact: true,
      });
    await filter("Occupied").click();
    await expect(filter("Occupied")).toHaveAttribute("aria-pressed", "true");
    await expect(filter("Available")).toHaveAttribute("aria-pressed", "false");
    await expect(filter("Reserved")).toHaveAttribute("aria-pressed", "false");
    await expect(mapped).toHaveCount(2);
    for (const room of await mapped.all())
      await expect(room).toHaveAttribute("aria-label", /Occupied/);
    await status.click();
    await expect(
      statusOptions.getByRole("checkbox", { name: "Occupied" }),
    ).toBeChecked();
    await expect(
      statusOptions.getByRole("checkbox", { name: "Available" }),
    ).not.toBeChecked();
    await expect(
      statusOptions.getByRole("checkbox", { name: "Reserved" }),
    ).not.toBeChecked();
    await statusOptions.getByRole("button", { name: "Close" }).last().click();
    await filter("Available").click();
    await expect(filter("Available")).toHaveAttribute("aria-pressed", "true");
    await expect(filter("Occupied")).toHaveAttribute("aria-pressed", "false");
    await expect(mapped).toHaveCount(1);
    await expect(mapped.first()).toHaveAttribute("aria-label", /Available/);
    await filter("Reserved").click();
    await expect(filter("Reserved")).toHaveAttribute("aria-pressed", "true");
    await expect(filter("Available")).toHaveAttribute("aria-pressed", "false");
    await expect(filter("Occupied")).toHaveAttribute("aria-pressed", "false");
    await expect(mapped).toHaveCount(1);
    await expect(mapped.first()).toHaveAttribute("aria-label", /Reserved/);
    await filter("Reserved").click();
    await expect(filter("All Spaces")).toHaveAttribute("aria-pressed", "true");
    await expect(mapped).toHaveCount(5);
  });
}
