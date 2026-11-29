import { client } from "./client";
import type { GuidedTourStore } from "./guided-tour-store";

type RealtimeSource = Pick<
  ReturnType<typeof client>,
  "channel" | "removeChannel"
>;
type SharedSubscription = {
  source: RealtimeSource;
  channel: ReturnType<RealtimeSource["channel"]>;
  stores: Map<GuidedTourStore, number>;
};
const subscriptions = new Map<string, SharedSubscription>();
let lifecycle = 0;

/** Workspace and manager can mount the same store simultaneously. A channel is
 * shared until its final subscriber unmounts; cleanup never removes another
 * mounted editor's subscription. Each lifecycle gets a fresh SDK topic because
 * supabase-js reuses channels while asynchronous removal is still pending.
 */
export function subscribeGuidedTourRevisions(
  store: GuidedTourStore,
  tourId: string,
  getSource: () => RealtimeSource = client,
) {
  const key = JSON.stringify([store.scope.userId, tourId]);
  let shared = subscriptions.get(key);
  if (!shared) {
    const source = getSource();
    const stores = new Map<GuidedTourStore, number>();
    const channel = source
      .channel(`guided-tour-revision:${tourId}:${++lifecycle}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "guided_tours",
          filter: `id=eq.${tourId}`,
        },
        (payload) => {
          for (const target of stores.keys()) {
            const snapshot = target.getState().snapshot;
            if (
              Number(payload.new.draft_revision) !== snapshot?.revision ||
              payload.new.published_version_id !==
                snapshot?.published_version_id
            )
              void target.refresh().catch(() => undefined);
          }
        },
      )
      .subscribe();
    shared = { source, channel, stores };
    subscriptions.set(key, shared);
  }
  const selected = shared;
  selected.stores.set(store, (selected.stores.get(store) || 0) + 1);
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    const remaining = (selected.stores.get(store) || 1) - 1;
    if (remaining) selected.stores.set(store, remaining);
    else selected.stores.delete(store);
    if (!selected.stores.size) {
      subscriptions.delete(key);
      void selected.source.removeChannel(selected.channel);
    }
  };
}
