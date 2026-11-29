/** Restricted service-to-service transport. The database connection stays at Edge;
 * the synthesis host receives a lease and saved text, never a database password. */
export function createRemoteNarrationQueue({
  url,
  workerSecret,
  fetcher = fetch,
}) {
  const origin = new URL(url);
  if (
    origin.protocol !== "https:" ||
    !/^[a-z0-9]+\.supabase\.co$/.test(origin.hostname) ||
    origin.username ||
    origin.password ||
    workerSecret.length < 32
  )
    throw new Error(
      "A Supabase project URL and private worker secret are required.",
    );
  let activeJob = null;
  async function call(method, payload) {
    const response = await fetcher(
      `${origin.origin}/functions/v1/guided-tour-generation-worker`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-guided-tour-worker": workerSecret,
        },
        body: JSON.stringify({ action: "worker-call", method, payload }),
        redirect: "error",
        signal: AbortSignal.timeout(45000),
      },
    );
    let value;
    try {
      value = await response.json();
    } catch {}
    if (!response.ok || !value || !("result" in value))
      throw new Error(
        `Narration queue request failed (HTTP ${response.status}); saved progress is retained.`,
      );
    return value.result;
  }
  return {
    syncSavedDescriptions: () => call("sync-saved", {}),
    async rpc(action, args = {}) {
      const result = await call("rpc", { action, args });
      if (action === "claim") activeJob = result;
      return result;
    },
    current: (job) => call("current", { job }),
    checkpoint: (job) => call("checkpoint", { job }),
    existing: (job, language, voice, hash) =>
      call("existing", { job, language, voice, hash }),
    renew: () =>
      activeJob ? call("renew", { job: activeJob }) : Promise.resolve(true),
    active: () => activeJob,
    release: () => {
      activeJob = null;
    },
  };
}
