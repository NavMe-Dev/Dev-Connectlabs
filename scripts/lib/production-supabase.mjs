import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
/** Uses existing project access for authorized server-side Storage operations.
 * Keys remain in process memory and are never printed or written to a file. */
export async function productionSupabase(project = "mrlljcfrybwwhdcbouqr") {
  if (project !== "mrlljcfrybwwhdcbouqr")
    throw new Error("Unexpected production project.");
  let key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    const access = (
      await readFile(join(homedir(), ".supabase/access-token"), "utf8")
    ).trim();
    const response = await fetch(
      `https://api.supabase.com/v1/projects/${project}/api-keys?reveal=true`,
      {
        headers: { Authorization: `Bearer ${access}` },
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      },
    );
    if (!response.ok)
      throw new Error(
        `Existing project Storage access unavailable (HTTP ${response.status}).`,
      );
    const keys = await response.json();
    key =
      keys.find((item) => item.name === "service_role" && item.api_key)
        ?.api_key ||
      keys.find((item) => item.type === "secret" && item.api_key)?.api_key;
  }
  if (!key)
    throw new Error("No existing server-side Storage key is available.");
  return createClient(`https://${project}.supabase.co`, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          redirect: "error",
          signal: AbortSignal.timeout(30000),
        }),
    },
  });
}
