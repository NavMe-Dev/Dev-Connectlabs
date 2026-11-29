import type { MpSdk } from "@matterport/sdk";
import { message } from "./client";
import { validPosition, type Position } from "./matterport";

export function sdkError(error: unknown, applicationKey = "") {
  let detail = typeof error === "string" ? error : message(error);
  if (applicationKey) detail = detail.replaceAll(applicationKey, "[redacted]");
  return detail
    .replace(/[A-Za-z0-9_-]+@(?=https?:)/g, "[redacted]@")
    .replace(/([?&]applicationKey=)[^&\s]+/gi, "$1[redacted]");
}

export type MatterportFailure =
  | "model-unavailable"
  | "origin-not-allowed"
  | "network-or-model-timeout"
  | "sdk-error";

export function matterportFailure(error: unknown): MatterportFailure {
  const detail = typeof error === "string" ? error : message(error);
  if (/KeyReferrerMismatch|key\/referrer mismatch/i.test(detail))
    return "origin-not-allowed";
  if (
    /model (?:not |un)available|model not found|appphase\.error/i.test(detail)
  )
    return "model-unavailable";
  if (/did not connect within/i.test(detail)) return "network-or-model-timeout";
  return "sdk-error";
}

// The official initializer expects an existing iframe to already have its URL/key.
// A late connection is disconnected after abort/timeout; no SDK object is global.
export async function connectMatterport(
  frame: HTMLIFrameElement,
  key: string,
  signal: AbortSignal,
  timeoutMs = 45000,
): Promise<{ sdk: MpSdk; dispose: () => void }> {
  if (signal.aborted) throw new DOMException("Viewer closed.", "AbortError");
  let stopped = false;
  let connection: MpSdk | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: () => void = () => {};
  const disconnect = (sdk?: MpSdk) => {
    try {
      sdk?.disconnect();
    } catch {
      // Showcase can close its messaging bridge before React tears it down.
      // Still release our timers/listeners and preserve the original failure.
    }
  };
  const dispose = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
    disconnect(connection);
  };
  try {
    const pending = (async () => {
      const { setupSdk } = await import("@matterport/sdk");
      if (stopped) throw new DOMException("Viewer closed.", "AbortError");
      connection = await setupSdk(key, { iframe: frame });
      if (stopped) {
        disconnect(connection);
        throw new DOMException("Viewer closed.", "AbortError");
      }
      const state = await connection.App.state.waitUntil(
        (state) =>
          state.phase === connection!.App.Phase.PLAYING ||
          state.phase === connection!.App.Phase.ERROR,
      );
      if (state.phase === connection.App.Phase.ERROR)
        throw new Error(
          "3D model unavailable (appphase.error). Check that the model is active and shared for external viewing.",
        );
      return connection;
    })();
    const sdk = await Promise.race([
      pending,
      new Promise<never>((_, reject) => {
        abort = () => reject(new DOMException("Viewer closed.", "AbortError"));
        signal.addEventListener("abort", abort, { once: true });
        timer = setTimeout(
          () =>
            reject(
              new Error(
                `3D Viewer SDK did not connect within ${Math.round(timeoutMs / 1000)} seconds. Check model access, browser verification, and the SDK key's allowed origins for ${window.location.origin}.`,
              ),
            ),
          timeoutMs,
        );
      }),
    ]);
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
    if (stopped) throw new DOMException("Viewer closed.", "AbortError");
    return { sdk, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

export async function raycastPosition(
  sdk: Pick<MpSdk, "Renderer">,
  point: { x: number; y: number },
): Promise<Position> {
  if (!sdk.Renderer?.getWorldPositionData)
    throw new Error("Surface picking is unavailable for this 3D model.");
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y))
    throw new Error("Choose a point inside the viewer.");
  // No plane height or invented XYZ: the SDK raycasts the actual model geometry.
  const hit = await sdk.Renderer.getWorldPositionData(point);
  if (!hit.position || !validPosition(hit.position))
    throw new Error(
      "No model surface was found there. Choose a visible floor, wall, or desk.",
    );
  return { ...hit.position };
}
