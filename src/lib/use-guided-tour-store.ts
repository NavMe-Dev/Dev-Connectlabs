import { useEffect, useMemo, useSyncExternalStore } from "react";
import { subscribeGuidedTourRevisions } from "./guided-tour-realtime";
import {
  getGuidedTourStore,
  GUIDED_TOUR_REVISION_EVENT,
  GUIDED_TOUR_REVISION_KEY,
  type GuidedTourScope,
  type GuidedTourStore,
  type GuidedTourStoreState,
} from "./guided-tour-store";

const emptyState: GuidedTourStoreState = {
  status: "empty",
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
const emptySnapshot = () => emptyState;
const emptySubscribe = () => () => undefined;

/** Focus/online refresh only. Unsaved edits are preserved when revisions differ. */
export function useGuidedTourStore(scope: GuidedTourScope): {
  state: GuidedTourStoreState;
  store: GuidedTourStore;
};
export function useGuidedTourStore(scope: GuidedTourScope | null): {
  state: GuidedTourStoreState;
  store: GuidedTourStore | null;
};
export function useGuidedTourStore(scope: GuidedTourScope | null) {
  const store = useMemo(
    () => (scope ? getGuidedTourStore(scope) : null),
    [scope?.userId, scope?.scanId, scope?.modelId, scope?.tourId],
  );
  const state = useSyncExternalStore(
    store?.subscribe || emptySubscribe,
    store?.getState || emptySnapshot,
    store?.getState || emptySnapshot,
  );
  useEffect(() => {
    if (!store) return;
    const refresh = () => {
      void store.refresh().catch(() => undefined);
    };
    refresh();
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const changed = (event: Event) => {
      let detail: {
        scanId?: string;
        modelId?: string;
        tourId?: string;
        revision?: number;
      };
      try {
        detail =
          event instanceof StorageEvent
            ? event.key === GUIDED_TOUR_REVISION_KEY && event.newValue
              ? JSON.parse(event.newValue)
              : {}
            : (event as CustomEvent).detail || {};
      } catch {
        return;
      }
      const current = store.getState().snapshot;
      if (
        detail.scanId === store.scope.scanId &&
        detail.modelId === store.scope.modelId &&
        (!current?.tour_id || detail.tourId === current.tour_id) &&
        detail.revision !== current?.revision
      )
        refresh();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener(GUIDED_TOUR_REVISION_EVENT, changed);
    window.addEventListener("storage", changed);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener(GUIDED_TOUR_REVISION_EVENT, changed);
      window.removeEventListener("storage", changed);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [store]);
  const tourId = state.snapshot?.tour_id;
  useEffect(() => {
    if (!store || !tourId) return;
    try {
      // The replicated row contains metadata only. Its SELECT policy restricts
      // delivery to the building owner; the document is read through RPC.
      return subscribeGuidedTourRevisions(store, tourId);
    } catch {
      // Focus/manual refresh is still available if Realtime is unavailable.
      return;
    }
  }, [store, tourId]);
  return { state, store };
}
