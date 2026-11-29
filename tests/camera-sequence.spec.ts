import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { adminFixture } from "./fixtures/admin";
import { mockConversationalVoices } from "./fixtures/speech";
import { DRAFT_TOUR_STOPS } from "../src/lib/draft-tour-content";
import { trashDraftStop } from "../src/lib/guided-tour-bin";
import type {
  GuidedTourDraft,
  CapturedTourViewpoint,
} from "../src/lib/guided-tour-draft";
import type {
  DraftCameraSequence,
  CameraSequencePoint,
} from "../src/lib/guided-camera-sequence";

const draftKey =
  "connectlabs:narrated-tour-draft:11111111-1111-4111-8111-111111111111:scan7:dAEG5d4UhFo";
const backupKey = `${draftKey}:pre-camera-sequence-v1-backup`;
const buildingId = "4db5f210-a003-4408-abfd-dfbf3beb94ad";
const sweeps = [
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
    position: { x: 6, y: 5, z: 6 },
    neighbors: ["sweep-1", "sweep-3"],
  },
  {
    id: "sweep-3",
    sid: "sweep-3",
    enabled: true,
    position: { x: 8, y: 5, z: 6 },
    neighbors: ["sweep-2"],
  },
];

function viewpoint(index = 0): CapturedTourViewpoint {
  const sweep = sweeps[index];
  return {
    buildingId,
    scanId: "scan7",
    modelId: "dAEG5d4UhFo",
    floorId: "level7",
    sweepId: sweep.id,
    rotationX: 10 + index,
    rotationY: 20 + index * 45,
    positionX: sweep.position.x,
    positionY: sweep.position.y,
    positionZ: sweep.position.z,
  };
}
function point(index = 0): CameraSequencePoint {
  return {
    id: `point-${index + 1}`,
    name: ["Entrance", "Seating Area", "Coffee Station"][index],
    viewpoint: viewpoint(index),
    reviewed: true,
    holdMs: 0,
    transition: "direct",
  };
}
function sequence(
  type: DraftCameraSequence["movementType"],
  points = [point()],
): DraftCameraSequence {
  return {
    version: 1,
    movementType: type,
    maxPoints: 8,
    points,
    actions: [],
    reviewed: true,
  };
}
function baseDraft(
  active = 3,
  cameraSequence?: DraftCameraSequence,
): GuidedTourDraft {
  let draft: GuidedTourDraft = {
    order: [],
    stops: {
      "welcome-cafe": {
        viewpoint: viewpoint(),
        locationReviewed: true,
        scripts: {
          "en-US": "One continuous narration across this entire stop.",
          "es-US": "Una narración continua para esta parada.",
        },
        audio: {
          "en-US": {
            storagePath: "preserved/voice.wav",
            durationMs: 12000,
            approved: true,
          },
        },
        ...(cameraSequence ? { cameraSequence } : {}),
      },
    },
    updatedAt: "2026-11-27T00:00:00.000Z",
  };
  for (const stop of DRAFT_TOUR_STOPS.slice(active))
    draft = trashDraftStop(draft, stop.id);
  return draft;
}
async function setup(page: Page, draft = baseDraft()) {
  await page.addInitScript((points) => {
    (window as any).__testSweeps = points;
  }, sweeps);
  const fixture = await adminFixture(page);
  fixture.data.floors[0].public_published = true;
  await page.evaluate(
    ({ key, value }) => localStorage.setItem(key, JSON.stringify(value)),
    { key: draftKey, value: draft },
  );
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", {
    name: "Guided tours",
    exact: true,
  });
  await expect(editor).toBeVisible();
  return { ...fixture, editor };
}
async function advanced(page: Page) {
  const editor = page.getByRole("dialog", {
    name: "Guided tours",
    exact: true,
  });
  await editor
    .getByRole("tab", { name: "Camera Sequence", exact: true })
    .click();
  const panel = editor.getByRole("region", {
    name: "Camera sequence setup",
    exact: true,
  });
  const enable = panel.getByRole("button", {
    name: "Enable advanced setup",
    exact: true,
  });
  if (await enable.count()) await enable.click();
  return { editor, panel };
}
async function heldSpeech(page: Page) {
  await mockConversationalVoices(page);
  await page.evaluate(() => {
    const voices = window.speechSynthesis.getVoices();
    window.speechSynthesis.getVoices = () => [
      ...voices,
      {
        name: "Monica",
        voiceURI: "monica",
        lang: "es-US",
        localService: true,
        default: false,
      } as SpeechSynthesisVoice,
    ];
    (window as any).__sequenceVoiceStarts = 0;
    window.speechSynthesis.speak = (utterance) => {
      (window as any).__sequenceVoiceStarts++;
      (window as any).__sequenceUtterance = utterance;
      utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
    };
    window.speechSynthesis.pause = () => {};
    window.speechSynthesis.resume = () => {};
    window.speechSynthesis.cancel = () => {};
  });
}
async function startPreview(page: Page) {
  const editor = page.getByRole("dialog", {
    name: "Guided tours",
    exact: true,
  });
  await heldSpeech(page);
  await page.clock.install();
  await editor.getByRole("button", { name: /^Preview full tour \(/ }).click();
  const player = page.getByRole("dialog", {
    name: "Draft guided tour preview",
    exact: true,
  });
  await player
    .getByRole("button", { name: "Start Guided Tour", exact: true })
    .click();
  await page.clock.runFor(1500);
  return player;
}
const turns = (page: Page) =>
  page.evaluate(() =>
    structuredClone((window as any).__testRelativeRotations),
  ) as Promise<{ horizontal: number; vertical: number; sweep: string }[]>;
const finishVoice = (page: Page) =>
  page.evaluate(() =>
    (window as any).__sequenceUtterance.onend(new Event("end")),
  );

test("advanced setup offers all six movement modes while Quick setup remains simple", async ({
  page,
}) => {
  const { editor, mutations } = await setup(page);
  const quick = editor.getByRole("region", {
    name: "Quick setup",
    exact: true,
  });
  await expect(quick.getByRole("spinbutton")).toHaveCount(0);
  await quick
    .getByRole("button", { name: "Customize Camera Sequence", exact: true })
    .click();
  const panel = editor.getByRole("region", {
    name: "Camera sequence setup",
    exact: true,
  });
  const movement = panel.getByRole("combobox", {
    name: "Movement type",
    exact: true,
  });
  await expect(movement.locator("option")).toHaveText([
    "Static Focus",
    "Panoramic Rotation",
    "Sequential Walkthrough",
    "Point-to-Point Showcase",
    "Cinematic Combination",
    "Custom Camera Sequence",
  ]);
  await movement.selectOption("static");
  await expect(
    panel.getByRole("spinbutton", { name: "Rotation angle", exact: true }),
  ).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Add Scan Point", exact: true }),
  ).toHaveCount(0);
  await movement.selectOption("panorama");
  await expect(
    panel.getByRole("spinbutton", { name: "Rotation angle", exact: true }),
  ).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Add Scan Point", exact: true }),
  ).toHaveCount(0);
  for (const mode of ["walkthrough", "showcase", "cinematic"] as const) {
    await movement.selectOption(mode);
    await expect(
      panel.getByRole("button", { name: "Add Scan Point", exact: true }),
    ).toBeVisible();
    await expect(
      panel.getByRole("checkbox", {
        name: "Rotate at this point",
        exact: true,
      }),
    ).toBeVisible();
  }
  await movement.selectOption("custom");
  await expect(
    panel.getByRole("combobox", { name: "New camera action", exact: true }),
  ).toBeVisible();
  await expect(
    panel
      .getByRole("list", { name: "Camera storyboard", exact: true })
      .getByRole("listitem"),
  ).not.toHaveCount(0);
  await panel
    .getByRole("combobox", { name: "New camera action", exact: true })
    .selectOption("hold");
  await panel
    .getByRole("button", { name: "Add camera action", exact: true })
    .click();
  await expect(
    panel.getByRole("spinbutton", {
      name: "Action hold (seconds)",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    editor.getByRole("button", { name: "Publish", exact: true }),
  ).toBeDisabled();
  expect(mutations).toEqual([]);
});

test("camera edits retain three active stops, thirteen deleted stops, and an exact draft backup", async ({
  page,
}) => {
  const original = baseDraft();
  const { editor, mutations } = await setup(page, original);
  await expect(
    editor
      .getByRole("list", { name: "Tour stops", exact: true })
      .getByRole("listitem"),
  ).toHaveCount(3);
  await expect(
    editor.getByRole("button", { name: "Deleted bin (13)", exact: true }),
  ).toBeVisible();
  const { panel } = await advanced(page);
  await panel
    .getByRole("combobox", { name: "Movement type", exact: true })
    .selectOption("static");
  await panel
    .getByRole("checkbox", {
      name: "I reviewed this camera sequence",
      exact: true,
    })
    .check();
  await editor.getByRole("button", { name: "Save changes" }).click();
  const backup = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) || "null"),
    backupKey,
  );
  expect(backup).toEqual(original);
  const downloadPromise = page.waitForEvent("download");
  await editor
    .getByRole("button", { name: "Export draft", exact: true })
    .click();
  const download = await downloadPromise;
  const file = await download.path();
  expect(file).toBeTruthy();
  const exported = JSON.parse(await readFile(file!, "utf8"));
  expect(exported.draft.deletedStops).toEqual(original.deletedStops);
  expect(exported.draft.removedStopIds).toEqual(original.removedStopIds);
  expect(exported.draft.stops["welcome-cafe"].scripts).toEqual(
    original.stops["welcome-cafe"].scripts,
  );
  expect(exported.draft.stops["welcome-cafe"].audio).toEqual(
    original.stops["welcome-cafe"].audio,
  );
  await page.reload();
  await expect(
    editor
      .getByRole("list", { name: "Tour stops", exact: true })
      .getByRole("listitem"),
  ).toHaveCount(3);
  await expect(
    editor.getByRole("button", { name: "Deleted bin (13)", exact: true }),
  ).toBeVisible();
  expect(mutations).toEqual([]);
});

test("three captured points can be renamed, reordered, replaced and reviewed without creating tour stops", async ({
  page,
}) => {
  const { editor, frame, mutations } = await setup(page);
  let { panel } = await advanced(page);
  await panel
    .getByRole("combobox", { name: "Movement type", exact: true })
    .selectOption("walkthrough");
  for (const index of [1, 2]) {
    await panel
      .getByRole("button", { name: "Add Scan Point", exact: true })
      .click();
    const capture = page.getByRole("region", {
      name: "Capture guided tour viewpoint",
      exact: true,
    });
    await expect(capture).toBeVisible();
    await page.evaluate(
      ({ sweep, rotation }) => {
        (window as any).__testMoveToSweep(sweep);
        (window as any).__testCamera({ rotation });
      },
      { sweep: sweeps[index], rotation: { x: 10 + index, y: 20 + index * 45 } },
    );
    await capture
      .getByRole("button", { name: "Capture Current View", exact: true })
      .click();
    panel = editor.getByRole("region", {
      name: "Camera sequence setup",
      exact: true,
    });
    await expect(
      editor.getByRole("tab", { name: "Camera Sequence", exact: true }),
    ).toHaveAttribute("aria-selected", "true");
    await panel
      .getByRole("button", { name: new RegExp(`^Point ${index + 1} —`) })
      .click();
    await panel
      .getByRole("textbox", { name: "Point name", exact: true })
      .fill(["Entrance", "Seating Area", "Coffee Station"][index]);
    await panel
      .getByRole("checkbox", { name: "Confirm Viewpoint", exact: true })
      .check();
  }
  await panel
    .getByRole("checkbox", {
      name: "I reviewed this camera sequence",
      exact: true,
    })
    .check();
  await editor.getByRole("button", { name: "Save changes" }).click();
  await expect(
    panel
      .getByRole("list", { name: "Camera scan points", exact: true })
      .getByRole("listitem"),
  ).toHaveCount(3);
  await expect(
    editor
      .getByRole("list", { name: "Tour stops", exact: true })
      .getByRole("listitem"),
  ).toHaveCount(3);
  await panel
    .getByRole("button", { name: "Move Coffee Station up", exact: true })
    .click();
  await expect(
    panel.getByRole("checkbox", {
      name: "I reviewed this camera sequence",
      exact: true,
    }),
  ).not.toBeChecked();
  await expect(
    panel
      .getByRole("list", { name: "Camera scan points", exact: true })
      .getByRole("listitem")
      .nth(1),
  ).toContainText("Coffee Station");
  await panel
    .getByRole("button", { name: "Replace View", exact: true })
    .click();
  const capture = page.getByRole("region", {
    name: "Capture guided tour viewpoint",
    exact: true,
  });
  await page.evaluate(() =>
    (window as any).__testCamera({ rotation: { x: 3, y: 175 } }),
  );
  await capture
    .getByRole("button", { name: "Capture Current View", exact: true })
    .click();
  panel = editor.getByRole("region", {
    name: "Camera sequence setup",
    exact: true,
  });
  await panel
    .getByRole("button", { name: /^Point 2 — Coffee Station/ })
    .click();
  await expect(
    panel.getByRole("checkbox", { name: "Confirm Viewpoint", exact: true }),
  ).not.toBeChecked();
  await panel
    .getByRole("checkbox", { name: "Confirm Viewpoint", exact: true })
    .check();
  await panel
    .getByRole("checkbox", {
      name: "I reviewed this camera sequence",
      exact: true,
    })
    .check();
  await editor.getByRole("button", { name: "Save changes" }).click();
  for (const [width, height, label] of [
    [1440, 900, "desktop"],
    [390, 844, "mobile"],
    [768, 1024, "tablet"],
    [1080, 1920, "kiosk"],
  ] as const) {
    await page.setViewportSize({ width, height });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    if (label === "mobile") {
      await panel
        .getByRole("spinbutton", {
          name: "Hold duration (seconds)",
          exact: true,
        })
        .fill("1.5");
      await expect(
        panel.getByRole("checkbox", {
          name: "I reviewed this camera sequence",
          exact: true,
        }),
      ).not.toBeChecked();
      await panel
        .getByRole("checkbox", {
          name: "I reviewed this camera sequence",
          exact: true,
        })
        .check();
      await editor.getByRole("button", { name: "Save changes" }).click();
    }
    await panel
      .getByRole("combobox", { name: "Movement type", exact: true })
      .scrollIntoViewIfNeeded();
    await expect(
      panel.getByRole("combobox", { name: "Movement type", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: `artifacts/camera-sequence/editor-${label}.png`,
      fullPage: true,
    });
  }
  const saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) || "null"),
    draftKey,
  );
  expect(saved.stops["welcome-cafe"].cameraSequence.points).toHaveLength(3);
  expect(
    saved.stops["welcome-cafe"].cameraSequence.points.map(
      (p: CameraSequencePoint) => p.name,
    ),
  ).toEqual(["Saved view", "Coffee Station", "Seating Area"]);
  expect(
    saved.stops["welcome-cafe"].cameraSequence.points[1].viewpoint,
  ).toMatchObject({ sweepId: "sweep-3", rotationX: 3, rotationY: 175 });
  await expect(frame).toHaveCount(1);
  expect(mutations).toEqual([]);
});

for (const [angle, direction] of [
  [0, 1],
  [90, 1],
  [110, -1],
  [270, 1],
  [360, 1],
] as const) {
  test(`one-point sequence rotates ${angle} degrees in its configured direction exactly once`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const first = point();
    first.viewpoint.rotationY = 179;
    first.rotation = {
      enabled: angle > 0,
      angle,
      direction,
      durationMs: 3000,
      speed: 20,
    };
    const plan = sequence(angle ? "panorama" : "static", [first]);
    const draft = baseDraft(1, plan);
    draft.stops["welcome-cafe"].viewpoint = first.viewpoint;
    const { frame, mutations } = await setup(page, draft);
    const player = await startPreview(page);
    await page.clock.runFor(30_000);
    const completed = await turns(page);
    expect(
      completed.reduce((sum, turn) => sum + turn.horizontal, 0),
    ).toBeCloseTo(angle * direction, 5);
    expect(
      completed.every(
        (turn) =>
          Math.sign(turn.horizontal) === direction &&
          Math.abs(turn.horizontal) <= 6 &&
          turn.vertical === 0,
      ),
    ).toBe(true);
    await page.clock.runFor(30_000);
    expect(await turns(page)).toHaveLength(completed.length);
    expect(
      await page.evaluate(() => (window as any).__sequenceVoiceStarts),
    ).toBe(1);
    await finishVoice(page);
    await page.clock.runFor(1000);
    await expect(player).toHaveAttribute("data-phase", "completed");
    expect(
      await page.evaluate(() => (window as any).__testMaxConcurrentRotations),
    ).toBeLessThanOrEqual(1);
    await expect(frame).toHaveCount(1);
    expect(mutations).toEqual([]);
  });
}

test("a multi-point stop keeps one narration track and waits for every point hold before advancing", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const points = [point(0), point(1), point(2)].map((item) => ({
    ...item,
    holdMs: 2500,
  }));
  const { mutations } = await setup(
    page,
    baseDraft(2, sequence("walkthrough", points)),
  );
  const player = await startPreview(page);
  await expect(player).toHaveAttribute("data-phase", "narrating");
  await finishVoice(page);
  await page.clock.runFor(500);
  await expect(player.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "1",
  );
  await page.clock.runFor(30_000);
  await expect(player).toHaveAttribute("data-phase", "pending-location");
  await expect(player.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "2",
  );
  const moves = await page.evaluate(() =>
    structuredClone((window as any).__testMoves),
  );
  expect(moves.some((move: { id: string }) => move.id === "sweep-2")).toBe(
    true,
  );
  expect(moves.some((move: { id: string }) => move.id === "sweep-3")).toBe(
    true,
  );
  expect(await page.evaluate(() => (window as any).__sequenceVoiceStarts)).toBe(
    1,
  );
  expect(await turns(page)).toEqual([]);
  expect(mutations).toEqual([]);
});

test("custom actions run the actual storyboard and pause or resume without repeating completed rotation", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const points = [point(), point(1), point(2)];
  const plan = sequence("custom", points);
  plan.actions = [
    {
      id: "arrive",
      type: "navigate",
      pointId: points[0].id,
      transition: "direct",
    },
    {
      id: "first-turn",
      type: "rotate",
      angle: 110,
      direction: 1,
      durationMs: 10000,
      speed: 11,
    },
    { id: "wait", type: "hold", durationMs: 500 },
    {
      id: "second-view",
      type: "navigate",
      pointId: points[1].id,
      transition: "direct",
    },
    {
      id: "second-turn",
      type: "rotate",
      angle: 90,
      direction: -1,
      durationMs: 3000,
      speed: 30,
    },
    {
      id: "third-view",
      type: "navigate",
      pointId: points[2].id,
      transition: "fade",
    },
    { id: "voice-end", type: "wait-narration" },
  ];
  const { mutations } = await setup(page, baseDraft(1, plan));
  const player = await startPreview(page);
  await page.clock.runFor(2000);
  const beforePause = await turns(page);
  expect(beforePause.length).toBeGreaterThan(0);
  await player.getByRole("button", { name: "Pause", exact: true }).click();
  await page.clock.runFor(1000);
  const settled = (await turns(page)).length;
  await page.clock.runFor(5000);
  expect(await turns(page)).toHaveLength(settled);
  await player
    .getByRole("button", { name: "Resume Guided Tour", exact: true })
    .click();
  await page.clock.runFor(60_000);
  const completed = await turns(page);
  expect(
    completed
      .filter((turn) => turn.sweep === "sweep-1")
      .reduce((sum, turn) => sum + turn.horizontal, 0),
  ).toBeCloseTo(110, 5);
  expect(
    completed
      .filter((turn) => turn.sweep === "sweep-2")
      .reduce((sum, turn) => sum + turn.horizontal, 0),
  ).toBeCloseTo(-90, 5);
  expect(await page.evaluate(() => (window as any).__sequenceVoiceStarts)).toBe(
    1,
  );
  await player
    .getByRole("combobox", { name: "Tour language", exact: true })
    .selectOption("es");
  await page.clock.runFor(30_000);
  expect(await turns(page)).toHaveLength(completed.length);
  const moves = await page.evaluate(() => (window as any).__testMoves.length);
  await expect(page.locator(".narrated-tour-player")).toHaveAttribute(
    "data-phase",
    "narrating",
  );
  await page
    .getByRole("button", { name: "Salir de la visita", exact: true })
    .click();
  await page.clock.runFor(60_000);
  expect(await turns(page)).toHaveLength(completed.length);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(
    moves,
  );
  expect(mutations).toEqual([]);
});

test("failed navigation can be retried without silently skipping or restarting narration", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const points = [point(), point(1), point(2)];
  const plan = sequence("showcase", points);
  const { mutations } = await setup(page, baseDraft(1, plan));
  await page.evaluate(() => {
    (window as any).__testFailTourMoveTo = "sweep-2";
  });
  const player = await startPreview(page);
  await page.clock.runFor(10_000);
  await expect(player).toHaveAttribute("data-phase", "error");
  await expect(
    player.getByRole("button", { name: "Retry Action", exact: true }),
  ).toBeVisible();
  await expect(
    player.getByRole("button", { name: "Skip Action", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.some(
        (move: { id: string }) => move.id === "sweep-3",
      ),
    ),
  ).toBe(false);
  await page.evaluate(() => {
    (window as any).__testFailTourMoveTo = false;
  });
  await player
    .getByRole("button", { name: "Retry Action", exact: true })
    .click();
  await page.clock.runFor(30_000);
  await expect(player).toHaveAttribute("data-phase", "narrating");
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.some(
        (move: { id: string }) => move.id === "sweep-2",
      ),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.some(
        (move: { id: string }) => move.id === "sweep-3",
      ),
    ),
  ).toBe(true);
  expect(await page.evaluate(() => (window as any).__sequenceVoiceStarts)).toBe(
    1,
  );
  await page.evaluate(() =>
    window.dispatchEvent(new CustomEvent("connectlabs:tour-interaction")),
  );
  await expect(player).toHaveAttribute("data-phase", "paused");
  const moves = await page.evaluate(() => (window as any).__testMoves.length);
  await page.clock.runFor(30_000);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(
    moves,
  );
  await player
    .getByRole("button", { name: "Resume Guided Tour", exact: true })
    .click();
  await finishVoice(page);
  await page.clock.runFor(1000);
  await expect(player).toHaveAttribute("data-phase", "completed");
  expect(mutations).toEqual([]);
});

test("unconfirmed captured points can be inspected without approving or changing the saved sequence", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const plan = sequence("walkthrough", [
    point(),
    point(1),
    { ...point(2), reviewed: false },
  ]);
  plan.reviewed = false;
  const original = baseDraft(1, plan);
  const { mutations } = await setup(page, original);
  const { panel } = await advanced(page);
  await panel
    .getByRole("button", { name: /^Point 3 — Coffee Station/ })
    .click();
  await expect(
    panel.getByRole("checkbox", { name: "Confirm Viewpoint", exact: true }),
  ).not.toBeChecked();
  await expect(
    panel.getByRole("button", { name: "Preview Complete Stop", exact: true }),
  ).toBeDisabled();
  await expect(
    panel.getByRole("button", { name: "Go to Point", exact: true }),
  ).toBeEnabled();
  await page.clock.install();
  await panel.getByRole("button", { name: "Go to Point", exact: true }).click();
  await expect(page).toHaveURL(/guidedTourPoint=point-3/);
  await expect(
    page.getByRole("dialog", {
      name: "Draft guided tour preview",
      exact: true,
    }),
  ).toBeVisible();
  await page.clock.runFor(30_000);
  expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
    "sweep-3",
  );
  const moves = await page.evaluate(() =>
    structuredClone((window as any).__testMoves),
  );
  expect(moves.every((move: { id: string }) => move.id === "sweep-3")).toBe(
    true,
  );
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) || "null"),
      draftKey,
    ),
  ).toEqual(original);
  expect(mutations).toEqual([]);
});

test("the selected storyboard action previews only its own viewpoint and movement", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const points = [point(), point(1), point(2)];
  const plan = sequence("custom", points);
  plan.actions = [
    {
      id: "first-view",
      type: "navigate",
      pointId: points[0].id,
      transition: "direct",
    },
    {
      id: "first-turn",
      type: "rotate",
      pointId: points[0].id,
      angle: 110,
      direction: 1,
      durationMs: 1000,
    },
    {
      id: "second-view",
      type: "navigate",
      pointId: points[1].id,
      transition: "direct",
    },
    {
      id: "selected-turn",
      type: "rotate",
      pointId: points[1].id,
      angle: 45,
      direction: -1,
      durationMs: 1000,
    },
    {
      id: "last-view",
      type: "navigate",
      pointId: points[2].id,
      transition: "direct",
    },
  ];
  const original = baseDraft(1, plan);
  const { mutations } = await setup(page, original);
  const { panel } = await advanced(page);
  await panel
    .getByRole("list", { name: "Camera storyboard", exact: true })
    .getByRole("button", { name: /^4\. Rotate camera/ })
    .click();
  await heldSpeech(page);
  await page.clock.install();
  await panel
    .getByRole("button", { name: "Preview Selected Action", exact: true })
    .click();
  await expect(page).toHaveURL(/guidedTourAction=selected-turn/);
  const player = page.getByRole("dialog", {
    name: "Draft guided tour preview",
    exact: true,
  });
  await player
    .getByRole("button", { name: "Start Guided Tour", exact: true })
    .click();
  await page.clock.runFor(30_000);
  const rotations = await turns(page);
  expect(
    rotations.every((turn) => turn.sweep === "sweep-2" && turn.horizontal < 0),
  ).toBe(true);
  expect(rotations.reduce((sum, turn) => sum + turn.horizontal, 0)).toBeCloseTo(
    -45,
    5,
  );
  const moves = await page.evaluate(() =>
    structuredClone((window as any).__testMoves),
  );
  expect(moves.every((move: { id: string }) => move.id === "sweep-2")).toBe(
    true,
  );
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) || "null"),
      draftKey,
    ),
  ).toEqual(original);
  expect(mutations).toEqual([]);
});

test("Skip Action deliberately bypasses failed travel without rotating at the wrong viewpoint", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const points = [point(), point(1), point(2)];
  const plan = sequence("custom", points);
  plan.actions = [
    {
      id: "first",
      type: "navigate",
      pointId: points[0].id,
      transition: "direct",
    },
    {
      id: "blocked",
      type: "navigate",
      pointId: points[1].id,
      transition: "direct",
    },
    {
      id: "blocked-turn",
      type: "rotate",
      pointId: points[1].id,
      angle: 90,
      direction: 1,
      durationMs: 1000,
    },
    {
      id: "last",
      type: "navigate",
      pointId: points[2].id,
      transition: "direct",
    },
  ];
  const { mutations } = await setup(page, baseDraft(1, plan));
  await page.evaluate(() => {
    (window as any).__testFailTourMoveTo = "sweep-2";
  });
  const player = await startPreview(page);
  await page.clock.runFor(10_000);
  await expect(player).toHaveAttribute("data-phase", "error");
  await player
    .getByRole("button", { name: "Skip Action", exact: true })
    .click();
  await page.clock.runFor(1000);
  await expect(player).toHaveAttribute("data-phase", "error");
  expect(await turns(page)).toEqual([]);
  await player
    .getByRole("button", { name: "Skip Action", exact: true })
    .click();
  await page.clock.runFor(15_000);
  expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
    "sweep-3",
  );
  expect(await turns(page)).toEqual([]);
  await finishVoice(page);
  await page.clock.runFor(1000);
  await expect(player).toHaveAttribute("data-phase", "completed");
  expect(mutations).toEqual([]);
});

test("connected smooth travel, direct cuts and fade transitions use real captured viewpoints", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const points = [point(), point(1), point(2)].map((item) => ({
    ...item,
    viewpoint: { ...item.viewpoint, rotationX: 10, rotationY: -90 },
  }));
  points[1].transition = "smooth";
  points[2].transition = "fade";
  const draft = baseDraft(1, sequence("showcase", points));
  draft.stops["welcome-cafe"].viewpoint = points[0].viewpoint;
  const { mutations } = await setup(page, draft);
  const player = await startPreview(page);
  await expect
    .poll(() => page.evaluate(() => (window as any).__sequenceVoiceStarts))
    .toBe(1);
  await page.clock.runFor(30_000);
  const moves = await page.evaluate(() =>
    structuredClone((window as any).__testMoves),
  );
  expect(
    moves.some(
      (move: { id: string; options?: { transition?: string } }) =>
        move.id === "sweep-1" && move.options?.transition === "instant",
    ),
  ).toBe(false);
  expect(
    await page.evaluate(() =>
      (window as any).__testRotations.some(
        (entry: { rotation: { x: number; y: number } }) =>
          entry.rotation.x === 10 && entry.rotation.y === -90,
      ),
    ),
  ).toBe(true);
  expect(
    moves.some(
      (move: { id: string; options?: { transition?: string } }) =>
        move.id === "sweep-2" && move.options?.transition === "fly",
    ),
    JSON.stringify(moves),
  ).toBe(true);
  expect(
    moves.some(
      (move: { id: string; options?: { transition?: string } }) =>
        move.id === "sweep-3" && move.options?.transition === "fadeout",
    ),
  ).toBe(true);
  expect(
    moves.every(
      (move: { id: string; options?: { position?: unknown } }) =>
        sweeps.some((sweep) => sweep.id === move.id) &&
        move.options?.position === undefined,
    ),
  ).toBe(true);
  expect(await page.evaluate(() => (window as any).__sequenceVoiceStarts)).toBe(
    1,
  );
  await finishVoice(page);
  await page.clock.runFor(1000);
  await expect(player).toHaveAttribute("data-phase", "completed");
  expect(mutations).toEqual([]);
});

test("smooth travel with no connected route discloses supported alternatives instead of inventing travel", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const points = [point(), { ...point(1), transition: "smooth" as const }];
  const { mutations } = await setup(
    page,
    baseDraft(1, sequence("walkthrough", points)),
  );
  await expect
    .poll(() => page.evaluate(() => typeof (window as any).__testMoveToSweep))
    .toBe("function");
  await page.evaluate((points) => {
    (window as any).__testSweeps = points.map((item) => ({
      ...item,
      neighbors: [],
    }));
    (window as any).__testMoveToSweep((window as any).__testSweeps[0]);
  }, sweeps);
  const player = await startPreview(page);
  await page.clock.runFor(10_000);
  await expect(player).toHaveAttribute("data-phase", "error");
  await expect(player.getByRole("alert")).toContainText(
    "Choose Direct or Fade",
  );
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.some(
        (move: { id: string }) => move.id === "sweep-2",
      ),
    ),
  ).toBe(false);
  expect(await turns(page)).toEqual([]);
  expect(mutations).toEqual([]);
});

test("a first navigation timestamp follows the selected recorded audio clock instead of jumping before narration", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const last = point(2);
  const plan = sequence("custom", [last]);
  plan.actions = [
    {
      id: "timed-arrival",
      type: "navigate",
      pointId: last.id,
      transition: "direct",
      sync: "timestamp",
      atMs: 5000,
    },
  ];
  const { editor, mutations } = await setup(page, baseDraft(1, plan));
  await page.route("**/__guided-tour-speech/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/status"))
      return route.fulfill({ json: { available: true } });
    if (path.endsWith("/synthesize"))
      return route.fulfill({
        json: {
          url: `/__guided-tour-speech/audio/${"1".repeat(64)}.mp3`,
          durationMs: 8000,
          captions: [
            {
              startMs: 0,
              endMs: 8000,
              text: "One continuous narration across this entire stop.",
            },
          ],
        },
      });
    return route.fulfill({ status: 404 });
  });
  await page.evaluate(() => {
    window.speechSynthesis.getVoices = () => [];
    Object.defineProperty(window, "Audio", {
      configurable: true,
      value: class extends EventTarget {
        src = "";
        preload = "";
        currentTime = 0;
        duration = 8;
        volume = 1;
        muted = false;
        paused = true;
        async play() {
          this.paused = false;
          (window as any).__sequenceAudio = this;
        }
        pause() {
          this.paused = true;
        }
        removeAttribute(name: string) {
          if (name === "src") this.src = "";
        }
        load() {}
      },
    });
  });
  await page.clock.install();
  await editor.getByRole("button", { name: /^Preview full tour \(/ }).click();
  const player = page.getByRole("dialog", {
    name: "Draft guided tour preview",
    exact: true,
  });
  await player
    .getByRole("button", { name: "Start Guided Tour", exact: true })
    .click();
  await page.clock.runFor(1000);
  await expect(player).toHaveAttribute("data-phase", "narrating");
  await page.clock.runFor(10_000);
  expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
    "sweep-1",
  );
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(0);
  await page.evaluate(() => {
    const audio = (window as any).__sequenceAudio;
    audio.currentTime = 4.9;
    audio.dispatchEvent(new Event("timeupdate"));
  });
  await page.clock.runFor(500);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(0);
  await page.evaluate(() => {
    const audio = (window as any).__sequenceAudio;
    audio.currentTime = 5.1;
    audio.dispatchEvent(new Event("timeupdate"));
  });
  await page.clock.runFor(2000);
  expect(await page.evaluate(() => (window as any).__testPose.sweep)).toBe(
    "sweep-3",
  );
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(1);
  await page.evaluate(() => {
    const audio = (window as any).__sequenceAudio;
    audio.currentTime = 8;
    audio.dispatchEvent(new Event("timeupdate"));
    audio.dispatchEvent(new Event("ended"));
  });
  await page.clock.runFor(1000);
  await expect(player).toHaveAttribute("data-phase", "completed");
  expect(mutations).toEqual([]);
});

test("Preview Current Point runs only the selected point rotation and hold without approving the saved sequence", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const points = [point(), point(1), point(2)].map((item, index) => ({
    ...item,
    reviewed: index !== 2,
    holdMs: index === 2 ? 500 : 0,
    rotation: {
      enabled: true,
      angle: [110, 90, 45][index],
      direction: (index === 2 ? -1 : 1) as 1 | -1,
      durationMs: 1000,
      speed: 30,
    },
  }));
  const plan = sequence("cinematic", points);
  plan.reviewed = false;
  const original = baseDraft(1, plan);
  const { mutations } = await setup(page, original);
  const { panel } = await advanced(page);
  await panel
    .getByRole("button", { name: /^Point 3 — Coffee Station/ })
    .click();
  await expect(
    panel.getByRole("checkbox", { name: "Confirm Viewpoint", exact: true }),
  ).not.toBeChecked();
  await expect(
    panel.getByRole("button", { name: "Preview Complete Stop", exact: true }),
  ).toBeDisabled();
  await heldSpeech(page);
  await page.clock.install();
  await panel
    .getByRole("button", { name: "Preview Current Point", exact: true })
    .click();
  await expect(page).toHaveURL(/guidedTourPoint=point-3/);
  const player = page.getByRole("dialog", {
    name: "Draft guided tour preview",
    exact: true,
  });
  await player
    .getByRole("button", { name: "Start Guided Tour", exact: true })
    .click();
  await page.clock.runFor(30_000);
  const rotations = await turns(page);
  expect(
    rotations.every((turn) => turn.sweep === "sweep-3" && turn.horizontal < 0),
  ).toBe(true);
  expect(rotations.reduce((sum, turn) => sum + turn.horizontal, 0)).toBeCloseTo(
    -45,
    5,
  );
  expect(
    await page.evaluate(() =>
      (window as any).__testMoves.every(
        (move: { id: string }) => move.id === "sweep-3",
      ),
    ),
  ).toBe(true);
  expect(await page.evaluate(() => (window as any).__testMoves.length)).toBe(1);
  expect(await page.evaluate(() => (window as any).__sequenceVoiceStarts)).toBe(
    1,
  );
  await expect(player).toHaveAttribute("data-phase", "narrating");
  await finishVoice(page);
  await page.clock.runFor(1000);
  await expect(player).toHaveAttribute("data-phase", "completed");
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) || "null"),
      draftKey,
    ),
  ).toEqual(original);
  expect(mutations).toEqual([]);
});
