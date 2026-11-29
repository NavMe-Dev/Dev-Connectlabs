import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createGenerationHandler } from "../_shared/guided-tour-generation-handler.ts";
import { generationRuntime } from "../_shared/guided-tour-generation-runtime.ts";
// Service-to-service worker only. Browser/admin actions are denied here;
// the process action authenticates the dedicated secret before the disabled gate.
Deno.serve(
  createGenerationHandler({
    ...generationRuntime,
    allowedOrigins: [],
    authorize: async () => null,
    wake: () => {},
  }),
);
