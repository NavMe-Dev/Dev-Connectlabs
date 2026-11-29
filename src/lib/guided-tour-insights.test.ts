import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  recordDraftTourEvent,
  readDraftTourInsights,
  clearDraftTourInsights,
} from "./guided-tour-insights";
import type { GuidedTourDraft } from "./guided-tour-draft";

const scope = { userId: "admin", scanId: "scan", modelId: "model" };
let saved: Map<string, string>;
beforeEach(() => {
  saved = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  });
  vi.stubGlobal("window", { dispatchEvent: vi.fn() });
  vi.stubGlobal(
    "CustomEvent",
    class {
      constructor(public type: string) {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

it("records aggregate real preview events with source and presentation but no narration or visitor data", () => {
  const draft: GuidedTourDraft = {
    order: [],
    updatedAt: "",
    stops: {
      room: {
        presentationType: "room_360",
        locationSource: {
          type: "existing_space",
          id: "space",
          fingerprint: "current",
        },
        scripts: { "en-US": "Private draft narration" },
      },
    },
  };
  recordDraftTourEvent(scope, "guided_tour_started", "draft:room", draft);
  recordDraftTourEvent(scope, "guided_tour_stop_arrived", "draft:room", draft);
  recordDraftTourEvent(scope, "guided_tour_paused", "draft:room", draft);
  recordDraftTourEvent(
    scope,
    "guided_tour_stop_completed",
    "draft:room",
    draft,
  );
  recordDraftTourEvent(scope, "guided_tour_completed", "draft:room", draft);
  const result = readDraftTourInsights(scope);
  expect(result.starts).toBe(1);
  expect(result.completions).toBe(1);
  expect(result.stops.room).toMatchObject({
    arrivals: 1,
    completed: 1,
    skipped: 0,
    presentation: "room_360",
    sourceType: "existing_space",
    sourceId: "space",
  });
  expect([...saved.values()].join()).not.toContain("Private draft narration");
});
it("never records anonymous or inspection sessions without an explicit admin scope", () => {
  recordDraftTourEvent(undefined, "guided_tour_started", "draft:room");
  expect(saved.size).toBe(0);
});
it("keeps different administrators, scans, and models separate and resets only the selected scope", () => {
  const other = { ...scope, userId: "other" };
  recordDraftTourEvent(scope, "guided_tour_started");
  recordDraftTourEvent(other, "guided_tour_started");
  recordDraftTourEvent(other, "guided_tour_started");
  expect(
    readDraftTourInsights({ ...scope, modelId: "other-model" }).starts,
  ).toBe(0);
  clearDraftTourInsights(scope);
  expect(readDraftTourInsights(scope).starts).toBe(0);
  expect(readDraftTourInsights(other).starts).toBe(2);
});
it("does not interrupt tour playback if browser storage is unavailable", () => {
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("quota");
    },
  });
  expect(() =>
    recordDraftTourEvent(scope, "guided_tour_stop_completed", "draft:room"),
  ).not.toThrow();
  expect(readDraftTourInsights(scope).starts).toBe(0);
});
it("bounds stored counts and rejects corrupt values instead of displaying fabricated totals", () => {
  recordDraftTourEvent(scope, "guided_tour_started");
  const key = [...saved.keys()][0];
  saved.set(
    key,
    JSON.stringify({
      version: 1,
      starts: -1,
      completions: "many",
      exits: null,
      stops: {
        room: {
          arrivals: 1,
          completed: -3,
          skipped: "5",
          failures: 2,
          enquiries: 0,
        },
      },
    }),
  );
  expect(readDraftTourInsights(scope)).toMatchObject({
    starts: 0,
    completions: 0,
    exits: 0,
    stops: {
      room: {
        arrivals: 1,
        completed: 0,
        skipped: 0,
        failures: 2,
        enquiries: 0,
      },
    },
  });
});
