import { expect, test } from "@playwright/test";
import { adminFixture } from "./fixtures/admin";
import { DRAFT_TOUR_STOPS } from "../src/lib/draft-tour-content";
import { trashDraftStop } from "../src/lib/guided-tour-bin";
import type {
  CapturedTourViewpoint,
  GuidedTourDraft,
} from "../src/lib/guided-tour-draft";

test("artwork views on one panorama focus in place without sweep travel", async ({
  page,
}) => {
  const viewpoint: CapturedTourViewpoint = {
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
    updatedAt: "",
    stops: {
      "welcome-cafe": {
        viewpoint,
        locationReviewed: true,
        cameraSequence: {
          version: 1,
          movementType: "showcase",
          maxPoints: 8,
          reviewed: true,
          actions: [],
          points: [
            {
              id: "painting-1",
              name: "Painting one",
              viewpoint,
              reviewed: true,
              holdMs: 0,
              transition: "direct",
            },
            {
              id: "painting-2",
              name: "Painting two",
              viewpoint: { ...viewpoint, rotationY: 120 },
              reviewed: true,
              holdMs: 0,
              transition: "direct",
            },
          ],
        },
      },
    },
  };
  for (const stop of DRAFT_TOUR_STOPS.slice(1))
    draft = trashDraftStop(draft, stop.id);
  const { data, frame, mutations } = await adminFixture(page);
  data.floors[0].public_published = true;
  const document = await page.evaluate(
    async ({ data, draft }) => {
      const path = "/src/lib/guided-tour-readiness.ts";
      const { materializeGuidedTourDraft } = await import(path);
      return materializeGuidedTourDraft(data, data.scans[0], draft);
    },
    { data, draft },
  );
  await page.route("**/rest/v1/rpc/guided_tour_get_draft", (route) =>
    route.fulfill({
      json: {
        tour_id: "tour-preview",
        revision: 1,
        updated_at: null,
        updated_by: null,
        published_version_id: null,
        tours: [],
        document,
      },
    }),
  );
  await page.goto(
    "/admin?guidedTourPreview=1&fullTourPreview=1&guidedTourAutoStart=1&guidedTourWithoutVoice=1",
  );
  await expect(
    page.getByRole("dialog", {
      name: "Draft guided tour preview",
      exact: true,
    }),
  ).toHaveAttribute("data-phase", "completed");
  const camera = await page.evaluate(() => ({
    moves: (window as any).__testMoves,
    orientations: (window as any).__testRotations,
  }));
  expect(camera.moves.filter((move: any) => move.id === "sweep-1")).toEqual([]);
  expect(camera.orientations).toContainEqual({
    rotation: { x: 10, y: 120 },
    options: { speed: 30 },
  });
  await expect(frame).toHaveCount(1);
  expect(mutations).toEqual([]);
});

test("a repeated captured pose clears the preceding point's framing", async ({
  page,
}) => {
  const viewpoint: CapturedTourViewpoint = {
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
    stops: {
      "welcome-cafe": {
        viewpoint,
        locationReviewed: true,
        cameraSequence: {
          version: 1,
          movementType: "cinematic",
          maxPoints: 8,
          reviewed: true,
          actions: [],
          points: [
            {
              id: "detail",
              name: "Detail framing",
              viewpoint,
              reviewed: true,
              holdMs: 0,
              transition: "direct",
              framing: { zoom: 2 },
            },
            {
              id: "overview",
              name: "Original framing",
              viewpoint: { ...viewpoint },
              reviewed: true,
              holdMs: 0,
              transition: "direct",
            },
          ],
        },
      },
    },
    updatedAt: "2026-11-27T00:00:00.000Z",
  };
  for (const stop of DRAFT_TOUR_STOPS.slice(1))
    draft = trashDraftStop(draft, stop.id);

  const { data, frame, mutations } = await adminFixture(page);
  data.floors[0].public_published = true;
  const document = await page.evaluate(
    async ({ data, draft }) => {
      const path = "/src/lib/guided-tour-readiness.ts";
      const { materializeGuidedTourDraft } = await import(path);
      return materializeGuidedTourDraft(data, data.scans[0], draft);
    },
    { data, draft },
  );
  await page.route("**/rest/v1/rpc/guided_tour_get_draft", (route) =>
    route.fulfill({
      json: {
        tour_id: "tour-preview",
        revision: 1,
        updated_at: null,
        updated_by: null,
        published_version_id: null,
        tours: [],
        document,
      },
    }),
  );
  await page.goto(
    "/admin?guidedTourPreview=1&fullTourPreview=1&guidedTourAutoStart=1&guidedTourWithoutVoice=1",
  );
  const player = page.getByRole("dialog", {
    name: "Draft guided tour preview",
    exact: true,
  });
  await expect(player).toHaveAttribute("data-phase", "completed");
  const zoom = await page.evaluate(
    () => (window as any).__testZoom as { kind: string; level?: number }[],
  );
  const detailIndex = zoom.findIndex(
    (entry) => entry.kind === "tour" && entry.level === 2,
  );
  expect(detailIndex).toBeGreaterThanOrEqual(0);
  expect(zoom.slice(detailIndex + 1)).toContainEqual({
    kind: "tour",
    level: 0.85,
  });
  expect(zoom.at(-1)).toEqual({ kind: "tour", level: 0.85 });
  await expect(frame).toHaveCount(1);
  expect(mutations).toEqual([]);
});
