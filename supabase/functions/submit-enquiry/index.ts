import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createEnquiryHandler } from "../_shared/enquiry-handler.ts";
import {
  admin,
  allowedOrigins,
  serviceKey,
  deliverEnquiryEmails,
} from "../_shared/enquiry-email-runtime.ts";

// The service credential stays in this server-only runtime. It is never read
// by the frontend, returned to the browser, or included in logs.
Deno.serve(
  createEnquiryHandler({
    allowedOrigins,
    rateSecret: serviceKey,
    submit: async (args) => {
      if (!admin) return { data: null, error: { message: "Not configured" } };
      const { data, error } = await admin.rpc("spatial_submit_enquiry", args);
      return { data, error };
    },
    notify: deliverEnquiryEmails,
  }),
);
