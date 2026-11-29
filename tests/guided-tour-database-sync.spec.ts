import { expect, test, type Page } from "@playwright/test";
// @ts-expect-error The isolated database harness is a Node ES module.
import { startGuidedTourStagingServer } from "../scripts/lib/guided-tour-staging-server.mjs";
import { TOUR_LANGUAGES } from "../src/lib/narrated-tour";
import { createHash } from "node:crypto";

/** Real application migrations/RLS/transactions behind localhost HTTP.
 * Supabase authentication and Matterport camera data are fixture values.
 * This is not a hosted Supabase, real audio, or live Matterport verification.
 */
let staging: Awaited<ReturnType<typeof startGuidedTourStagingServer>>;
test.beforeAll(async () => {
  staging = await startGuidedTourStagingServer();
});
test.afterAll(async () => {
  await staging?.close();
});

async function connect(page: Page, identity: "owner" | "outsider" = "owner") {
  await page.route("**/__guided-tour-db-test", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Isolated tour database staging</title><main>Database-backed guided-tour synchronization</main>",
    }),
  );
  await page.goto("/__guided-tour-db-test");
  await page.evaluate(
    async ({ origin, ids, identity }) => {
      const storeModule = "/src/lib/guided-tour-store.ts";
      const rpcModule = "/src/lib/guided-tour-rpc.ts";
      const { createGuidedTourStore } = await import(storeModule);
      const { createGuidedTourRpc } = await import(rpcModule);
      const rpc = createGuidedTourRpc(async (name: string, args: unknown) => {
        const response = await fetch(`${origin}/rest/v1/rpc/${name}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer isolated-${identity}`,
          },
          body: JSON.stringify(args),
        });
        const body = await response.json();
        if (
          response.ok &&
          name === "guided_tour_save_draft" &&
          (window as any).__dropCommittedSaveResponse
        ) {
          (window as any).__dropCommittedSaveResponse = false;
          throw new Error(
            "Isolated transport lost the response after the database committed",
          );
        }
        return response.ok
          ? { data: body, error: null }
          : { data: null, error: body };
      });
      (window as any).__tourStore = createGuidedTourStore(
        { userId: ids[identity], scanId: ids.scan, modelId: ids.model },
        { rpc, autoSaveMs: false },
      );
    },
    { origin: staging.origin, ids: staging.ids, identity },
  );
}

function configuredDocument() {
  const ids = staging.ids;
  const scripts = Object.fromEntries(
    TOUR_LANGUAGES.map((language) => [
      language,
      `Configured ${language} narration preserved.`,
    ]),
  );
  const active = Array.from(
    { length: 14 },
    (_, i) => `custom:configured-${i + 1}`,
  );
  const removed = ["custom:deleted-1", "custom:deleted-2"];
  const viewpoint = {
    buildingId: ids.building,
    scanId: ids.scan,
    modelId: ids.model,
    floorId: ids.floor,
    sweepId: "fixture-sweep",
    rotationX: 8,
    rotationY: 42,
    positionX: 4,
    positionY: 5,
    positionZ: 6,
  };
  const draft = {
    itinerary: "custom",
    order: active,
    customStops: Object.fromEntries(
      active.map((id) => [id, { id, title: `Configured ${id}`, scripts }]),
    ),
    stops: Object.fromEntries(
      active.map((id) => [id, { locationReviewed: true, viewpoint, scripts }]),
    ),
    removedStopIds: removed,
    deletedStops: Object.fromEntries(
      removed.map((id, index) => [
        id,
        {
          stop: { id, title: `Deleted ${id}`, scripts },
          edit: { viewpoint, scripts, locationReviewed: true },
          index: index + 14,
          deletedAt: "2026-11-27T00:00:00.000Z",
        },
      ]),
    ),
    updatedAt: "2026-11-27T00:00:00.000Z",
  };
  const document = {
    format: "connectlabs-guided-tour-server-draft",
    version: 1,
    draft,
    resolved_stops: active.map((id, index) => ({
      id,
      stableId: id,
      sequence: index + 1,
      buildingId: ids.building,
      scanId: ids.scan,
      modelId: ids.model,
      floorId: ids.floor,
      sweepId: viewpoint.sweepId,
      rotationX: viewpoint.rotationX,
      rotationY: viewpoint.rotationY,
      viewpoint,
      source: { type: "custom_poi", id: `tour-only:${id}`, tourOnly: true },
      locationReviewed: true,
      sequenceReviewed: true,
      locationStatus: "verified",
      media: {},
      tracks: Object.fromEntries(
        TOUR_LANGUAGES.map((language) => [
          language,
          {
            title: `Configured ${id}`,
            description: "Fixture public description",
            narration: scripts[language],
            audioDescription: "",
            captions: [],
            cues: [],
            scriptHash: createHash("sha256")
              .update(scripts[language])
              .digest("hex"),
            storagePath: "",
            durationMs: 0,
          },
        ]),
      ),
    })),
  };
  return {
    document,
    source: JSON.stringify({
      format: "connectlabs-guided-tour-draft",
      version: 1,
      scanId: ids.scan,
      modelId: ids.model,
      exportedAt: "2026-11-27T00:00:00.000Z",
      draft,
    }),
  };
}

test("two isolated browser sessions share a database draft, preserve 14/2, and detect a concurrent conflict", async ({
  browser,
}) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  try {
    const left = await first.newPage();
    const right = await second.newPage();
    await Promise.all([connect(left), connect(right)]);
    const initially = await left.evaluate(async () => {
      await (window as any).__tourStore.refresh();
      return (window as any).__tourStore.getState();
    });
    expect(initially.status).toBe("empty");
    expect(initially.document).toBeNull();
    expect(
      staging.requests.filter(
        (item: any) => item.name !== "guided_tour_get_draft",
      ),
    ).toHaveLength(0);
    await left.evaluate(async () => {
      await (window as any).__tourStore.createTour("Confirmed configured tour");
    });
    const configured = configuredDocument();
    await left.evaluate(async ({ document, source }) => {
      await (window as any).__tourStore.importDraft(source, document);
    }, configured);
    const shared = await right.evaluate(async () => {
      await (window as any).__tourStore.refresh();
      return (window as any).__tourStore.getState().document;
    });
    expect(shared).toEqual(configured.document);
    expect(shared.resolved_stops).toHaveLength(14);
    expect(Object.keys(shared.draft.deletedStops)).toHaveLength(2);
    expect(
      await right.evaluate(() =>
        Object.keys(localStorage).filter((key) =>
          key.startsWith("connectlabs:narrated-tour-draft:"),
        ),
      ),
    ).toEqual([]);
    await right.evaluate(() => {
      const store = (window as any).__tourStore;
      const document = structuredClone(store.getState().document);
      document.draft.stops["custom:configured-1"].scripts["en-US"] =
        "Unsaved work on second system";
      store.stage(document);
    });
    await left.evaluate(async () => {
      const store = (window as any).__tourStore;
      const document = structuredClone(store.getState().document);
      document.draft.stops["custom:configured-1"].scripts["en-US"] =
        "Confirmed server edit from first system";
      document.resolved_stops[0].tracks["en-US"].narration =
        "Confirmed server edit from first system";
      await store.save(document);
    });
    const conflict = await right.evaluate(async () => {
      const store = (window as any).__tourStore;
      try {
        await store.save();
      } catch {
        /* Expected CAS conflict. */
      }
      const state = store.getState();
      return {
        status: state.status,
        dirty: state.dirty,
        text: state.document.draft.stops["custom:configured-1"].scripts[
          "en-US"
        ],
        serverText:
          state.conflict.document.draft.stops["custom:configured-1"].scripts[
            "en-US"
          ],
        recovery: store.recoveryExport(),
      };
    });
    expect(conflict).toMatchObject({
      status: "conflict",
      dirty: true,
      text: "Unsaved work on second system",
      serverText: "Confirmed server edit from first system",
    });
    expect(conflict.recovery).toContain("Unsaved work on second system");
    await right.evaluate(async () => {
      await (window as any).__tourStore.reloadLatest();
    });
    const rows = await staging.db.query(
      "select count(*)::int as versions from public.guided_tour_versions",
    );
    expect(rows.rows[0].versions).toBe(3);
    const imported = await staging.db.query(
      "select source_export,source_export_sha256 from public.guided_tour_versions where source_export is not null",
    );
    expect(imported.rows[0].source_export).toBe(configured.source);
    expect(imported.rows[0].source_export_sha256).toMatch(/^[a-f0-9]{64}$/);
  } finally {
    await Promise.all([first.close(), second.close()]);
  }
});

test("an unrelated authenticated account and anonymous visitor cannot read the shared draft", async ({
  browser,
}) => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await connect(page, "outsider");
    const result = await page.evaluate(async () => {
      const store = (window as any).__tourStore;
      try {
        await store.refresh();
      } catch {
        /* Expected authorization rejection. */
      }
      const state = store.getState();
      return {
        status: state.status,
        loaded: state.loaded,
        document: state.document,
      };
    });
    expect(result).toEqual({ status: "error", loaded: false, document: null });
    const anonymous = await fetch(
      `${staging.origin}/rest/v1/rpc/guided_tour_get_draft`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          p_scan_id: staging.ids.scan,
          p_model_id: staging.ids.model,
        }),
      },
    );
    expect(anonymous.status).toBe(403);
  } finally {
    await context.close();
  }
});

test("offline edits remain unsaved and a lost committed response retries without a second database revision", async ({
  browser,
}) => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await connect(page);
    await page.evaluate(async ({ document: fixtureDocument, source }) => {
      const store = (window as any).__tourStore;
      await store.refresh();
      if (!store.getState().document) {
        await store.createTour("Offline retry fixture");
        await store.importDraft(source, fixtureDocument);
      }
      const document = structuredClone(store.getState().document);
      document.draft.stops["custom:configured-1"].locationReviewNote =
        "Pending note preserved while offline";
      store.stage(document);
    }, configuredDocument());
    const initial = (
      await staging.db.query(
        "select count(*)::int as n from public.guided_tour_versions",
      )
    ).rows[0].n;
    await context.setOffline(true);
    const offline = await page.evaluate(async () => {
      const store = (window as any).__tourStore;
      try {
        await store.save();
      } catch {
        /* Offline cannot confirm a save. */
      }
      const state = store.getState();
      return {
        status: state.status,
        dirty: state.dirty,
        recovery: store.recoveryExport(),
      };
    });
    expect(offline).toMatchObject({ status: "offline", dirty: true });
    expect(offline.recovery).toContain("Pending note preserved while offline");
    expect(
      (
        await staging.db.query(
          "select count(*)::int as n from public.guided_tour_versions",
        )
      ).rows[0].n,
    ).toBe(initial);
    await context.setOffline(false);
    const responseLost = await page.evaluate(async () => {
      (window as any).__dropCommittedSaveResponse = true;
      const store = (window as any).__tourStore;
      try {
        await store.save();
      } catch {
        /* The database did commit; response is deliberately dropped. */
      }
      return { status: store.getState().status, dirty: store.getState().dirty };
    });
    expect(responseLost).toEqual({ status: "error", dirty: true });
    const retried = await page.evaluate(async () => {
      const store = (window as any).__tourStore;
      await store.save();
      return { status: store.getState().status, dirty: store.getState().dirty };
    });
    expect(retried).toEqual({ status: "saved", dirty: false });
    expect(
      (
        await staging.db.query(
          "select count(*)::int as n from public.guided_tour_versions",
        )
      ).rows[0].n,
    ).toBe(initial + 1);
    const saves = staging.requests.filter(
      (item: any) => item.name === "guided_tour_save_draft",
    );
    expect(saves.at(-1).requestId).toBe(saves.at(-2).requestId);
  } finally {
    await context.close();
  }
});
