import { useEffect, useRef, useState, type FormEvent } from "react";
import { Mail, RefreshCw } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { message } from "../lib/client";
import {
  emailAdminAction,
  emailSettingsError,
  emptyEmailSettings,
  loadEmailSettings,
  loadEnquiryEmails,
  saveEmailSettings,
  emailStatusLabels,
  type EmailSettings,
  type EnquiryEmail,
  type EmailConfigurationStatus,
} from "../lib/enquiry-email";
import "./EnquiryManagement.css";

export function AskCraigSettings({
  buildingId,
  buildingName,
}: {
  buildingId: string;
  buildingName: string;
}) {
  useTranslation();
  const [settings, setSettings] = useState<EmailSettings>(() =>
    emptyEmailSettings(buildingId),
  );
  const [saved, setSaved] = useState<EmailSettings | null>(null);
  const [emails, setEmails] = useState<EnquiryEmail[]>([]);
  const [configuration, setConfiguration] = useState<EmailConfigurationStatus>({
    configured: false,
    configurationMessage: "Email Not Configured",
  });
  const [loading, setLoading] = useState(true);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const mounted = useRef(true);
  const operation = useRef(false);
  const testId = useRef(crypto.randomUUID());
  const dirty =
    !saved ||
    [
      "recipient_email",
      "sender_email",
      "sender_domain",
      "notifications_enabled",
      "visitor_confirmation_enabled",
    ].some(
      (key) =>
        settings[key as keyof EmailSettings] !==
        saved[key as keyof EmailSettings],
    );

  useEffect(() => {
    let active = true;
    mounted.current = true;
    void (async () => {
      try {
        const result = await loadEmailSettings(buildingId);
        if (!active) return;
        setSettings(result);
        setSaved(result);
        setAvailable(true);
        const [status, jobs] = await Promise.all([
          emailAdminAction(buildingId, "status"),
          loadEnquiryEmails(buildingId),
        ]);
        if (active) {
          setConfiguration(status);
          setEmails(jobs);
        }
      } catch (failure) {
        if (active) setError(message(failure));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [buildingId]);

  async function run(
    action: "save" | "verify" | "test" | "status" | "sync" | "retry",
    jobId?: string,
  ) {
    if (operation.current || loading || !available) return;
    const normalized = {
      ...settings,
      recipient_email: settings.recipient_email.trim(),
      sender_email: settings.sender_email.trim(),
      sender_domain: settings.sender_domain.trim().toLowerCase(),
    };
    if (action === "save") {
      const anyAddress = Boolean(
        normalized.recipient_email ||
        normalized.sender_email ||
        normalized.sender_domain ||
        normalized.notifications_enabled,
      );
      const invalid = anyAddress ? emailSettingsError(normalized, true) : "";
      if (invalid) {
        setError(invalid);
        return;
      }
    }
    operation.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "save") {
        const result = await saveEmailSettings(
          normalized,
          Boolean(saved?.updated_at),
        );
        if (!mounted.current) return;
        setSettings(result);
        setSaved(result);
        setConfiguration({
          configured: false,
          configurationMessage:
            "Email Not Configured — check configuration after saving.",
        });
        setNotice(
          "Settings saved. Enquiries continue to be saved whether or not email is configured.",
        );
        testId.current = crypto.randomUUID();
      } else {
        const result = await emailAdminAction(
          buildingId,
          action,
          action === "test"
            ? { requestId: testId.current }
            : jobId
              ? { jobId }
              : {},
        );
        if (!mounted.current) return;
        setConfiguration(result);
        setNotice(result.message || result.configurationMessage);
        const [freshSettings, jobs] = await Promise.all([
          loadEmailSettings(buildingId),
          loadEnquiryEmails(buildingId),
        ]);
        if (!mounted.current) return;
        setSettings(freshSettings);
        setSaved(freshSettings);
        setEmails(jobs);
        // Preserve ID across failed/uncertain retries. A new intentional test is
        // available only after the previous one was acknowledged by Resend.
        if (
          action === "test" &&
          jobs.some((job) => job.id === result.jobId && job.provider_id)
        )
          testId.current = crypto.randomUUID();
      }
    } catch (failure) {
      if (mounted.current) setError(message(failure));
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const update = <K extends keyof EmailSettings>(
    key: K,
    value: EmailSettings[K],
  ) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setNotice("");
  };
  return (
    <div className="enquiry-management">
      <div className="enquiry-management-intro">
        <span className="enquiry-management-icon">
          <Mail size={19} aria-hidden="true" />
        </span>
        <div>
          <strong>{buildingName}</strong>
          <p>
            {t(
              "Manage Ask Craig email notifications. Enquiries are always saved independently of email delivery.",
            )}
          </p>
        </div>
      </div>
      <section
        className="enquiry-email-configuration"
        aria-label={t("Email configuration")}
      >
        <strong role="status">
          {t(
            dirty
              ? "Email Not Configured — save settings first."
              : configuration.configurationMessage,
          )}
        </strong>
        <p>
          {t(
            "Resend API keys belong in Supabase Edge Function secrets. Add and verify the sender domain in Resend with its SPF and DKIM DNS records; configure DMARC for that domain. Then check configuration here.",
          )}
        </p>
      </section>
      {loading && <p role="status">{t("Loading settings…")}</p>}
      {error && (
        <p role="alert" className="enquiry-management-save-error">
          {t(error)}
        </p>
      )}
      <form
        className="enquiry-email-settings-form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void run("save");
        }}
      >
        <fieldset disabled={loading || busy || !available}>
          <label>
            {t("Recipient email address")}
            <input
              type="email"
              autoComplete="off"
              maxLength={254}
              value={settings.recipient_email}
              onChange={(event) =>
                update("recipient_email", event.target.value)
              }
            />
          </label>
          <label>
            {t("Verified sender email address")}
            <input
              type="email"
              autoComplete="off"
              maxLength={254}
              value={settings.sender_email}
              onChange={(event) => update("sender_email", event.target.value)}
            />
          </label>
          <label>
            {t("Sender domain")}
            <input
              type="text"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={253}
              value={settings.sender_domain}
              onChange={(event) => update("sender_domain", event.target.value)}
            />
          </label>
          <label className="enquiry-email-checkbox">
            <input
              type="checkbox"
              checked={settings.notifications_enabled}
              onChange={(event) =>
                update("notifications_enabled", event.target.checked)
              }
            />
            {t("Enable email notifications")}
          </label>
          <label className="enquiry-email-checkbox">
            <input
              type="checkbox"
              checked={settings.visitor_confirmation_enabled}
              onChange={(event) =>
                update("visitor_confirmation_enabled", event.target.checked)
              }
            />
            {t("Send visitor confirmation emails")}
          </label>
          <p>
            {t(
              "Visitor confirmations are transactional receipts and require notifications to be enabled. Existing enquiries are not emailed when settings change.",
            )}
          </p>
          <div className="enquiry-email-actions">
            <button className="button primary" type="submit" disabled={!dirty}>
              {t(busy ? "Saving…" : "Save Settings")}
            </button>
            <button
              className="button secondary"
              type="button"
              disabled={dirty}
              onClick={() => void run("verify")}
            >
              {t("Check configuration")}
            </button>
            <button
              className="button secondary"
              type="button"
              disabled={dirty || !configuration.configured}
              onClick={() => void run("test")}
            >
              {t("Send Test Email")}
            </button>
          </div>
        </fieldset>
      </form>
      {notice && (
        <p role="status" className="enquiry-management-saved">
          {t(notice)}
        </p>
      )}
      <section aria-label={t("Recent email delivery status")}>
        <div className="enquiry-management-list-heading">
          <strong>{t("Recent email delivery status")}</strong>
          <button
            type="button"
            className="icon-button"
            aria-label={t("Refresh email configuration and status")}
            disabled={loading || busy || dirty}
            onClick={() => void run("status")}
          >
            <RefreshCw size={17} />
          </button>
        </div>
        <p className="enquiry-email-note">
          {t(
            "Accepted by Resend does not mean delivered. Check delivery in Ask Craig Enquiries or Resend. Tests do not create enquiries.",
          )}
        </p>
        {emails.slice(0, 8).map((job) => (
          <div className="enquiry-email-job" key={job.id}>
            <strong>
              {t(
                job.kind === "test"
                  ? "Test email"
                  : job.kind === "confirmation"
                    ? "Visitor confirmation"
                    : "Admin notification",
              )}
            </strong>
            <span>
              {t(emailStatusLabels[job.status])} · {job.attempt_count}{" "}
              {t("attempts")}
            </span>
            <span>{job.recipient_email}</span>
            {job.last_error && <p>{t(job.last_error)}</p>}
            <div className="enquiry-email-actions">
              {job.provider_id ? (
                <button
                  className="button secondary small"
                  type="button"
                  disabled={busy || dirty}
                  onClick={() => void run("sync", job.id)}
                >
                  {t("Check delivery status")}
                </button>
              ) : (
                ["pending", "blocked", "failed", "processing"].includes(
                  job.status,
                ) && (
                  <button
                    className="button secondary small"
                    type="button"
                    disabled={busy || dirty}
                    onClick={() => void run("retry", job.id)}
                  >
                    {t("Retry notification")}
                  </button>
                )
              )}
            </div>
          </div>
        ))}
        {!emails.length && (
          <p className="enquiry-email-note">
            {t("No email delivery attempts yet.")}
          </p>
        )}
      </section>
    </div>
  );
}
