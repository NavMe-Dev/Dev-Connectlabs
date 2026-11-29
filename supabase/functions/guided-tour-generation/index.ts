import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createGenerationHandler } from "../_shared/guided-tour-generation-handler.ts";
import { generationRuntime } from "../_shared/guided-tour-generation-runtime.ts";
Deno.serve(
  createGenerationHandler({
    ...generationRuntime,
    allowedOrigins: [
      "http://127.0.0.1:5173",
      "http://localhost:5173",
      "https://connectlabs.navme.space",
      "https://connectlabs.onrender.com",
      ...(Deno.env.get("ALLOWED_ORIGINS") || "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
    ],
    wake: () =>
      EdgeRuntime.waitUntil(generationRuntime.process().catch(() => {})),
  }),
);
