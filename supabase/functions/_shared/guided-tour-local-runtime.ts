// Administration/queue only. No model, translation or speech code runs at Edge.
// @ts-ignore Pinned Deno npm dependency.
import postgres from "npm:postgres@4.1.1";
// @ts-ignore Shared portable queue module is verified with the real SQL suite.
import { createLocalNarrationQueue } from "./guided-tour-local-queue.mjs";

export function createLocalGenerationRuntime(input: {
  env: (name: string) => string;
  admin: any;
  url: string;
  authorize: (tourId: string, token: string) => Promise<string | null>;
}) {
  const { env, admin, url, authorize } = input;
  const connectionUrl = () =>
    env("LOCAL_NARRATION_DATABASE_URL") || env("SUPABASE_DB_URL");
  const validConnection = () => {
    try {
      const connection = new URL(connectionUrl()),
        project = new URL(url).hostname.split(".")[0];
      return (
        connection.hostname === `db.${project}.supabase.co` ||
        (connection.hostname.endsWith(".pooler.supabase.com") &&
          decodeURIComponent(connection.username).endsWith(`.${project}`))
      );
    } catch {
      return false;
    }
  };
  const configured = () =>
    Boolean(validConnection() && env("SUPABASE_SERVICE_ROLE_KEY"));
  const enabled = () =>
    configured() && env("GUIDED_TOUR_LOCAL_ADMIN_ENABLED") === "true";
  let queue: any;
  function getQueue() {
    if (!configured())
      throw new Error(
        "The approved local-generation queue connection is not configured.",
      );
    if (!queue) {
      const sql = postgres(connectionUrl(), {
        max: 1,
        prepare: false,
        ssl: { rejectUnauthorized: true },
        idle_timeout: 20,
        onnotice: () => {},
      });
      const wrap = (connection: any): any => ({
        query: async (text: string, parameters: unknown[] = []) => ({
          rows: await connection.unsafe(text, parameters),
        }),
        exec: (text: string) => connection.unsafe(text),
        transaction: (fn: (tx: any) => Promise<unknown>) =>
          connection.begin((tx: any) => fn(wrap(tx))),
      });
      queue = createLocalNarrationQueue({ db: wrap(sql) });
    }
    return queue;
  }
  async function workerStatus() {
    const offline = {
      online: false,
      lastSeenAt: null as string | null,
      provider: "local-chatterbox",
    };
    try {
      const { data, error } = await admin.storage
        .from("guided-tour-drafts")
        .download("_workers/local-narration.json");
      if (error || !data || data.size > 4096) return offline;
      const value = JSON.parse(await data.text()),
        timestamp = Date.parse(value.lastSeenAt),
        age = Date.now() - timestamp;
      if (value.provider !== "local-chatterbox" || !Number.isFinite(timestamp))
        return offline;
      return {
        ...offline,
        lastSeenAt: new Date(timestamp).toISOString(),
        online: value.online === true && age >= -5000 && age < 45000,
      };
    } catch {
      return offline;
    }
  }
  return {
    enabled,
    configured,
    authorize,
    workerStatus,
    provider: "local-chatterbox",
    disabledReason: () =>
      configured()
        ? "English narration generation is paused. Saved descriptions and pending audio are retained."
        : "The narration queue connection is unavailable. Saved descriptions and pending audio are retained.",
    workerSecret: env("GUIDED_TOUR_WORKER_SECRET"),
    workerCall: async (method: string, payload: Record<string, any>) => {
      const q = getQueue();
      const job = payload.job;
      if (method === "sync-saved") return q.syncSavedDescriptions();
      if (method === "rpc") {
        if (
          !["claim", "start", "register", "asset", "reuse", "fail"].includes(
            payload.action,
          )
        )
          throw new Error("Unsupported worker operation.");
        return q.rpc(payload.action, payload.args || {});
      }
      if (
        !job ||
        !/^[a-f0-9-]{36}$/i.test(job.id || "") ||
        !/^[a-f0-9-]{36}$/i.test(job.lease_token || "")
      )
        throw new Error("A valid generation lease is required.");
      if (method === "renew") return q.renew(job);
      await q.checkpoint(job);
      if (method === "checkpoint") return true;
      if (method === "current") return q.current(job);
      if (method === "existing") {
        if (
          payload.language !== "en-US" ||
          payload.voice !== "female" ||
          !/^[a-f0-9]{64}$/.test(payload.hash || "")
        )
          throw new Error("Only the English female recording is supported.");
        return q.existing(job, payload.language, payload.voice, payload.hash);
      }
      throw new Error("Unsupported worker method.");
    },
    process: async () => false,
    rpc: async (action: string, payload: Record<string, any>) =>
      action === "status"
        ? getQueue().status(payload.tour_id, payload.actor_id)
        : action === "enqueue"
          ? getQueue().enqueue(payload)
          : Promise.reject(new Error("Unsupported local queue action.")),
    control: async (action: string, payload: Record<string, unknown>) =>
      action === "generate"
        ? getQueue().generate(payload)
        : action === "regenerate"
          ? getQueue().regenerate(payload)
          : getQueue().control(action, payload),
  };
}
