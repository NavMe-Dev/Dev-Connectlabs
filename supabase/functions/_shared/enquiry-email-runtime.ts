import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import {
  createEmailDelivery,
  createResend,
  type EmailStore,
  type EmailJob,
} from "./enquiry-email.ts";
import type { EmailSettings } from "./enquiry-email-contract.ts";

export const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
export const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
export const admin = createClient(supabaseUrl, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
export const allowedOrigins = [
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "https://127.0.0.1:5173",
  "https://localhost:5173",
  ...(Deno.env.get("ALLOWED_ORIGINS") || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
];
function checked<T>({ data, error }: { data: T; error: unknown }): T {
  if (error)
    throw new Error(
      "Email storage is unavailable. Apply the reviewed migration and retry.",
    );
  return data;
}
export const emailStore: EmailStore = {
  async settings(buildingId) {
    return checked(
      await admin
        .from("spatial_enquiry_email_settings")
        .select("*")
        .eq("building_id", buildingId)
        .maybeSingle(),
    ) as EmailSettings | null;
  },
  async enquiry(id) {
    return checked(
      await admin
        .from("spatial_enquiries")
        .select(
          "id,first_name,last_name,company,email,phone,interest,referral,message,room_number,submitted_at",
        )
        .eq("id", id)
        .maybeSingle(),
    );
  },
  async job(id) {
    return checked(
      await admin
        .from("spatial_enquiry_emails")
        .select("*")
        .eq("id", id)
        .maybeSingle(),
    ) as EmailJob | null;
  },
  async claim(id, payload) {
    return checked(
      await admin.rpc("spatial_claim_enquiry_email", {
        job_id: id,
        prepared_payload: payload,
      }),
    ) as EmailJob | null;
  },
  async finish(job, changes) {
    checked(
      await admin
        .from("spatial_enquiry_emails")
        .update({
          ...changes,
          lease_until: null,
          lease_token: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", job.id)
        .eq("lease_token", job.lease_token),
    );
  },
  async block(id, reason) {
    checked(
      await admin
        .from("spatial_enquiry_emails")
        .update({
          status: "blocked",
          last_error: reason,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .is("provider_id", null)
        .in("status", ["pending", "blocked", "failed"])
        .is("lease_token", null),
    );
  },
};
export const resend = createResend(Deno.env.get("RESEND_API_KEY") || "");
export const deliverEmail = createEmailDelivery(emailStore, resend);
export async function deliverEnquiryEmails(enquiryId: string) {
  const jobs = checked(
    await admin
      .from("spatial_enquiry_emails")
      .select("id")
      .eq("enquiry_id", enquiryId)
      .order("kind"),
  );
  for (const job of jobs || []) await deliverEmail(job.id);
}
