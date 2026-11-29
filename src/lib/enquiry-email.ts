import { client } from "./client";
import type {
  EmailSettings,
  EnquiryEmail,
} from "../../supabase/functions/_shared/enquiry-email-contract";
export {
  emailSettingsError,
  emailStatusLabels,
} from "../../supabase/functions/_shared/enquiry-email-contract";
export type {
  EmailSettings,
  EnquiryEmail,
} from "../../supabase/functions/_shared/enquiry-email-contract";

export const emptyEmailSettings = (buildingId: string): EmailSettings => ({
  building_id: buildingId,
  recipient_email: "",
  sender_email: "",
  sender_domain: "",
  notifications_enabled: false,
  visitor_confirmation_enabled: false,
  provider_domain_id: null,
  domain_verified_at: null,
});
const emailColumns =
  "id,building_id,enquiry_id,kind,recipient_email,status,attempt_count,first_attempt_at,last_attempt_at,next_attempt_at,provider_id,last_error,created_at,updated_at";
function storageError(error: { code?: string; message: string }) {
  if (["42P01", "PGRST205"].includes(error.code || ""))
    return new Error(
      "Email Not Configured. The Ask Craig email migration is awaiting approval. Enquiries continue to be saved.",
    );
  return error;
}
export async function loadEmailSettings(
  buildingId: string,
): Promise<EmailSettings> {
  const { data, error } = await client()
    .from("spatial_enquiry_email_settings")
    .select("*")
    .eq("building_id", buildingId)
    .maybeSingle();
  if (error) throw storageError(error);
  return (data as EmailSettings) || emptyEmailSettings(buildingId);
}
export async function saveEmailSettings(
  settings: EmailSettings,
  exists: boolean,
): Promise<EmailSettings> {
  const values = {
    recipient_email: settings.recipient_email.trim(),
    sender_email: settings.sender_email.trim(),
    sender_domain: settings.sender_domain.trim().toLowerCase(),
    notifications_enabled: settings.notifications_enabled,
    visitor_confirmation_enabled: settings.visitor_confirmation_enabled,
  };
  // Avoid upsert requiring UPDATE on the immutable building_id column.
  const query = exists
    ? client()
        .from("spatial_enquiry_email_settings")
        .update(values)
        .eq("building_id", settings.building_id)
    : client()
        .from("spatial_enquiry_email_settings")
        .insert({ ...values, building_id: settings.building_id });
  const { data, error } = await query.select("*").single();
  if (error) throw storageError(error);
  return data as EmailSettings;
}
export async function loadEnquiryEmails(
  buildingId: string,
): Promise<EnquiryEmail[]> {
  const rows: EnquiryEmail[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await client()
      .from("spatial_enquiry_emails")
      .select(emailColumns)
      .eq("building_id", buildingId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(page * 100, page * 100 + 99);
    if (error) throw storageError(error);
    rows.push(...(data as EnquiryEmail[]));
    if (data.length < 100) return rows;
  }
}
export type EmailConfigurationStatus = {
  configured: boolean;
  configurationMessage: string;
  providerKeyPresent?: boolean;
  message?: string;
  jobId?: string;
};
export async function emailAdminAction(
  buildingId: string,
  action: "status" | "verify" | "test" | "retry" | "sync",
  extra: { requestId?: string; jobId?: string } = {},
): Promise<EmailConfigurationStatus> {
  const {
    data: { session },
  } = await client().auth.getSession();
  if (!session) throw new Error("Sign in as an authorized administrator.");
  const response = await fetch(
    `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ask-craig-email`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ buildingId, action, ...extra }),
    },
  );
  const body = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      typeof body.error === "string"
        ? body.error
        : "Email Not Configured. The email function is unavailable.",
    );
  return body as EmailConfigurationStatus;
}
