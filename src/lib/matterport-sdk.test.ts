import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { MpSdk } from "@matterport/sdk";
import {
  connectMatterport,
  matterportFailure,
  raycastPosition,
  sdkError,
} from "./matterport-sdk";
const { setupSdk } = vi.hoisted(() => ({ setupSdk: vi.fn() }));
vi.mock("@matterport/sdk", () => ({ setupSdk }));
function api() {
  return {
    disconnect: vi.fn(),
    App: {
      Phase: { PLAYING: "playing", ERROR: "error" },
      state: { waitUntil: vi.fn().mockResolvedValue({ phase: "playing" }) },
    },
  } as unknown as MpSdk;
}
describe("Matterport lifecycle and model coordinates", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { location: { origin: "http://localhost:5173" } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.resetAllMocks();
  });
  it("uses the existing configured iframe and releases the official connection", async () => {
    const sdk = api();
    setupSdk.mockResolvedValue(sdk);
    const frame = {} as HTMLIFrameElement;
    const connection = await connectMatterport(
      frame,
      "test-key",
      new AbortController().signal,
    );
    expect(setupSdk).toHaveBeenCalledWith("test-key", { iframe: frame });
    connection.dispose();
    expect(sdk.disconnect).toHaveBeenCalled();
  });
  it("bounds connection time and disconnects a late connection", async () => {
    vi.useFakeTimers();
    let resolve!: (sdk: MpSdk) => void;
    setupSdk.mockReturnValue(new Promise((r) => (resolve = r)));
    const task = connectMatterport(
      {} as HTMLIFrameElement,
      "test-key",
      new AbortController().signal,
      100,
    );
    const rejected = expect(task).rejects.toThrow("did not connect");
    await vi.advanceTimersByTimeAsync(101);
    await rejected;
    const sdk = api();
    resolve(sdk);
    await Promise.resolve();
    await Promise.resolve();
    expect(sdk.disconnect).toHaveBeenCalled();
  });
  it("releases an already-closed provider bridge without breaking retry cleanup", async () => {
    const sdk = api();
    vi.mocked(sdk.disconnect).mockImplementation(() => {
      throw new Error("The sdk has been disconnected");
    });
    setupSdk.mockResolvedValue(sdk);
    const connection = await connectMatterport(
      {} as HTMLIFrameElement,
      "test-key",
      new AbortController().signal,
    );
    expect(() => connection.dispose()).not.toThrow();
    connection.dispose();
    expect(sdk.disconnect).toHaveBeenCalledTimes(1);
  });
  it("fails immediately when Showcase reports its error phase", async () => {
    const sdk = api();
    vi.mocked(sdk.App.state.waitUntil).mockResolvedValue({
      phase: sdk.App.Phase.ERROR,
    } as MpSdk.App.State);
    setupSdk.mockResolvedValue(sdk);
    await expect(
      connectMatterport(
        {} as HTMLIFrameElement,
        "test-key",
        new AbortController().signal,
      ),
    ).rejects.toThrow("model unavailable");
    expect(sdk.disconnect).toHaveBeenCalled();
  });
  it("aborts pending connections when the viewer closes", async () => {
    setupSdk.mockReturnValue(new Promise(() => {}));
    const controller = new AbortController();
    const task = connectMatterport(
      {} as HTMLIFrameElement,
      "test-key",
      controller.signal,
    );
    controller.abort();
    await expect(task).rejects.toMatchObject({ name: "AbortError" });
  });
  it("stores only the actual raycast result, without specifying an invented plane", async () => {
    const getWorldPositionData = vi
      .fn()
      .mockResolvedValue({ position: { x: 1.25, y: -0.7, z: 4.2 } });
    const sdk = { Renderer: { getWorldPositionData } } as unknown as MpSdk;
    await expect(raycastPosition(sdk, { x: 120, y: 90 })).resolves.toEqual({
      x: 1.25,
      y: -0.7,
      z: 4.2,
    });
    expect(getWorldPositionData).toHaveBeenCalledWith({ x: 120, y: 90 });
  });
  it("rejects empty geometry intersections and invalid coordinates", async () => {
    const sdk = {
      Renderer: {
        getWorldPositionData: vi.fn().mockResolvedValue({ position: null }),
      },
    } as unknown as MpSdk;
    await expect(raycastPosition(sdk, { x: 10, y: 10 })).rejects.toThrow(
      "No model surface",
    );
    await expect(raycastPosition(sdk, { x: NaN, y: 10 })).rejects.toThrow(
      "Choose a point",
    );
  });
  it("redacts application keys in SDK and URL error formats", () => {
    const error = new Error(
      "KeyReferrerMismatchError: test-key@http://localhost:5173 - Key/referrer mismatch ?applicationKey=test-key&play=1",
    );
    const text = sdkError(error, "test-key");
    expect(text).not.toContain("test-key");
    expect(text).toContain("Key/referrer mismatch");
  });
  it("classifies model, origin, and bounded timeout failures", () => {
    expect(matterportFailure(new Error("Model not found (404)"))).toBe(
      "model-unavailable",
    );
    expect(matterportFailure(new Error("KeyReferrerMismatchError"))).toBe(
      "origin-not-allowed",
    );
    expect(
      matterportFailure(new Error("SDK did not connect within 45 seconds")),
    ).toBe("network-or-model-timeout");
  });
});
