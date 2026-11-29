export type EmailSettings = {
  building_id: string;
  recipient_email: string;
  sender_email: string;
  sender_domain: string;
  notifications_enabled: boolean;
  visitor_confirmation_enabled: boolean;
  provider_domain_id: string | null;
  domain_verified_at: string | null;
  updated_at?: string;
};

export const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
export function emailSettingsError(
  settings: Pick<
    EmailSettings,
    "recipient_email" | "sender_email" | "sender_domain"
  >,
  allowIncomplete = false,
) {
  if (
    (!allowIncomplete || settings.recipient_email !== "") &&
    (!emailPattern.test(settings.recipient_email) ||
      settings.recipient_email.length > 254)
  )
    return "Enter a valid recipient email address.";
  if (
    (!allowIncomplete || settings.sender_email !== "") &&
    (!emailPattern.test(settings.sender_email) ||
      settings.sender_email.length > 254)
  )
    return "Enter a valid sender email address.";
  if (
    (!allowIncomplete || settings.sender_domain !== "") &&
    (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(
      settings.sender_domain,
    ) ||
      settings.sender_domain.length > 253)
  )
    return "Enter the sender domain without https:// or a path.";
  if (
    settings.sender_email &&
    settings.sender_domain &&
    settings.sender_email.split("@")[1]?.toLowerCase() !==
      settings.sender_domain
  )
    return "The sender email must belong to the configured sender domain.";
  return "";
}

export type EmailStatus =
  | "pending"
  | "blocked"
  | "processing"
  | "accepted"
  | "delivered"
  | "failed"
  | "bounced"
  | "complained"
  | "uncertain";
export type EnquiryEmail = {
  id: string;
  building_id: string;
  enquiry_id: string | null;
  kind: "notification" | "confirmation" | "test";
  recipient_email: string | null;
  status: EmailStatus;
  attempt_count: number;
  first_attempt_at: string | null;
  last_attempt_at: string | null;
  next_attempt_at: string | null;
  provider_id: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

export const emailStatusLabels: Record<EmailStatus, string> = {
  pending: "Queued",
  blocked: "Email Not Configured",
  processing: "Sending",
  accepted: "Accepted by Resend",
  delivered: "Delivered",
  failed: "Failed",
  bounced: "Bounced",
  complained: "Spam complaint",
  uncertain: "Needs review",
};
