import { expect, test, type Locator, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { adminFixture } from "./fixtures/admin";
import {
  DRAFT_TOUR_STOPS,
  orderedDraftTourStops,
} from "../src/lib/draft-tour-content";
import { trashDraftStop } from "../src/lib/guided-tour-bin";
import type { GuidedTourDraft } from "../src/lib/guided-tour-draft";

const buildingId = "4db5f210-a003-4408-abfd-dfbf3beb94ad";
const draftKey =
  "connectlabs:narrated-tour-draft:11111111-1111-4111-8111-111111111111:scan7:dAEG5d4UhFo";
function originalDraft() {
  let draft: GuidedTourDraft = {
    order: [],
    stops: {
      "welcome-cafe": {
        locationReviewed: true,
        viewpoint: {
          buildingId,
          scanId: "scan7",
          modelId: "dAEG5d4UhFo",
          floorId: "level7",
          sweepId: "sweep-1",
          rotationX: 10,
          rotationY: 20,
          positionX: 4,
          positionY: 5,
          positionZ: 6,
        },
        scripts: { "en-US": "Preserve this exact narration." },
      },
    },
    updatedAt: "2026-11-27T00:00:00.000Z",
  };
  for (const stop of DRAFT_TOUR_STOPS.slice(3))
    draft = trashDraftStop(draft, stop.id);
  return draft;
}
async function saved(page: Page): Promise<GuidedTourDraft> {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    draftKey,
  );
}
async function setup(page: Page) {
  await page.addInitScript(() => {
    (window as any).__testSweeps = [
      {
        id: "sweep-1",
        sid: "sweep-1",
        enabled: true,
        position: { x: 4, y: 5, z: 6 },
        neighbors: ["sweep-2"],
      },
      {
        id: "sweep-2",
        sid: "sweep-2",
        enabled: true,
        position: { x: 7, y: 5, z: 6 },
        neighbors: ["sweep-1"],
      },
    ];
  });
  const fixture = await adminFixture(page);
  const data = fixture.data;
  data.buildings[0].public_published = true;
  data.floors[0].public_published = true;
  data.scans[0].public_published = true;
  Object.assign(data.spaces[0], {
    public_published: true,
    published_name: "Private Office",
    description: "A published private office for focused work.",
    public_description: true,
    public_occupancy: true,
    published_status: "Available",
  });
  data.spaces.push(
    {
      id: "lab7",
      building_id: buildingId,
      floor_id: "level7",
      office_number: "L-31",
      name: "Owner internal laboratory label",
      published_name: "Culture Lab",
      type: "Wet laboratory",
      category: "Labs",
      public_published: true,
      description: "A published laboratory description.",
      public_description: true,
      published_status: "Available",
    },
    {
      id: "private7",
      building_id: buildingId,
      floor_id: "level7",
      office_number: "L-99",
      name: "Private tenant laboratory",
      type: "Wet laboratory",
      category: "Labs",
      public_published: false,
    },
  );
  data.room_viewpoints.push({
    ...data.room_viewpoints[0],
    id: "view-lab7",
    space_id: "lab7",
  });
  data.equipment.push(
    {
      id: "microscope7",
      building_id: buildingId,
      floor_id: "level7",
      scan_id: "scan7",
      model_id: "dAEG5d4UhFo",
      space_id: "lab7",
      name: "Approved Microscope",
      description: "The published microscope description.",
      review_status: "Approved",
      visible: true,
      public_published: true,
      viewpoint_model_id: "dAEG5d4UhFo",
      viewpoint_sweep_id: "sweep-1",
      viewpoint_rotation_x: 8,
      viewpoint_rotation_y: 60,
      position_x: 999,
      position_y: 888,
      position_z: 777,
    },
    {
      id: "centrifuge7",
      building_id: buildingId,
      floor_id: "level7",
      scan_id: "scan7",
      model_id: "dAEG5d4UhFo",
      space_id: "lab7",
      name: "Centrifuge needing a view",
      description: "Approved centrifuge information.",
      review_status: "Approved",
      visible: true,
      public_published: true,
      position_x: 999,
      position_y: 888,
      position_z: 777,
    },
  );
  const draft = originalDraft();
  const raw = JSON.stringify(draft);
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
    key: draftKey,
    value: raw,
  });
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", {
    name: "Guided tours",
    exact: true,
  });
  await expect(editor).toBeVisible();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await fixture.frame.evaluate((node) =>
    node.setAttribute("data-builder-retained", "true"),
  );
  return { ...fixture, editor, draft, raw };
}
async function builder(page: Page, bulk = false) {
  await page
    .getByRole("button", {
      name: bulk ? "Bulk add spaces" : "Add tour stop",
      exact: true,
    })
    .click();
  return page.getByRole("region", {
    name: bulk ? "Bulk add spaces" : "Tour stop builder",
    exact: true,
  });
}
async function review(panel: Locator) {
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
}
async function confirmRoom(panel: Locator) {
  await panel
    .getByRole("checkbox", {
      name: "I checked that the saved view is inside the room and suitable for this showcase.",
      exact: true,
    })
    .check();
}

test("add an existing laboratory with its saved view and preserve active stops, bin, and inventory", async ({
  page,
}) => {
  const { editor, frame, mutations, draft, raw, data } = await setup(page);
  const originalViews = structuredClone(data.room_viewpoints);
  const panel = await builder(page);
  await panel.getByRole("searchbox", { name: "Search rooms" }).fill("L-31");
  await panel.getByRole("radio", { name: /L-31.*Culture Lab/ }).check();
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    panel.getByRole("button", { name: /^360-Degree Room Showcase/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByLabel("Reveal angle (degrees)")).toHaveCount(0);
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    panel.getByText("Rotate 360° clockwise", { exact: true }),
  ).toBeVisible();
  await confirmRoom(panel);
  await panel.getByRole("button", { name: "Save Stop", exact: true }).click();
  await expect(panel).toHaveCount(0);
  const next = await saved(page);
  const stop = Object.values(next.stops).find(
    (item) => item.locationSource?.id === "lab7",
  )!;
  expect(stop.locationSource?.type).toBe("existing_space");
  expect(stop.roomId).toBe("lab7");
  expect(stop.locationReviewed).toBe(true);
  expect(stop.presentationType).toBe("room_360");
  expect(stop.viewpoint).toBeUndefined();
  expect(stop.cameraSequence?.points[0].viewpoint).toMatchObject({
    sweepId: "sweep-1",
    rotationX: 10,
    rotationY: 20,
    positionX: 4,
    positionY: 5,
    positionZ: 6,
  });
  expect(stop.cameraSequence?.points[0].rotation).toMatchObject({
    angle: 360,
    direction: 1,
    speed: 6,
  });
  expect(orderedDraftTourStops(next)).toHaveLength(4);
  expect(orderedDraftTourStops(next).slice(0, 3)).toEqual(
    orderedDraftTourStops(draft),
  );
  expect(next.deletedStops).toEqual(draft.deletedStops);
  expect(next.stops["welcome-cafe"]).toEqual(draft.stops["welcome-cafe"]);
  expect(
    await page.evaluate(
      (key) => localStorage.getItem(key + ":pre-location-sources-v1-backup"),
      draftKey,
    ),
  ).toBe(raw);
  expect(data.room_viewpoints).toEqual(originalViews);
  await expect(frame).toHaveCount(1);
  await expect(frame).toHaveAttribute("data-builder-retained", "true");
  expect(mutations).toEqual([]);
  await expect(
    editor.getByRole("button", { name: "Deleted bin (13)", exact: true }),
  ).toBeVisible();
});

test("bulk add selected published rooms and equipment with recommendations and missing-view warnings", async ({
  page,
}) => {
  const { frame, mutations, draft } = await setup(page);
  const panel = await builder(page, true);
  await expect(
    panel.getByText("Private tenant laboratory", { exact: false }),
  ).toHaveCount(0);
  await expect(
    panel.getByText("Owner internal laboratory label", { exact: false }),
  ).toHaveCount(0);
  await expect(
    panel.getByRole("checkbox", { name: /Unpublished spectrometer/ }),
  ).toHaveCount(0);
  await panel.getByRole("checkbox", { name: /L-30.*Private Office/ }).check();
  await panel.getByRole("checkbox", { name: /L-31.*Culture Lab/ }).check();
  await panel
    .getByRole("checkbox", { name: /Centrifuge needing a view/ })
    .check();
  await expect(panel.getByRole("status")).toHaveText("3 locations selected");
  await review(panel);
  await expect(
    panel.getByText(/1 selected location needs a viewing position/),
  ).toBeVisible();
  await panel
    .getByRole("button", { name: "Add selected draft stops", exact: true })
    .click();
  const next = await saved(page);
  const added = Object.values(next.stops).filter((stop) => stop.locationSource);
  expect(added).toHaveLength(3);
  expect(
    added.filter((stop) => stop.presentationType === "room_360"),
  ).toHaveLength(2);
  const equipment = added.find(
    (stop) => stop.locationSource?.id === "centrifuge7",
  )!;
  expect(equipment.presentationType).toBe("equipment_showcase");
  expect(equipment.cameraSequence?.points).toEqual([]);
  expect(equipment.locationReviewed).toBe(false);
  expect(next.deletedStops).toEqual(draft.deletedStops);
  expect(orderedDraftTourStops(next)).toHaveLength(6);
  await expect(frame).toHaveAttribute("data-builder-retained", "true");
  expect(mutations).toEqual([]);
});

test("equipment showcase reuses approved viewing positions and never treats marker coordinates as camera positions", async ({
  page,
}) => {
  const { frame, mutations } = await setup(page);
  const panel = await builder(page);
  await panel.getByRole("button", { name: /^Existing Equipment/ }).click();
  await panel.getByRole("checkbox", { name: /Approved Microscope/ }).check();
  await review(panel);
  await panel
    .getByRole("checkbox", {
      name: /I checked that the saved viewing positions/,
    })
    .check();
  await panel.getByRole("button", { name: "Save Stop", exact: true }).click();
  const next = await saved(page);
  const stop = Object.values(next.stops).find(
    (item) => item.locationSource?.id === "microscope7",
  )!;
  expect(stop.locationSource?.type).toBe("existing_equipment");
  expect(stop.presentationType).toBe("equipment_showcase");
  expect(stop.cameraSequence?.points).toHaveLength(1);
  expect(stop.cameraSequence?.points[0].viewpoint).toMatchObject({
    sweepId: "sweep-1",
    rotationX: 8,
    rotationY: 60,
  });
  expect(stop.cameraSequence?.points[0].viewpoint.positionX).not.toBe(999);
  expect(stop.cameraSequence?.points[0].rotation).toBeUndefined();
  await expect(frame).toHaveAttribute("data-builder-retained", "true");
  expect(mutations).toEqual([]);
  const stopId = Object.keys(next.stops).find(
    (id) => next.stops[id].locationSource?.id === "microscope7",
  )!;
  await page.goto(
    "/admin?guidedTourPreview=1&fullTourPreview=1&guidedTourAutoStart=1&guidedTourWithoutVoice=1&guidedTourStop=" +
      encodeURIComponent(stopId),
  );
  await expect(
    page.getByRole("dialog", {
      name: "Draft guided tour preview",
      exact: true,
    }),
  ).toHaveAttribute("data-phase", "completed");
  expect(
    await page.evaluate(() => (window as any).__testPose.rotation),
  ).toEqual({ x: 8, y: 60 });
  expect(
    await page.evaluate(() => (window as any).__testRelativeRotations),
  ).toEqual([]);
  await expect(frame).toHaveCount(1);
});

test("grouped equipment composes one draft track and preserves authored translations through selection changes", async ({
  page,
}) => {
  const { data, editor, frame, mutations } = await setup(page);
  Object.assign(
    data.equipment.find((item) => item.id === "centrifuge7")!,
    {
      viewpoint_model_id: "dAEG5d4UhFo",
      viewpoint_sweep_id: "sweep-1",
      viewpoint_rotation_x: 7,
      viewpoint_rotation_y: 100,
    },
  );
  data.equipment.push({
    ...data.equipment.find((item) => item.id === "microscope7")!,
    id: "scale7",
    name: "Scale requiring narration",
    description: "",
    viewpoint_rotation_y: 130,
  });
  await page.goto("/admin/guided-tours");
  await expect(editor).toBeVisible();
  await expect(frame).toHaveCount(1);
  await frame.evaluate((node) =>
    node.setAttribute("data-group-retained", "true"),
  );
  let panel = await builder(page);
  await panel.getByRole("button", { name: /^Existing Equipment/ }).click();
  await panel.getByRole("checkbox", { name: /Approved Microscope/ }).check();
  await panel
    .getByRole("checkbox", { name: /Centrifuge needing a view/ })
    .check();
  await review(panel);
  const script = panel.getByRole("textbox", {
    name: "Narration script",
    exact: true,
  });
  await expect(script).toHaveValue(
    "Approved Microscope\nThe published microscope description.\n\nCentrifuge needing a view\nApproved centrifuge information.",
  );
  await panel
    .getByRole("textbox", { name: "Tour stop title", exact: true })
    .fill("My equipment collection");
  await script.fill("My authored equipment story.");
  await panel
    .getByRole("combobox", { name: "Narration language", exact: true })
    .selectOption("es-US");
  await script.fill("Mi narración de los equipos.");
  await panel.getByRole("button", { name: "Back", exact: true }).click();
  await panel.getByRole("button", { name: /^Static Focus/ }).click();
  await expect(
    panel.getByText(/Static Focus plays only the first saved view/),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Back", exact: true }).click();
  await panel
    .getByRole("checkbox", { name: /Centrifuge needing a view/ })
    .uncheck();
  await panel
    .getByRole("checkbox", { name: /Centrifuge needing a view/ })
    .check();
  await panel
    .getByRole("checkbox", { name: /Scale requiring narration/ })
    .check();
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
  await panel.getByRole("button", { name: /^Equipment Showcase/ }).click();
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    panel.getByRole("textbox", { name: "Tour stop title", exact: true }),
  ).toHaveValue("My equipment collection");
  await expect(script).toHaveValue("Mi narración de los equipos.");
  await panel
    .getByRole("combobox", { name: "Narration language", exact: true })
    .selectOption("en-US");
  await expect(script).toHaveValue("My authored equipment story.");
  await expect(
    panel.getByText(
      /No approved inventory description for Scale requiring narration/,
    ),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Save Stop", exact: true }).click();
  let next = await saved(page);
  const id = Object.keys(next.stops).find(
    (id) => next.stops[id].locationSource?.equipmentIds?.length === 3,
  )!;
  expect(orderedDraftTourStops(next)).toHaveLength(4);
  expect(next.stops[id].scripts).toMatchObject({
    "en-US": "My authored equipment story.",
    "es-US": "Mi narración de los equipos.",
  });
  expect(next.stops[id].locationSource?.equipmentIds).toEqual([
    "microscope7",
    "centrifuge7",
    "scale7",
  ]);
  await editor
    .getByRole("button", { name: /^Location & presentation/ })
    .click();
  panel = page.getByRole("region", { name: "Tour stop builder", exact: true });
  await panel
    .getByRole("checkbox", { name: /Scale requiring narration/ })
    .uncheck();
  await review(panel);
  await expect(
    panel.getByRole("textbox", { name: "Narration script", exact: true }),
  ).toHaveValue("My authored equipment story.");
  await panel.getByRole("button", { name: "Save Stop", exact: true }).click();
  next = await saved(page);
  expect(next.stops[id].locationSource?.equipmentIds).toEqual([
    "microscope7",
    "centrifuge7",
  ]);
  expect(next.stops[id].scripts).toMatchObject({
    "en-US": "My authored equipment story.",
    "es-US": "Mi narración de los equipos.",
  });
  await expect(frame).toHaveAttribute("data-group-retained", "true");
  expect(mutations).toEqual([]);
});

test("a custom reception point captures in the same viewer and remains reusable outside inventory", async ({
  page,
}) => {
  const { editor, frame, mutations, data, draft } = await setup(page);
  const inventoryCounts = [
    data.spaces.length,
    data.equipment.length,
    data.markers.length,
  ];
  let panel = await builder(page);
  await panel
    .getByRole("button", { name: /^Custom Point of Interest/ })
    .click();
  await panel
    .getByRole("textbox", { name: "Point name", exact: true })
    .fill("Reception artwork");
  await panel
    .getByRole("textbox", { name: "Point description", exact: true })
    .fill("Welcome to the reception artwork.");
  await review(panel);
  await expect(
    panel.getByText("Panoramic Reveal", { exact: true }).first(),
  ).toBeVisible();
  await panel
    .getByRole("textbox", { name: "Narration script", exact: true })
    .fill("An authored reception story that differs from its description.");
  await panel
    .getByRole("combobox", { name: "Narration language", exact: true })
    .selectOption("es-US");
  await panel
    .getByRole("textbox", { name: "Narration script", exact: true })
    .fill("Una historia de recepción que debe conservarse.");
  await panel
    .getByRole("button", { name: "Save and Capture", exact: true })
    .click();
  const capture = page.getByRole("region", {
    name: "Capture guided tour viewpoint",
    exact: true,
  });
  await expect(capture).toBeVisible();
  await page.evaluate(() =>
    (window as any).__testCamera({ rotation: { x: 3, y: 95 } }),
  );
  await capture
    .getByRole("button", { name: "Capture Current Viewpoint", exact: true })
    .click();
  await expect(editor).toBeVisible();
  const next = await saved(page);
  const stop = Object.values(next.stops).find(
    (item) => item.locationSource?.type === "custom_poi",
  )!;
  const poi = next.pointsOfInterest?.[stop.locationSource!.id]!;
  expect(poi.title).toBe("Reception artwork");
  expect(poi.viewpoints).toHaveLength(1);
  expect(poi.viewpoints[0].viewpoint).toMatchObject({
    sweepId: "sweep-1",
    rotationX: 3,
    rotationY: 95,
  });
  expect(next.deletedStops).toEqual(draft.deletedStops);
  expect([
    data.spaces.length,
    data.equipment.length,
    data.markers.length,
  ]).toEqual(inventoryCounts);
  panel = await builder(page);
  await panel
    .getByRole("button", { name: /^Custom Point of Interest/ })
    .click();
  await expect(
    panel.getByRole("radio", { name: /Reception artwork/ }),
  ).toBeVisible();
  await panel
    .getByRole("button", { name: "Close tour stop builder", exact: true })
    .click();
  await expect(frame).toHaveAttribute("data-builder-retained", "true");
  const library = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    "connectlabs:tour-poi-library:11111111-1111-4111-8111-111111111111:" +
      buildingId +
      ":dAEG5d4UhFo",
  );
  expect(library[poi.id].viewpoints).toHaveLength(1);
  expect(library[poi.id].scripts).toMatchObject({
    "en-US": "An authored reception story that differs from its description.",
    "es-US": "Una historia de recepción que debe conservarse.",
  });
  // A separate isolated draft reuses the library without touching inventory.
  await page.evaluate(
    ({ key, value }) => localStorage.setItem(key, JSON.stringify(value)),
    { key: draftKey, value: originalDraft() },
  );
  await page.goto("/admin/guided-tours");
  panel = await builder(page);
  await panel
    .getByRole("button", { name: /^Custom Point of Interest/ })
    .click();
  await panel.getByRole("radio", { name: /Reception artwork/ }).check();
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
  await panel.getByRole("button", { name: /^Static Focus/ }).click();
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    panel.getByRole("textbox", { name: "Narration script", exact: true }),
  ).toHaveValue(
    "An authored reception story that differs from its description.",
  );
  await panel
    .getByRole("checkbox", {
      name: /I checked that the saved viewing positions/,
    })
    .check();
  await panel.getByRole("button", { name: "Save Stop", exact: true }).click();
  const reused = Object.values((await saved(page)).stops).find(
    (item) => item.locationSource?.type === "custom_poi",
  )!;
  expect(reused.locationSource?.id).toBe(poi.id);
  expect(reused.scripts).toMatchObject({
    "en-US": "An authored reception story that differs from its description.",
    "es-US": "Una historia de recepción que debe conservarse.",
  });
  expect(reused.cameraSequence?.points[0].viewpoint).toMatchObject({
    sweepId: "sweep-1",
    rotationX: 3,
    rotationY: 95,
  });
  await expect(capture).toHaveCount(0);
  expect(mutations).toEqual([]);
});

test("an interior tour override at another sweep leaves the original room viewpoint unchanged", async ({
  page,
}) => {
  const { editor, frame, mutations, data } = await setup(page);
  const original = structuredClone(
    data.room_viewpoints.find((view) => view.space_id === "room7"),
  );
  const panel = await builder(page);
  await panel.getByRole("radio", { name: /L-30.*Private Office/ }).check();
  await review(panel);
  await panel
    .getByRole("button", { name: "Capture tour-specific view", exact: true })
    .click();
  const capture = page.getByRole("region", {
    name: "Capture guided tour viewpoint",
    exact: true,
  });
  await expect(capture).toBeVisible();
  await page.evaluate(() => {
    (window as any).__testMoveToSweep({
      id: "sweep-2",
      sid: "sweep-2",
      enabled: true,
      position: { x: 7, y: 5, z: 6 },
      neighbors: ["sweep-1"],
    });
    (window as any).__testCamera({ rotation: { x: 4, y: 140 } });
  });
  await capture
    .getByRole("button", { name: "Capture Current Viewpoint", exact: true })
    .click();
  await expect(editor).toBeVisible();
  const next = await saved(page);
  const stop = Object.values(next.stops).find(
    (item) => item.locationSource?.id === "room7",
  )!;
  expect(stop.locationSource?.type).toBe("existing_space");
  expect(stop.viewpoint).toMatchObject({
    sweepId: "sweep-2",
    rotationY: 140,
    positionX: 7,
  });
  expect(stop.cameraSequence?.points[0].viewpoint.sweepId).toBe("sweep-2");
  expect(stop.locationReviewed).toBe(false);
  expect(
    data.room_viewpoints.find((view) => view.space_id === "room7"),
  ).toEqual(original);
  await expect(frame).toHaveAttribute("data-builder-retained", "true");
  expect(mutations).toEqual([]);
});

test("changing a saved room presentation preserves its source and invalidates review", async ({
  page,
}) => {
  const { editor, mutations } = await setup(page);
  let panel = await builder(page);
  await panel.getByRole("radio", { name: /L-30.*Private Office/ }).check();
  await review(panel);
  await confirmRoom(panel);
  await panel.getByRole("button", { name: "Save Stop", exact: true }).click();
  const before = await saved(page);
  const id = Object.keys(before.stops).find(
    (id) => before.stops[id].locationSource?.id === "room7",
  )!;
  await editor
    .getByRole("button", { name: /^Location & presentation/ })
    .click();
  panel = page.getByRole("region", { name: "Tour stop builder", exact: true });
  await expect(
    panel.getByRole("radio", { name: /L-30.*Private Office/ }),
  ).toBeChecked();
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
  await panel.getByRole("button", { name: /^Static Focus/ }).click();
  await expect(panel.getByLabel("Rotation direction")).toHaveCount(0);
  await panel.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    panel.getByRole("checkbox", {
      name: /I checked that the saved viewing positions/,
    }),
  ).not.toBeChecked();
  await panel.getByRole("button", { name: "Save Stop", exact: true }).click();
  const next = await saved(page);
  expect(next.stops[id].locationSource).toEqual(
    before.stops[id].locationSource,
  );
  expect(next.stops[id].presentationType).toBe("static_focus");
  expect(next.stops[id].locationReviewed).toBe(false);
  expect(next.stops[id].cameraSequence?.points[0].viewpoint).toEqual(
    before.stops[id].cameraSequence?.points[0].viewpoint,
  );
  expect(next.stops[id].cameraSequence?.points[0].rotation).toBeUndefined();
  expect(next.deletedStops).toEqual(before.deletedStops);
  expect(mutations).toEqual([]);
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
  { width: 2160, height: 3840 },
]) {
  test(
    "location builder supports actual selection and save at " +
      viewport.width +
      "px",
    async ({ page }) => {
      await page.setViewportSize(viewport);
      const { mutations } = await setup(page);
      const panel = await builder(page);
      await panel.getByRole("radio", { name: /L-30.*Private Office/ }).check();
      await review(panel);
      await confirmRoom(panel);
      await expect(
        panel.getByRole("button", { name: "Save Stop", exact: true }),
      ).toBeVisible();
      expect(
        await panel.evaluate(
          (node) => node.scrollWidth <= node.clientWidth + 1,
        ),
      ).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      await mkdir("artifacts/space-tour-builder", { recursive: true });
      await page.screenshot({
        path: "artifacts/space-tour-builder/editor-" + viewport.width + ".png",
      });
      await panel
        .getByRole("button", { name: "Save Stop", exact: true })
        .click();
      expect(
        Object.values((await saved(page)).stops).some(
          (stop) => stop.locationSource?.id === "room7",
        ),
      ).toBe(true);
      expect(mutations).toEqual([]);
    },
  );
}
