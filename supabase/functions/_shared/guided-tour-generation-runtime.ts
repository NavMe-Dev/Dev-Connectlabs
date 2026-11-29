import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { createLocalGenerationRuntime } from "./guided-tour-local-runtime.ts";

// The production API only administers the existing English female Chatterbox
// queue. Synthesis runs on its supervised local worker, never at Edge or playback.
const env = (name: string) => Deno.env.get(name) || "";
const url = env("SUPABASE_URL");
const admin = createClient(url, env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});
async function authorize(tourId: string, token: string) {
  const identity = await admin.auth.getUser(token);
  if (identity.error || !identity.data.user) return null;
  const caller = createClient(url, env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const tour = await caller
    .from("guided_tours")
    .select("id")
    .eq("id", tourId)
    .maybeSingle();
  return tour.error || !tour.data ? null : identity.data.user.id;
}
export const generationRuntime = createLocalGenerationRuntime({
  env,
  admin,
  url,
  authorize,
});
