import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createGuidedTourStore,
  GuidedTourConflictError,
  readLegacyGuidedTourExport,
} from "./guided-tour-store";
import {
  createGuidedTourRpc,
  type GuidedTourMutation,
  type GuidedTourServerDocument,
  type GuidedTourSnapshot,
} from "./guided-tour-rpc";
import { TOUR_LANGUAGES, type TourLanguage } from "./narrated-tour";

const scope = { userId: "admin-1", scanId: "scan-1", modelId: "model-12345" };
const empty = (): GuidedTourSnapshot => ({
  tour_id: null,
  revision: 0,
  document: null,
  updated_at: null,
  updated_by: null,
  published_version_id: null,
  tours: [],
});
function document(
  text = "original",
  active = 1,
  deleted = 0,
): GuidedTourServerDocument {
  const ids = Array.from({ length: active }, (_, i) => `custom:${i}`);
  return {
    format: "connectlabs-guided-tour-server-draft",
    version: 1,
    draft: {
      itinerary: "custom",
      order: ids,
      stops: Object.fromEntries(
        ids.map((id) => [
          id,
          { scripts: { "en-US": text }, locationReviewed: true },
        ]),
      ),
      deletedStops: Object.fromEntries(
        Array.from({ length: deleted }, (_, i) => [
          `deleted:${i}`,
          {
            stop: {
              id: `deleted:${i}`,
              title: "Deleted",
              scripts: Object.fromEntries(
                TOUR_LANGUAGES.map((language) => [
                  language,
                  "Keep deleted script",
                ]),
              ) as Record<TourLanguage, string>,
            },
            edit: { locationReviewed: true },
            index: active + i,
            deletedAt: "2026-11-27T00:00:00Z",
          },
        ]),
      ),
      updatedAt: "2026-11-27T00:00:00Z",
    },
    resolved_stops: ids.map((id) => ({
      id,
      scanId: scope.scanId,
      modelId: scope.modelId,
    })) as GuidedTourServerDocument["resolved_stops"],
  };
}
function memory(entries: Array<[string, string]> = []) {
  const values = new Map(entries);
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}
function harness(
  initial: GuidedTourSnapshot = {
    ...empty(),
    tour_id: "tour-1",
    revision: 1,
    document: document(),
  },
) {
  let snapshot = structuredClone(initial);
  let failAfterCommit = false;
  let failBeforeCommit = false;
  let createWithoutCommit = false;
  const seen = new Map<string, GuidedTourMutation>();
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const transport = vi.fn(
    async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args: structuredClone(args) });
      if (name === "guided_tour_get_draft")
        return { data: structuredClone(snapshot), error: null };
      if (name === "guided_tour_create") {
        const createdDocument: GuidedTourServerDocument = {
          format: "connectlabs-guided-tour-server-draft",
          version: 1,
          draft: {
            itinerary: "custom",
            order: [],
            stops: {},
            customStops: {},
            updatedAt: "2026-11-27T00:00:00Z",
          },
          resolved_stops: [],
        };
        const created = {
          ...empty(),
          tour_id: "created-tour",
          revision: 1,
          document: createdDocument,
          tours: [
            {
              id: "created-tour",
              title: String(args.p_title),
              is_default: true,
            },
          ],
        };
        if (!createWithoutCommit) snapshot = created;
        return { data: structuredClone(created), error: null };
      }
      if (failBeforeCommit) throw new Error("Network disconnected");
      const id = String(args.p_request_id);
      if (seen.has(id))
        return {
          data: { ...structuredClone(seen.get(id)!), replayed: true },
          error: null,
        };
      if (args.p_expected_revision !== snapshot.revision)
        return {
          data: {
            status: "conflict",
            request_id: id,
            replayed: false,
            snapshot: structuredClone(snapshot),
          },
          error: null,
        };
      snapshot = {
        ...snapshot,
        revision: snapshot.revision + 1,
        document: structuredClone(args.p_document) as GuidedTourServerDocument,
        updated_at: "2026-11-27T10:00:00Z",
        updated_by: "admin-1",
      };
      const result: GuidedTourMutation = {
        status: "saved",
        request_id: id,
        replayed: false,
        snapshot: structuredClone(snapshot),
      };
      seen.set(id, result);
      if (failAfterCommit) {
        failAfterCommit = false;
        throw new Error("Response lost after commit");
      }
      return { data: result, error: null };
    },
  );
  const storage = memory();
  const options = {
    rpc: createGuidedTourRpc(transport),
    storage,
    autoSaveMs: false as const,
  };
  return {
    options,
    storage,
    calls,
    transport,
    current: () => snapshot,
    remote(next: GuidedTourServerDocument) {
      snapshot = {
        ...snapshot,
        revision: snapshot.revision + 1,
        document: next,
      };
    },
    failAfterCommit() {
      failAfterCommit = true;
    },
    createWithoutCommit() {
      createWithoutCommit = true;
    },
    offline() {
      failBeforeCommit = true;
    },
  };
}
afterEach(() => vi.useRealTimers());

describe("shared guided tour draft store", () => {
  it("loads missing server draft without creating or uploading a browser template", async () => {
    const server = harness(empty());
    const localKey = `connectlabs:narrated-tour-draft:${scope.userId}:${scope.scanId}:${scope.modelId}`;
    server.storage.setItem(
      localKey,
      JSON.stringify(document("configured", 14, 2).draft),
    );
    const before = server.storage.getItem(localKey);
    const store = createGuidedTourStore(scope, server.options);
    await store.refresh();
    expect(store.getState()).toMatchObject({
      loaded: true,
      status: "empty",
      document: null,
      dirty: false,
    });
    expect(JSON.parse(store.getState().legacyExport!).draft).toEqual(
      document("configured", 14, 2).draft,
    );
    expect(server.calls.map((call) => call.name)).toEqual([
      "guided_tour_get_draft",
    ]);
    expect(server.storage.getItem(localKey)).toBe(before);
    expect(() => store.stage(document())).toThrow("explicitly create");
  });

  it("never constructs a migration candidate for an absent or damaged browser key", () => {
    expect(readLegacyGuidedTourExport(scope, memory())).toBeNull();
    expect(() =>
      readLegacyGuidedTourExport(
        scope,
        memory([
          [
            `connectlabs:narrated-tour-draft:${scope.userId}:${scope.scanId}:${scope.modelId}`,
            "broken",
          ],
        ]),
      ),
    ).toThrow();
  });

  it("imports explicit 14 active / 2 deleted source and verifies complete server read-back", async () => {
    const server = harness(empty());
    const store = createGuidedTourStore(scope, server.options);
    await store.refresh();
    await store.createTour("Connect Labs guided tour");
    const doc = document(
      "Preserve configured translations and orientation",
      14,
      2,
    );
    const raw = JSON.stringify({
      format: "connectlabs-guided-tour-draft",
      version: 1,
      scanId: scope.scanId,
      modelId: scope.modelId,
      draft: doc.draft,
    });
    const preview = await store.migrationPreview(raw);
    expect(preview).toMatchObject({ reviewed: 14, deleted: 2 });
    expect(preview.checksum).toMatch(/^[a-f0-9]{64}$/);
    await store.importDraft(raw, doc);
    const sent = server.calls.find(
      (call) => call.name === "guided_tour_import_draft",
    )!;
    expect(sent.args).toMatchObject({
      p_source_export: raw,
      p_expected_active: 14,
      p_expected_deleted: 2,
      p_expected_revision: 1,
    });
    expect(server.current().document).toEqual(doc);
    expect(server.calls.at(-1)?.name).toBe("guided_tour_get_draft");
    expect(store.getState()).toMatchObject({
      status: "saved",
      dirty: false,
      recovery: null,
    });
  });

  it("rejects a materialized import that changes the original source", async () => {
    const server = harness();
    const store = createGuidedTourStore(scope, server.options);
    await store.refresh();
    const raw = JSON.stringify({
      format: "connectlabs-guided-tour-draft",
      version: 1,
      scanId: scope.scanId,
      modelId: scope.modelId,
      draft: document("A").draft,
    });
    await expect(store.importDraft(raw, document("B"))).rejects.toThrow(
      "differs from the original",
    );
    expect(server.calls).toHaveLength(1);
  });

  it("creates another tour without retargeting subscribers pinned to the existing tour", async () => {
    const server = harness();
    const store = createGuidedTourStore(
      { ...scope, tourId: "tour-1" },
      server.options,
    );
    await store.refresh();
    const created = await store.createTour(
      "Another independently selected tour",
    );
    expect(created.tour_id).toBe("created-tour");
    expect(store.getState().snapshot?.tour_id).toBe("tour-1");
    expect(store.getState().document).toEqual(document());
  });

  it("does not show a tour as created when the create response is absent from a fresh server read", async () => {
    const server = harness(empty());
    const store = createGuidedTourStore(scope, server.options);
    await store.refresh();
    server.createWithoutCommit();
    await expect(store.createTour("Uncommitted tour")).rejects.toThrow(
      "not confirmed in Supabase",
    );
    expect(store.getState().snapshot?.tour_id).toBeNull();
    expect(store.getState().status).toBe("empty");
    expect(server.calls.at(-1)).toMatchObject({
      name: "guided_tour_get_draft",
      args: { p_tour_id: "created-tour" },
    });
  });

  it("does not show saved after a network failure and retries the same idempotent request", async () => {
    const server = harness();
    const store = createGuidedTourStore(scope, server.options);
    await store.refresh();
    server.failAfterCommit();
    await expect(store.save(document("new value"))).rejects.toThrow(
      "Response lost",
    );
    expect(store.getState()).toMatchObject({ status: "error", dirty: true });
    expect(store.getState().recovery?.document).toEqual(document("new value"));
    await store.save();
    const saves = server.calls.filter(
      (call) => call.name === "guided_tour_save_draft",
    );
    expect(saves).toHaveLength(2);
    expect(saves[0].args.p_request_id).toBe(saves[1].args.p_request_id);
    expect(server.current().revision).toBe(2);
    expect(store.getState().status).toBe("saved");
  });

  it("retains pending edits and offers a conflict after another independent client saves", async () => {
    const server = harness();
    const left = createGuidedTourStore(scope, server.options);
    const right = createGuidedTourStore(
      { ...scope, userId: "admin-2" },
      { ...server.options, storage: memory() },
    );
    await Promise.all([left.refresh(), right.refresh()]);
    right.stage(document("right unsaved"));
    await left.save(document("left committed"));
    await expect(right.save()).rejects.toBeInstanceOf(GuidedTourConflictError);
    expect(right.getState()).toMatchObject({
      status: "conflict",
      dirty: true,
      document: document("right unsaved"),
    });
    expect(server.current().document).toEqual(document("left committed"));
    await right.reloadLatest();
    expect(right.getState().document).toEqual(document("left committed"));
    expect(right.getState().recovery?.document).toEqual(
      document("right unsaved"),
    );
  });

  it("focus/manual refresh discovers changes without overwriting unsaved work", async () => {
    const server = harness();
    const store = createGuidedTourStore(scope, server.options);
    await store.refresh();
    store.stage(document("unsaved"));
    server.remote(document("new remote"));
    await store.refresh();
    expect(store.getState().document).toEqual(document("unsaved"));
    expect(store.getState().conflict?.document).toEqual(document("new remote"));
    expect(
      server.calls.filter((call) => call.name !== "guided_tour_get_draft"),
    ).toHaveLength(0);
  });

  it("does not rewind a confirmed save when a stale refresh response arrives", async () => {
    const server = harness();
    const original = structuredClone(server.current());
    const store = createGuidedTourStore(scope, server.options);
    await store.refresh();
    await store.save(document("confirmed revision two"));
    server.transport.mockImplementationOnce(async () => ({
      data: original,
      error: null,
    }));
    await store.refresh();
    expect(store.getState().snapshot?.revision).toBe(2);
    expect(store.getState().document).toEqual(
      document("confirmed revision two"),
    );
  });

  it("refreshes publication metadata without discarding same-revision unsaved text", async () => {
    const server = harness();
    const store = createGuidedTourStore(scope, server.options);
    await store.refresh();
    store.stage(document("unsaved text"));
    server.current().published_version_id = "published-version";
    await store.refresh();
    expect(store.getState()).toMatchObject({ dirty: true, status: "unsaved" });
    expect(store.getState().snapshot?.published_version_id).toBe(
      "published-version",
    );
    expect(store.getState().document).toEqual(document("unsaved text"));
  });

  it("keeps a captured view tied to its starting revision after an idle Realtime refresh", async () => {
    const server = harness();
    const store = createGuidedTourStore(scope, server.options);
    await store.refresh();
    const captureBase = store.getState().snapshot!.revision;
    const captured = document("Captured from revision one");
    captured.draft.stops["custom:0"].viewpoint = {
      buildingId: "building",
      scanId: scope.scanId,
      modelId: scope.modelId,
      floorId: "floor",
      sweepId: "captured-sweep",
      rotationX: 8,
      rotationY: 42,
      positionX: 4,
      positionY: 5,
      positionZ: 6,
    };
    server.remote(document("Another administrator changed the tour"));
    await store.refresh();
    expect(store.getState().snapshot?.revision).toBe(2);
    await expect(
      store.saveFromRevision(captured, captureBase),
    ).rejects.toBeInstanceOf(GuidedTourConflictError);
    const sent = server.calls.find(
      (call) => call.name === "guided_tour_save_draft",
    )!;
    expect(sent.args.p_expected_revision).toBe(1);
    expect(server.current().document).toEqual(
      document("Another administrator changed the tour"),
    );
    expect(store.getState()).toMatchObject({
      status: "conflict",
      dirty: true,
      document: captured,
    });
    expect(store.getState().recovery).toMatchObject({
      baseRevision: 1,
      document: captured,
    });
  });

  it("rejects a capture from another selected tour even when its revision matches", async () => {
    const server = harness();
    const store = createGuidedTourStore(scope, server.options);
    await store.refresh();
    await expect(
      store.saveFromRevision(
        document("Wrong tour capture"),
        1,
        "different-tour",
      ),
    ).rejects.toThrow("selected tour changed");
    expect(
      server.calls.filter((call) => call.name === "guided_tour_save_draft"),
    ).toHaveLength(0);
    expect(store.getState().document).toEqual(document());
    expect(server.current().document).toEqual(document());
  });

  it("never restores a browser recovery copy over the loaded server document automatically", async () => {
    const server = harness();
    const failed = createGuidedTourStore(scope, server.options);
    await failed.refresh();
    failed.stage(document("recovery"));
    const reopened = createGuidedTourStore(scope, server.options);
    expect(reopened.getState().recovery?.document).toEqual(
      document("recovery"),
    );
    await reopened.refresh();
    expect(reopened.getState().document).toEqual(document());
    expect(reopened.getState().dirty).toBe(false);
  });

  it("debounces explicit edits without polling or auto-uploading on load", async () => {
    vi.useFakeTimers();
    const server = harness();
    const store = createGuidedTourStore(scope, {
      ...server.options,
      autoSaveMs: 100,
    });
    await store.refresh();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.calls).toHaveLength(1);
    store.stage(document("first"));
    await vi.advanceTimersByTimeAsync(80);
    store.stage(document("final"));
    await vi.advanceTimersByTimeAsync(100);
    expect(
      server.calls.filter((call) => call.name === "guided_tour_save_draft"),
    ).toHaveLength(1);
    expect(server.current().document).toEqual(document("final"));
    expect(store.getState().status).toBe("saved");
    store.dispose();
  });

  it("keeps server success truthful when browser recovery storage fails", async () => {
    const server = harness();
    const store = createGuidedTourStore(scope, {
      ...server.options,
      storage: {
        getItem: () => null,
        setItem: () => {
          throw new Error("Quota");
        },
        removeItem: () => {
          throw new Error("Quota");
        },
      },
    });
    await store.refresh();
    store.stage(document("new"));
    expect(store.getState().recoveryError).toContain("storage");
    await store.save();
    expect(store.getState()).toMatchObject({ status: "saved", dirty: false });
  });

  it("rejects another model's server document rather than falling back to a template", async () => {
    const server = harness();
    server.current().document!.resolved_stops[0].modelId = "wrong-model";
    const store = createGuidedTourStore(scope, server.options);
    await expect(store.refresh()).rejects.toThrow("another scan");
    expect(store.getState()).toMatchObject({
      status: "error",
      loaded: false,
      document: null,
    });
  });

  it("loads pending shared POIs separately without rewriting the preserved draft", async () => {
    const server = harness();
    const poi = {
      id: "poi:pending",
      title: "Pending mural",
      category: "Mural",
      description: "",
      buildingId: "building",
      scanId: scope.scanId,
      modelId: scope.modelId,
      floorId: "floor",
      viewpoints: [],
    };
    server.current().poi_library = { [poi.id]: poi };
    const store = createGuidedTourStore(scope, server.options);
    await store.refresh();
    expect(store.getState().snapshot?.poi_library).toEqual({ [poi.id]: poi });
    expect(store.getState().document?.draft.pointsOfInterest).toBeUndefined();
  });

  it("rejects a shared POI from another model instead of merging it into the editor", async () => {
    const server = harness();
    server.current().poi_library = {
      "poi:wrong": {
        id: "poi:wrong",
        title: "Wrong model",
        category: "Mural",
        description: "",
        buildingId: "building",
        scanId: scope.scanId,
        modelId: "different-model",
        floorId: "floor",
        viewpoints: [],
      },
    };
    const store = createGuidedTourStore(scope, server.options);
    await expect(store.refresh()).rejects.toThrow("another scan");
    expect(store.getState().document).toBeNull();
  });
});
