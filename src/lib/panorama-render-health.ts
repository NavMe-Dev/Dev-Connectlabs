import type { MpSdk } from "@matterport/sdk";

export type PanoramaPixels = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
};
export type PanoramaPixelStats = {
  width: number;
  height: number;
  pixelCount: number;
  meanLuminance: number;
  standardDeviation: number;
  opaqueFraction: number;
};
type UnavailableReason =
  | "unsupported"
  | "busy"
  | "aborted"
  | "timeout"
  | "capture-failed"
  | "decode-failed"
  | "invalid-image";
export type PanoramaRenderHealth =
  | { state: "visible" | "blank"; stats: PanoramaPixelStats }
  | { state: "unavailable"; reason: UnavailableReason };
export type PanoramaPixelDecoder = (
  url: string,
  signal: AbortSignal,
) => Promise<PanoramaPixels>;

const resolution = { width: 192, height: 108 };
const visibility = {
  measurements: false,
  mattertags: false,
  sweeps: false,
  views: false,
};
const unavailable = (reason: UnavailableReason): PanoramaRenderHealth => ({
  state: "unavailable",
  reason,
});
const imageDataUrl = (url: unknown): url is string =>
  typeof url === "string" &&
  url.length <= 4_000_000 &&
  /^data:image\/(?:jpe?g|png|webp);base64,[a-z\d+/]+={0,2}$/i.test(url);

export function summarizePanoramaPixels({
  width,
  height,
  data,
}: PanoramaPixels): PanoramaPixelStats | undefined {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    data.length !== width * height * 4
  )
    return undefined;
  let mean = 0,
    squaredDifferences = 0,
    opaque = 0;
  const pixelCount = width * height;
  for (let pixel = 0; pixel < pixelCount; pixel++) {
    const offset = pixel * 4;
    const luminance =
      data[offset] * 0.2126 +
      data[offset + 1] * 0.7152 +
      data[offset + 2] * 0.0722;
    const delta = luminance - mean;
    mean += delta / (pixel + 1);
    squaredDifferences += delta * (luminance - mean);
    if (data[offset + 3] >= 250) opaque++;
  }
  return {
    width,
    height,
    pixelCount,
    meanLuminance: mean,
    standardDeviation: Math.sqrt(Math.max(0, squaredDifferences / pixelCount)),
    opaqueFraction: opaque / pixelCount,
  };
}

// This only identifies nearly uniform dark output, including the provider's
// dark checker. "visible" does not certify textures, sharpness, or scene quality.
export function classifyPanoramaPixels(
  pixels: PanoramaPixels,
): PanoramaRenderHealth {
  const stats = summarizePanoramaPixels(pixels);
  if (!stats || stats.opaqueFraction < 0.98)
    return unavailable("invalid-image");
  return {
    state:
      stats.meanLuminance < 35 && stats.standardDeviation < 8
        ? "blank"
        : "visible",
    stats,
  };
}

export function decodePanoramaPixels(
  url: string,
  signal: AbortSignal,
): Promise<PanoramaPixels> {
  if (!imageDataUrl(url) || signal.aborted)
    return Promise.reject(new Error("Panorama image unavailable."));
  return new Promise((resolve, reject) => {
    const image = new Image();
    let finished = false;
    const cleanup = () => {
      signal.removeEventListener("abort", abort);
      image.onload = null;
      image.onerror = null;
      image.removeAttribute("src");
    };
    const fail = () => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(new Error("Panorama image could not be decoded."));
    };
    const abort = () => fail();
    image.onload = () => {
      void (async () => {
        try {
          await image.decode();
          if (finished || signal.aborted) return;
          const { naturalWidth: width, naturalHeight: height } = image;
          if (width !== resolution.width || height !== resolution.height)
            return fail();
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          try {
            const context = canvas.getContext("2d", {
              willReadFrequently: true,
            });
            if (!context) return fail();
            context.drawImage(image, 0, 0);
            const pixels = context.getImageData(0, 0, width, height);
            finished = true;
            cleanup();
            resolve({ width, height, data: pixels.data });
          } finally {
            canvas.width = 0;
            canvas.height = 0;
          }
        } catch {
          fail();
        }
      })();
    };
    image.onerror = fail;
    image.decoding = "async";
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) return abort();
    try {
      image.src = url;
    } catch {
      fail();
    }
  });
}

// Screenshots are a small diagnostic readback through the public SDK. They do
// not alter camera, CSS, DPR, quality settings, or the embedded viewer lifecycle.
export function createPanoramaRenderHealthMonitor(
  renderer: Pick<MpSdk.Renderer, "takeScreenShot"> | null | undefined,
  {
    timeoutMs = 2500,
    decode = decodePanoramaPixels,
  }: { timeoutMs?: number; decode?: PanoramaPixelDecoder } = {},
) {
  const timeout =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? Math.min(timeoutMs, 10_000)
      : 2500;
  let pending = false;
  let disposed = false;
  let stopCurrent: (() => void) | undefined;
  return {
    async sample(signal?: AbortSignal): Promise<PanoramaRenderHealth> {
      if (disposed || signal?.aborted) return unavailable("aborted");
      if (!renderer?.takeScreenShot) return unavailable("unsupported");
      // An SDK readback cannot be cancelled. Keep its slot until it actually
      // settles, even if its caller has already timed out or moved elsewhere.
      if (pending) return unavailable("busy");
      pending = true;
      const controller = new AbortController();
      let cancelled: PanoramaRenderHealth | undefined;
      let cancel = (_reason: "aborted" | "timeout") => {};
      const stopped = new Promise<PanoramaRenderHealth>((resolve) => {
        cancel = (reason) => {
          cancelled ??= unavailable(reason);
          controller.abort();
          resolve(cancelled);
        };
      });
      const abort = () => cancel("aborted");
      stopCurrent = abort;
      signal?.addEventListener("abort", abort, { once: true });
      const timer = setTimeout(() => cancel("timeout"), timeout);
      if (signal?.aborted) abort();
      const operation = (async (): Promise<PanoramaRenderHealth> => {
        try {
          if (cancelled) return cancelled;
          let url: string;
          try {
            url = await renderer.takeScreenShot(resolution, visibility);
          } catch {
            return cancelled ?? unavailable("capture-failed");
          }
          if (cancelled) return cancelled;
          if (!imageDataUrl(url)) return unavailable("invalid-image");
          let pixels: PanoramaPixels;
          try {
            pixels = await decode(url, controller.signal);
          } catch {
            return cancelled ?? unavailable("decode-failed");
          }
          if (cancelled) return cancelled;
          if (
            pixels.width !== resolution.width ||
            pixels.height !== resolution.height
          )
            return unavailable("invalid-image");
          return classifyPanoramaPixels(pixels);
        } catch {
          return cancelled ?? unavailable("invalid-image");
        } finally {
          pending = false;
        }
      })();
      try {
        return await Promise.race([operation, stopped]);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        if (stopCurrent === abort) stopCurrent = undefined;
        controller.abort();
      }
    },
    dispose() {
      disposed = true;
      stopCurrent?.();
    },
  };
}

/** Keep the startup photograph until the provider stops returning blank output.
 * A missing screenshot API is inconclusive, so it cannot disable working SDK
 * controls. The caller separately verifies the live camera and sweep.
 */
export async function waitForPanoramaImage(
  monitor: Pick<ReturnType<typeof createPanoramaRenderHealthMonitor>, "sample">,
  isCurrent: () => boolean,
  signal?: AbortSignal,
  timeoutMs = 15_000,
): Promise<PanoramaRenderHealth> {
  const deadline = performance.now() + timeoutMs;
  while (isCurrent() && !signal?.aborted) {
    const image = await monitor.sample(signal);
    if (!isCurrent() || signal?.aborted) return unavailable("aborted");
    if (image.state !== "blank" || performance.now() >= deadline) return image;
    await new Promise<void>((resolve) => setTimeout(resolve, 250));
  }
  return unavailable("aborted");
}
