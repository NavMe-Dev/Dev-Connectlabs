import { test, expect, type Page } from "@playwright/test";
import { openViewerTools } from "./fixtures/compact-viewer";
import AxeBuilder from "@axe-core/playwright";
import { mockMatterport } from "./fixtures/matterport";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import { showBuildingExterior } from "../src/lib/experience-features";

async function fixture(
  page: Page,
  admin = false,
  speech = true,
  expanded = false,
  guidedEquipmentIds?: string[],
) {
  const owner = {
    id: "owner",
    email: "owner@example.test",
    aud: "authenticated",
    role: "authenticated",
    user_metadata: {},
    app_metadata: {},
  };
  const scan = {
    id: "scan",
    building_id: "b1",
    model_id: "model123456",
    name: "ConnectLabs",
    original_url: "https://my.matterport.com/show/?m=model123456",
    guided_equipment_ids: guidedEquipmentIds,
  };
  const spaces = [1, 2, 3, 4].map((n) => ({
    id: `room-${n}`,
    building_id: "b1",
    floor_id: "f7",
    office_number: `L-${n}`,
    name: `Lab ${n}`,
    category: "Lab",
    type: "Small Lab",
    description: `Description of laboratory ${n}.`,
    description_translations:
      n === 1 ? { es: "Descripción del laboratorio 1." } : undefined,
    public_published: n !== 3,
    public_occupancy: true,
    status: "Available",
    published_status: "Available",
    area: 20,
    capacity: 2,
  }));
  const equipment = [
    {
      id: "equipment-1",
      building_id: "b1",
      floor_id: "f7",
      scan_id: "scan",
      model_id: scan.model_id,
      space_id: "room-1",
      matterport_tag_id: "native-equipment",
      name: "Microscope identifier-01",
      description: "A microscope for research.",
      review_status: "Approved",
      public_published: true,
      position_x: 1,
      position_y: 2,
      position_z: 3,
    },
  ];
  const data: Record<string, any[]> = {
    buildings: [
      {
        id: "b1",
        owner_id: owner.id,
        name: "ConnectLabs",
        public_published: true,
      },
    ],
    floors: [
      {
        id: "f7",
        building_id: "b1",
        name: "ConnectLabs",
        floor_number: 7,
        public_published: true,
      },
    ],
    scans: [scan],
    scan_floors: [{ scan_id: "scan", floor_id: "f7", building_id: "b1" }],
    spaces,
    equipment,
    room_viewpoints: [1, 2, 3].map((n) => ({
      id: `view-${n}`,
      building_id: "b1",
      scan_id: "scan",
      model_id: scan.model_id,
      space_id: `room-${n}`,
      sweep_id: "sweep-1",
      position_x: 1,
      position_y: 2,
      position_z: 3,
      rotation_x: n * 10,
      rotation_y: n * 20,
    })),
    markers: [],
    companies: [],
    occupancies: [],
    blueprints: [],
    polygons: [],
    room_polygons: [],
    building_experiences: [],
    space_categories: [],
    space_types: [],
  };
  const writes: string[] = [];
  await page.addInitScript(
    ({ admin, owner, key, speech }) => {
      if (admin)
        localStorage.setItem(
          key,
          JSON.stringify({
            access_token: "test-access",
            refresh_token: "test-refresh",
            expires_at: Date.now() / 1000 + 3600,
            token_type: "bearer",
            user: owner,
          }),
        );
      if (!speech) {
        Object.defineProperty(window, "speechSynthesis", { value: undefined });
        return;
      }
      const events = new EventTarget();
      (window as any).__speechCalls = [];
      class Utterance {
        text: string;
        constructor(text: string) {
          this.text = text;
        }
      }
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        value: Utterance,
      });
      Object.defineProperty(window, "speechSynthesis", {
        value: {
          getVoices: () => [
            {
              name: "English device voice",
              lang: "en-US",
              voiceURI: "voice-en",
            },
            {
              name: "Spanish device voice",
              lang: "es-ES",
              voiceURI: "voice-es",
            },
          ],
          addEventListener: events.addEventListener.bind(events),
          removeEventListener: events.removeEventListener.bind(events),
          speak: (utterance: any) => {
            (window as any).__speechCurrent = utterance;
            (window as any).__speechCalls.push({
              text: utterance.text,
              lang: utterance.lang,
              rate: utterance.rate,
            });
          },
          cancel: () => {},
          pause: () => {},
          resume: () => {},
        },
      });
    },
    { admin, owner, key: supabaseAuthStorageKey, speech },
  );
  await page.route("**/auth/v1/**", (route) => route.fulfill({ json: owner }));
  await page.route("**/rest/v1/**", (route) => {
    if (
      new URL(route.request().url()).pathname.endsWith(
        "/rpc/spatial_workspace_access",
      )
    )
      return route.fulfill({ json: { analytics_only: false } });
    const key = new URL(route.request().url()).pathname
      .split("/")
      .pop()!
      .replace("spatial_", "");
    if (key === "public_experience")
      return route.fulfill({
        json: {
          ...data,
          spaces: spaces.filter((row) => row.public_published),
          room_viewpoints: data.room_viewpoints.filter(
            (row) => row.space_id !== "room-3",
          ),
        },
      });
    // PostgREST uses POST for this read-only published-tour list RPC.
    if (key === "guided_tour_public_list") return route.fulfill({ json: [] });
    if (["POST", "PATCH", "DELETE"].includes(route.request().method())) {
      writes.push(key);
      return route.fulfill({
        status: 403,
        json: { message: "No writes allowed" },
      });
    }
    if (key === "profiles") return route.fulfill({ json: { name: "Owner" } });
    return route.fulfill({ json: data[key] || [] });
  });
  await mockMatterport(page);
  await page.goto(admin ? "/editor" : "/experience");
  if (!admin && showBuildingExterior)
    await page.getByRole("button", { name: "Explore the 3D Space" }).click();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-a11y-retained", "true"),
  );
  await openViewerTools(page);
  await page
    .getByRole("button", { name: "Accessibility", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Accessibility Center",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  if (expanded) {
    for (const name of [
      "More display settings",
      "Audio and Language",
      "Navigation and Tours",
    ]) {
      await dialog.locator("summary").filter({ hasText: name }).click();
    }
  }
  return { dialog, frame, writes };
}

for (const admin of [false, true])
  for (const width of [390, 1440]) {
    test(`${admin ? "Admin" : "Public"} accessibility menu has four working controls at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      const { dialog, frame, writes } = await fixture(page, admin, true, false);
      await expect(dialog.locator(".accessibility-tile")).toHaveCount(4);
      const first = await dialog
        .getByRole("button", { name: "Contrast", exact: true })
        .boundingBox();
      const second = await dialog
        .getByRole("button", { name: "Highlight Links", exact: true })
        .boundingBox();
      expect(first!.y).toBe(second!.y);
      expect(second!.x).toBeGreaterThan(first!.x);
      await expect(dialog.locator("details")).toHaveCount(0);
      await page.screenshot({
        path: `test-results/accessibility-video-menu-${width}.png`,
      });
      const click = (name: string) =>
        dialog.getByRole("button", { name, exact: true }).click();
      const html = page.locator("html");
      await click("Contrast");
      await expect(html).toHaveAttribute("data-a11y-color", "invert");
      await expect(page.locator("#root")).toHaveCSS("filter", /invert\(1\)/);
      await click("Contrast");
      await expect(html).toHaveAttribute("data-a11y-contrast", "true");
      await click("Contrast");
      await expect(html).toHaveAttribute("data-a11y-color", "light");
      await click("Contrast");
      await expect(html).toHaveAttribute("data-a11y-color", "default");
      await click("Highlight Links");
      await expect(html).toHaveAttribute("data-a11y-links", "true");
      await click("Bigger Text");
      await expect(html).toHaveAttribute("data-a11y-scaled", "true");
      await click("Pause Animations");
      await expect(html).toHaveAttribute("data-a11y-motion", "true");
      await page.keyboard.press("Escape");
      await openViewerTools(page);
      await page
        .getByRole("button", { name: "Accessibility", exact: true })
        .click();
      await expect(
        dialog.getByRole("button", { name: "Bigger Text", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await click("Reset to Defaults");
      await expect(html).toHaveAttribute("data-a11y-scaled", "false");
      await expect(html).toHaveAttribute("data-a11y-images", "false");
      await expect(
        dialog.locator('.accessibility-tile[aria-pressed="true"]'),
      ).toHaveCount(0);
      await expect(page.getByRole("tooltip")).toHaveCount(0);
      await expect(page.locator("#root")).toHaveCSS("filter", "none");
      await expect(frame).toHaveAttribute("data-a11y-retained", "true");
      expect(writes).toEqual([]);
      const audit = await new AxeBuilder({ page })
        .include(".accessibility-center")
        .analyze();
      expect(
        audit.violations.filter((v) =>
          ["serious", "critical"].includes(v.impact || ""),
        ),
      ).toEqual([]);
    });
  }

test("accessibility contains only visual options and does not start audio", async ({
  page,
}) => {
  const { dialog, writes } = await fixture(page, false, true, false);
  await expect(
    dialog.getByRole("heading", { name: "Visual Accessibility", exact: true }),
  ).toBeVisible();
  await expect(dialog.locator(".accessibility-tile")).toHaveCount(4);
  await expect(
    dialog.getByRole("group", { name: "Audio controls", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByText("Navigation and Tours", { exact: true }),
  ).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__speechCalls.length)).toBe(
    0,
  );
  expect(writes).toEqual([]);
});
