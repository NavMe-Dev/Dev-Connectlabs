import type { MpSdk } from "@matterport/sdk";

export type PanoramaTransitionSurface = {
  phase: "idle" | "holding" | "releasing";
  url?: string;
};
export type PanoramaTransitionController = {
  run: <T>(
    move: (photographicCover: boolean) => Promise<T>,
    isCurrent: () => boolean,
  ) => Promise<T | undefined>;
  cancel: () => void;
  dispose: () => void;
};
type ImageSize = { width: number; height: number };
type Decode = (url: string) => Promise<ImageSize>;
const CAPTURE_TIMEOUT_MS = 2500;
const PAINT_TIMEOUT_MS = 1000;
const ARRIVAL_WARMUP_MS = 5000;
const REVEAL_MS = 400;
const CANCELLED = Symbol("cancelled panorama transition");
const TIMED_OUT = Symbol("timed out panorama operation");

const imageDataUrl = (url: unknown): url is string =>
  typeof url === "string" &&
  /^data:image\/(?:jpe?g|png|webp);base64,[a-z\d+/]+={0,2}$/i.test(url);

async function decodeImage(url: string): Promise<ImageSize> {
  if (!imageDataUrl(url)) throw new Error("Invalid panorama snapshot.");
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  await image.decode();
  if (!image.complete || image.naturalWidth <= 0 || image.naturalHeight <= 0)
    throw new Error("The panorama snapshot could not be decoded.");
  return { width: image.naturalWidth, height: image.naturalHeight };
}

// The supported SDK screenshot API is limited to 4096 × 4096. Preserve the actual
// display density: use an opaque cover instead of shrinking a larger frame.
// https://matterport.github.io/showcase-sdk/docs/reference/current/modules/renderer.html#takescreenshot
export async function capturePanoramaFrame(
  renderer: Pick<MpSdk.Renderer, "takeScreenShot"> | null | undefined,
  viewport: ImageSize & { pixelRatio?: number },
  decode: Decode = decodeImage,
): Promise<string | undefined> {
  if (!renderer?.takeScreenShot) return undefined;
  const density = viewport.pixelRatio ?? 1;
  if (
    ![viewport.width, viewport.height, density].every(
      (value) => Number.isFinite(value) && value > 0,
    )
  )
    return undefined;
  const resolution = {
    width: Math.ceil(viewport.width * density),
    height: Math.ceil(viewport.height * density),
  };
  if (
    resolution.width > 4096 ||
    resolution.height > 4096 ||
    resolution.width * resolution.height > 12_000_000
  )
    return undefined;
  try {
    const url = await renderer.takeScreenShot(resolution, {
      measurements: false,
      mattertags: false,
      sweeps: false,
      views: false,
    });
    if (!imageDataUrl(url)) return undefined;
    const actual = await decode(url);
    return actual.width === resolution.width &&
      actual.height === resolution.height
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

const nextPaint = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

// A previous photographic frame (or an opaque branded surface when capture is
// unavailable) covers only this application's deliberate navigation. The five
// second dwell gives native imagery time to stream; it is not a texture-ready
// assertion, since the provider exposes no image-completeness observable.
export function createPanoramaTransition({
  capture,
  present,
  paint = nextPaint,
  decode = decodeImage,
  arrivalWarmupMs = ARRIVAL_WARMUP_MS,
  holdBeforeCapture = false,
}: {
  capture: () => Promise<string | undefined>;
  present: (surface: PanoramaTransitionSurface) => void;
  paint?: () => Promise<void>;
  decode?: Decode;
  /** Callers with an observed image-readiness check need no artificial dwell. */
  arrivalWarmupMs?: number;
  holdBeforeCapture?: boolean;
}): PanoramaTransitionController {
  let generation = 0;
  let disposed = false;
  let nativeMove: Promise<unknown> | undefined;
  const cancellations = new Set<() => void>();
  function cancel() {
    generation++;
    for (const stop of [...cancellations]) stop();
    present({ phase: "idle" });
  }

  async function run<T>(
    move: (photographicCover: boolean) => Promise<T>,
    isCurrent: () => boolean,
  ): Promise<T | undefined> {
    if (disposed || !isCurrent()) return undefined;
    cancel();
    const token = generation;
    const active = () => !disposed && generation === token && isCurrent();
    let stopped = false;
    let poll: ReturnType<typeof setTimeout> | undefined;
    let stop = () => {};
    const cancelled = new Promise<typeof CANCELLED>((resolve) => {
      stop = () => {
        if (stopped) return;
        stopped = true;
        if (poll !== undefined) clearTimeout(poll);
        resolve(CANCELLED);
      };
    });
    cancellations.add(stop);
    const check = () => {
      if (!active()) {
        if (generation === token) present({ phase: "idle" });
        stop();
        return;
      }
      poll = setTimeout(check, 32);
    };
    check();
    async function bounded<Value>(
      operation: Promise<Value>,
      milliseconds: number,
    ) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), milliseconds);
      });
      try {
        return await Promise.race([operation, cancelled, timeout]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }
    async function delay(milliseconds: number) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const elapsed = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, milliseconds);
      });
      try {
        return await Promise.race([elapsed, cancelled]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }
    try {
      // Manual equipment selection can start another generation without the
      // room navigation lock. Wait out the SDK command before capturing its
      // camera or issuing the latest request; cancelled waiters never proceed.
      const previousMove = nativeMove;
      if (previousMove) {
        await Promise.race([
          previousMove.then(
            () => undefined,
            () => undefined,
          ),
          cancelled,
        ]);
        if (!active()) return undefined;
      }
      if (holdBeforeCapture) present({ phase: "holding" });
      const captureAndDecode = async () => {
        try {
          const url = await capture();
          if (!active() || !imageDataUrl(url)) return undefined;
          await decode(url);
          return active() ? url : undefined;
        } catch {
          return undefined;
        }
      };
      const captured = await bounded(captureAndDecode(), CAPTURE_TIMEOUT_MS);
      if (!active() || captured === CANCELLED) return undefined;
      const url = typeof captured === "string" ? captured : undefined;
      // Even a failed/timed-out capture paints a branded opaque surface before
      // any move. The provider's own fade remains a fallback if the application
      // cover is cancelled while a native movement is still settling.
      present({ phase: "holding", ...(url ? { url } : {}) });
      const painted = await bounded(paint(), PAINT_TIMEOUT_MS);
      if (!active() || painted === CANCELLED || painted === TIMED_OUT)
        return undefined;
      // A provider movement cannot be aborted. Cancellation clears the surface
      // immediately, but the caller must retain its navigation lock until this
      // command settles so a late old camera move cannot override a new one.
      const issued = Promise.resolve().then<T | typeof CANCELLED>(() =>
        active() ? move(Boolean(url)) : CANCELLED,
      );
      nativeMove = issued;
      let result: T | typeof CANCELLED;
      try {
        result = await issued;
      } finally {
        if (nativeMove === issued) nativeMove = undefined;
      }
      if (!active() || result === CANCELLED) return undefined;
      // move resolves only after the caller observes the real destination.
      if (
        (await delay(Math.max(0, arrivalWarmupMs))) === CANCELLED ||
        !active()
      )
        return undefined;
      present({ phase: "releasing", ...(url ? { url } : {}) });
      if ((await delay(REVEAL_MS)) === CANCELLED || !active()) return undefined;
      return result;
    } finally {
      cancellations.delete(stop);
      stop();
      if (generation === token) present({ phase: "idle" });
    }
  }
  return {
    run,
    cancel,
    dispose() {
      disposed = true;
      cancel();
    },
  };
}
