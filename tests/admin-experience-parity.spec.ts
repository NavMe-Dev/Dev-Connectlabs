import { expect, test, type Page } from "@playwright/test";
import { adminFixture, owner } from "./fixtures/admin";
import { interfaceCatalogs } from "./fixtures/i18n";
import { mockConversationalVoices } from "./fixtures/speech";
import { DRAFT_TOUR_STOPS } from "../src/lib/draft-tour-content";

test("Guided Tours admin keeps draft edits local and publication locked", async ({
  page,
}) => {
  const { mutations, frame } = await adminFixture(page);
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(editor).toBeVisible();
  await expect(
    editor.getByRole("button", { name: "Publish", exact: true }),
  ).toBeDisabled();
  await editor
    .getByRole("button", { name: "Why is Publish unavailable?" })
    .click();
  await expect(
    editor.getByRole("region", { name: "Publishing requirements" }),
  ).toContainText("Approved production database migration");
  await editor.getByRole("tab", { name: "Narration" }).click();
  await editor
    .getByRole("textbox", { name: "Narration script" })
    .fill("Draft welcome for client review.");
  await expect(editor.getByRole("status")).toContainText("Unsaved changes");
  await expect(
    editor.getByRole("button", { name: "Save changes" }),
  ).toBeEnabled();
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).some((key) =>
        key.startsWith("connectlabs:narrated-tour-draft:"),
      ),
    ),
  ).toBe(false);
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(editor.getByRole("status")).toContainText("Draft saved");
  await expect(
    editor.getByRole("button", { name: "Save changes" }),
  ).toBeDisabled();
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).some((key) =>
        key.startsWith("connectlabs:narrated-tour-draft:"),
      ),
    ),
  ).toBe(true);
  expect(mutations).toEqual([]);
  await expect(frame).toHaveCount(1);
});

test("Guided Tour Studio exports and restores the saved device draft", async ({
  page,
}) => {
  const { mutations, frame } = await adminFixture(page);
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", { name: "Guided Tours" });
  await editor.getByRole("tab", { name: "Narration" }).click();
  const script = editor.getByRole("textbox", { name: "Narration script" });
  await script.fill("A saved draft for export and restore.");
  await editor.getByRole("button", { name: "Save changes" }).click();
  const downloadPromise = page.waitForEvent("download");
  await editor.getByRole("button", { name: "Export draft" }).click();
  const download = await downloadPromise;
  const exportedPath = await download.path();
  expect(exportedPath).toBeTruthy();
  await script.fill("A later edit that will be replaced.");
  await editor.getByRole("button", { name: "Save changes" }).click();
  page.once("dialog", (dialog) => void dialog.accept());
  await editor
    .getByLabel("Import guided tour draft file")
    .setInputFiles(exportedPath!);
  await expect(script).toHaveValue("A saved draft for export and restore.");
  await expect(editor.getByRole("status")).toContainText(
    "Imported draft saved on this device",
  );
  await expect(frame).toHaveCount(1);
  expect(mutations).toEqual([]);
});

test("Guided Tour Studio keeps the existing viewer in desktop and mobile layouts", async ({
  page,
}) => {
  const { frame, mutations } = await adminFixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(editor.getByRole("tab", { name: "Overview" })).toBeVisible();
  await expect(frame).toHaveCount(1);
  await page.screenshot({ path: "docs/guided-tour/studio-desktop-mock.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(editor.getByRole("tab", { name: "Overview" })).toBeVisible();
  await expect(
    editor.locator(".narrated-manager-width-control:visible"),
  ).toHaveCount(0);
  await editor.getByRole("tab", { name: "Narration" }).click();
  await expect(
    editor.getByRole("textbox", { name: "Narration script" }),
  ).toBeVisible();
  await page.screenshot({ path: "docs/guided-tour/studio-mobile-mock.png" });
  await expect(frame).toHaveCount(1);
  expect(mutations).toEqual([]);
});

test("Quick setup keeps one saved view while advanced camera sequences stay optional", async ({
  page,
}) => {
  const { frame, mutations } = await adminFixture(page);
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(
    editor
      .getByRole("list", { name: "Tour stops", exact: true })
      .getByRole("listitem"),
  ).toHaveCount(16);
  for (const [width, height, label] of [
    [1440, 900, "desktop"],
    [390, 844, "mobile"],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(
      editor.getByRole("tab", { name: "Camera Sequence", exact: true }),
    ).toBeVisible();
    await expect(
      editor.getByRole("tab", { name: "Camera", exact: true }),
    ).toHaveCount(0);
    await editor.getByRole("tab", { name: "Viewpoints", exact: true }).click();
    await expect(
      editor.getByRole("heading", { name: "Saved viewpoint", exact: true }),
    ).toBeVisible();
    await expect(
      editor.getByText(/Point B|opposite.side|110°|second scan point/i),
    ).toHaveCount(0);
    await expect(
      editor.getByRole("button", { name: /Capture Point [AB]|opposite.side/i }),
    ).toHaveCount(0);
    await expect(editor.getByRole("spinbutton")).toHaveCount(0);
    await expect(
      editor.getByRole("combobox", { name: /camera|rotation|preset/i }),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `artifacts/tour-single-view/viewpoint-${label}.png`,
      fullPage: true,
    });
  }
  await expect(frame).toHaveCount(1);
  expect(mutations).toEqual([]);
});

test("Guided Tour Studio previews only the selected stop", async ({ page }) => {
  const { frame, mutations } = await adminFixture(page);
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", { name: "Guided Tours" });
  await editor
    .getByRole("button", { name: "Preview Innovation Mural" })
    .click();
  const preview = page.getByRole("dialog", {
    name: "Draft guided tour preview",
  });
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("1 tour stops");
  await expect(frame).toHaveCount(1);
  expect(mutations).toEqual([]);
});

test("tour locations require an explicit room choice and camera review before preview navigation", async ({
  page,
}) => {
  const { data } = await adminFixture(page);
  data.floors[0].public_published = true;
  data.spaces[0].public_published = true;
  data.spaces[0].office_number = "C-3";
  await page.goto("/admin/guided-tours");
  let editor = page.getByRole("dialog", { name: "Guided Tours" });
  await editor.getByRole("tab", { name: "Viewpoints" }).click();
  const room = editor.getByRole("combobox", {
    name: "Use an existing room view",
  });
  await expect(room).toHaveValue("");
  await expect(editor).toContainText("Location confirmation pending");
  await room.selectOption("room7");
  await expect(editor).toContainText(
    "This stop already uses the C-3 room view as a candidate.",
  );
  const reviewName =
    "I checked that this panorama and camera direction show this tour stop";
  await expect(
    editor.getByRole("checkbox", { name: reviewName }),
  ).not.toBeChecked();
  await expect(
    editor.getByRole("combobox", { name: "Floor for a new viewpoint" }),
  ).toHaveCount(0);
  await expect(
    editor.getByRole("textbox", {
      name: "Audio description for accessibility",
    }),
  ).toHaveCount(0);
  await expect(
    editor.locator('.narrated-manager-editor input[type="file"]'),
  ).toHaveCount(0);
  await editor.getByRole("tab", { name: "Review" }).click();
  await editor.getByText("More options: description and accessibility").click();
  await expect(
    editor.getByRole("textbox", {
      name: "Audio description for accessibility",
    }),
  ).toBeVisible();
  await editor.getByRole("tab", { name: "Viewpoints" }).click();
  await editor
    .getByRole("button", { name: "Capture a different view" })
    .click();
  await expect(
    editor.getByRole("combobox", { name: "Floor for a new viewpoint" }),
  ).toBeVisible();
  await editor.getByRole("checkbox", { name: reviewName }).check();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await page.evaluate((key) => {
    const draft = JSON.parse(localStorage.getItem(key) || "null");
    draft.stops["welcome-cafe"] = {
      ...draft.stops["welcome-cafe"],
      oppositeViewpoint: {
        buildingId: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        scanId: "scan7",
        modelId: "dAEG5d4UhFo",
        floorId: "level7",
        sweepId: "sweep-legacy-opposite",
        rotationX: 0,
        rotationY: 170,
        positionX: 8,
        positionY: 5,
        positionZ: 6,
      },
      oppositeViewpointReviewed: true,
      camera: {
        preset: "two-point-cinematic",
        rotationX: 5,
        rotationY: 45,
        pointADegrees: 110,
        pointBDegrees: 110,
        direction: -1,
        cue: {
          atMs: 0,
          horizontalDegrees: -12,
          verticalDegrees: 2,
          speedDegreesPerSecond: 4,
        },
      },
    };
    localStorage.setItem(key, JSON.stringify(draft));
  }, guidedDraftStorageKey);
  await page.reload();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await editor.getByRole("tab", { name: "Viewpoints" }).click();
  await expect(
    editor.getByRole("checkbox", { name: reviewName }),
  ).toBeChecked();
  await expect(
    editor.getByRole("tab", { name: "Camera", exact: true }),
  ).toHaveCount(0);
  await expect(
    editor.getByRole("button", { name: /opposite-side|Capture Point B/ }),
  ).toHaveCount(0);
  await expect(
    editor.getByRole("spinbutton", { name: /degrees|rotation|zoom/i }),
  ).toHaveCount(0);
  await mockConversationalVoices(page);
  await page.evaluate(() => {
    window.speechSynthesis.speak = (utterance) => {
      (window as any).__tourNarrationText = utterance.text;
      utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
    };
  });
  await page.evaluate(() =>
    (window as any).__testCamera({ rotation: { x: 0, y: 0 } }),
  );
  await editor.getByRole("button", { name: "Preview full tour (16)" }).click();
  const preview = page.locator(".narrated-tour-player");
  await expect(preview).toContainText("16 tour stops · 1 mapped stops");
  await preview.getByRole("button", { name: "Start Guided Tour" }).click();
  await expect(preview).toHaveAttribute("data-phase", "narrating");
  await expect(preview.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "1",
  );
  await expect
    .poll(() => page.evaluate(() => (window as any).__testMoves.at(-1)))
    .toMatchObject({ id: "sweep-1", options: { rotation: { x: 10, y: 20 } } });
  await expect
    .poll(() => page.evaluate(() => (window as any).__tourNarrationText))
    .toContain("Welcome to Connect Labs");
  await preview
    .getByRole("combobox", { name: "Tour language" })
    .selectOption("es");
  await expect(preview).toHaveAttribute("lang", "es-US");
  await expect(preview.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "1",
  );
});

test("admin can restore edited draft stops from the Deleted bin or remove them permanently", async ({
  page,
}) => {
  const { data, mutations } = await adminFixture(page);
  data.buildings[0].public_published = true;
  data.floors[0].public_published = true;
  data.spaces[0].public_published = true;
  const originalRoomViews = structuredClone(data.room_viewpoints);
  await page.goto("/admin/guided-tours");
  let editor = page.getByRole("dialog", { name: "Guided Tours" });
  await editor
    .getByRole("combobox", { name: "Tour itinerary", exact: true })
    .selectOption("custom");
  await editor.getByRole("button", { name: "Create stop" }).click();
  const builder = page.getByRole("region", {
    name: "Tour stop builder",
    exact: true,
  });
  await builder.getByRole("radio", { name: /L-30/ }).check();
  await builder.getByRole("button", { name: "Continue", exact: true }).click();
  await builder.getByRole("button", { name: "Continue", exact: true }).click();
  await builder.getByRole("button", { name: "Save Stop", exact: true }).click();
  await expect(builder).toHaveCount(0);
  const stops = () =>
    editor.getByRole("list", { name: "Tour stops", exact: true });
  await expect(stops().getByRole("listitem")).toHaveCount(17);
  await editor.getByRole("tab", { name: "Narration" }).click();
  await editor.getByRole("textbox", { name: "Title" }).fill("Research stop");
  await editor
    .getByRole("textbox", { name: "Narration script" })
    .fill("This is a new research stop for client review.");
  await editor.getByRole("checkbox", { name: "Include in quick tour" }).check();
  await expect(
    editor.getByRole("button", { name: "Edit Research stop" }),
  ).toBeVisible();
  await expect(
    editor.getByRole("button", { name: /^Preview full tour/ }),
  ).toBeDisabled();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await page.reload();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await editor.getByRole("button", { name: "Edit Research stop" }).click();
  await editor.getByRole("tab", { name: "Narration" }).click();
  await expect(editor.getByRole("textbox", { name: "Title" })).toHaveValue(
    "Research stop",
  );
  await expect(
    editor.getByRole("checkbox", { name: "Include in quick tour" }),
  ).toBeChecked();
  await editor.getByRole("button", { name: "Delete stop" }).click();
  await expect(
    editor.getByText("Move this stop to the Deleted bin?", {
      exact: false,
    }),
  ).toBeVisible();
  await editor
    .getByRole("button", { name: "Move to Deleted bin", exact: true })
    .click();
  await expect(stops().getByRole("listitem")).toHaveCount(16);
  await expect(
    editor.getByRole("button", { name: "Deleted bin (1)", exact: true }),
  ).toBeVisible();
  await page.reload();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(stops().getByRole("listitem")).toHaveCount(16);
  await expect(
    editor.getByRole("button", { name: "Edit Research stop" }),
  ).toHaveCount(0);
  await editor
    .getByRole("combobox", { name: "Tour itinerary", exact: true })
    .selectOption("connect-labs-16");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await editor
    .getByRole("button", { name: "Deleted bin (1)", exact: true })
    .click();
  let bin = editor.getByRole("region", { name: "Deleted bin", exact: true });
  await expect(bin).toContainText("Research stop");
  await bin
    .getByRole("button", { name: "Restore Research stop", exact: true })
    .click();
  await expect(
    editor.getByRole("combobox", { name: "Tour itinerary", exact: true }),
  ).toHaveValue("connect-labs-16");
  await editor
    .getByRole("combobox", { name: "Tour itinerary", exact: true })
    .selectOption("custom");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(stops().getByRole("listitem")).toHaveCount(17);
  await editor.getByRole("button", { name: "Edit Research stop" }).click();
  await editor.getByRole("tab", { name: "Narration" }).click();
  await expect(
    editor.getByRole("textbox", { name: "Narration script" }),
  ).toHaveValue("This is a new research stop for client review.");
  await expect(
    editor.getByRole("checkbox", { name: "Include in quick tour" }),
  ).toBeChecked();
  await editor.getByRole("tab", { name: "Viewpoints" }).click();
  await expect(
    editor.getByRole("combobox", { name: "Use an existing room view" }),
  ).toHaveCount(0);
  const restoredDraft = await page.evaluate(() =>
    JSON.parse(
      localStorage.getItem(
        "connectlabs:narrated-tour-draft:11111111-1111-4111-8111-111111111111:scan7:dAEG5d4UhFo",
      ) || "{}",
    ),
  );
  const restoredSource = Object.values(restoredDraft.stops).find(
    (item: any) => item.titles?.["en-US"] === "Research stop",
  ) as any;
  expect(restoredSource.locationSource).toMatchObject({
    type: "existing_space",
    id: "room7",
  });
  expect(restoredSource.cameraSequence.points[0].viewpoint.sweepId).toBe(
    "sweep-1",
  );
  expect(data.room_viewpoints).toEqual(originalRoomViews);
  await expect(stops().getByRole("listitem").last()).toContainText(
    "Research stop",
  );
  await page.reload();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(stops().getByRole("listitem")).toHaveCount(17);
  await editor.getByRole("button", { name: "Edit Research stop" }).click();
  await editor.getByRole("button", { name: "Delete stop" }).click();
  await editor
    .getByRole("button", { name: "Move to Deleted bin", exact: true })
    .click();
  const binToggle = editor.getByRole("button", {
    name: "Deleted bin (1)",
    exact: true,
  });
  if ((await binToggle.getAttribute("aria-expanded")) !== "true")
    await binToggle.click();
  bin = editor.getByRole("region", { name: "Deleted bin", exact: true });
  await bin
    .getByRole("button", {
      name: "Permanently delete Research stop",
      exact: true,
    })
    .click();
  await bin.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    bin.getByRole("button", { name: "Restore Research stop", exact: true }),
  ).toBeVisible();
  await bin
    .getByRole("button", {
      name: "Permanently delete Research stop",
      exact: true,
    })
    .click();
  await bin
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await page.reload();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(stops().getByRole("listitem")).toHaveCount(16);
  await expect(
    editor.getByRole("button", { name: "Edit Research stop" }),
  ).toHaveCount(0);
  await editor
    .getByRole("button", { name: "Deleted bin (0)", exact: true })
    .click();
  await expect(
    editor.getByRole("button", { name: "Restore Research stop", exact: true }),
  ).toHaveCount(0);
  expect(mutations).toEqual([]);
});

test("admin can delete required itinerary stops and restore their original positions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1254, height: 939 });
  const { mutations } = await adminFixture(page);
  await page.goto("/admin/guided-tours");
  let editor = page.getByRole("dialog", { name: "Guided Tours" });
  const stops = () =>
    editor.getByRole("list", { name: "Tour stops", exact: true });
  await expect(
    editor.getByRole("combobox", { name: "Tour itinerary", exact: true }),
  ).toHaveValue("connect-labs-16");
  await editor
    .getByRole("button", { name: "Delete Innovation Mural", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Move to Deleted bin", exact: true })
    .click();
  await expect(stops().getByRole("listitem")).toHaveCount(15);
  await expect(
    editor.getByRole("button", { name: "Preview full tour (15)", exact: true }),
  ).toBeEnabled();
  await page.reload();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(stops().getByRole("listitem")).toHaveCount(15);
  await editor
    .getByRole("button", { name: "Deleted bin (1)", exact: true })
    .click();
  let bin = editor.getByRole("region", { name: "Deleted bin", exact: true });
  await page.screenshot({
    path: "artifacts/tour-bin/deleted-bin-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    bin.getByRole("button", { name: "Restore Innovation Mural", exact: true }),
  ).toBeVisible();
  await expect(
    bin.getByRole("button", {
      name: "Permanently delete Innovation Mural",
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "artifacts/tour-bin/deleted-bin-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1254, height: 939 });
  await bin
    .getByRole("button", { name: "Restore Innovation Mural", exact: true })
    .click();
  await expect(stops().getByRole("listitem")).toHaveCount(16);
  await expect(stops().getByRole("listitem").nth(2)).toContainText(
    "Innovation Mural",
  );
  await editor
    .getByRole("button", { name: "Delete Innovation Mural", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Move to Deleted bin", exact: true })
    .click();
  const toggle = editor.getByRole("button", {
    name: "Deleted bin (1)",
    exact: true,
  });
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
  bin = editor.getByRole("region", { name: "Deleted bin", exact: true });
  await bin
    .getByRole("button", {
      name: "Permanently delete Innovation Mural",
      exact: true,
    })
    .click();
  await bin
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await bin.getByRole("button", { name: "Back to tour", exact: true }).click();
  await editor
    .getByRole("combobox", { name: "Tour itinerary", exact: true })
    .selectOption("custom");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(stops().getByRole("listitem")).toHaveCount(15);
  await page.reload();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(
    editor.getByRole("button", { name: "Edit Innovation Mural", exact: true }),
  ).toHaveCount(0);
  expect(mutations).toEqual([]);
});

test("admin can restore a deleted tour and permanently delete it from the bin", async ({
  page,
}) => {
  const { mutations } = await adminFixture(page);
  await page.goto("/admin/guided-tours");
  let editor = page.getByRole("dialog", { name: "Guided Tours" });
  await editor.getByRole("tab", { name: "Narration" }).click();
  await editor
    .getByRole("textbox", { name: "Narration script" })
    .fill("Saved welcome to restore with the complete tour.");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await editor
    .getByRole("button", { name: "Delete tour", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Move tour to Deleted bin", exact: true })
    .click();
  await expect(
    editor.getByRole("region", { name: "Deleted bin", exact: true }),
  ).toBeVisible();
  await expect(
    editor.getByRole("button", { name: /^Preview full tour/ }),
  ).toBeDisabled();
  await page.reload();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  const binToggle = editor.getByRole("button", {
    name: "Deleted bin (1)",
    exact: true,
  });
  if ((await binToggle.getAttribute("aria-expanded")) !== "true")
    await binToggle.click();
  let bin = editor.getByRole("region", { name: "Deleted bin", exact: true });
  await expect(bin).toContainText("Connect Labs tour");
  await bin.getByRole("button", { name: "Restore tour", exact: true }).click();
  await expect(
    editor
      .getByRole("list", { name: "Tour stops", exact: true })
      .getByRole("listitem"),
  ).toHaveCount(16);
  await editor.getByRole("tab", { name: "Narration" }).click();
  await expect(
    editor.getByRole("textbox", { name: "Narration script" }),
  ).toHaveValue("Saved welcome to restore with the complete tour.");
  await editor
    .getByRole("button", { name: "Delete tour", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Move tour to Deleted bin", exact: true })
    .click();
  bin = editor.getByRole("region", { name: "Deleted bin", exact: true });
  await bin
    .getByRole("button", { name: "Permanently delete tour", exact: true })
    .click();
  await bin
    .getByRole("button", { name: "Delete permanently", exact: true })
    .click();
  await page.reload();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(
    editor.getByRole("heading", { name: "No active tour", exact: true }),
  ).toBeVisible();
  await editor
    .getByRole("button", { name: "Deleted bin (0)", exact: true })
    .click();
  await expect(
    editor.getByRole("button", { name: "Restore tour", exact: true }),
  ).toHaveCount(0);
  await editor
    .getByRole("button", { name: "Deleted bin (0)", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Create tour", exact: true })
    .click();
  await expect(
    editor
      .getByRole("list", { name: "Tour stops", exact: true })
      .getByRole("listitem"),
  ).toHaveCount(0);
  await expect(
    editor.getByRole("button", { name: "Create stop", exact: true }),
  ).toBeVisible();
  expect(mutations).toEqual([]);
});

test("failed browser storage keeps a tour stop available instead of reporting deletion", async ({
  page,
}) => {
  const { mutations } = await adminFixture(page);
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", { name: "Guided Tours" });
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("connectlabs:narrated-tour-draft:")) {
        throw new DOMException("Storage full", "QuotaExceededError");
      }
      return write.call(this, key, value);
    };
  });
  await editor
    .getByRole("button", { name: "Delete Innovation Mural", exact: true })
    .click();
  await editor
    .getByRole("button", { name: "Move to Deleted bin", exact: true })
    .click();
  await expect(editor.getByRole("status")).toContainText(
    "Local draft could not be saved",
  );
  await expect(
    editor
      .getByRole("list", { name: "Tour stops", exact: true })
      .getByRole("listitem"),
  ).toHaveCount(16);
  await expect(
    editor.getByRole("button", { name: "Deleted bin (0)", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    editor.getByRole("button", { name: "Edit Innovation Mural", exact: true }),
  ).toBeVisible();
  expect(mutations).toEqual([]);
});

test("restoring adjacent deleted stops preserves the route after appending a new stop", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1254, height: 939 });
  const { data, mutations } = await adminFixture(page);
  data.buildings[0].public_published = true;
  data.floors[0].public_published = true;
  data.spaces[0].public_published = true;
  await page.goto("/admin/guided-tours");
  let editor = page.getByRole("dialog", { name: "Guided Tours" });
  const stops = () =>
    editor.getByRole("list", { name: "Tour stops", exact: true });
  await expect(stops().getByRole("listitem")).toHaveCount(16);
  await page.screenshot({
    path: "artifacts/tour-bin/tour-editor-desktop.png",
    fullPage: true,
  });
  await editor
    .getByRole("combobox", { name: "Tour itinerary", exact: true })
    .selectOption("custom");
  await editor.getByRole("button", { name: "Save changes" }).click();
  for (const title of ["Welcome to Connect Labs", "Connect Labs Cafe"]) {
    await editor
      .getByRole("button", { name: `Delete ${title}`, exact: true })
      .click();
    await editor
      .getByRole("button", { name: "Move to Deleted bin", exact: true })
      .click();
  }
  await expect(stops().getByRole("listitem")).toHaveCount(14);
  await editor
    .getByRole("button", { name: "Create stop", exact: true })
    .click();
  const builder = page.getByRole("region", {
    name: "Tour stop builder",
    exact: true,
  });
  await builder.getByRole("radio", { name: /L-30/ }).check();
  await builder.getByRole("button", { name: "Continue", exact: true }).click();
  await builder.getByRole("button", { name: "Continue", exact: true }).click();
  await builder.getByRole("button", { name: "Save Stop", exact: true }).click();
  await expect(builder).toHaveCount(0);
  await editor.getByRole("tab", { name: "Narration", exact: true }).click();
  await editor
    .getByRole("textbox", { name: "Title", exact: true })
    .fill("Appended research stop");
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(stops().getByRole("listitem")).toHaveCount(15);
  for (const [title, remaining] of [
    ["Connect Labs Cafe", 2],
    ["Welcome to Connect Labs", 1],
  ] as const) {
    await editor
      .getByRole("button", { name: `Deleted bin (${remaining})`, exact: true })
      .click();
    await editor
      .getByRole("region", { name: "Deleted bin", exact: true })
      .getByRole("button", { name: `Restore ${title}`, exact: true })
      .click();
  }
  await expect(stops().getByRole("listitem")).toHaveCount(17);
  await expect(stops().getByRole("listitem").nth(0)).toContainText(
    "Welcome to Connect Labs",
  );
  await expect(stops().getByRole("listitem").nth(1)).toContainText(
    "Connect Labs Cafe",
  );
  await expect(stops().getByRole("listitem").last()).toContainText(
    "Appended research stop",
  );
  await page.reload();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(stops().getByRole("listitem")).toHaveCount(17);
  await expect(stops().getByRole("listitem").nth(0)).toContainText(
    "Welcome to Connect Labs",
  );
  await expect(stops().getByRole("listitem").nth(1)).toContainText(
    "Connect Labs Cafe",
  );
  await expect(stops().getByRole("listitem").last()).toContainText(
    "Appended research stop",
  );
  expect(mutations).toEqual([]);
});

test("admin preview opens the complete saved tour directly", async ({
  page,
}) => {
  const { data } = await adminFixture(page);
  data.floors[0].public_published = true;
  data.spaces[0].public_published = true;
  data.spaces[0].office_number = "C-3";
  await page.evaluate(() => {
    localStorage.setItem(
      "connectlabs:narrated-tour-draft:11111111-1111-4111-8111-111111111111:scan7:dAEG5d4UhFo",
      JSON.stringify({
        order: ["closing", "mural", "welcome-cafe"],
        deletedStopIds: ["welcome-cafe", "mural"],
        customStops: {
          "custom:legacy": {
            id: "custom:legacy",
            title: "Old custom stop",
            scripts: { "en-US": "Legacy custom content." },
          },
        },
        stops: {},
        updatedAt: "2026-11-25T00:00:00.000Z",
      }),
    );
  });
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(
    editor.getByRole("combobox", { name: "Tour itinerary", exact: true }),
  ).toHaveValue("connect-labs-16");
  await expect(
    editor
      .getByRole("list", { name: "Tour stops", exact: true })
      .getByRole("listitem"),
  ).toHaveCount(16);
  await expect(
    editor.getByRole("button", { name: "Edit Old custom stop", exact: true }),
  ).toHaveCount(0);
  await expect(
    editor.getByRole("button", { name: /^1\. Welcome to Connect Labs/ }),
  ).toBeVisible();
  await expect(
    editor.getByRole("button", { name: "Preview full tour (16)" }),
  ).toBeEnabled();
  await editor.getByRole("button", { name: "Preview full tour (16)" }).click();
  const preview = page.getByRole("dialog", {
    name: "Draft guided tour preview",
  });
  await expect(preview).toBeVisible();
  await expect(
    preview.getByRole("combobox", { name: "Tour mode" }),
  ).toHaveCount(0);
  await expect(preview).toContainText("16 tour stops · 0 mapped stops");
});

test("admin captures an unmapped tour viewpoint from the existing SDK", async ({
  page,
}) => {
  const { data, mutations, frame } = await adminFixture(page);
  data.floors[0].public_published = true;
  await page.goto("/admin/guided-tours");
  let editor = page.getByRole("dialog", { name: "Guided Tours" });
  await editor.getByRole("button", { name: "Edit Innovation Mural" }).click();
  await editor.getByRole("tab", { name: "Viewpoints" }).click();
  await editor
    .getByRole("combobox", { name: "Floor for a new viewpoint" })
    .selectOption("level7");
  await editor
    .getByRole("button", { name: "Capture current Matterport view" })
    .click();
  const capture = page.getByRole("region", {
    name: "Capture guided tour viewpoint",
  });
  await expect(capture).toBeVisible();
  await capture
    .getByRole("button", { name: "Capture Current Viewpoint" })
    .click();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { name: "Edit Innovation Mural" }).click();
  await editor.getByRole("tab", { name: "Viewpoints" }).click();
  await expect(editor).toContainText("Viewpoint captured");
  await editor
    .getByRole("checkbox", {
      name: "I checked that this panorama and camera direction show this tour stop",
    })
    .check();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(frame).toHaveCount(1);
  await mockConversationalVoices(page);
  await page.evaluate(() => {
    window.speechSynthesis.speak = (utterance) => {
      window.setTimeout(() => {
        utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
        window.setTimeout(
          () => utterance.onend?.(new Event("end") as SpeechSynthesisEvent),
          30,
        );
      }, 30);
    };
  });
  await editor.getByRole("button", { name: "Preview full tour (16)" }).click();
  const preview = page.getByRole("dialog", {
    name: "Draft guided tour preview",
  });
  await expect(
    preview.getByRole("combobox", { name: "Tour mode" }),
  ).toHaveCount(0);
  await expect(preview).toContainText("16 tour stops · 1 mapped stops");
  await preview.getByRole("button", { name: "Start Guided Tour" }).click();
  await expect(preview).toHaveAttribute("data-phase", "pending-location");
  await preview.getByRole("button", { name: "Next stop", exact: true }).click();
  await expect(preview.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "2",
  );
  await preview.getByRole("button", { name: "Next stop", exact: true }).click();
  await expect(preview.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "3",
  );
  await preview.getByRole("button", { name: "Next stop", exact: true }).click();
  await expect(preview.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "4",
  );
  await expect(preview).toHaveAttribute("data-phase", "pending-location");
  await expect(frame).toHaveCount(1);
  expect(mutations).toEqual([]);
});

const guidedDraftStorageKey =
  "connectlabs:narrated-tour-draft:11111111-1111-4111-8111-111111111111:scan7:dAEG5d4UhFo";

test("quick setup saves reviewed views and continues without reopening the editor", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { data, mutations } = await adminFixture(page);
  data.floors[0].public_published = true;
  await page.goto("/admin/guided-tours");
  let editor = page.getByRole("dialog", { name: "Guided Tours" });
  await editor.getByRole("tab", { name: "Narration", exact: true }).click();
  await editor
    .getByRole("textbox", { name: "Narration script", exact: true })
    .fill("Welcome narration saved by quick setup.");
  await editor.getByRole("tab", { name: "Quick setup", exact: true }).click();
  expect(
    await editor
      .getByRole("tablist", { name: "Stop editor", exact: true })
      .evaluate((element) => element.getBoundingClientRect().height),
  ).toBeGreaterThanOrEqual(38);
  expect(
    await editor
      .getByRole("tab", { name: "Quick setup", exact: true })
      .evaluate((element) => element.getBoundingClientRect().height),
  ).toBeGreaterThanOrEqual(30);
  await page.screenshot({
    path: "artifacts/tour-quick-setup/editor-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "artifacts/tour-quick-setup/editor-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await editor
    .getByRole("region", { name: "Quick setup", exact: true })
    .getByRole("button", { name: "Start quick setup", exact: true })
    .click();
  const capture = page.getByRole("region", {
    name: "Capture guided tour viewpoint",
  });
  await expect(capture).toContainText("Welcome to Connect Labs");
  await page.screenshot({
    path: "artifacts/tour-quick-setup/capture-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    capture.getByRole("button", { name: "Save view & next", exact: true }),
  ).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "artifacts/tour-quick-setup/capture-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() =>
    (window as any).__testCamera({ rotation: { x: 12, y: 34 } }),
  );
  await capture
    .getByRole("button", { name: "Save view & next", exact: true })
    .click();
  await expect(capture).toContainText("Connect Labs Cafe");
  await expect(editor).toHaveCount(0);
  let saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) || "null"),
    guidedDraftStorageKey,
  );
  expect(saved.stops["welcome-cafe"]).toMatchObject({
    locationReviewed: true,
    scripts: { "en-US": "Welcome narration saved by quick setup." },
    viewpoint: {
      floorId: "level7",
      sweepId: "sweep-1",
      rotationX: 12,
      rotationY: 34,
      positionX: 4,
      positionY: 5,
      positionZ: 6,
    },
  });
  await page.evaluate(() =>
    (window as any).__testCamera({ rotation: { x: 5, y: 68 } }),
  );
  await capture
    .getByRole("button", { name: "Save view & next", exact: true })
    .click();
  await expect(capture).toContainText("Innovation Mural");
  await capture
    .getByRole("button", { name: "Finish setup", exact: true })
    .click();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(editor).toContainText("2 locations reviewed");
  await expect(
    editor.getByRole("heading", { name: "Innovation Mural", exact: true }),
  ).toBeVisible();
  await page.reload();
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(editor).toContainText("2 locations reviewed");
  await editor
    .getByRole("region", { name: "Quick setup", exact: true })
    .getByRole("button", { name: "Continue quick setup", exact: true })
    .click();
  await expect(capture).toContainText("Innovation Mural");
  saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) || "null"),
    guidedDraftStorageKey,
  );
  expect(saved.stops["connect-labs-cafe"]).toMatchObject({
    locationReviewed: true,
    viewpoint: { rotationX: 5, rotationY: 68, floorId: "level7" },
  });
  expect(mutations).toEqual([]);
});

test("a narrated stop makes one forward pass and holds without repeating after pause or language changes", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const { data, mutations } = await adminFixture(page);
  data.floors[0].public_published = true;
  await page.evaluate(
    ({ key, ids }) => {
      const viewpoint = {
        buildingId: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
        scanId: "scan7",
        modelId: "dAEG5d4UhFo",
        floorId: "level7",
        sweepId: "sweep-1",
        rotationX: 10,
        rotationY: 20,
        positionX: 4,
        positionY: 5,
        positionZ: 6,
      };
      localStorage.setItem(
        key,
        JSON.stringify({
          order: [],
          removedStopIds: ids.filter((id) => id !== "welcome-cafe"),
          stops: {
            "welcome-cafe": {
              viewpoint,
              locationReviewed: true,
              oppositeViewpoint: {
                ...viewpoint,
                sweepId: "sweep-legacy-opposite",
                rotationY: 160,
                positionX: 8,
              },
              oppositeViewpointReviewed: true,
              camera: {
                preset: "two-point-cinematic",
                direction: -1,
                pointADegrees: 110,
                pointBDegrees: 110,
              },
            },
          },
          updatedAt: "2026-11-27T00:00:00.000Z",
        }),
      );
    },
    {
      key: guidedDraftStorageKey,
      ids: DRAFT_TOUR_STOPS.map((stop) => stop.id),
    },
  );
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", { name: "Guided Tours" });
  await mockConversationalVoices(page);
  await page.evaluate(() => {
    window.speechSynthesis.speak = (utterance) => {
      utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
    };
    window.speechSynthesis.pause = () => {};
    window.speechSynthesis.resume = () => {};
    window.speechSynthesis.cancel = () => {};
  });
  await page.clock.install();
  await editor
    .getByRole("button", { name: "Preview full tour (1)", exact: true })
    .click();
  const preview = page.getByRole("dialog", {
    name: "Draft guided tour preview",
  });
  await preview
    .getByRole("button", { name: "Start Guided Tour", exact: true })
    .click();
  await page.clock.runFor(1_200);
  await expect(preview).toHaveAttribute("data-phase", "narrating");
  await page.clock.runFor(6_000);
  const readTurns = () =>
    page.evaluate(() =>
      structuredClone((window as any).__testRelativeRotations),
    ) as Promise<{ horizontal: number; vertical: number; sweep: string }[]>;
  const initial = await readTurns();
  const initialDegrees = initial.reduce(
    (sum, turn) => sum + turn.horizontal,
    0,
  );
  expect(initialDegrees).toBeGreaterThan(0);
  expect(initialDegrees).toBeLessThan(300);
  await preview.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(preview).toHaveAttribute("data-phase", "paused");
  const paused = (await readTurns()).length;
  await page.clock.runFor(8_000);
  expect(await readTurns()).toHaveLength(paused);
  await preview
    .getByRole("button", { name: "Resume Guided Tour", exact: true })
    .click();
  await page.clock.runFor(120_000);
  const completed = await readTurns();
  expect(
    completed.every(
      (turn) =>
        turn.horizontal > 0 &&
        turn.horizontal <= 6 &&
        turn.vertical === 0 &&
        turn.sweep === "sweep-1",
    ),
  ).toBe(true);
  expect(completed.reduce((sum, turn) => sum + turn.horizontal, 0)).toBeCloseTo(
    300,
    5,
  );
  const moves = await page.evaluate(() => (window as any).__testMoves.length);
  await preview
    .getByRole("combobox", { name: "Tour language", exact: true })
    .selectOption("es");
  await page.clock.runFor(120_000);
  expect(await readTurns()).toHaveLength(completed.length);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(
    moves,
  );
  expect(
    await page.evaluate(() =>
      (window as any).__testZoom.filter((call: any) => call.kind === "tour"),
    ),
  ).toEqual([]);
  expect(
    await page.evaluate(() => (window as any).__testMaxConcurrentRotations),
  ).toBe(1);
  expect(mutations).toEqual([]);
});

test("quick setup skips deleted and reviewed stops while retaining authored settings", async ({
  page,
}) => {
  const { data, mutations } = await adminFixture(page);
  data.floors[0].public_published = true;
  const viewpoint = {
    buildingId: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
    scanId: "scan7",
    modelId: "dAEG5d4UhFo",
    floorId: "level7",
    sweepId: "sweep-1",
    rotationX: 10,
    rotationY: 20,
    positionX: 4,
    positionY: 5,
    positionZ: 6,
  };
  const oppositeViewpoint = {
    ...viewpoint,
    sweepId: "sweep-2",
    positionX: 8,
    rotationY: 170,
  };
  const camera = {
    preset: "storytelling-focus",
    pointADegrees: 80,
    rotationDurationMs: 12000,
    finalHoldMs: 500,
  };
  await page.evaluate(
    ({ key, ids, viewpoint, oppositeViewpoint, camera }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          order: [],
          stops: Object.fromEntries(
            ids.map((id) => [
              id,
              id === "mural"
                ? {
                    locationReviewed: false,
                    oppositeViewpoint,
                    camera,
                    scripts: { "en-US": "Keep my authored mural narration." },
                  }
                : { locationReviewed: true, viewpoint },
            ]),
          ),
          removedStopIds: ["connect-labs-cafe"],
          updatedAt: "2026-11-27T00:00:00.000Z",
        }),
      );
    },
    {
      key: guidedDraftStorageKey,
      ids: DRAFT_TOUR_STOPS.map((stop) => stop.id),
      viewpoint,
      oppositeViewpoint,
      camera,
    },
  );
  await page.goto("/admin/guided-tours");
  let editor = page.getByRole("dialog", { name: "Guided Tours" });
  await editor
    .getByRole("region", { name: "Quick setup", exact: true })
    .getByRole("button", { name: "Continue quick setup", exact: true })
    .click();
  const capture = page.getByRole("region", {
    name: "Capture guided tour viewpoint",
  });
  await expect(capture).toContainText("Innovation Mural");
  await capture
    .getByRole("button", { name: "Save view & next", exact: true })
    .click();
  await expect(capture).toHaveCount(0);
  editor = page.getByRole("dialog", { name: "Guided Tours" });
  await expect(editor).toContainText("15 locations reviewed");
  const saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) || "null"),
    guidedDraftStorageKey,
  );
  expect(saved.stops.mural).toMatchObject({
    locationReviewed: true,
    camera,
    oppositeViewpoint,
    scripts: { "en-US": "Keep my authored mural narration." },
  });
  expect(saved.removedStopIds).toEqual(["connect-labs-cafe"]);
  expect(mutations).toEqual([]);
});

test("quick setup does not advance when the browser cannot save a captured view", async ({
  page,
}) => {
  const { data, mutations } = await adminFixture(page);
  data.floors[0].public_published = true;
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", { name: "Guided Tours" });
  await editor
    .getByRole("region", { name: "Quick setup", exact: true })
    .getByRole("button", { name: "Start quick setup", exact: true })
    .click();
  await page.evaluate(() => {
    (window as any).__failQuickSave = true;
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (
        (window as any).__failQuickSave &&
        key.startsWith("connectlabs:narrated-tour-draft:")
      )
        throw new DOMException("Browser storage full", "QuotaExceededError");
      return write.call(this, key, value);
    };
  });
  const capture = page.getByRole("region", {
    name: "Capture guided tour viewpoint",
  });
  await capture
    .getByRole("button", { name: "Save view & next", exact: true })
    .click();
  await expect(capture.getByRole("alert")).toContainText(/storage|save|quota/i);
  await expect(capture).toContainText("Welcome to Connect Labs");
  let saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) || "null"),
    guidedDraftStorageKey,
  );
  expect(saved?.stops?.["welcome-cafe"]?.locationReviewed).not.toBe(true);
  await page.evaluate(() => ((window as any).__failQuickSave = false));
  await capture
    .getByRole("button", { name: "Save view & next", exact: true })
    .click();
  await expect(capture).toContainText("Connect Labs Cafe");
  saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) || "null"),
    guidedDraftStorageKey,
  );
  expect(saved.stops["welcome-cafe"].locationReviewed).toBe(true);
  expect(mutations).toEqual([]);
});

test("quick setup asks for the floor when a scan has multiple published floors", async ({
  page,
}) => {
  const { data, mutations } = await adminFixture(page);
  data.floors.forEach((floor) => (floor.public_published = true));
  data.scan_floors.push({
    scan_id: "scan7",
    floor_id: "level8",
    building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
  });
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", { name: "Guided Tours" });
  const quickSetup = editor.getByRole("region", {
    name: "Quick setup",
    exact: true,
  });
  const start = quickSetup.getByRole("button", {
    name: "Start quick setup",
    exact: true,
  });
  await expect(start).toBeDisabled();
  await quickSetup
    .getByRole("combobox", { name: "Quick setup floor", exact: true })
    .selectOption("level8");
  await start.click();
  const capture = page.getByRole("region", {
    name: "Capture guided tour viewpoint",
  });
  await capture
    .getByRole("button", { name: "Save view & next", exact: true })
    .click();
  await expect(capture).toContainText("Connect Labs Cafe");
  const saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) || "null"),
    guidedDraftStorageKey,
  );
  expect(saved.stops["welcome-cafe"].viewpoint.floorId).toBe("level8");
  expect(mutations).toEqual([]);
});

async function openViewerTools(page: Page) {
  const handle = page.getByRole("button", {
    name: "Open viewer tools",
    exact: true,
  });
  if (await handle.isVisible()) await handle.click();
}

async function openAdminHome(page: Page) {
  await page
    .getByRole("button", { name: /^Admin: Profile and account$/ })
    .click();
  const account = page.getByRole("dialog", {
    name: "ConnectLabs account",
    exact: true,
  });
  await account.getByRole("button", { name: /^Home/ }).click();
}

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`admin uses the Experience shell while preserving editing and the viewer at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const { frame, mutations } = await adminFixture(page);
    await expect(page.locator(".reception-home")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Edit spaces", exact: true }),
    ).toBeVisible();
    const header = page.locator(".admin-experience > .experience-header");
    await expect(header).toBeVisible();
    await expect(
      header.getByRole("button", { name: "Replay Intro", exact: true }),
    ).toBeVisible();
    await expect(
      header.getByRole("button", { name: "Edit spaces", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Ask Craig", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("group", { name: "Navigation and zoom", exact: true }),
    ).toHaveCount(0);
    if (viewport.width > 900) {
      const viewControls = await page
        .getByRole("navigation", { name: "Workspace view", exact: true })
        .boundingBox();
      expect(viewControls).not.toBeNull();
      expect(viewControls!.x + viewControls!.width / 2).toBeGreaterThan(
        viewport.width / 2,
      );
    }
    await page.screenshot({
      path: `/tmp/admin-parity-experience-shell-${viewport.width}.png`,
    });
    const viewSwitcher = page.getByRole("navigation", {
      name: "Workspace view",
      exact: true,
    });
    await viewSwitcher
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    const discovery = page.locator(".admin-experience-discovery");
    await expect(discovery).toBeVisible();
    await expect(
      discovery.getByRole("textbox", {
        name: "Search room, space or company",
        exact: true,
      }),
    ).toHaveAttribute(
      "placeholder",
      "Search spaces, companies, amenities or equipment",
    );
    if (viewport.width > 900) {
      const discoveryBox = await discovery.boundingBox();
      const switcherBox = await viewSwitcher.boundingBox();
      expect(discoveryBox).not.toBeNull();
      expect(switcherBox).not.toBeNull();
      expect(discoveryBox!.x).toBeGreaterThan(viewport.width / 2);
      expect(switcherBox!.x + switcherBox!.width).toBeLessThanOrEqual(
        discoveryBox!.x,
      );
      const firstCardBox = await discovery
        .locator(".spaces-navigator-list > li[data-space-id]")
        .first()
        .boundingBox();
      expect(firstCardBox).not.toBeNull();
      expect(
        discoveryBox!.y +
          discoveryBox!.height -
          (firstCardBox!.y + firstCardBox!.height),
      ).toBeLessThan(30);
      if (viewport.width >= 1920)
        expect(
          await discovery
            .locator(".spaces-navigator-list")
            .evaluate(
              (element) =>
                getComputedStyle(element).gridTemplateColumns.split(" ").length,
            ),
        ).toBe(2);
    } else await expect(viewSwitcher).toBeHidden();
    await page.screenshot({
      path: `/tmp/admin-parity-search-${viewport.width}.png`,
    });
    await discovery
      .getByRole("button", { name: "Close Spaces", exact: true })
      .click();
    await openAdminHome(page);
    const home = page.locator(".reception-home");
    await expect(home).toBeVisible();
    await page.screenshot({
      path: `/tmp/admin-parity-home-${viewport.width}.png`,
    });
    if (viewport.width < 900) {
      const available = await home
        .getByRole("button", { name: "View Available Spaces", exact: true })
        .boundingBox();
      const contact = await home
        .getByRole("button", { name: "Ask Craig", exact: true })
        .boundingBox();
      expect(available).not.toBeNull();
      expect(contact).not.toBeNull();
      expect(
        available!.x < contact!.x + contact!.width &&
          available!.x + available!.width > contact!.x &&
          available!.y < contact!.y + contact!.height &&
          available!.y + available!.height > contact!.y,
      ).toBe(false);
    }
    await home
      .getByRole("button", { name: "View Available Spaces", exact: true })
      .click();
    await expect(home).toHaveCount(0);
    const navigator = page.locator("#spaces-navigator");
    await expect(navigator).toBeVisible();
    await expect(
      navigator.getByRole("combobox", {
        name: "Occupancy status",
        exact: true,
      }),
    ).toHaveValue("Available");
    await expect(
      navigator.getByRole("button", {
        name: /^Go to (room|space) L-30 · Available$/,
      }),
    ).toBeVisible();
    await navigator
      .getByRole("button", { name: "Close Spaces", exact: true })
      .click();
    await openAdminHome(page);
    await home
      .getByRole("button", { name: "Explore the Space", exact: true })
      .click();
    await expect(home).toHaveCount(0);
    await page
      .getByRole("button", { name: "Replay Intro", exact: true })
      .click();
    const intro = page.locator(".cinematic-arrival");
    await expect(intro).toBeVisible();
    await intro
      .getByRole("button", { name: "Skip Intro", exact: true })
      .click();
    await expect(intro).toHaveCount(0);
    await page
      .getByRole("button", { name: "Replay Intro", exact: true })
      .click();
    await intro
      .getByRole("button", { name: "Reduce motion", exact: true })
      .click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-a11y-motion",
      "true",
    );
    await expect(intro).toHaveAttribute("data-playback-requested", "false");
    await expect(intro).toHaveAttribute("data-scene", "complete");
    await intro
      .getByRole("button", { name: "Explore the 3D Space", exact: true })
      .click();
    await expect(intro).toHaveCount(0);
    await expect(frame).toHaveAttribute("data-admin-retained", "true");
    await expect(
      page.getByRole("button", { name: "Edit spaces", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(mutations).toEqual([]);
  });

  test(`admin footer remains usable in the drawing and native floorplan at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const { frame, mutations } = await adminFixture(page);
    const footer = page.locator(".experience-shared-footer");
    await openViewerTools(page);
    await expect(footer.locator(".viewer-control-dock")).toBeVisible();
    await footer
      .getByRole("button", { name: "View Floor Plan", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => (window as any).__testModes))
      .toContain("mode.floorplan");
    await expect(page.locator(".blueprint-canvas")).toBeHidden();
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const drawing = page.locator(".blueprint-canvas");
    await expect(drawing).toBeVisible();
    if (viewport.width > 900) {
      const toolbar = page.locator(".blueprint-tools");
      const switcher = toolbar.getByRole("navigation", {
        name: "Workspace view",
        exact: true,
      });
      await expect
        .poll(async () => {
          const toolbarBox = await toolbar.boundingBox();
          const switcherBox = await switcher.boundingBox();
          return toolbarBox && switcherBox
            ? toolbarBox.x +
                toolbarBox.width -
                (switcherBox.x + switcherBox.width)
            : Infinity;
        })
        .toBeLessThan(32);
      await switcher
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
      const discovery = page.locator(".admin-experience-discovery");
      await expect(discovery).toBeVisible();
      await expect
        .poll(async () => {
          const toolbarBox = await toolbar.boundingBox();
          const discoveryBox = await discovery.boundingBox();
          return toolbarBox && discoveryBox
            ? discoveryBox.y - (toolbarBox.y + toolbarBox.height)
            : -Infinity;
        })
        .toBeGreaterThanOrEqual(8);
      await expect(discovery).toHaveCSS("opacity", "1");
      await page.screenshot({
        path: `/tmp/admin-parity-2d-search-${viewport.width}.png`,
      });
      await discovery
        .getByRole("button", { name: "Close Spaces", exact: true })
        .click();
    } else {
      const switcher = page
        .locator(".blueprint-tools")
        .getByRole("navigation", { name: "Workspace view", exact: true });
      await switcher
        .getByRole("button", { name: "Search spaces", exact: true })
        .click();
      const discovery = page.locator(".admin-experience-discovery");
      await expect(discovery).toBeVisible();
      await discovery
        .getByRole("button", { name: "Close Spaces", exact: true })
        .click();
      await page.getByRole("button", { name: "Fit plan", exact: true }).click();
    }
    await expect(page.locator(".admin-experience-discovery")).toBeHidden();
    await page.screenshot({
      path: `/tmp/admin-parity-drawing-${viewport.width}.png`,
    });
    await openViewerTools(page);
    await expect(footer.locator(".viewer-control-dock")).toBeVisible();
    if (viewport.width > 900) {
      const navigation = page.getByRole("group", {
        name: "Navigation and zoom",
        exact: true,
      });
      await expect(navigation).toBeVisible();
      const viewBox = await drawing.getAttribute("viewBox");
      await navigation
        .getByRole("button", { name: "Zoom in", exact: true })
        .click();
      await expect(drawing).not.toHaveAttribute("viewBox", viewBox!);
      const zoomed = await drawing.getAttribute("viewBox");
      await navigation
        .getByRole("button", { name: "Move right", exact: true })
        .click();
      await expect(drawing).not.toHaveAttribute("viewBox", zoomed!);
    }
    await footer
      .getByRole("button", { name: "Accessibility", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "Accessibility Center", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await openViewerTools(page);
    await footer
      .getByRole("button", { name: "Guided tours", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: "Guided tours", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await openViewerTools(page);
    await footer
      .getByRole("button", { name: "Walkthrough", exact: true })
      .click();
    await expect(drawing).toBeHidden();
    await expect(frame).toHaveAttribute("data-admin-retained", "true");
    await expect(frame).toBeVisible();
    await expect(
      page.getByRole("group", { name: "Navigation and zoom", exact: true }),
    ).toHaveCount(0);
    expect(mutations).toEqual([]);
  });
}

for (const search of [
  { query: "Z81", label: "Z-81", kind: "room" },
  { query: "PARITY-8", label: "Unpublished spectrometer", kind: "equipment" },
]) {
  test(`admin global search selects unpublished ${search.kind} on another scan`, async ({
    page,
  }) => {
    const { mutations } = await adminFixture(page);
    await page
      .getByRole("button", { name: "Search spaces", exact: true })
      .click();
    await page
      .getByRole("textbox", {
        name: "Search room, space or company",
        exact: true,
      })
      .fill(search.query);
    const results = page.locator(".global-search-results");
    await expect(results).toContainText(search.label);
    await results
      .locator(
        search.kind === "room"
          ? ".global-search-space"
          : ".global-search-result:not(.global-search-space)",
      )
      .filter({ hasText: search.label })
      .click();
    await expect(page.locator(".viewer-frame > iframe")).toHaveAttribute(
      "src",
      /m=msie3zFeryv/,
    );
    await expect
      .poll(() =>
        page.evaluate(
          (id) => localStorage.getItem(`connectlabs-scan-${id}`),
          owner.id,
        ),
      )
      .toBe("scan8");
    expect(mutations).toEqual([]);
  });
}

test("Admin search fills the discovery panel with a full floor of results", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const { data, mutations } = await adminFixture(page);
  for (let index = 1; index < 75; index++)
    data.spaces.push({
      id: `additional-room-${index}`,
      building_id: "4db5f210-a003-4408-abfd-dfbf3beb94ad",
      floor_id: "level7",
      office_number: `L-${index}`,
      name: index === 5 ? "Economic Development" : `Room ${index}`,
      type: "Private office",
      category: "Offices",
      status: index === 5 ? "Occupied" : "Available",
      area_sf: index === 5 ? 124 : undefined,
      public_published: false,
    });
  await page.reload();
  await expect(page.getByTestId("matterport-connection")).toHaveText(
    "SDK connected",
  );
  await page.getByRole("button", { name: "Search spaces" }).click();
  const panel = page.locator(".admin-experience-discovery");
  const results = panel.locator(".spaces-navigator-content");
  const cards = results.locator(".spaces-navigator-list > li[data-space-id]");
  await expect(cards).toHaveCount(75);
  await expect
    .poll(async () => {
      const panelBox = await panel.boundingBox();
      const resultBox = await results.boundingBox();
      return panelBox && resultBox
        ? panelBox.y + panelBox.height - (resultBox.y + resultBox.height)
        : Infinity;
    })
    .toBeLessThan(30);
  expect(
    await results.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    ),
  ).toBe(true);
  await cards.last().scrollIntoViewIfNeeded();
  await expect(cards.last()).toBeInViewport();
  await panel
    .getByRole("button", { name: "Close Spaces", exact: true })
    .click();
  await page.getByRole("button", { name: "2D", exact: true }).click();
  const toolbar = page.locator(".blueprint-tools");
  await toolbar
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await expect(cards).toHaveCount(75);
  await expect(panel).toHaveCSS("opacity", "1");
  await expect
    .poll(() => results.evaluate((element) => element.scrollTop))
    .toBe(0);
  const longRoomRow = cards
    .filter({ hasText: "Economic Development" })
    .locator(".compact-space-row");
  await expect
    .poll(() =>
      longRoomRow.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(1);
  await expect
    .poll(async () => {
      const toolbarBox = await toolbar.boundingBox();
      const panelBox = await panel.boundingBox();
      return toolbarBox && panelBox
        ? panelBox.y - (toolbarBox.y + toolbarBox.height)
        : -Infinity;
    })
    .toBeGreaterThanOrEqual(8);
  await expect
    .poll(async () => {
      const panelBox = await panel.boundingBox();
      const resultBox = await results.boundingBox();
      return panelBox && resultBox
        ? panelBox.y + panelBox.height - (resultBox.y + resultBox.height)
        : Infinity;
    })
    .toBeLessThan(30);
  expect(mutations).toEqual([]);
});

test("admin room views and language changes keep the same editable model", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { frame, mutations } = await adminFixture(page);
  await page
    .getByRole("button", { name: "Search spaces", exact: true })
    .click();
  await page
    .getByRole("button", { name: /^Go to (room|space) L-30 · Available$/ })
    .click();
  await page.getByRole("button", { name: "Close Spaces", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as any).__testRelativeRotations.length),
    )
    .toBeGreaterThan(0);
  const stopAnimation = page.getByRole("button", {
    name: "Stop animation",
    exact: true,
  });
  if (await stopAnimation.isVisible()) await stopAnimation.click();
  const roomViews = page.getByRole("group", {
    name: "Room views",
    exact: true,
  });
  await expect(roomViews).toBeVisible();
  await roomViews
    .getByRole("button", { name: "Room views", exact: true })
    .click();
  await roomViews
    .getByRole("button", { name: "Look left", exact: true })
    .click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as any).__testRelativeRotations.at(-1)?.horizontal,
      ),
    )
    .toBe(-90);
  await roomViews
    .getByRole("button", { name: "Room views", exact: true })
    .click();
  await roomViews
    .getByRole("button", { name: "Saved view", exact: true })
    .click();
  const languages = page.locator(".language-selector select");
  await languages.selectOption("ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("button", {
      name: interfaceCatalogs.ar["Replay Intro"],
      exact: true,
    }),
  ).toBeVisible();
  await expect(frame).toHaveAttribute("data-admin-retained", "true");
  await languages.selectOption("en");
  await expect(
    page.getByRole("button", { name: "Edit spaces", exact: true }),
  ).toBeVisible();
  expect(mutations).toEqual([]);
});
