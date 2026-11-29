import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { createEmailAdminHandler } from "../_shared/enquiry-email-admin-handler.ts";
import { emailSettingsError } from "../_shared/enquiry-email-contract.ts";
import {
  admin,
  allowedOrigins,
  supabaseUrl,
  emailStore,
  resend,
  deliverEmail,
} from "../_shared/enquiry-email-runtime.ts";

Deno.serve(
  createEmailAdminHandler({
    allowedOrigins,
    authorize: async (buildingId, token) => {
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data.user) return false;
      // Read as the caller as well as checking the exact workspace owner. Never
      // authorize from user_metadata or a browser-supplied role.
      const caller = createClient(
        supabaseUrl,
        Deno.env.get("SUPABASE_ANON_KEY") || "",
        {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        },
      );
      const result = await caller
        .from("spatial_buildings")
        .select("id")
        .eq("id", buildingId)
        .eq("owner_id", data.user.id)
        .maybeSingle();
      return !result.error && Boolean(result.data);
    },
    perform: async (action, body) => {
      const buildingId = body.buildingId as string;
      const settings = await emailStore.settings(buildingId);
      let configured = false;
      let configurationMessage = "Email Not Configured";
      if (resend.configured && settings && !emailSettingsError(settings)) {
        try {
          configured = await resend.verified(settings);
          configurationMessage = configured
            ? "Resend configured · sender domain verified"
            : "Email Not Configured — verify the sender domain in Resend, then check configuration.";
        } catch {
          configurationMessage =
            "Email Not Configured — Resend verification is unavailable. Check the API key permissions and sender domain.";
        }
      }
      if (
        action === "verify" &&
        settings &&
        !emailSettingsError(settings) &&
        resend.configured
      ) {
        const domainId = await resend.findDomain(settings.sender_domain);
        const { data, error } = await admin
          .from("spatial_enquiry_email_settings")
          .update({
            provider_domain_id: domainId,
            domain_verified_at: domainId ? new Date().toISOString() : null,
          })
          .eq("building_id", buildingId)
          .eq("sender_email", settings.sender_email)
          .eq("sender_domain", settings.sender_domain)
          .select("building_id")
          .maybeSingle();
        if (error || !data) throw new Error("Configuration changed; refresh.");
        configured = Boolean(domainId);
        configurationMessage = domainId
          ? "Resend configured · sender domain verified"
          : "Email Not Configured — sender domain is not verified for sending in Resend.";
      }
      if (action === "test") {
        if (!configured)
          return {
            configured,
            configurationMessage,
            message: "Email Not Configured. No test email was sent.",
          };
        const { data: jobId, error } = await admin.rpc(
          "spatial_queue_enquiry_test",
          { bid: buildingId, request_id: body.requestId },
        );
        if (error)
          return {
            configured,
            configurationMessage,
            message:
              "Test email could not be queued. The limit is five test emails per hour.",
          };
        await deliverEmail(jobId);
        return {
          configured,
          configurationMessage,
          jobId,
          message: "Test processed. Review its delivery status below.",
        };
      }
      if (action === "retry" || action === "sync") {
        const job = await emailStore.job(body.jobId as string);
        if (!job || job.building_id !== buildingId)
          throw new Error("Email unavailable.");
        if (action === "retry") await deliverEmail(job.id);
        else if (job.provider_id && resend.configured) {
          const status = await resend.delivery(job.provider_id);
          const { error } = await admin
            .from("spatial_enquiry_emails")
            .update({ status, updated_at: new Date().toISOString() })
            .eq("id", job.id)
            .eq("provider_id", job.provider_id);
          if (error) throw new Error("Email status unavailable.");
        }
      }
      return {
        configured,
        configurationMessage,
        providerKeyPresent: resend.configured,
      };
    },
  }),
);
