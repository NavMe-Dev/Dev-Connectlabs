import {
  emailSettingsError,
  type EmailSettings,
  type EnquiryEmail,
} from "./enquiry-email-contract.ts";

export type EmailPayload = {
  from: string;
  to: string[];
  subject: string;
  text: string;
  reply_to?: string;
};
export type EmailJob = EnquiryEmail & {
  dedupe_key: string;
  payload: EmailPayload | null;
  lease_token: string | null;
};
export type EmailEnquiry = {
  id: string;
  first_name: string;
  last_name: string;
  company: string;
  email: string;
  phone: string;
  interest: string;
  referral: string;
  message: string;
  room_number: string | null;
  submitted_at: string;
};
export interface EmailStore {
  settings(buildingId: string): Promise<EmailSettings | null>;
  enquiry(id: string): Promise<EmailEnquiry | null>;
  job(id: string): Promise<EmailJob | null>;
  claim(id: string, payload: EmailPayload): Promise<EmailJob | null>;
  finish(job: EmailJob, changes: Partial<EmailJob>): Promise<void>;
  block(id: string, reason: string): Promise<void>;
}

export function emailPayload(
  job: EmailJob,
  settings: EmailSettings,
  enquiry: EmailEnquiry | null,
): EmailPayload {
  if (job.payload) return job.payload;
  const base = { from: settings.sender_email, to: [settings.recipient_email] };
  if (job.kind === "test")
    return {
      ...base,
      subject: "ConnectLabs — Ask Craig test email",
      text: "Ask Craig email delivery is configured for this recipient. This is an administrator-requested test; no enquiry was created.",
    };
  if (!enquiry) throw new Error("Enquiry unavailable.");
  if (job.kind === "confirmation")
    return {
      ...base,
      to: [enquiry.email],
      subject: "ConnectLabs — We received your enquiry",
      // Do not echo untrusted visitor message content into an automatic email.
      text: "Thank you for contacting ConnectLabs. We received your Ask Craig enquiry and our team will follow up. This is a transactional receipt, not a marketing subscription.",
    };
  return {
    ...base,
    reply_to: enquiry.email,
    subject: "ConnectLabs — New Ask Craig enquiry",
    text: [
      `Name: ${enquiry.first_name} ${enquiry.last_name}`,
      `Company: ${enquiry.company}`,
      `Email: ${enquiry.email}`,
      `Phone: ${enquiry.phone || "Not provided"}`,
      `Interest: ${enquiry.interest}`,
      `Referral source: ${enquiry.referral}`,
      `Room: ${enquiry.room_number || "General enquiry"}`,
      `Submitted: ${enquiry.submitted_at}`,
      `Reference: ${enquiry.id}`,
      "",
      "Message:",
      enquiry.message,
    ].join("\n"),
  };
}

export function createResend(apiKey: string, fetcher: typeof fetch = fetch) {
  async function api(path: string, init: RequestInit = {}) {
    if (!apiKey) throw new Error("Resend API key is not configured.");
    const response = await fetcher(`https://api.resend.com${path}`, {
      ...init,
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...init.headers,
      },
    });
    const data = await response.json().catch(() => ({}));
    // Never persist or return raw provider bodies (may contain PII or secrets).
    if (!response.ok)
      throw new Error(
        `Resend request failed (HTTP ${response.status}). Check provider permissions, domain and delivery logs.`,
      );
    return data;
  }
  async function verified(settings: EmailSettings) {
    if (
      !settings.provider_domain_id ||
      !settings.domain_verified_at ||
      emailSettingsError(settings)
    )
      return false;
    const domain = await api(
      `/domains/${encodeURIComponent(settings.provider_domain_id)}`,
    );
    return (
      domain.name === settings.sender_domain &&
      domain.status === "verified" &&
      domain.capabilities?.sending !== "disabled"
    );
  }
  return {
    configured: Boolean(apiKey),
    verified,
    async findDomain(name: string): Promise<string | null> {
      let cursor = "";
      for (let page = 0; page < 20; page++) {
        const result = await api(
          `/domains?limit=100${cursor ? `&after=${encodeURIComponent(cursor)}` : ""}`,
        );
        const domains: {
          id: string;
          name: string;
          status: string;
          capabilities?: { sending: string };
        }[] = result.data || [];
        const domain = domains.find((item) => item.name === name);
        if (domain)
          return domain.status === "verified" &&
            domain.capabilities?.sending !== "disabled"
            ? domain.id
            : null;
        if (!result.has_more || !domains.length) return null;
        cursor = domains[domains.length - 1].id;
      }
      return null;
    },
    async send(payload: EmailPayload, dedupeKey: string) {
      const data = await api("/emails", {
        method: "POST",
        headers: { "Idempotency-Key": `ask-craig/${dedupeKey}` },
        body: JSON.stringify(payload),
      });
      if (typeof data.id !== "string" || !data.id)
        throw new Error(
          "Resend did not confirm acceptance. Retry with the same notification.",
        );
      return data.id as string;
    },
    async delivery(providerId: string) {
      const data = await api(`/emails/${encodeURIComponent(providerId)}`);
      const event: string = data.last_event || "";
      if (["delivered", "opened", "clicked"].includes(event))
        return "delivered" as const;
      if (event === "bounced") return "bounced" as const;
      if (event === "complained") return "complained" as const;
      if (event === "failed" || event === "canceled") return "failed" as const;
      return "accepted" as const;
    },
  };
}

export function createEmailDelivery(
  store: EmailStore,
  provider: ReturnType<typeof createResend>,
) {
  return async function deliver(id: string) {
    const job = await store.job(id);
    if (
      !job ||
      !["pending", "blocked", "failed", "processing"].includes(job.status) ||
      job.provider_id
    )
      return;
    const settings = await store.settings(job.building_id);
    let ready = false;
    try {
      ready = Boolean(
        provider.configured &&
        settings &&
        !emailSettingsError(settings) &&
        (job.kind === "test" || settings.notifications_enabled) &&
        (job.kind !== "confirmation" ||
          settings.visitor_confirmation_enabled) &&
        (await provider.verified(settings)),
      );
    } catch {
      /* Provider configuration failures cannot discard the enquiry. */
    }
    if (!ready || !settings) {
      await store.block(
        id,
        "Email Not Configured or notifications disabled. Verify Resend and the sender domain before retrying.",
      );
      return;
    }
    // Already-attempted messages retain the exact recipient/content/from for safe
    // provider retries. Changing a sender requires manual review, not a new send.
    if (job.payload && job.payload.from !== settings.sender_email) {
      await store.block(
        id,
        "Sender changed after an attempt. Restore the original verified sender or review this notification in Resend.",
      );
      return;
    }
    const enquiry = job.enquiry_id ? await store.enquiry(job.enquiry_id) : null;
    const claimed = await store.claim(id, emailPayload(job, settings, enquiry));
    if (!claimed || !claimed.payload) return;
    if (claimed.payload.from !== settings.sender_email) {
      await store.finish(claimed, {
        status: "blocked",
        last_error:
          "Sender changed during a retry. Review the original sender in Resend before retrying.",
      });
      return;
    }
    let providerId: string;
    try {
      providerId = await provider.send(claimed.payload, claimed.dedupe_key);
    } catch (failure) {
      await store.finish(claimed, {
        status: "failed",
        last_error:
          failure instanceof Error && failure.message.startsWith("Resend")
            ? failure.message
            : "Provider connection failed; retry this notification safely.",
        next_attempt_at: new Date(
          Date.now() + 30_000 * 2 ** (claimed.attempt_count - 1),
        ).toISOString(),
      });
      return;
    }
    // If this write fails, keep the lease/payload and recover with the same
    // provider key; never create another job or claim delivery prematurely.
    await store.finish(claimed, {
      status: "accepted",
      provider_id: providerId,
      last_error: null,
      next_attempt_at: null,
    });
  };
}
