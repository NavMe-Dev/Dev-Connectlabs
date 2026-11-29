import { expect, test, type Page } from "@playwright/test";
import { adminFixture } from "./fixtures/admin";
import { mockConversationalVoices } from "./fixtures/speech";
import { DRAFT_TOUR_STOPS } from "../src/lib/draft-tour-content";
import { trashDraftStop } from "../src/lib/guided-tour-bin";
import type { GuidedTourDraft } from "../src/lib/guided-tour-draft";

const key =
  "connectlabs:narrated-tour-draft:11111111-1111-4111-8111-111111111111:scan7:dAEG5d4UhFo";
async function setup(page: Page) {
  const view = {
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
  let draft: GuidedTourDraft = {
    order: [],
    updatedAt: "2026-11-27T00:00:00.000Z",
    stops: {
      "welcome-cafe": {
        viewpoint: view,
        locationReviewed: true,
        scripts: { "en-US": "One continuous explanation of two paintings." },
        cameraSequence: {
          version: 1,
          movementType: "showcase",
          maxPoints: 8,
          actions: [],
          reviewed: true,
          subjectCueTimingsRequired: true,
          points: [
            {
              id: "painting-1",
              name: "Painting one",
              viewpoint: view,
              reviewed: true,
              holdMs: 0,
              transition: "direct",
            },
            {
              id: "painting-2",
              name: "Painting two",
              viewpoint: { ...view, rotationY: 90 },
              reviewed: true,
              holdMs: 0,
              transition: "direct",
              cueTimings: {
                "en-US": {
                  female: { atMs: 1000, reviewed: true },
                  male: { atMs: 6000, reviewed: true },
                },
              },
            },
          ],
        },
      },
    },
  };
  for (const stop of DRAFT_TOUR_STOPS.slice(3))
    draft = trashDraftStop(draft, stop.id);
  const fixture = await adminFixture(page);
  fixture.data.floors[0].public_published = true;
  await page.evaluate(
    ({ key, draft }) => {
      localStorage.setItem(key, JSON.stringify(draft));
      localStorage.setItem("connectlabs:tour-voice:en-US", "male");
    },
    { key, draft },
  );
  await page.goto("/admin/guided-tours");
  const editor = page.getByRole("dialog", {
    name: "Guided tours",
    exact: true,
  });
  await expect(editor).toBeVisible();
  return { ...fixture, editor };
}

test("subject cue editor preserves distinct language/voice timing and the existing Deleted bin", async ({
  page,
}) => {
  const { editor, mutations } = await setup(page);
  await editor
    .getByRole("tab", { name: "Camera Sequence", exact: true })
    .click();
  const sequence = editor.getByRole("region", {
    name: "Camera sequence setup",
    exact: true,
  });
  await sequence
    .locator(".camera-sequence-point")
    .filter({ hasText: "Painting two" })
    .click();
  await sequence
    .locator("summary")
    .filter({ hasText: "Orientation, framing and narration timing" })
    .click();
  await expect(
    sequence.getByLabel("Use language and voice-specific point timing", {
      exact: true,
    }),
  ).toBeChecked();
  await sequence
    .getByRole("combobox", { name: "Point cue voice", exact: true })
    .selectOption("male");
  await expect(
    sequence.getByRole("spinbutton", {
      name: "Point variant timestamp (seconds)",
      exact: true,
    }),
  ).toHaveValue("6");
  await sequence
    .getByRole("combobox", { name: "Point cue language", exact: true })
    .selectOption("es-US");
  await expect(
    sequence.getByRole("spinbutton", {
      name: "Point variant timestamp (seconds)",
      exact: true,
    }),
  ).toHaveValue("");
  await sequence
    .getByRole("spinbutton", {
      name: "Point variant timestamp (seconds)",
      exact: true,
    })
    .fill("8.5");
  await sequence
    .getByLabel(
      "I checked this point cue with the selected language and voice",
      { exact: true },
    )
    .check();
  await sequence
    .getByLabel("I reviewed this camera sequence", { exact: true })
    .check();
  await editor.getByRole("button", { name: /^Save changes/ }).click();
  const saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    key,
  );
  expect(
    saved.stops["welcome-cafe"].cameraSequence.points[1].cueTimings,
  ).toEqual({
    "en-US": {
      female: { atMs: 1000, reviewed: true },
      male: { atMs: 6000, reviewed: true },
    },
    "es-US": { male: { atMs: 8500, reviewed: true } },
  });
  expect(Object.keys(saved.deletedStops)).toHaveLength(13);
  expect(mutations).toEqual([]);
});

test("the prepared Male narration cue focuses a second subject without another sweep navigation", async ({
  page,
}) => {
  const { editor, frame, mutations } = await setup(page);
  await editor
    .getByRole("tab", { name: "Camera Sequence", exact: true })
    .click();
  await mockConversationalVoices(page);
  await page.evaluate(() => {
    (window as any).__cueVoiceStarts = 0;
    window.speechSynthesis.speak = (utterance) => {
      (window as any).__cueVoiceStarts++;
      (window as any).__cueVoiceStartedAt = performance.now();
      (window as any).__cueUtterance = utterance;
      utterance.onstart?.(new Event("start") as SpeechSynthesisEvent);
    };
    window.speechSynthesis.pause = () => {};
    window.speechSynthesis.resume = () => {};
    window.speechSynthesis.cancel = () => {};
  });
  await page.clock.install();
  await editor
    .getByRole("button", { name: "Preview Complete Stop", exact: true })
    .click();
  const player = page.getByRole("dialog", {
    name: "Draft guided tour preview",
    exact: true,
  });
  await player
    .getByRole("button", { name: "Start Guided Tour", exact: true })
    .click();
  await page.clock.runFor(1000);
  await expect
    .poll(() => page.evaluate(() => (window as any).__cueVoiceStarts))
    .toBe(1);
  await expect(
    player
      .locator(".tour-voice-note")
      .filter({ hasText: "Voice changes apply at the next stop." }),
  ).toBeVisible();
  await page.clock.runFor(2000);
  expect(
    await page.evaluate(() =>
      (window as any).__testRotations.some(
        (entry: any) => entry.rotation.y === 90,
      ),
    ),
  ).toBe(false);
  await page.clock.runFor(5500);
  expect(
    await page.evaluate(() => ({
      focused: (window as any).__testRotations.some(
        (entry: any) => entry.rotation.y === 90,
      ),
      voices: (window as any).__cueVoiceStarts,
      now: performance.now(),
      voiceStartedAt: (window as any).__cueVoiceStartedAt,
      rotations: (window as any).__testRotations,
    })),
  ).toMatchObject({ focused: true, voices: 1 });
  expect(await page.evaluate(() => (window as any).__cueVoiceStarts)).toBe(1);
  expect(await page.evaluate(() => (window as any).__testMoves)).toEqual([]);
  await expect(frame).toHaveCount(1);
  expect(mutations).toEqual([]);
});
