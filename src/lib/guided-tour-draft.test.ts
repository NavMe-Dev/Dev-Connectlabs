import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseGuidedTourDraftExport,
  writeGuidedTourDraft,
  backupGuidedTourDraft,
  readGuidedTourDraft,
} from "./guided-tour-draft";
import { createCameraSequence } from "./guided-camera-sequence";

afterEach(() => vi.unstubAllGlobals());

const exportFile = {
  format: "connectlabs-guided-tour-draft",
  version: 1,
  scanId: "scan-1",
  modelId: "model-1",
  exportedAt: "2026-11-26T00:00:00.000Z",
  draft: {
    itinerary: "connect-labs-16",
    order: ["welcome-cafe"],
    stops: { "welcome-cafe": { locationReviewed: true } },
    updatedAt: "2026-11-26T00:00:00.000Z",
  },
};

describe("guided tour draft import", () => {
  it("preserves the exact draft for the same scan", () => {
    expect(
      parseGuidedTourDraftExport(
        JSON.stringify(exportFile),
        "scan-1",
        "model-1",
      ),
    ).toEqual(exportFile.draft);
  });

  it("rejects exports from another model or a damaged draft", () => {
    expect(() =>
      parseGuidedTourDraftExport(
        JSON.stringify(exportFile),
        "scan-1",
        "other-model",
      ),
    ).toThrow("different tour or scan");
    expect(() =>
      parseGuidedTourDraftExport(
        JSON.stringify({ ...exportFile, draft: { order: [] } }),
        "scan-1",
        "model-1",
      ),
    ).toThrow("incomplete or damaged");
  });

  it("preserves Deleted bin snapshots and tour state during export import", () => {
    const draft = {
      ...exportFile.draft,
      tourState: "deleted",
      tourDeletedAt: "2026-11-27T00:00:00.000Z",
      removedStopIds: ["welcome-cafe"],
      deletedStops: {
        "welcome-cafe": {
          stop: {
            id: "welcome-cafe",
            title: "Welcome",
            scripts: { "en-US": "Welcome script" },
          },
          edit: { locationReviewed: true },
          index: 0,
          deletedAt: "2026-11-27T00:00:00.000Z",
        },
      },
    };
    expect(
      parseGuidedTourDraftExport(
        JSON.stringify({ ...exportFile, draft }),
        "scan-1",
        "model-1",
      ),
    ).toEqual(draft);
  });

  it.each([
    { tourState: "invalid" },
    { tourDeletedAt: 3 },
    { removedStopIds: "welcome-cafe" },
    { removedStopIds: [null] },
    { deletedStops: [] },
    { deletedStops: { "welcome-cafe": null } },
    {
      deletedStops: {
        "welcome-cafe": {
          stop: { id: "other", title: "Welcome", scripts: {} },
          index: 0,
          deletedAt: "today",
        },
      },
    },
    {
      deletedStops: {
        "welcome-cafe": {
          stop: { id: "welcome-cafe", title: "Welcome", scripts: {} },
          index: -1,
          deletedAt: "today",
        },
      },
    },
  ])("rejects damaged deletion metadata: %j", (metadata) => {
    expect(() =>
      parseGuidedTourDraftExport(
        JSON.stringify({
          ...exportFile,
          draft: { ...exportFile.draft, ...metadata },
        }),
        "scan-1",
        "model-1",
      ),
    ).toThrow("incomplete or damaged");
  });
});

describe("guided tour permanent deletion storage", () => {
  const key = "connectlabs:narrated-tour-draft:user-1:scan-1:model-1";
  const backupKey = `${key}:pre-studio-v2-backup`;
  const removed = {
    order: [],
    stops: {},
    tourState: "removed" as const,
    updatedAt: "",
  };

  it("clears the legacy backup only after saving the empty permanent-deletion state", () => {
    const storage = new Map([
      [key, JSON.stringify(exportFile.draft)],
      [backupKey, "old recovery content"],
    ]);
    const removeItem = vi.fn((item: string) => {
      expect(JSON.parse(storage.get(key)!)).toEqual({
        ...removed,
        updatedAt: expect.any(String),
      });
      storage.delete(item);
    });
    vi.stubGlobal("localStorage", {
      getItem: (item: string) => storage.get(item) ?? null,
      setItem: (item: string, value: string) => storage.set(item, value),
      removeItem,
    });
    vi.stubGlobal("window", { dispatchEvent: vi.fn() });
    writeGuidedTourDraft("user-1", "scan-1", "model-1", removed);
    expect(removeItem).toHaveBeenCalledWith(backupKey);
    expect(storage.has(backupKey)).toBe(false);
  });

  it("keeps the old draft and backup if browser storage rejects permanent deletion", () => {
    const saved = JSON.stringify(exportFile.draft);
    const storage = new Map([
      [key, saved],
      [backupKey, "old recovery content"],
    ]);
    const removeItem = vi.fn();
    vi.stubGlobal("localStorage", {
      getItem: (item: string) => storage.get(item) ?? null,
      setItem: () => {
        throw new Error("Storage unavailable");
      },
      removeItem,
    });
    expect(() =>
      writeGuidedTourDraft("user-1", "scan-1", "model-1", removed),
    ).toThrow("Storage unavailable");
    expect(storage.get(key)).toBe(saved);
    expect(storage.get(backupKey)).toBe("old recovery content");
    expect(removeItem).not.toHaveBeenCalled();
  });
});

describe("camera sequence draft compatibility and backups", () => {
  const key = "connectlabs:narrated-tour-draft:user-1:scan-1:model-1";
  const backupKey = `${key}:pre-camera-sequence-v1-backup`;
  const setup = (saved: string) => {
    const storage = new Map([[key, saved]]);
    vi.stubGlobal("localStorage", {
      getItem: (item: string) => storage.get(item) ?? null,
      setItem: (item: string, value: string) => storage.set(item, value),
      removeItem: (item: string) => storage.delete(item),
    });
    vi.stubGlobal("window", { dispatchEvent: vi.fn() });
    return storage;
  };

  it("backs up the exact existing bytes once without touching active/deleted configuration", () => {
    const raw = JSON.stringify(
      {
        ...exportFile.draft,
        order: ["welcome-cafe", "mural", "closing"],
        removedStopIds: Array.from(
          { length: 13 },
          (_, index) => `deleted-${index}`,
        ),
        deletedStops: {},
      },
      null,
      2,
    );
    const storage = setup(raw);
    expect(backupGuidedTourDraft("user-1", "scan-1", "model-1")).toBe(
      backupKey,
    );
    expect(storage.get(backupKey)).toBe(raw);
    expect(storage.get(key)).toBe(raw);
    const draft = readGuidedTourDraft("user-1", "scan-1", "model-1");
    writeGuidedTourDraft("user-1", "scan-1", "model-1", {
      ...draft,
      stops: {
        ...draft.stops,
        mural: { cameraSequence: createCameraSequence() },
      },
    });
    expect(storage.get(backupKey)).toBe(raw);
    expect(
      readGuidedTourDraft("user-1", "scan-1", "model-1").removedStopIds,
    ).toHaveLength(13);
  });

  it("preserves active and deleted records when a stored optional sequence is damaged", () => {
    const damaged = {
      ...exportFile.draft,
      order: ["closing", "welcome-cafe"],
      removedStopIds: ["mural"],
      stops: {
        "welcome-cafe": { cameraSequence: { version: 1, points: null } },
      },
    };
    const raw = JSON.stringify(damaged);
    const storage = setup(raw);
    expect(readGuidedTourDraft("user-1", "scan-1", "model-1")).toEqual(damaged);
    expect(storage.get(key)).toBe(raw);
    expect(() =>
      parseGuidedTourDraftExport(
        JSON.stringify({ ...exportFile, draft: damaged }),
        "scan-1",
        "model-1",
      ),
    ).toThrow("damaged camera sequence");
  });

  it("keeps an existing draft untouched if its required new backup cannot be saved", () => {
    const raw = JSON.stringify(exportFile.draft);
    vi.stubGlobal("localStorage", {
      getItem: (item: string) => (item === key ? raw : null),
      setItem: () => {
        throw new Error("Storage full");
      },
    });
    expect(() =>
      writeGuidedTourDraft(
        "user-1",
        "scan-1",
        "model-1",
        exportFile.draft as any,
      ),
    ).toThrow("Storage full");
    expect(readGuidedTourDraft("user-1", "scan-1", "model-1")).toEqual(
      exportFile.draft,
    );
  });
});
