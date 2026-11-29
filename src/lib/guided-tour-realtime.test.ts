import { describe, expect, it, vi } from "vitest";
import { subscribeGuidedTourRevisions } from "./guided-tour-realtime";
import type { GuidedTourStore } from "./guided-tour-store";

function fixture() {
  const channels: Array<{
    topic: string;
    callback?: (payload: { new: Record<string, unknown> }) => void;
    on: ReturnType<typeof vi.fn>;
    subscribe: ReturnType<typeof vi.fn>;
  }> = [];
  const source = {
    channel: vi.fn((topic: string) => {
      const channel = {
        topic,
        on: vi.fn(),
        subscribe: vi.fn(),
        callback: undefined as
          ((payload: { new: Record<string, unknown> }) => void) | undefined,
      };
      channel.on.mockImplementation((_event, _filter, callback) => {
        channel.callback = callback;
        return channel;
      });
      channel.subscribe.mockReturnValue(channel);
      channels.push(channel);
      return channel;
    }),
    removeChannel: vi.fn(async () => "ok"),
  };
  const store = {
    scope: { userId: "owner", scanId: "scan", modelId: "model" },
    getState: () => ({ snapshot: { revision: 1, published_version_id: null } }),
    refresh: vi.fn(async () => ({})),
  } as unknown as GuidedTourStore;
  const getSource = () =>
    source as unknown as ReturnType<
      NonNullable<Parameters<typeof subscribeGuidedTourRevisions>[2]>
    >;
  return { source, channels, store, getSource };
}

describe("guided tour Realtime subscription lifecycle", () => {
  it("shares one channel across workspace and manager and removes it only after both unmount", () => {
    const { source, channels, store, getSource } = fixture();
    const workspace = subscribeGuidedTourRevisions(store, "tour", getSource);
    const manager = subscribeGuidedTourRevisions(store, "tour", getSource);
    expect(source.channel).toHaveBeenCalledTimes(1);
    expect(channels[0].subscribe).toHaveBeenCalledTimes(1);
    workspace();
    expect(source.removeChannel).not.toHaveBeenCalled();
    channels[0].callback!({
      new: { draft_revision: 2, published_version_id: null },
    });
    expect(store.refresh).toHaveBeenCalledTimes(1);
    manager();
    expect(source.removeChannel).toHaveBeenCalledTimes(1);
    manager();
    expect(source.removeChannel).toHaveBeenCalledTimes(1);
  });

  it("refreshes separate stores observing the same tour once each", () => {
    const { channels, store, getSource } = fixture();
    const other = {
      ...store,
      scope: { ...store.scope, tourId: "tour" },
      refresh: vi.fn(async () => ({})),
    } as unknown as GuidedTourStore;
    const left = subscribeGuidedTourRevisions(store, "tour", getSource);
    const right = subscribeGuidedTourRevisions(other, "tour", getSource);
    channels[0].callback!({
      new: { draft_revision: 2, published_version_id: null },
    });
    expect(store.refresh).toHaveBeenCalledTimes(1);
    expect(other.refresh).toHaveBeenCalledTimes(1);
    left();
    right();
  });

  it("ignores already-known metadata but refreshes a publication pointer change", () => {
    const { channels, store, getSource } = fixture();
    const close = subscribeGuidedTourRevisions(store, "tour", getSource);
    channels[0].callback!({
      new: { draft_revision: 1, published_version_id: null },
    });
    expect(store.refresh).not.toHaveBeenCalled();
    channels[0].callback!({
      new: { draft_revision: 1, published_version_id: "new-publication" },
    });
    expect(store.refresh).toHaveBeenCalledTimes(1);
    close();
  });

  it("uses a fresh channel topic when a component remounts during asynchronous removal", () => {
    const { source, channels, store, getSource } = fixture();
    const first = subscribeGuidedTourRevisions(store, "tour", getSource);
    first();
    const second = subscribeGuidedTourRevisions(store, "tour", getSource);
    expect(source.channel).toHaveBeenCalledTimes(2);
    expect(channels[0].topic).not.toBe(channels[1].topic);
    second();
  });
});
