import { test, expect, type Page } from "@playwright/test";
import { openViewerTools } from "./fixtures/compact-viewer";
import { mockMatterport } from "./fixtures/matterport";
import { supabaseAuthStorageKey } from "./fixtures/supabase";
import { showBuildingExterior } from "../src/lib/experience-features";

async function fixture(
  page: Page,
  options: {
    admin?: boolean;
    empty?: boolean;
    singleEquipment?: boolean;
    failSdk?: boolean;
    missingSweep?: boolean;
    delayEquipmentFocus?: boolean;
    delayEquipmentPose?: boolean;
    equipmentOverride?: boolean;
    deferredConnectedDestination?: boolean;
  } = {},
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
  };
  const spaces = [
    {
      id: "lounge",
      office_number: "C-10",
      name: "Lounge",
      category: "Amenities",
      type: "Lounge",
    },
    {
      id: "cafe",
      office_number: "C-2",
      name: "Cafe",
      category: "Common",
      type: "Cafe",
    },
    {
      id: "lab",
      office_number: "L-1",
      name: "Cafe research lab",
      category: "Lab",
      type: "Small Lab",
    },
    {
      id: "private-room",
      office_number: "C-3",
      name: "Private amenity",
      category: "Common",
      type: "Lounge",
      public_published: false,
    },
    {
      id: "no-viewpoint",
      office_number: "C-4",
      name: "Unmapped amenity",
      category: "Common",
      type: "Lounge",
    },
  ].map((space) => ({
    building_id: "b1",
    floor_id: "f7",
    public_published: true,
    public_occupancy: true,
    status: "Common",
    published_status: "Common",
    description: `Description of ${space.name}.`,
    ...space,
  }));
  const equipment = [
    {
      id: "spectrometer",
      name: "Spectrometer",
      matterport_tag_id: "native-spectrometer",
      space_id: null,
    },
    {
      id: "microscope",
      name: "Microscope",
      matterport_tag_id: "native-microscope",
      space_id: "cafe",
      ...(options.equipmentOverride
        ? {
            position_x: 20,
            position_y: 2,
            position_z: 3,
            source_metadata: { anchorPosition: { x: 1, y: 2, z: 3 } },
          }
        : {}),
    },
    {
      id: "private-equipment",
      name: "Private equipment",
      matterport_tag_id: "native-private",
      public_published: false,
    },
    {
      id: "other-model-equipment",
      name: "Other model equipment",
      matterport_tag_id: "native-other-model",
      model_id: "other-model",
    },
  ].map((item) => ({
    building_id: "b1",
    floor_id: "f7",
    scan_id: "scan",
    model_id: scan.model_id,
    review_status: "Approved",
    public_published: true,
    visible: true,
    position_x: 1,
    position_y: 2,
    position_z: 3,
    description: `Description of ${item.name}.`,
    ...item,
  }));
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
        name: "Level 7",
        floor_number: 7,
        public_published: true,
      },
    ],
    scans: [scan],
    scan_floors: [{ scan_id: "scan", floor_id: "f7", building_id: "b1" }],
    spaces,
    equipment: options.empty
      ? []
      : options.singleEquipment
        ? equipment.filter((item) => item.id === "spectrometer")
        : equipment,
    room_viewpoints: options.empty
      ? []
      : spaces
          .filter((space) => space.id !== "no-viewpoint")
          .map((space, index) => ({
            id: `view-${space.id}`,
            building_id: "b1",
            scan_id: "scan",
            model_id: scan.model_id,
            space_id: space.id,
            sweep_id: options.missingSweep
              ? "missing-sweep"
              : options.deferredConnectedDestination && space.id === "cafe"
                ? "route-target"
                : "sweep-1",
            position_x:
              options.deferredConnectedDestination && space.id === "cafe"
                ? 8
                : 4,
            position_y: 5,
            position_z: 6,
            rotation_x: index * 10,
            rotation_y: index * 20,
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
    ({
      admin,
      owner,
      key,
      failSdk,
      delayEquipmentFocus,
      delayEquipmentPose,
      equipmentOverride,
      deferredConnectedDestination,
    }) => {
      (window as any).__testFailSdk = failSdk;
      (window as any).__testDelayEquipmentFocus = delayEquipmentFocus;
      (window as any).__testDelayEquipmentPose = delayEquipmentPose;
      (window as any).__testConfirmEquipmentFocus = true;
      if (deferredConnectedDestination) {
        (window as any).__testDelayTourMove = true;
        (window as any).__testSweeps = [
          {
            id: "sweep-1",
            sid: "sweep-1",
            enabled: true,
            position: { x: 4, y: 5, z: 6 },
            neighbors: ["route-middle"],
          },
          {
            id: "route-middle",
            sid: "route-middle",
            enabled: true,
            position: { x: 6, y: 5, z: 6 },
            neighbors: ["route-target"],
          },
          {
            id: "route-target",
            sid: "route-target",
            enabled: true,
            position: { x: 8, y: 5, z: 6 },
            neighbors: [],
          },
        ];
      } else if (equipmentOverride) {
        (window as any).__testNativeTags = [
          {
            id: "native-microscope",
            label: "Microscope",
            anchorPosition: { x: 1, y: 2, z: 3 },
            enabled: true,
          },
        ];
        (window as any).__testSweeps = [
          {
            id: "sweep-1",
            sid: "sweep-1",
            enabled: true,
            position: { x: 4, y: 5, z: 6 },
          },
          {
            id: "sweep-saved-equipment",
            sid: "sweep-saved-equipment",
            enabled: true,
            position: { x: 21, y: 2, z: 3 },
          },
        ];
      } else if (delayEquipmentPose) {
        (window as any).__testSweeps = [
          {
            id: "sweep-1",
            sid: "sweep-1",
            enabled: true,
            position: { x: 4, y: 5, z: 6 },
          },
          {
            id: "sweep-equipment",
            sid: "sweep-equipment",
            enabled: true,
            position: { x: 1, y: 2, z: 5 },
          },
        ];
      }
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
    },
    {
      admin: options.admin,
      owner,
      key: supabaseAuthStorageKey,
      failSdk: options.failSdk,
      delayEquipmentFocus: options.delayEquipmentFocus,
      delayEquipmentPose: options.delayEquipmentPose,
      equipmentOverride: options.equipmentOverride,
      deferredConnectedDestination: options.deferredConnectedDestination,
    },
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
    // Supabase read RPCs use POST; listing publications is not a mutation.
    if (key === "guided_tour_public_list") return route.fulfill({ json: [] });
    if (key === "public_experience")
      return route.fulfill({
        json: {
          ...data,
          spaces: spaces.filter((space) => space.public_published),
          room_viewpoints: data.room_viewpoints.filter(
            (viewpoint) => viewpoint.space_id !== "private-room",
          ),
        },
      });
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
  await page.goto(options.admin ? "/editor" : "/experience?tourPreview=0");
  if (!options.admin && showBuildingExterior)
    await page.getByRole("button", { name: "Explore the 3D Space" }).click();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    options.failSdk ? /unavailable/i : "SDK connected",
  );
  const frame = page.locator(".viewer-frame iframe");
  await frame.evaluate((node) =>
    node.setAttribute("data-tour-retained", "true"),
  );
  await openViewerTools(page);
  const launcher = page.getByRole("button", {
    name: "Guided tours",
    exact: true,
  });
  await launcher.click();
  const dialog = page.getByRole("dialog", {
    name: "Guided tours",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  return {
    dialog,
    frame,
    writes,
    launcher,
    stops: dialog.getByRole("list", { name: "Tour stops", exact: true }),
    controls: dialog.getByRole("group", {
      name: "Walkthrough controls",
      exact: true,
    }),
    revokeEquipment: (id: string) => {
      const item = data.equipment.find((candidate) => candidate.id === id);
      if (item) item.public_published = false;
    },
  };
}

const moves = (page: Page) =>
  page.evaluate(() => (window as any).__testMoves.length as number);
const equipmentMoves = (page: Page) =>
  page.evaluate(() =>
    ((window as any).__testMoves || []).map((move: { id: string }) => move.id),
  );

test("amenity and equipment presets remain separate and retain the viewer through accessibility changes", async ({
  page,
}) => {
  const { dialog, frame, writes, stops } = await fixture(page);
  await expect(stops.locator("li")).toHaveCount(2);
  await expect(stops.locator("li").first()).toContainText("C-2");
  await expect(stops.locator("li").last()).toContainText("C-10");
  await expect(stops).not.toContainText("Cafe research lab");
  await expect(stops).not.toContainText("Private amenity");
  await expect(stops).not.toContainText("Unmapped amenity");
  expect(await moves(page)).toBe(0);
  await dialog
    .getByRole("button", { name: "Equipment Tour", exact: true })
    .click();
  await expect(stops.locator("li")).toHaveCount(2);
  await expect(stops.locator("li").first()).toContainText("Microscope");
  await expect(stops.locator("li").last()).toContainText("Spectrometer");
  await expect(stops).not.toContainText("Private equipment");
  await expect(stops).not.toContainText("Other model equipment");
  expect(await equipmentMoves(page)).toEqual([]);
  await page.screenshot({ path: "test-results/guided-tours-desktop.png" });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page
    .getByRole("button", { name: "Accessibility", exact: true })
    .click();
  const accessibility = page.getByRole("dialog", {
    name: "Accessibility Center",
    exact: true,
  });
  await expect(
    accessibility.getByRole("heading", { name: "Visual Accessibility" }),
  ).toBeVisible();
  await accessibility.getByRole("button", { name: /Bigger Text/ }).click();
  await expect(accessibility).toContainText("125%");
  await expect(frame).toHaveAttribute("data-tour-retained", "true");
  expect(await page.evaluate(() => (window as any).__testConnections)).toBe(1);
  expect(writes).toEqual([]);
});

test("amenities tour advances in order and supports pause, resume, manual steps and stop", async ({
  page,
}) => {
  const { dialog, controls, writes } = await fixture(page);
  await controls
    .getByRole("button", { name: "Start Tour", exact: true })
    .click();
  await expect(dialog).toContainText("Tour progress: 1 / 2");
  await expect.poll(() => moves(page)).toBe(1);
  // A move is recorded before its arrival is confirmed. This case pauses dwell;
  // the separate in-flight cancellation cases deliberately pause before arrival.
  await expect(dialog.getByRole("status")).toContainText(
    "Automatic walkthrough",
  );
  expect(
    await page.evaluate(() => (window as any).__testPose.rotation),
  ).toEqual({
    x: 10,
    y: 20,
  });
  await expect(
    controls.getByRole("button", { name: "Pause", exact: true }),
  ).toBeEnabled();
  await controls.getByRole("button", { name: "Pause", exact: true }).click();
  await page.clock.install();
  await page.clock.fastForward(9000);
  expect(await moves(page)).toBe(1);
  await controls.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText(
    "Automatic walkthrough",
  );
  await page.clock.runFor(8200);
  await expect.poll(() => moves(page)).toBe(2);
  await expect(dialog).toContainText("Tour progress: 2 / 2");
  await expect(dialog.getByRole("status")).toContainText(
    "Automatic walkthrough",
  );
  await controls.getByRole("button", { name: "Pause", exact: true }).click();
  await controls
    .getByRole("button", { name: "Previous stop", exact: true })
    .click();
  await page.clock.runFor(250);
  await expect(dialog).toContainText("Tour progress: 1 / 2");
  await controls
    .getByRole("button", { name: "Next stop", exact: true })
    .click();
  await page.clock.runFor(250);
  await expect(dialog).toContainText("Tour progress: 2 / 2");
  await controls.getByRole("button", { name: "Stop", exact: true }).click();
  const count = await moves(page);
  await page.clock.fastForward(9000);
  expect(await moves(page)).toBe(count);
  expect(writes).toEqual([]);
});

test("equipment tour reaches saved panoramas including equipment without a room and stops on close", async ({
  page,
}) => {
  const { dialog, controls, frame, writes } = await fixture(page);
  await dialog
    .getByRole("button", { name: "Equipment Tour", exact: true })
    .click();
  await controls
    .getByRole("button", { name: "Start Tour", exact: true })
    .click();
  await expect.poll(() => equipmentMoves(page)).toEqual(["sweep-1"]);
  await expect(dialog.getByRole("status")).toContainText("Microscope");
  expect(
    await page.evaluate(() => (window as any).__testEquipmentMoves || []),
  ).toEqual([]);
  expect(
    await page.evaluate(
      () => (window as any).__testMoves[0].options.transition,
    ),
  ).toBe("instant");
  await controls.getByRole("button", { name: "Pause", exact: true }).click();
  await controls
    .getByRole("button", { name: "Next stop", exact: true })
    .click();
  await expect.poll(() => equipmentMoves(page)).toEqual(["sweep-1", "sweep-1"]);
  await expect(dialog.getByRole("status")).toContainText("Spectrometer");
  await controls
    .getByRole("button", { name: "Previous stop", exact: true })
    .click();
  await expect
    .poll(() => equipmentMoves(page))
    .toEqual(["sweep-1", "sweep-1", "sweep-1"]);
  await controls.getByRole("button", { name: "Resume", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.clock.install();
  await page.clock.fastForward(9000);
  expect(await equipmentMoves(page)).toHaveLength(3);
  await expect(frame).toHaveAttribute("data-tour-retained", "true");
  expect(writes).toEqual([]);
});

test("reduced motion uses manual amenity stops without automatic advancement", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { dialog, controls, writes } = await fixture(page);
  await expect(dialog).toContainText(
    "Use Previous stop and Next stop to explore at your own pace.",
  );
  await expect(
    controls.getByRole("button", { name: "Start Tour", exact: true }),
  ).toBeDisabled();
  await controls
    .getByRole("button", { name: "Next stop", exact: true })
    .click();
  await expect.poll(() => moves(page)).toBe(1);
  expect(
    await page.evaluate(
      () => (window as any).__testMoves[0].options.transition,
    ),
  ).toBe("instant");
  await page.clock.install();
  await page.clock.fastForward(9000);
  expect(await moves(page)).toBe(1);
  await controls
    .getByRole("button", { name: "Next stop", exact: true })
    .click();
  await page.clock.runFor(250);
  await expect(dialog).toContainText("Tour progress: 2 / 2");
  expect(writes).toEqual([]);
});

test("equipment dwell starts after the observed camera arrives, even when provider promises resolve early", async ({
  page,
}) => {
  const { dialog, controls, writes } = await fixture(page, {
    delayEquipmentPose: true,
  });
  await dialog
    .getByRole("button", { name: "Equipment Tour", exact: true })
    .click();
  await page.clock.install();
  await controls
    .getByRole("button", { name: "Start Tour", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(() => typeof (window as any).__testResolveEquipmentPose),
    )
    .toBe("function");
  expect(await equipmentMoves(page)).toEqual(["sweep-equipment"]);
  expect(await moves(page)).toBe(1);
  await page.clock.runFor(7000);
  await expect(dialog.getByRole("status")).toContainText("Moving to stop");
  await expect(
    controls.getByRole("button", { name: "Next stop", exact: true }),
  ).toBeDisabled();
  expect(await equipmentMoves(page)).toEqual(["sweep-equipment"]);
  await page.evaluate(() => (window as any).__testResolveEquipmentPose());
  await page.clock.runFor(64);
  await expect(dialog.getByRole("status")).toContainText(
    "Automatic walkthrough",
  );
  await page.clock.runFor(7800);
  expect(await equipmentMoves(page)).toEqual(["sweep-equipment"]);
  await page.clock.runFor(400);
  await expect
    .poll(() => equipmentMoves(page))
    .toEqual(["sweep-equipment", "sweep-equipment"]);
  expect(writes).toEqual([]);
});

test("equipment tours focus saved coordinate overrides through an actual nearby sweep without moving the native tag", async ({
  page,
}) => {
  const { dialog, writes } = await fixture(page, {
    admin: true,
    equipmentOverride: true,
  });
  await dialog
    .getByRole("combobox", { name: "Tour type", exact: true })
    .selectOption("equipment");
  await dialog.getByRole("button", { name: "Start Tour", exact: true }).click();
  await expect(dialog).toHaveAttribute("data-phase", "exploring");
  expect(await page.evaluate(() => (window as any).__testMoves.at(-1).id)).toBe(
    "sweep-saved-equipment",
  );
  expect(
    await page.evaluate(() => (window as any).__testMoves.at(-1).options),
  ).toMatchObject({ transition: "instant" });
  expect(
    await page.evaluate(() => (window as any).__testFitCalls.at(-1).position),
  ).toEqual({ x: 20, y: 2, z: 3 });
  expect(
    await page.evaluate(() => (window as any).__testPose.position),
  ).toEqual({ x: 21, y: 2, z: 3 });
  expect(
    await page.evaluate(
      () => (window as any).__testTags.get("native-microscope").anchorPosition,
    ),
  ).toEqual({ x: 1, y: 2, z: 3 });
  expect(writes).toEqual([]);
});

test("reduced motion equipment steps use instant movement and stay manual", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { dialog, controls, writes } = await fixture(page);
  await dialog
    .getByRole("button", { name: "Equipment Tour", exact: true })
    .click();
  await controls
    .getByRole("button", { name: "Next stop", exact: true })
    .click();
  await expect(dialog.getByRole("status")).toContainText("Tour paused");
  expect(
    await page.evaluate(
      () => (window as any).__testMoves.at(-1).options.transition,
    ),
  ).toBe("instant");
  await page.clock.install();
  await page.clock.runFor(9000);
  expect(await equipmentMoves(page)).toEqual(["sweep-1"]);
  expect(writes).toEqual([]);
});

test("a single unassigned equipment stop can be toured", async ({ page }) => {
  const { dialog, controls, stops, writes } = await fixture(page, {
    singleEquipment: true,
  });
  await dialog
    .getByRole("button", { name: "Equipment Tour", exact: true })
    .click();
  await expect(stops.locator("li")).toHaveCount(1);
  await expect(stops).toContainText("Spectrometer");
  await page.clock.install();
  await controls
    .getByRole("button", { name: "Start Tour", exact: true })
    .click();
  await expect.poll(() => equipmentMoves(page)).toEqual(["sweep-1"]);
  await expect(
    controls.getByRole("button", { name: "Pause", exact: true }),
  ).toBeEnabled();
  await page.clock.runFor(8200);
  await expect(dialog).toContainText("Tour complete");
  await expect(
    controls.getByRole("button", { name: "Next stop", exact: true }),
  ).toBeDisabled();
  expect(writes).toEqual([]);
});

test("publication refresh cancels playback and removes a revoked upcoming stop", async ({
  page,
}) => {
  const { dialog, controls, stops, frame, writes, revokeEquipment } =
    await fixture(page);
  await dialog
    .getByRole("button", { name: "Equipment Tour", exact: true })
    .click();
  await page.clock.install();
  await controls
    .getByRole("button", { name: "Start Tour", exact: true })
    .click();
  await expect.poll(() => equipmentMoves(page)).toEqual(["sweep-1"]);
  revokeEquipment("spectrometer");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.clock.runFor(500);
  await expect(stops.locator("li")).toHaveCount(1);
  await expect(stops).not.toContainText("Spectrometer");
  await expect(dialog).toContainText(
    "The available tour stops changed. Review the updated list before starting again.",
  );
  await page.clock.runFor(9000);
  expect(await equipmentMoves(page)).toEqual(["sweep-1"]);
  await expect(
    controls.getByRole("button", { name: "Start Tour", exact: true }),
  ).toBeEnabled();
  await expect(frame).toHaveAttribute("data-tour-retained", "true");
  expect(writes).toEqual([]);
});

test("closing during delayed navigation prevents later tour stops", async ({
  page,
}) => {
  const { dialog, controls, frame, writes } = await fixture(page, {
    delayEquipmentFocus: true,
  });
  await dialog
    .getByRole("button", { name: "Equipment Tour", exact: true })
    .click();
  await page.clock.install();
  await controls
    .getByRole("button", { name: "Start Tour", exact: true })
    .click();
  await expect(dialog).toContainText("Moving to stop");
  await expect
    .poll(() =>
      page.evaluate(() => typeof (window as any).__testResolveEquipmentFocus),
    )
    .toBe("function");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.evaluate(() => (window as any).__testResolveEquipmentFocus());
  await page.clock.runFor(17000);
  expect(await equipmentMoves(page)).toEqual(["sweep-1"]);
  await expect(dialog).toHaveCount(0);
  await expect(frame).toHaveAttribute("data-tour-retained", "true");
  expect(writes).toEqual([]);
});

test("reopening the drawer cannot revive navigation from an earlier tour session", async ({
  page,
}) => {
  const { dialog, controls, launcher, frame, writes } = await fixture(page, {
    delayEquipmentFocus: true,
  });
  await dialog
    .getByRole("button", { name: "Equipment Tour", exact: true })
    .click();
  await page.clock.install();
  await controls
    .getByRole("button", { name: "Start Tour", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(() => typeof (window as any).__testResolveEquipmentFocus),
    )
    .toBe("function");
  const before = await page.evaluate(() => ({
    sweeps: (window as any).__testMoves.length,
    lookAt: (window as any).__testFitCalls.length,
  }));
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await launcher.click();
  await expect(dialog.getByRole("status")).toContainText("Tour ready");
  await page.evaluate(() => (window as any).__testResolveEquipmentFocus());
  await page.clock.runFor(17000);
  expect(await equipmentMoves(page)).toEqual(["sweep-1"]);
  expect(
    await page.evaluate(() => ({
      sweeps: (window as any).__testMoves.length,
      lookAt: (window as any).__testFitCalls.length,
    })),
  ).toEqual(before);
  await expect(dialog.getByRole("status")).toContainText("Tour ready");
  await expect(frame).toHaveAttribute("data-tour-retained", "true");
  expect(writes).toEqual([]);
});

for (const action of ["Pause", "Stop"] as const) {
  test(`${action} during a destination dissolve prevents late dwell until an explicit new request`, async ({
    page,
  }) => {
    const { dialog, controls, frame, writes } = await fixture(page, {
      deferredConnectedDestination: true,
    });
    await page.clock.install();
    await controls
      .getByRole("button", { name: "Start Tour", exact: true })
      .click();
    await expect.poll(() => equipmentMoves(page)).toEqual(["route-target"]);
    expect(
      await page.evaluate(() => (window as any).__testMoves[0].options),
    ).toMatchObject({ transition: "fadeout", transitionTime: 650 });
    await expect(dialog.getByRole("status")).toContainText("Moving to stop");
    await expect
      .poll(() =>
        page.evaluate(() => typeof (window as any).__testResolveTourMove),
      )
      .toBe("function");
    await controls.getByRole("button", { name: action, exact: true }).click();
    await page.evaluate(() => (window as any).__testResolveTourMove());
    await page.clock.runFor(17_000);
    expect(await equipmentMoves(page)).toEqual(["route-target"]);
    expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
      "route-target",
    );
    await expect(dialog.getByRole("status")).toContainText(
      action === "Pause" ? "Tour paused" : "Tour stopped",
    );
    const restart = controls.getByRole("button", {
      name: action === "Pause" ? "Resume" : "Start Tour",
      exact: true,
    });
    await expect(restart).toBeEnabled();
    await restart.click();
    await expect
      .poll(() => equipmentMoves(page))
      .toEqual(["route-target", "route-target"]);
    await expect(dialog.getByRole("status")).toContainText(
      "Automatic walkthrough",
    );
    await expect(dialog.getByRole("status")).toContainText("C-2");
    expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
      "route-target",
    );
    expect(
      await page.evaluate(() =>
        (window as any).__testMoves.map((move: any) => move.options.transition),
      ),
    ).toEqual(["fadeout", "fly"]);
    expect(await page.evaluate(() => (window as any).__testRotations)).toEqual(
      [],
    );
    await page.clock.runFor(4_000);
    expect(await equipmentMoves(page)).toEqual([
      "route-target",
      "route-target",
    ]);
    await expect(dialog.getByRole("status")).toContainText("C-2");
    await expect(frame).toHaveAttribute("data-tour-retained", "true");
    expect(writes).toEqual([]);
  });
}

test("a hidden tab cancels destination dwell until Resume confirms the late panorama arrival", async ({
  page,
}) => {
  const { dialog, controls, frame, writes } = await fixture(page, {
    deferredConnectedDestination: true,
  });
  await page.clock.install();
  await controls
    .getByRole("button", { name: "Start Tour", exact: true })
    .click();
  await expect.poll(() => equipmentMoves(page)).toEqual(["route-target"]);
  expect(
    await page.evaluate(() => (window as any).__testMoves[0].options),
  ).toMatchObject({ transition: "fadeout", transitionTime: 650 });
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(dialog.getByRole("status")).toContainText("Tour paused");
  await page.evaluate(() => (window as any).__testResolveTourMove());
  await page.clock.runFor(17_000);
  expect(await equipmentMoves(page)).toEqual(["route-target"]);
  await expect(dialog.getByRole("status")).toContainText("Tour paused");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => false,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await controls.getByRole("button", { name: "Resume", exact: true }).click();
  await expect
    .poll(() => equipmentMoves(page))
    .toEqual(["route-target", "route-target"]);
  await expect(dialog.getByRole("status")).toContainText(
    "Automatic walkthrough",
  );
  expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
    "route-target",
  );
  await expect(frame).toHaveAttribute("data-tour-retained", "true");
  expect(writes).toEqual([]);
});

test("empty tours explain why playback cannot start", async ({ page }) => {
  const { dialog, controls, stops, writes } = await fixture(page, {
    empty: true,
  });
  await expect(stops.locator("li")).toHaveCount(0);
  await expect(dialog).toContainText(
    "No amenities with confirmed tour locations are available for this 3D Space.",
  );
  await expect(
    controls.getByRole("button", { name: "Start Tour", exact: true }),
  ).toBeDisabled();
  await dialog
    .getByRole("button", { name: "Equipment Tour", exact: true })
    .click();
  await expect(dialog).toContainText(
    "No equipment with confirmed tour locations is available for this 3D Space.",
  );
  await expect(
    controls.getByRole("button", { name: "Next stop", exact: true }),
  ).toBeDisabled();
  expect(writes).toEqual([]);
});

test("an unavailable SDK explains why navigation cannot start", async ({
  page,
}) => {
  const { dialog, controls, writes } = await fixture(page, { failSdk: true });
  await expect(dialog).toContainText(
    "Navigation is available when the 3D viewer is connected and editing is finished.",
  );
  await expect(
    controls.getByRole("button", { name: "Start Tour", exact: true }),
  ).toBeDisabled();
  await expect(
    controls.getByRole("button", { name: "Next stop", exact: true }),
  ).toBeDisabled();
  expect(writes).toEqual([]);
});

test("a failed saved sweep leaves the tour safely paused", async ({ page }) => {
  const { dialog, controls, writes } = await fixture(page, {
    missingSweep: true,
  });
  await controls
    .getByRole("button", { name: "Start Tour", exact: true })
    .click();
  await expect(dialog).toContainText(
    "This stop could not be opened. Retry or choose another stop.",
  );
  await expect(
    controls.getByRole("button", { name: "Resume", exact: true }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("button", { name: "Retry stop", exact: true }),
  ).toBeEnabled();
  expect(await moves(page)).toBe(0);
  await page.clock.install();
  await page.clock.fastForward(9000);
  expect(await moves(page)).toBe(0);
  expect(writes).toEqual([]);
});

test("Admin mobile dark tours preserve publication boundaries, fit the screen and restore keyboard focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() =>
    localStorage.setItem("connectlabs-theme", "dark"),
  );
  const { dialog, frame, launcher, writes } = await fixture(page, {
    admin: true,
  });
  const stops = dialog.getByRole("list", { name: "Tour itinerary" });
  await dialog.getByRole("button", { name: "Tour details" }).click();
  await expect(stops.locator("li")).toHaveCount(2);
  await expect(stops).not.toContainText("Private amenity");
  expect(
    await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
  const bounds = await dialog.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  await dialog
    .getByRole("combobox", { name: "Tour type" })
    .selectOption("equipment");
  await expect(stops).toContainText("Spectrometer");
  await expect(stops).not.toContainText("Private equipment");
  await page.screenshot({ path: "test-results/guided-tours-mobile.png" });
  await dialog.getByRole("button", { name: "Start Tour" }).click();
  const workspace = page.locator(".admin-experience");
  await expect(workspace).toHaveAttribute("data-tour-focused", "true");
  await expect(workspace.locator(".connect-header")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(launcher).toBeFocused();
  await expect(workspace.locator(".connect-header")).toBeVisible();
  await expect(frame).toHaveAttribute("data-tour-retained", "true");
  expect(writes).toEqual([]);
});
