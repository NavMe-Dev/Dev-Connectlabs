import { client } from "./client";
import type { EnquirySubmission } from "../../supabase/functions/_shared/enquiry-contract";

export {
  ENQUIRY_INTERESTS,
  ENQUIRY_REFERRALS,
  ENQUIRY_MAX_LENGTHS,
  normalizeEnquiryValues,
  validateEnquiry,
} from "../../supabase/functions/_shared/enquiry-contract";
export type {
  EnquiryContext,
  EnquiryFieldErrors,
  EnquiryFormValues,
  EnquirySubmission,
} from "../../supabase/functions/_shared/enquiry-contract";

export type EnquiryStatus = "new" | "contacted" | "closed";
export type EnquiryRow = {
  id: string;
  building_id: string;
  scan_id: string | null;
  space_id: string | null;
  room_number: string | null;
  desk_id?: string | null;
  desk_number?: number | null;
  space_category?: string | null;
  model_id: string | null;
  source: "general" | "space";
  first_name: string;
  last_name: string;
  company: string;
  email: string;
  phone: string;
  interest: string;
  referral: string;
  message: string;
  consent: null;
  status: EnquiryStatus;
  submitted_at: string;
  updated_at: string;
};

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const columns =
  "id,building_id,scan_id,space_id,room_number,model_id,desk_id,desk_number,space_category,source,first_name,last_name,company,email,phone,interest,referral,message,consent,status,submitted_at,updated_at";

function enquiryError(error: { code?: string; message: string }) {
  if (["42P01", "PGRST205"].includes(String(error.code || "")))
    return new Error(
      "Enquiries are not available yet. Ask your administrator to apply the reviewed Ask Craig migration.",
    );
  return error;
}

export async function submitEnquiry(
  request: EnquirySubmission,
  signal?: AbortSignal,
): Promise<{ enquiryId: string }> {
  if (!url || !key) throw new Error("Enquiry submission is not configured.");
  let response: Response;
  try {
    response = await fetch(`${url}/functions/v1/submit-enquiry`, {
      method: "POST",
      signal,
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error(
      "Your enquiry could not reach the server. Your entries are still here; please try again.",
    );
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 429)
      throw new Error(
        `Too many enquiries. Try again in ${response.headers.get("Retry-After") || "3600"} seconds. Your entries are still here.`,
      );
    if (response.status === 404)
      throw new Error(
        "Enquiry submission is not available yet. Your entries are still here. Please try again later.",
      );
    throw new Error(
      typeof body.error === "string"
        ? body.error
        : "Your enquiry could not be submitted. Your entries are still here; please try again.",
    );
  }
  if (typeof body.enquiryId !== "string")
    throw new Error("Submission could not be confirmed. Please retry safely.");
  return { enquiryId: body.enquiryId };
}

export async function loadEnquiries(
  buildingId: string,
  status: EnquiryStatus | "all" = "all",
): Promise<EnquiryRow[]> {
  const rows: EnquiryRow[] = [];
  for (let page = 0; ; page++) {
    let query = client()
      .from("spatial_enquiries")
      .select(columns)
      .eq("building_id", buildingId)
      .order("submitted_at", { ascending: false })
      .order("id", { ascending: false });
    if (status !== "all") query = query.eq("status", status);
    const { data, error } = await query.range(page * 100, page * 100 + 99);
    if (error) throw enquiryError(error);
    rows.push(...((data || []) as EnquiryRow[]));
    if ((data || []).length < 100) return rows;
  }
}

export async function updateEnquiryStatus(
  id: string,
  status: EnquiryStatus,
): Promise<EnquiryRow> {
  const { data, error } = await client()
    .from("spatial_enquiries")
    .update({ status })
    .eq("id", id)
    .select(columns)
    .single();
  if (error) throw enquiryError(error);
  if (!data) throw new Error("Enquiry unavailable or permission denied.");
  return data as EnquiryRow;
}
