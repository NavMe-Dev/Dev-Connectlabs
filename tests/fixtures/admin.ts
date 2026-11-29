import { expect, type Page } from "@playwright/test";
import { mockMatterport } from "./matterport";
import { supabaseAuthStorageKey } from "./supabase";

export const owner = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "admin-parity@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};

/** These fixtures exercise owner UI behavior without changing hosted records. */
export async function adminFixture(page: Page) {
  await page.route("**/__guided-tour-speech/status", (route) =>
    route.fulfill({ json: { available: false } }),
  );
  const data: Record<string, Record<string, unknown>[]> = {
    buildings: [
      {
        id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        owner_id: owner.id,
        name: "Pearl Admin",
        public_published: false,
      },
    ],
    floors: [
      {
        id: "level7",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        name: "Level 7",
        floor_number: 7,
        public_published: false,
      },
      {
        id: "level8",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        name: "Level 8",
        floor_number: 8,
        public_published: false,
      },
    ],
    scans: [
      {
        id: "scan7",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        name: "Pearl Level 7",
        model_id: "dAEG5d4UhFo",
        original_url: "https://my.matterport.com/show/?m=dAEG5d4UhFo",
      },
      {
        id: "scan8",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        name: "Pearl Level 8",
        model_id: "msie3zFeryv",
        original_url: "https://my.matterport.com/show/?m=msie3zFeryv",
      },
    ],
    scan_floors: [
      {
        scan_id: "scan7",
        floor_id: "level7",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
      },
      {
        scan_id: "scan8",
        floor_id: "level8",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
      },
    ],
    spaces: [
      {
        id: "room7",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        floor_id: "level7",
        office_number: "L-30",
        name: "Private office",
        type: "Private office",
        category: "Offices",
        status: "Available",
        public_published: false,
      },
      {
        id: "room8",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        floor_id: "level8",
        office_number: "Z-81",
        name: "Unpublished research room",
        type: "Core Lab",
        category: "Labs",
        status: "Available",
        public_published: false,
      },
    ],
    room_viewpoints: [
      {
        id: "view7",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        scan_id: "scan7",
        space_id: "room7",
        model_id: "dAEG5d4UhFo",
        sweep_id: "sweep-1",
        position_x: 4,
        position_y: 5,
        position_z: 6,
        rotation_x: 10,
        rotation_y: 20,
      },
      {
        id: "view8",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        scan_id: "scan8",
        space_id: "room8",
        model_id: "msie3zFeryv",
        sweep_id: "sweep-1",
        position_x: 4,
        position_y: 5,
        position_z: 6,
        rotation_x: 10,
        rotation_y: 20,
      },
    ],
    blueprints: [
      {
        id: "plan7",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        scan_id: "scan7",
        source_key: "pearl-l7",
        asset_path: "/blueprints/pearl-l7.webp",
        width: 3024,
        height: 2160,
      },
    ],
    room_polygons: [],
    equipment: [
      {
        id: "equipment8",
        building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        floor_id: "level8",
        scan_id: "scan8",
        model_id: "msie3zFeryv",
        space_id: "room8",
        matterport_tag_id: "private-spectrometer",
        name: "Unpublished spectrometer",
        description: "Owner-only instrumentation",
        manufacturer: "Parity Instruments",
        equipment_model: "PARITY-8",
        review_status: "Approved",
        public_published: false,
        position_x: 4,
        position_y: 5,
        position_z: 4,
        visible: true,
      },
    ],
    companies: [],
    occupancies: [],
    markers: [],
    building_experiences: [],
    space_categories: [],
    space_types: [],
  };
  const mutations: string[] = [];
  await page.addInitScript(
    ({ owner, storageKey }) => {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          access_token: "isolated-parity-access",
          refresh_token: "isolated-parity-refresh",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          token_type: "bearer",
          user: owner,
        }),
      );
      (window as any).__testEnableCameraRotate = true;
      (window as any).__testConfirmEquipmentFocus = true;
    },
    { owner, storageKey: supabaseAuthStorageKey },
  );
  await page.route("**/auth/v1/**", (route) => route.fulfill({ json: owner }));
  await page.route("**/rest/v1/**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split("/").at(-1)!.replace("spatial_", "");
    if (table === "workspace_access")
      return route.fulfill({ json: { analytics_only: false } });
    if (table === "master_data_schema")
      return route.fulfill({
        status: 404,
        json: { code: "PGRST202", message: "Optional schema unavailable" },
      });
    if (request.method() !== "GET") {
      mutations.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({
        status: 403,
        json: { message: "Read-only fixture" },
      });
    }
    const rows = (data[table] || []).filter((row) =>
      [...url.searchParams].every(
        ([key, value]) =>
          !value.startsWith("eq.") || String(row[key]) === value.slice(3),
      ),
    );
    const single = request.headers().accept?.includes("pgrst.object");
    return route.fulfill({ json: single ? rows[0] || null : rows });
  });
  await mockMatterport(page);
  await page.goto("/admin");
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  const frame = page.locator(".viewer-frame > iframe");
  await expect(frame).toHaveCount(1);
  await frame.evaluate((node) =>
    node.setAttribute("data-admin-retained", "true"),
  );
  return { data, mutations, frame };
}
