import { createGenerationHandler } from "../../supabase/functions/_shared/guided-tour-generation-handler.ts";
import { runGenerationUnit } from "../../supabase/functions/_shared/guided-tour-generation-worker.ts";

/** The HTTP administration service stays available while its worker is paused.
 * Models run in child Python processes; the visitor/frontend imports none of this.
 */
export function createLocalNarrationService({
  queue,
  translator,
  speech,
  storage,
  authorize,
  allowedOrigins = ["http://127.0.0.1:5173", "http://localhost:5173"],
  allowDraftVoices = false,
  workerEnabled = true,
  onError = () => {},
  heartbeat = async () => {},
  canProcess = async () => true,
}) {
  let running = false,
    paused = !workerEnabled,
    closed = false,
    lastSeenAt = null;
  let activeAbort = null,
    loopPromise = null,
    processing = false,
    gateOpen = false,
    lastSavedSync = 0;
  const workerStatus = () => ({
    online: running && !paused && !closed && gateOpen,
    lastSeenAt,
    provider: "local-chatterbox",
  });
  let heartbeatPending = false;
  const heartbeatTimer = setInterval(() => {
    if (running && !paused && !closed) lastSeenAt = new Date().toISOString();
    if (heartbeatPending) return;
    heartbeatPending = true;
    (async () => {
      if (!(await queue.renew()))
        activeAbort?.abort(
          new Error("Generation lease was cancelled or expired."),
        );
      await heartbeat(workerStatus());
    })()
      .catch(onError)
      .finally(() => {
        heartbeatPending = false;
      });
  }, 15000);
  heartbeatTimer.unref();
  async function processUnit() {
    if (paused || closed || processing) return false;
    processing = true;
    activeAbort = new AbortController();
    const signal = activeAbort.signal;
    try {
      gateOpen = await canProcess();
      if (!gateOpen) return false;
      if (queue.syncSavedDescriptions && Date.now() - lastSavedSync >= 30000) {
        await queue.syncSavedDescriptions();
        lastSavedSync = Date.now();
      }
      return await runGenerationUnit({
        enabled: () => !paused && !closed,
        rpc: queue.rpc,
        current: queue.current,
        existing: queue.existing,
        upload: storage.upload,
        checkpoint: async (job) => {
          if (!(await canProcess()))
            throw new Error("Local generation was disabled.");
          await queue.checkpoint(job);
        },
        speechLimit: 1000000,
        translationLimit: 1000000,
        speechCharacters: (script) => Array.from(script).length,
        validateScript(script) {
          if (
            typeof script !== "string" ||
            !script.trim() ||
            script.length > 5000
          )
            throw new Error("Narration must contain 1–5000 characters.");
        },
        translate: () =>
          Promise.reject(
            new Error("Only English female narration is enabled."),
          ),
        synthesize: async (script, language, voice) => {
          if (language !== "en-US" || voice !== "female")
            throw new Error("Only English female narration is enabled.");
          const job = queue.active();
          return speech.synthesize(script, language, voice, {
            signal,
            ...(job?.force_regenerate ? { regenerateKey: job.id } : {}),
          });
        },
      });
    } finally {
      activeAbort = null;
      queue.release();
      processing = false;
    }
  }
  function wake() {
    if (loopPromise || closed || paused) return;
    loopPromise = (async () => {
      running = true;
      lastSeenAt = new Date().toISOString();
      while (!closed && !paused) {
        try {
          if (await processUnit()) continue;
        } catch (error) {
          onError(error);
        }
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
      running = false;
    })().finally(() => {
      loopPromise = null;
    });
  }
  const handler = createGenerationHandler({
    allowedOrigins,
    enabled: () => !closed,
    configured: () => true,
    workerSecret: "",
    authorize,
    workerStatus,
    disabledReason: () => "Local narration administration is unavailable.",
    process: processUnit,
    wake,
    rpc: (action, payload) =>
      action === "status"
        ? queue.status(payload.tour_id, payload.actor_id)
        : action === "enqueue"
          ? queue.enqueue(payload)
          : queue.rpc(action, payload),
    control: (action, payload) =>
      action === "generate"
        ? queue.generate(payload)
        : action === "regenerate"
          ? queue.regenerate(payload)
          : queue.control(action, payload),
  });
  wake();
  return {
    handler,
    workerStatus,
    processUnit,
    cancelActive(jobId) {
      if (queue.active()?.id === jobId)
        activeAbort?.abort(new Error("Cancelled by administrator."));
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
      wake();
    },
    async close() {
      closed = true;
      activeAbort?.abort(
        new Error("Local worker stopped; saved job will be recoverable."),
      );
      clearInterval(heartbeatTimer);
      await heartbeat({
        ...workerStatus(),
        online: false,
        lastSeenAt: new Date().toISOString(),
      }).catch(onError);
      await loopPromise;
      await translator?.close();
      await speech.close();
    },
    allowDraftVoices,
  };
}
