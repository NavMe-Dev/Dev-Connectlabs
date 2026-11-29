import { parseGuidedTourDraftExport } from "./guided-tour-draft";
import {
  canonicalTourJson,
  createGuidedTourRpc,
  guidedTourSha256,
  parseGuidedTourSnapshot,
  parseGuidedTourServerDocument,
  type GuidedTourMutation,
  type GuidedTourRpc,
  type GuidedTourServerDocument,
  type GuidedTourSnapshot,
} from "./guided-tour-rpc";

export type GuidedTourScope = {
  userId: string;
  scanId: string;
  modelId: string;
  tourId?: string;
};
export const GUIDED_TOUR_REVISION_EVENT =
  "connectlabs:guided-tour-server-revision";
export const GUIDED_TOUR_REVISION_KEY =
  "connectlabs:guided-tour-server-revision-signal";
export type GuidedTourSyncStatus =
  | "loading"
  | "empty"
  | "saved"
  | "unsaved"
  | "saving"
  | "offline"
  | "error"
  | "conflict";
export type GuidedTourRecovery = {
  format: "connectlabs-guided-tour-recovery";
  version: 1;
  scanId: string;
  modelId: string;
  tourId: string | null;
  baseRevision: number;
  requestId: string | null;
  savedAt: string;
  document: GuidedTourServerDocument;
};
export type GuidedTourStoreState = {
  status: GuidedTourSyncStatus;
  loaded: boolean;
  dirty: boolean;
  snapshot: GuidedTourSnapshot | null;
  document: GuidedTourServerDocument | null;
  conflict: GuidedTourSnapshot | null;
  recovery: GuidedTourRecovery | null;
  legacyExport: string | null;
  error: string;
  recoveryError: string;
};
type StoreOptions = {
  rpc?: GuidedTourRpc;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  autoSaveMs?: number | false;
  online?: () => boolean;
  requestId?: () => string;
};

export class GuidedTourConflictError extends Error {
  constructor(public readonly latest: GuidedTourSnapshot) {
    super(
      "Another administrator saved a newer tour revision. Your changes are kept for review. Reload the latest draft before saving again.",
    );
    this.name = "GuidedTourConflictError";
  }
}

const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "The tour could not be synchronized. Your unsaved changes are kept.";
const recoveryKey = (scope: GuidedTourScope) =>
  `connectlabs:guided-tour-recovery:${scope.userId}:${scope.scanId}:${scope.modelId}:${scope.tourId || "default"}`;
const same = (left: unknown, right: unknown) =>
  canonicalTourJson(left) === canonicalTourJson(right);

/** Read-only migration candidate. An absent key must never become a template. */
export function readLegacyGuidedTourExport(
  scope: GuidedTourScope,
  storage: Pick<Storage, "getItem"> | null,
): string | null {
  if (!storage) return null;
  const raw = storage.getItem(
    `connectlabs:narrated-tour-draft:${scope.userId}:${scope.scanId}:${scope.modelId}`,
  );
  if (!raw) return null;
  const exported = JSON.stringify({
    format: "connectlabs-guided-tour-draft",
    version: 1,
    scanId: scope.scanId,
    modelId: scope.modelId,
    exportedAt: new Date().toISOString(),
    draft: JSON.parse(raw),
  });
  parseGuidedTourDraftExport(exported, scope.scanId, scope.modelId);
  return exported;
}

export function createGuidedTourStore(
  scope: GuidedTourScope,
  options: StoreOptions = {},
) {
  const rpc = options.rpc ?? createGuidedTourRpc();
  let storage = options.storage;
  if (storage === undefined) {
    try {
      storage = typeof localStorage === "undefined" ? null : localStorage;
    } catch {
      storage = null;
    }
  }
  const online =
    options.online ??
    (() => typeof navigator === "undefined" || navigator.onLine !== false);
  const newRequestId = options.requestId ?? (() => crypto.randomUUID());
  let state: GuidedTourStoreState = {
    status: "loading",
    loaded: false,
    dirty: false,
    snapshot: null,
    document: null,
    conflict: null,
    recovery: null,
    legacyExport: null,
    error: "",
    recoveryError: "",
  };
  try {
    state.legacyExport = readLegacyGuidedTourExport(scope, storage);
  } catch (error) {
    state.recoveryError = `The old browser draft could not be read: ${errorMessage(error)}`;
  }
  try {
    const raw = storage?.getItem(recoveryKey(scope));
    if (raw) {
      const value = JSON.parse(raw) as GuidedTourRecovery;
      if (
        value.format === "connectlabs-guided-tour-recovery" &&
        value.version === 1 &&
        value.scanId === scope.scanId &&
        value.modelId === scope.modelId &&
        (value.tourId === null || typeof value.tourId === "string") &&
        (!scope.tourId || scope.tourId === value.tourId) &&
        Number.isSafeInteger(value.baseRevision) &&
        value.baseRevision >= 0
      ) {
        parseGuidedTourServerDocument(
          value.document,
          scope.scanId,
          scope.modelId,
        );
        state.recovery = value;
      }
    }
  } catch (error) {
    state.recoveryError = `A browser recovery copy could not be read: ${errorMessage(error)}`;
  }
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let loading: Promise<GuidedTourSnapshot> | null = null;
  let saving: Promise<GuidedTourSnapshot> | null = null;
  let pending: {
    id: string;
    document: GuidedTourServerDocument;
    baseRevision: number;
    source?: string;
  } | null = null;
  let generation = 0;
  const emit = (patch: Partial<GuidedTourStoreState>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };
  const stopTimer = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
  };
  const keepRecovery = () => {
    if (!state.document) return;
    const recovery: GuidedTourRecovery = {
      format: "connectlabs-guided-tour-recovery",
      version: 1,
      scanId: scope.scanId,
      modelId: scope.modelId,
      tourId: state.snapshot?.tour_id ?? null,
      baseRevision: pending?.baseRevision ?? state.snapshot?.revision ?? 0,
      requestId: pending?.id ?? null,
      savedAt: new Date().toISOString(),
      document: state.document,
    };
    try {
      storage?.setItem(recoveryKey(scope), JSON.stringify(recovery));
      emit({ recovery, recoveryError: "" });
    } catch {
      emit({
        recovery,
        recoveryError:
          "Browser recovery storage is full or unavailable. Download your unsaved draft to keep an extra copy.",
      });
    }
  };
  const clearRecovery = () => {
    try {
      storage?.removeItem(recoveryKey(scope));
    } catch {
      /* Server save is already verified. */
    }
  };
  const signalRevision = (snapshot: GuidedTourSnapshot) => {
    if (typeof window === "undefined") return;
    const detail = {
      scanId: scope.scanId,
      modelId: scope.modelId,
      tourId: snapshot.tour_id,
      revision: snapshot.revision,
    };
    window.dispatchEvent(
      new CustomEvent(GUIDED_TOUR_REVISION_EVENT, { detail }),
    );
    try {
      // A revision signal contains no document or credentials. Receivers read the authorized API.
      storage?.setItem(
        GUIDED_TOUR_REVISION_KEY,
        JSON.stringify({ ...detail, at: Date.now() }),
      );
    } catch {
      /* Focus/manual refresh remains available. */
    }
  };
  const load = async (): Promise<GuidedTourSnapshot> => {
    const value = await rpc.call("guided_tour_get_draft", {
      p_scan_id: scope.scanId,
      p_model_id: scope.modelId,
      ...(state.snapshot?.tour_id || scope.tourId
        ? { p_tour_id: state.snapshot?.tour_id || scope.tourId }
        : {}),
    });
    const snapshot = parseGuidedTourSnapshot(
      value,
      scope.scanId,
      scope.modelId,
    );
    if (scope.tourId && snapshot.tour_id !== scope.tourId)
      throw new Error("The server returned a different selected tour.");
    return snapshot;
  };
  async function refresh(): Promise<GuidedTourSnapshot> {
    if (saving) await saving.catch(() => undefined);
    if (loading) return loading;
    loading = (async () => {
      try {
        const snapshot = await load();
        const newest = [state.snapshot, state.conflict]
          .filter((candidate): candidate is GuidedTourSnapshot =>
            Boolean(candidate && candidate.tour_id === snapshot.tour_id),
          )
          .sort((left, right) => right.revision - left.revision)[0];
        // A slower focus/Realtime request cannot rewind a confirmed revision.
        if (newest && snapshot.revision < newest.revision) return newest;
        if (state.dirty) {
          if (same(snapshot.document, state.document)) {
            pending = null;
            clearRecovery();
            emit({
              snapshot,
              document: snapshot.document,
              dirty: false,
              status: snapshot.document ? "saved" : "empty",
              conflict: null,
              recovery: null,
              error: "",
              loaded: true,
            });
          } else if (
            snapshot.revision !== state.snapshot?.revision ||
            snapshot.tour_id !== state.snapshot?.tour_id
          ) {
            emit({
              conflict: snapshot,
              status: "conflict",
              error: new GuidedTourConflictError(snapshot).message,
              loaded: true,
            });
          } else {
            // Publication metadata may change while the editor has unsaved text.
            // The revision is unchanged, so retaining edits still uses the same CAS base.
            emit({ snapshot, loaded: true });
          }
        } else
          emit({
            snapshot,
            document: snapshot.document,
            status: snapshot.document ? "saved" : "empty",
            conflict: null,
            error: "",
            loaded: true,
          });
        return snapshot;
      } catch (error) {
        emit({
          status: online() ? "error" : "offline",
          error: errorMessage(error),
        });
        throw error;
      } finally {
        loading = null;
      }
    })();
    return loading;
  }
  function schedule() {
    stopTimer();
    const delay = options.autoSaveMs === undefined ? 900 : options.autoSaveMs;
    if (delay !== false && !state.conflict && state.snapshot?.tour_id)
      timer = setTimeout(() => {
        void save().catch(() => undefined);
      }, delay);
  }
  function stage(document: GuidedTourServerDocument) {
    parseGuidedTourServerDocument(document, scope.scanId, scope.modelId);
    if (!state.loaded || !state.snapshot?.tour_id)
      throw new Error(
        "Load or explicitly create a server tour before editing. Import the confirmed browser draft to migrate existing work.",
      );
    generation++;
    const dirty = !same(document, state.snapshot.document);
    emit({
      document: structuredClone(document),
      dirty,
      status: state.conflict ? "conflict" : dirty ? "unsaved" : "saved",
      error: state.conflict ? state.error : "",
    });
    if (dirty) {
      keepRecovery();
      schedule();
    } else {
      stopTimer();
      clearRecovery();
      emit({ recovery: null });
    }
  }
  async function mutate(
    source?: string,
    expectedRevision?: number,
  ): Promise<GuidedTourSnapshot> {
    stopTimer();
    if (saving) {
      await saving;
      if (!state.dirty) return state.snapshot!;
    }
    if (state.conflict) throw new GuidedTourConflictError(state.conflict);
    if (!state.document || !state.snapshot?.tour_id)
      throw new Error("Create or select a server tour before saving.");
    if (!state.dirty && source === undefined && expectedRevision === undefined)
      return state.snapshot;
    const document = state.document;
    const tourId = state.snapshot.tour_id;
    const revision =
      expectedRevision ?? pending?.baseRevision ?? state.snapshot.revision;
    if (
      !pending ||
      !same(pending.document, document) ||
      pending.source !== source ||
      pending.baseRevision !== revision
    )
      pending = {
        id: newRequestId(),
        document,
        baseRevision: revision,
        source,
      };
    const request = pending;
    const savedGeneration = generation;
    keepRecovery();
    emit({ status: "saving", error: "" });
    saving = (async () => {
      try {
        const args = {
          p_tour_id: tourId,
          p_expected_revision: request.baseRevision,
          p_document: request.document,
          p_request_id: request.id,
        };
        const raw: GuidedTourMutation =
          source === undefined
            ? await rpc.call("guided_tour_save_draft", args)
            : await rpc.call("guided_tour_import_draft", {
                ...args,
                p_source_export: source,
                p_expected_active: request.document.resolved_stops.length,
                p_expected_deleted: Object.keys(
                  request.document.draft.deletedStops || {},
                ).length,
              });
        if (
          !raw ||
          !["saved", "conflict"].includes(raw.status) ||
          raw.request_id !== request.id
        )
          throw new Error(
            "The server did not confirm this save request. Retry to verify it safely.",
          );
        const returned = parseGuidedTourSnapshot(
          raw.snapshot,
          scope.scanId,
          scope.modelId,
        );
        if (raw.status === "conflict") {
          emit({
            conflict: returned,
            status: "conflict",
            error: new GuidedTourConflictError(returned).message,
          });
          throw new GuidedTourConflictError(returned);
        }
        if (
          returned.tour_id !== tourId ||
          returned.revision <= revision ||
          !same(returned.document, request.document)
        )
          throw new Error(
            "The server response did not preserve the complete draft. Your recovery copy is kept; retry or refresh before continuing.",
          );
        const verified = await load();
        if (
          verified.tour_id !== tourId ||
          verified.revision !== returned.revision ||
          !same(verified.document, request.document)
        ) {
          emit({
            conflict: verified,
            status: "conflict",
            error:
              "The tour changed during save verification. Your submitted draft is kept for review.",
          });
          throw new GuidedTourConflictError(verified);
        }
        pending = null;
        const unchanged = generation === savedGeneration;
        if (unchanged) clearRecovery();
        emit({
          snapshot: verified,
          ...(unchanged ? { document: verified.document } : {}),
          dirty: !unchanged,
          status: unchanged ? "saved" : "unsaved",
          conflict: null,
          error: "",
          ...(unchanged ? { recovery: null } : {}),
        });
        if (!unchanged) {
          keepRecovery();
          schedule();
        }
        signalRevision(verified);
        return verified;
      } catch (error) {
        if (!(error instanceof GuidedTourConflictError))
          emit({
            status: online() ? "error" : "offline",
            error: errorMessage(error),
          });
        keepRecovery();
        throw error;
      } finally {
        saving = null;
      }
    })();
    return saving;
  }
  async function save(document?: GuidedTourServerDocument) {
    if (!state.loaded) await refresh();
    if (document) stage(document);
    return mutate();
  }
  async function saveFromRevision(
    document: GuidedTourServerDocument,
    baseRevision: number,
    expectedTourId?: string,
  ) {
    if (!Number.isSafeInteger(baseRevision) || baseRevision < 1)
      throw new Error(
        "The captured view has no valid starting server revision. Reopen capture from the saved draft.",
      );
    parseGuidedTourServerDocument(document, scope.scanId, scope.modelId);
    if (!state.loaded) await refresh();
    if (!state.snapshot?.tour_id)
      throw new Error("Select a saved server tour before capturing a view.");
    if (expectedTourId && state.snapshot.tour_id !== expectedTourId)
      throw new Error(
        "The selected tour changed while capturing this view. Return to the original tour before retrying; no other tour was modified.",
      );
    stopTimer();
    generation++;
    if (
      !pending ||
      !same(pending.document, document) ||
      pending.baseRevision !== baseRevision ||
      pending.source !== undefined
    )
      pending = {
        id: newRequestId(),
        document: structuredClone(document),
        baseRevision,
      };
    emit({
      document: structuredClone(document),
      dirty: true,
      status: state.conflict ? "conflict" : "unsaved",
      error: state.conflict ? state.error : "",
    });
    keepRecovery();
    // This candidate belongs to the revision visible when capture began. It
    // deliberately skips stage/autosave so a newer Realtime snapshot cannot
    // silently rebase the captured view onto another administrator's work.
    return mutate(undefined, baseRevision);
  }
  async function importDraft(
    source: string,
    document: GuidedTourServerDocument,
  ) {
    const original = parseGuidedTourDraftExport(
      source,
      scope.scanId,
      scope.modelId,
    );
    if (!same(original, document.draft))
      throw new Error(
        "The migration document differs from the original exported draft. No import was sent.",
      );
    stage(document);
    return mutate(source);
  }
  async function createTour(title: string, description = "") {
    const requestedTitle = title.trim();
    const requestedDescription = description.trim();
    if (!requestedTitle) throw new Error("Enter a tour title.");
    if (state.dirty)
      throw new Error(
        "Save or download the unsaved draft before creating another tour.",
      );
    if (!state.loaded) await refresh();
    const created = await rpc.call("guided_tour_create", {
      p_scan_id: scope.scanId,
      p_model_id: scope.modelId,
      p_title: requestedTitle,
      p_request_id: newRequestId(),
      p_description: requestedDescription,
    });
    const snapshot = parseGuidedTourSnapshot(
      created,
      scope.scanId,
      scope.modelId,
    );
    if (!snapshot.tour_id)
      throw new Error("The server did not confirm the new tour.");
    // A successful create response alone does not prove that the new tour is
    // readable after the transaction. Confirm the exact ID through a separate
    // server request before showing the builder or a saved state.
    const persisted = parseGuidedTourSnapshot(
      await rpc.call("guided_tour_get_draft", {
        p_scan_id: scope.scanId,
        p_model_id: scope.modelId,
        p_tour_id: snapshot.tour_id,
      }),
      scope.scanId,
      scope.modelId,
    );
    const summary = persisted.tours.find((tour) => tour.id === snapshot.tour_id);
    if (
      persisted.tour_id !== snapshot.tour_id ||
      !persisted.document ||
      persisted.revision < 1 ||
      summary?.title !== requestedTitle ||
      (summary.description || "") !== requestedDescription
    )
      throw new Error(
        "The new tour was not confirmed in Supabase. Refresh All tours before trying again.",
      );
    // A pinned store continues to represent its selected tour. The caller can
    // select the returned new ID without changing subscribers to the old tour.
    if (scope.tourId) return persisted;
    emit({
      snapshot: persisted,
      document: persisted.document,
      loaded: true,
      dirty: false,
      conflict: null,
      error: "",
      status: "saved",
    });
    return persisted;
  }
  async function reloadLatest() {
    stopTimer();
    if (saving) await saving.catch(() => undefined);
    if (state.dirty) keepRecovery();
    const snapshot = await load();
    pending = null;
    emit({
      snapshot,
      document: snapshot.document,
      dirty: false,
      conflict: null,
      status: snapshot.document ? "saved" : "empty",
      loaded: true,
      error: "",
    });
    return snapshot;
  }
  return {
    scope,
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    stage,
    save,
    saveFromRevision,
    importDraft,
    refresh,
    reloadLatest,
    createTour,
    async migrationPreview(source: string) {
      const draft = parseGuidedTourDraftExport(
        source,
        scope.scanId,
        scope.modelId,
      );
      return {
        draft,
        checksum: await guidedTourSha256(source),
        server: state.snapshot,
        deleted: Object.keys(draft.deletedStops || {}).length,
        captured: Object.values(draft.stops).filter(
          (stop) => stop.viewpoint || stop.cameraSequence?.points.length,
        ).length,
        reviewed: Object.values(draft.stops).filter(
          (stop) => stop.locationReviewed,
        ).length,
      };
    },
    recoveryExport: () =>
      state.recovery ? JSON.stringify(state.recovery, null, 2) : null,
    dispose() {
      stopTimer();
      listeners.clear();
    },
  };
}

export type GuidedTourStore = ReturnType<typeof createGuidedTourStore>;
const stores = new Map<string, GuidedTourStore>();
export function getGuidedTourStore(scope: GuidedTourScope): GuidedTourStore {
  // User isolates memory and recovery at sign-out; server identity never includes it.
  const key = JSON.stringify([
    scope.userId,
    scope.scanId,
    scope.modelId,
    scope.tourId || null,
  ]);
  let store = stores.get(key);
  if (!store) {
    store = createGuidedTourStore(scope);
    stores.set(key, store);
  }
  return store;
}
