import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyPanoramaPixels,
  createPanoramaRenderHealthMonitor,
  decodePanoramaPixels,
  summarizePanoramaPixels,
  waitForPanoramaImage,
  type PanoramaPixels,
} from "./panorama-render-health";

const photograph = "data:image/jpeg;base64,/9j/AAAA";
const pixels = (values: readonly number[], alpha = 255): PanoramaPixels => ({
  width: 192,
  height: 108,
  data: Uint8ClampedArray.from({ length: 192 * 108 * 4 }, (_, offset) =>
    offset % 4 === 3 ? alpha : values[Math.floor(offset / 4) % values.length],
  ),
});
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => (resolve = finish));
  return { promise, resolve };
};
const settle = async () => {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve();
};
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("conservative scene pixel statistics", () => {
  it("identifies black and low-variation dark checker readbacks", () => {
    expect(classifyPanoramaPixels(pixels([0]))).toMatchObject({
      state: "blank",
      stats: { meanLuminance: 0, standardDeviation: 0, opaqueFraction: 1 },
    });
    const checker = classifyPanoramaPixels(pixels([20, 28]));
    expect(checker.state).toBe("blank");
    if (checker.state === "unavailable")
      throw new Error("Expected pixel stats");
    expect(checker.stats.meanLuminance).toBeCloseTo(24);
    expect(checker.stats.standardDeviation).toBeCloseTo(4);
  });

  it("does not classify white, detailed dark, or ordinary scenes as blank", () => {
    for (const shades of [[255], [0, 60], [45, 95, 180]])
      expect(classifyPanoramaPixels(pixels(shades)).state).toBe("visible");
    // The conservative boundary remains unknown to this heuristic, not blank.
    expect(classifyPanoramaPixels(pixels([35])).state).toBe("visible");
    expect(classifyPanoramaPixels(pixels([0, 16])).state).toBe("visible");
  });

  it("rejects transparent, incomplete and invalid decoded output", () => {
    expect(classifyPanoramaPixels(pixels([0], 0))).toEqual({
      state: "unavailable",
      reason: "invalid-image",
    });
    expect(
      summarizePanoramaPixels({ ...pixels([0]), width: 0 }),
    ).toBeUndefined();
    expect(
      summarizePanoramaPixels({
        width: 2,
        height: 1,
        data: new Uint8ClampedArray(4),
      }),
    ).toBeUndefined();
  });
});

describe("startup reception handoff", () => {
  it("reveals available output immediately without an extra loading allowance", async () => {
    vi.useFakeTimers();
    const visible = classifyPanoramaPixels(pixels([80, 160]));
    const sample = vi.fn().mockResolvedValue(visible);
    expect(await waitForPanoramaImage({ sample }, () => true)).toBe(visible);
    expect(sample).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps the reception for blank output until the next real image is available", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const visible = classifyPanoramaPixels(pixels([80, 160]));
    const sample = vi
      .fn()
      .mockResolvedValueOnce(classifyPanoramaPixels(pixels([0])))
      .mockResolvedValue(visible);
    const pending = waitForPanoramaImage({ sample }, () => true);
    await vi.advanceTimersByTimeAsync(249);
    expect(sample).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toBe(visible);
    expect(sample).toHaveBeenCalledTimes(2);
  });

  it("bounds persistently blank output and ignores a cancelled handoff", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const blank = classifyPanoramaPixels(pixels([0]));
    const sample = vi.fn().mockResolvedValue(blank);
    const pending = waitForPanoramaImage(
      { sample },
      () => true,
      undefined,
      500,
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(await pending).toBe(blank);
    const controller = new AbortController();
    const cancelled = waitForPanoramaImage(
      { sample },
      () => true,
      controller.signal,
    );
    await settle();
    controller.abort();
    await vi.advanceTimersByTimeAsync(250);
    expect(await cancelled).toEqual({
      state: "unavailable",
      reason: "aborted",
    });
  });

  it("does not disable camera controls when screenshot capture is unsupported", async () => {
    const sample = vi
      .fn()
      .mockResolvedValue({ state: "unavailable", reason: "unsupported" });
    expect(await waitForPanoramaImage({ sample }, () => true)).toEqual({
      state: "unavailable",
      reason: "unsupported",
    });
    expect(sample).toHaveBeenCalledTimes(1);
  });
});

describe("bounded public SDK render readback", () => {
  it("requests only a small scene screenshot and reports decoded statistics", async () => {
    vi.useFakeTimers();
    const takeScreenShot = vi.fn().mockResolvedValue(photograph);
    const decode = vi.fn().mockResolvedValue(pixels([80, 160]));
    const monitor = createPanoramaRenderHealthMonitor(
      { takeScreenShot },
      { decode },
    );
    expect(await monitor.sample()).toMatchObject({
      state: "visible",
      stats: { width: 192, height: 108, pixelCount: 20736 },
    });
    expect(takeScreenShot).toHaveBeenCalledExactlyOnceWith(
      { width: 192, height: 108 },
      { measurements: false, mattertags: false, sweeps: false, views: false },
    );
    expect(decode).toHaveBeenCalledExactlyOnceWith(
      photograph,
      expect.any(AbortSignal),
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps unsupported or failed capture/decode unknown instead of blank", async () => {
    expect(await createPanoramaRenderHealthMonitor(null).sample()).toEqual({
      state: "unavailable",
      reason: "unsupported",
    });
    for (const [capture, decode, reason] of [
      [
        () => Promise.reject(new Error("Provider failed")),
        () => Promise.resolve(pixels([0])),
        "capture-failed",
      ],
      [
        () => Promise.resolve("https://example.com/frame.jpg"),
        () => Promise.resolve(pixels([0])),
        "invalid-image",
      ],
      [
        () => Promise.resolve(photograph),
        () => Promise.reject(new Error("Bad JPEG")),
        "decode-failed",
      ],
      [
        () => Promise.resolve(photograph),
        () => Promise.resolve({ ...pixels([0]), width: 96 }),
        "invalid-image",
      ],
    ] as const) {
      const monitor = createPanoramaRenderHealthMonitor(
        { takeScreenShot: vi.fn(capture) },
        { decode },
      );
      expect(await monitor.sample()).toEqual({ state: "unavailable", reason });
    }
  });

  it("times out an uncancellable capture without issuing another until it settles", async () => {
    vi.useFakeTimers();
    const capture = deferred<string>();
    const takeScreenShot = vi
      .fn()
      .mockReturnValueOnce(capture.promise)
      .mockResolvedValue(photograph);
    const decode = vi.fn().mockResolvedValue(pixels([0]));
    const monitor = createPanoramaRenderHealthMonitor(
      { takeScreenShot },
      { decode, timeoutMs: 100 },
    );
    const pending = monitor.sample();
    expect(await monitor.sample()).toEqual({
      state: "unavailable",
      reason: "busy",
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toEqual({ state: "unavailable", reason: "timeout" });
    expect(await monitor.sample()).toEqual({
      state: "unavailable",
      reason: "busy",
    });
    expect(takeScreenShot).toHaveBeenCalledTimes(1);
    capture.resolve(photograph);
    await settle();
    expect(decode).not.toHaveBeenCalled();
    expect(await monitor.sample()).toMatchObject({ state: "blank" });
    expect(takeScreenShot).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds stalled decoding, aborts its image work and ignores late pixels", async () => {
    vi.useFakeTimers();
    const decoded = deferred<PanoramaPixels>();
    let decodingSignal: AbortSignal | undefined;
    const decode = vi.fn((_url: string, signal: AbortSignal) => {
      decodingSignal = signal;
      return decoded.promise;
    });
    const monitor = createPanoramaRenderHealthMonitor(
      { takeScreenShot: vi.fn().mockResolvedValue(photograph) },
      { decode, timeoutMs: 100 },
    );
    const pending = monitor.sample();
    await settle();
    await vi.advanceTimersByTimeAsync(100);
    expect(await pending).toEqual({ state: "unavailable", reason: "timeout" });
    expect(decodingSignal?.aborted).toBe(true);
    expect(await monitor.sample()).toEqual({
      state: "unavailable",
      reason: "busy",
    });
    decoded.resolve(pixels([0]));
    await settle();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("handles caller abort and disposal promptly with no late decode or lingering listeners", async () => {
    vi.useFakeTimers();
    for (const action of ["abort", "dispose"] as const) {
      const capture = deferred<string>();
      const signal = new AbortController();
      const removeListener = vi.spyOn(signal.signal, "removeEventListener");
      const decode = vi.fn().mockResolvedValue(pixels([0]));
      const monitor = createPanoramaRenderHealthMonitor(
        { takeScreenShot: vi.fn().mockReturnValue(capture.promise) },
        { decode },
      );
      const pending = monitor.sample(signal.signal);
      if (action === "abort") signal.abort();
      else monitor.dispose();
      expect(await pending).toEqual({
        state: "unavailable",
        reason: "aborted",
      });
      expect(removeListener).toHaveBeenCalledWith(
        "abort",
        expect.any(Function),
      );
      capture.resolve(photograph);
      await settle();
      expect(decode).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it("does not request a screenshot for an already-aborted or disposed sample", async () => {
    const takeScreenShot = vi.fn();
    const signal = new AbortController();
    signal.abort();
    const monitor = createPanoramaRenderHealthMonitor({ takeScreenShot });
    expect(await monitor.sample(signal.signal)).toEqual({
      state: "unavailable",
      reason: "aborted",
    });
    monitor.dispose();
    expect(await monitor.sample()).toEqual({
      state: "unavailable",
      reason: "aborted",
    });
    expect(takeScreenShot).not.toHaveBeenCalled();
  });
});

describe("browser decoder cleanup", () => {
  for (const outcome of ["success", "readback-failed", "aborted"] as const) {
    it(`waits for image decoding and cleans image/canvas resources after ${outcome}`, async () => {
      const decoding = deferred<void>();
      class FakeImage {
        static last: FakeImage;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        decoding = "";
        src = "";
        naturalWidth = 192;
        naturalHeight = 108;
        decode = () => decoding.promise;
        removeAttribute = vi.fn();
        constructor() {
          FakeImage.last = this;
        }
      }
      const drawImage = vi.fn();
      const getImageData = vi.fn(() => {
        if (outcome === "readback-failed") throw new Error("Readback failed");
        return { data: pixels([80]).data };
      });
      const canvas = {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage, getImageData }),
      };
      const createElement = vi.fn(() => canvas);
      vi.stubGlobal("Image", FakeImage);
      vi.stubGlobal("document", { createElement });
      const controller = new AbortController();
      const pending = decodePanoramaPixels(photograph, controller.signal);
      FakeImage.last.onload!();
      await settle();
      expect(drawImage).not.toHaveBeenCalled();
      if (outcome === "aborted") controller.abort();
      decoding.resolve();
      if (outcome === "success")
        await expect(pending).resolves.toMatchObject({
          width: 192,
          height: 108,
        });
      else await expect(pending).rejects.toThrow();
      await settle();
      if (outcome === "aborted") expect(createElement).not.toHaveBeenCalled();
      else expect(getImageData).toHaveBeenCalledExactlyOnceWith(0, 0, 192, 108);
      expect(canvas.width).toBe(0);
      expect(canvas.height).toBe(0);
      expect(FakeImage.last.onload).toBeNull();
      expect(FakeImage.last.onerror).toBeNull();
      expect(FakeImage.last.removeAttribute).toHaveBeenCalledExactlyOnceWith(
        "src",
      );
    });
  }

  it("releases image handlers and source when aborted before image load", async () => {
    class FakeImage {
      static last: FakeImage;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      decoding = "";
      src = "";
      removeAttribute = vi.fn();
      constructor() {
        FakeImage.last = this;
      }
    }
    vi.stubGlobal("Image", FakeImage);
    const signal = new AbortController();
    const pending = decodePanoramaPixels(photograph, signal.signal);
    signal.abort();
    await expect(pending).rejects.toThrow();
    expect(FakeImage.last.onload).toBeNull();
    expect(FakeImage.last.onerror).toBeNull();
    expect(FakeImage.last.removeAttribute).toHaveBeenCalledExactlyOnceWith(
      "src",
    );
  });
});
