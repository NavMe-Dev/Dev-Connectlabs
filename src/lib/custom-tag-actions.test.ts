import { afterEach, describe, expect, it, vi } from "vitest";
import type { MpSdk } from "@matterport/sdk";
import { configureCustomTag } from "./custom-tag-actions";
afterEach(() => vi.useRealTimers());
describe("custom-tag native popup suppression", () => {
  it("waits for player registration and cancels the observer", async () => {
    let notify = () => {};
    const cancel = vi.fn(),
      allowAction = vi.fn().mockResolvedValue(undefined);
    const sdk = {
      Tag: {
        allowAction,
        data: {
          subscribe: (observer: any) => {
            notify = () => observer.onAdded("tag", { id: "our-tag" });
            return { cancel };
          },
        },
      },
    } as unknown as Pick<MpSdk, "Tag">;
    const pending = configureCustomTag(sdk, "our-tag");
    expect(allowAction).not.toHaveBeenCalled();
    notify();
    await pending;
    expect(cancel).toHaveBeenCalledOnce();
    expect(allowAction).toHaveBeenCalledExactlyOnceWith("our-tag", {
      opening: false,
      navigating: false,
      docking: false,
      sharing: false,
    });
  });
  it("handles an already registered tag with synchronous notification", async () => {
    const cancel = vi.fn(),
      allowAction = vi.fn().mockResolvedValue(undefined);
    const sdk = {
      Tag: {
        allowAction,
        data: {
          subscribe: (observer: any) => {
            observer.onCollectionUpdated({ tag: { id: "our-tag" } });
            return { cancel };
          },
        },
      },
    } as unknown as Pick<MpSdk, "Tag">;
    await configureCustomTag(sdk, "our-tag");
    expect(cancel).toHaveBeenCalledOnce();
    expect(allowAction).toHaveBeenCalledOnce();
  });
  it("bounds the transient player mapping race", async () => {
    vi.useFakeTimers();
    const allowAction = vi
      .fn()
      .mockRejectedValueOnce(
        "Tag.allowAction: our-tag does not map to a valid tag",
      )
      .mockResolvedValue(undefined);
    const sdk = {
      Tag: {
        allowAction,
        data: {
          subscribe: (observer: any) => {
            observer.onAdded("tag", { id: "our-tag" });
            return { cancel() {} };
          },
        },
      },
    } as unknown as Pick<MpSdk, "Tag">;
    const pending = configureCustomTag(sdk, "our-tag");
    await vi.advanceTimersByTimeAsync(60);
    await pending;
    expect(allowAction).toHaveBeenCalledTimes(2);
  });
  it("does not retry unrelated SDK failures", async () => {
    const allowAction = vi
      .fn()
      .mockRejectedValue(new Error("Permission denied"));
    const sdk = {
      Tag: {
        allowAction,
        data: {
          subscribe: (observer: any) => {
            observer.onAdded("tag", { id: "our-tag" });
            return { cancel() {} };
          },
        },
      },
    } as unknown as Pick<MpSdk, "Tag">;
    await expect(configureCustomTag(sdk, "our-tag")).rejects.toThrow(
      "Permission denied",
    );
    expect(allowAction).toHaveBeenCalledOnce();
  });
});
