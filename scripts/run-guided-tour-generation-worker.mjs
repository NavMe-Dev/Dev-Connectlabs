/** Run under an existing process supervisor. Jobs/leases live in Supabase,
 * so restarting this process does not replay a reserved provider request. */
import { setTimeout as delay } from "node:timers/promises";

const projectUrl = process.env.SUPABASE_URL;
const workerSecret = process.env.GUIDED_TOUR_WORKER_SECRET || "";
if (
  !projectUrl ||
  !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(projectUrl) ||
  workerSecret.length < 32
)
  throw new Error(
    "Set SUPABASE_URL and a server-only GUIDED_TOUR_WORKER_SECRET (at least 32 characters).",
  );
const abort = new AbortController();
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => abort.abort());
let failureCount = 0;
while (!abort.signal.aborted) {
  try {
    // A shutdown stops scheduling new work. Let an in-flight unit finish;
    // the server will hold an uncertain request for review if it is terminated.
    const response = await fetch(
      `${projectUrl.replace(/\/$/, "")}/functions/v1/guided-tour-generation-worker`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-guided-tour-worker": workerSecret,
        },
        body: JSON.stringify({ action: "process" }),
        signal: AbortSignal.timeout(115000),
      },
    );
    if (!response.ok)
      throw new Error(`Worker endpoint returned HTTP ${response.status}.`);
    const result = await response.json();
    if (typeof result.processed !== "boolean")
      throw new Error("Worker returned invalid progress.");
    failureCount = 0;
  } catch (error) {
    failureCount++;
    // Never log request headers, secrets, or provider bodies.
    console.error(
      error instanceof Error ? error.message : "Worker request failed.",
    );
  }
  try {
    await delay(
      Math.min(60000, 5000 * 2 ** Math.min(failureCount, 4)),
      undefined,
      { signal: abort.signal },
    );
  } catch {
    break;
  }
}
