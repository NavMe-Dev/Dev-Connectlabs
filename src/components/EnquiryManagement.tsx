import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { LoaderCircle, MessageSquare, RefreshCw, Search } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { message } from "../lib/client";
import {
  loadEnquiries,
  updateEnquiryStatus,
  type EnquiryRow,
  type EnquiryStatus,
} from "../lib/enquiries";
import type { Row } from "../lib/types";
import { Modal } from "./Dialog";
import { AskCraigSettings } from "./AskCraigSettings";
import "./EnquiryManagement.css";
import {
  emailAdminAction,
  emailStatusLabels,
  loadEnquiryEmails,
  type EnquiryEmail,
} from "../lib/enquiry-email";

const statuses: EnquiryStatus[] = ["new", "contacted", "closed"];
const statusLabels: Record<EnquiryStatus, string> = {
  new: "New",
  contacted: "Contacted",
  closed: "Closed",
};

function contactName(enquiry: EnquiryRow) {
  return `${enquiry.first_name} ${enquiry.last_name}`.trim();
}

function submittedTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? t("Not available")
    : date.toLocaleString(document.documentElement.lang || "en", {
        dateStyle: "medium",
        timeStyle: "short",
      });
}

export function EnquiryManagement({
  buildingId,
  buildingName,
  scans,
  spaces,
  onClose,
}: {
  buildingId: string;
  buildingName: string;
  scans: Row[];
  spaces: Row[];
  onClose: () => void;
}) {
  useTranslation();
  const [tab, setTab] = useState<"all" | "settings">("all");
  const [settingsVisited, setSettingsVisited] = useState(false);
  const tabsId = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  function selectTab(next: "all" | "settings") {
    setTab(next);
    if (next === "settings") setSettingsVisited(true);
  }
  const [enquiries, setEnquiries] = useState<EnquiryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<EnquiryStatus | "all">("all");
  const [selectedId, setSelectedId] = useState("");
  const [nextStatus, setNextStatus] = useState<EnquiryStatus>("new");
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [savedNotice, setSavedNotice] = useState("");
  const [emails, setEmails] = useState<EnquiryEmail[]>([]);
  const [emailError, setEmailError] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const emailOperation = useRef(false);
  const request = useRef(0);
  const saving = useRef(false);
  const mounted = useRef(true);
  const selected = enquiries.find((enquiry) => enquiry.id === selectedId);

  const refresh = useCallback(async () => {
    const run = ++request.current;
    setLoading(true);
    setError("");
    setSavedNotice("");
    try {
      const result = await loadEnquiries(buildingId);
      if (run !== request.current) return;
      setEnquiries(result);
      setSelectedId((current) =>
        result.some((enquiry) => enquiry.id === current)
          ? current
          : result[0]?.id || "",
      );
      try {
        const jobs = await loadEnquiryEmails(buildingId);
        if (run === request.current) {
          setEmails(jobs);
          setEmailError("");
        }
      } catch (failure) {
        if (run === request.current) {
          setEmails([]);
          setEmailError(message(failure));
        }
      }
    } catch (failure) {
      if (run === request.current) setError(message(failure));
    } finally {
      if (run === request.current) setLoading(false);
    }
  }, [buildingId]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
      request.current++;
    };
  }, [refresh]);

  useEffect(() => {
    if (selected) setNextStatus(selected.status);
  }, [selected?.id, selected?.status]);

  useEffect(() => {
    setSaveError("");
    setSavedNotice("");
  }, [selected?.id]);

  async function saveStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !selected ||
      loading ||
      saving.current ||
      nextStatus === selected.status
    )
      return;
    saving.current = true;
    setBusy(true);
    setSaveError("");
    setSavedNotice("");
    try {
      const updated = await updateEnquiryStatus(selected.id, nextStatus);
      if (!mounted.current) return;
      setEnquiries((current) =>
        current.map((enquiry) =>
          enquiry.id === updated.id ? updated : enquiry,
        ),
      );
      setSavedNotice("Enquiry status updated.");
    } catch (failure) {
      if (mounted.current) setSaveError(message(failure));
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function emailAction(jobId: string, action: "retry" | "sync") {
    if (emailOperation.current) return;
    emailOperation.current = true;
    setEmailBusy(true);
    setEmailError("");
    try {
      await emailAdminAction(buildingId, action, { jobId });
      const jobs = await loadEnquiryEmails(buildingId);
      if (mounted.current) setEmails(jobs);
    } catch (failure) {
      if (mounted.current) setEmailError(message(failure));
    } finally {
      emailOperation.current = false;
      if (mounted.current) setEmailBusy(false);
    }
  }

  const needle = search.trim().toLocaleLowerCase();
  const filtered = enquiries.filter(
    (enquiry) =>
      (filter === "all" || enquiry.status === filter) &&
      (!needle ||
        [
          contactName(enquiry),
          enquiry.company,
          enquiry.email,
          enquiry.phone,
          enquiry.room_number,
        ].some((value) =>
          String(value || "")
            .toLocaleLowerCase()
            .includes(needle),
        )),
  );
  const selectedSpace = selected?.space_id
    ? spaces.find((space) => space.id === selected.space_id)
    : undefined;
  const roomNumber =
    (selected?.room_number || selectedSpace?.office_number || "") +
    (selected?.desk_number ? ` · ${t("Desk")} ${selected.desk_number}` : "");
  const relatedScan = selected
    ? scans.find(
        (scan) =>
          scan.id === selected.scan_id ||
          (selected.model_id && scan.model_id === selected.model_id),
      )
    : undefined;

  return (
    <Modal
      title={t("Enquiries")}
      drawer
      className="enquiry-management-drawer"
      onClose={onClose}
    >
      <div className="enquiry-tabs" role="tablist" aria-label={t("Enquiries")}>
        {(
          [
            { id: "all", label: "All Enquiries" },
            { id: "settings", label: "Ask Craig Settings" },
          ] as const
        ).map((item, index) => (
          <button
            key={item.id}
            ref={(node) => {
              tabRefs.current[index] = node;
            }}
            type="button"
            role="tab"
            id={`${tabsId}-${item.id}-tab`}
            aria-controls={`${tabsId}-${item.id}-panel`}
            aria-selected={tab === item.id}
            tabIndex={tab === item.id ? 0 : -1}
            onClick={() => selectTab(item.id)}
            onKeyDown={(event) => {
              let next: number;
              if (event.key === "Home") next = 0;
              else if (event.key === "End") next = 1;
              else if (event.key === "ArrowRight" || event.key === "ArrowLeft")
                next = 1 - index;
              else return;
              event.preventDefault();
              selectTab(next === 0 ? "all" : "settings");
              tabRefs.current[next]?.focus();
            }}
          >
            {t(item.label)}
          </button>
        ))}
      </div>
      <div
        className="enquiry-tab-panel"
        role="tabpanel"
        id={`${tabsId}-all-panel`}
        aria-labelledby={`${tabsId}-all-tab`}
        hidden={tab !== "all"}
        tabIndex={0}
      >
        <div className="enquiry-management">
          <div className="enquiry-management-intro">
            <span className="enquiry-management-icon" aria-hidden="true">
              <MessageSquare size={19} />
            </span>
            <div>
              <strong>{buildingName}</strong>
              <p>
                {t("Review Ask Craig enquiries and keep track of follow-up.")}
              </p>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label={t("Refresh enquiries")}
              title={t("Refresh enquiries")}
              disabled={loading || busy}
              onClick={() => void refresh()}
            >
              <RefreshCw size={17} aria-hidden="true" />
            </button>
          </div>

          <section
            className="enquiry-analytics"
            aria-label={t("Ask Craig analytics")}
          >
            {[
              { label: "Total enquiries", count: enquiries.length },
              ...statuses.map((status) => ({
                label: `${statusLabels[status]} enquiries`,
                count: enquiries.filter((enquiry) => enquiry.status === status)
                  .length,
              })),
            ].map(({ label, count }) => (
              <div key={label}>
                <strong>{loading ? "—" : count}</strong>
                <span>{t(label)}</span>
              </div>
            ))}
          </section>

          {error && (
            <div className="enquiry-management-error" role="alert">
              <p>{t(error)}</p>
              <button
                type="button"
                className="button secondary small"
                disabled={loading || busy}
                onClick={() => void refresh()}
              >
                {t("Retry loading enquiries")}
              </button>
            </div>
          )}

          <div className="enquiry-management-filters">
            <label className="enquiry-management-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                aria-label={t("Search enquiries")}
                placeholder={t("Search enquiries")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <select
              aria-label={t("Filter enquiries by status")}
              value={filter}
              onChange={(event) =>
                setFilter(event.target.value as EnquiryStatus | "all")
              }
            >
              <option value="all">{t("All statuses")}</option>
              {statuses.map((status) => (
                <option key={status} value={status}>
                  {t(statusLabels[status])}
                </option>
              ))}
            </select>
          </div>

          <section
            className="enquiry-management-inbox"
            aria-label={t("Enquiry list")}
            aria-busy={loading}
          >
            <div className="enquiry-management-list-heading">
              <strong>{t("Recent enquiries")}</strong>
              <span>{filtered.length}</span>
            </div>
            {loading && (
              <p className="enquiry-management-loading" role="status">
                <LoaderCircle
                  size={16}
                  className="enquiry-loading-icon"
                  aria-hidden="true"
                />
                {t("Loading enquiries…")}
              </p>
            )}
            <div className="enquiry-management-list">
              {filtered.map((enquiry) => (
                <button
                  key={enquiry.id}
                  type="button"
                  className="enquiry-management-item"
                  aria-label={t("View enquiry from {{value0}}", {
                    value0: contactName(enquiry),
                  })}
                  aria-pressed={enquiry.id === selectedId}
                  disabled={busy}
                  onClick={() => setSelectedId(enquiry.id)}
                >
                  <span className="enquiry-management-item-copy">
                    <strong>{contactName(enquiry)}</strong>
                    <span>{enquiry.company}</span>
                    <time dateTime={enquiry.submitted_at}>
                      {submittedTime(enquiry.submitted_at)}
                    </time>
                  </span>
                  <span
                    className="enquiry-status-badge"
                    data-status={enquiry.status}
                  >
                    {t(statusLabels[enquiry.status])}
                  </span>
                </button>
              ))}
            </div>
            {!loading && !error && !filtered.length && (
              <p className="enquiry-management-empty" role="status">
                {enquiries.length
                  ? t("No enquiries match these filters.")
                  : t("No enquiries yet.")}
              </p>
            )}
          </section>

          {selected && (
            <section
              className="enquiry-management-details"
              aria-label={t("Enquiry details")}
            >
              <div className="enquiry-management-details-heading">
                <div>
                  <span className="eyebrow">{t("Contact details")}</span>
                  <h3>{contactName(selected)}</h3>
                </div>
                <span
                  className="enquiry-status-badge"
                  data-status={selected.status}
                >
                  {t(statusLabels[selected.status])}
                </span>
              </div>
              <dl className="enquiry-management-facts">
                <div>
                  <dt>{t("Company")}</dt>
                  <dd>{selected.company}</dd>
                </div>
                <div>
                  <dt>{t("Email")}</dt>
                  <dd>{selected.email}</dd>
                </div>
                <div>
                  <dt>{t("Phone")}</dt>
                  <dd>{selected.phone || t("Not provided")}</dd>
                </div>
                <div>
                  <dt>{t("Submitted")}</dt>
                  <dd>
                    <time dateTime={selected.submitted_at}>
                      {submittedTime(selected.submitted_at)}
                    </time>
                  </dd>
                </div>
                <div>
                  <dt>{t("I am interested in")}</dt>
                  <dd>{t(selected.interest)}</dd>
                </div>
                <div>
                  <dt>{t("How did you hear about us?")}</dt>
                  <dd>{t(selected.referral)}</dd>
                </div>
                <div>
                  <dt>{t("Enquiry source")}</dt>
                  <dd>
                    {selected.source === "space"
                      ? t("Available space enquiry")
                      : t("General enquiry")}
                  </dd>
                </div>
                {selected.source === "space" && (
                  <div>
                    <dt>{t("Room")}</dt>
                    <dd>
                      {roomNumber ? String(roomNumber) : t("Associated space")}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>{t("3D Space")}</dt>
                  <dd>{relatedScan?.name || t("ConnectLabs Experience")}</dd>
                </div>
              </dl>
              <div className="enquiry-management-message">
                <h4>{t("Message")}</h4>
                <p>{selected.message || t("No message provided.")}</p>
              </div>
              <section
                className="enquiry-email-delivery"
                aria-label={t("Email notification status")}
              >
                <h4>{t("Email notification status")}</h4>
                {emailError && (
                  <p role="status" className="enquiry-email-note">
                    {t(emailError)}
                  </p>
                )}
                {emails
                  .filter((job) => job.enquiry_id === selected.id)
                  .map((job) => (
                    <div className="enquiry-email-job" key={job.id}>
                      <strong>
                        {t(
                          job.kind === "confirmation"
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
                      {job.last_attempt_at && (
                        <time dateTime={job.last_attempt_at}>
                          {submittedTime(job.last_attempt_at)}
                        </time>
                      )}
                      <div className="enquiry-email-actions">
                        {job.provider_id ? (
                          <button
                            type="button"
                            className="button secondary small"
                            disabled={emailBusy}
                            onClick={() => void emailAction(job.id, "sync")}
                          >
                            {t("Check delivery status")}
                          </button>
                        ) : (
                          [
                            "pending",
                            "blocked",
                            "failed",
                            "processing",
                          ].includes(job.status) && (
                            <button
                              type="button"
                              className="button secondary small"
                              disabled={emailBusy}
                              onClick={() => void emailAction(job.id, "retry")}
                            >
                              {t("Retry notification")}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  ))}
                {!emails.some((job) => job.enquiry_id === selected.id) && (
                  <p className="enquiry-email-note">
                    {t(
                      "No email was queued. Email notifications were disabled or not configured when this enquiry was submitted. The enquiry is saved.",
                    )}
                  </p>
                )}
                <p className="enquiry-email-note">
                  {t(
                    "Accepted by Resend means the provider accepted the message; only Delivered confirms provider-reported delivery.",
                  )}
                </p>
              </section>
              <form
                className="enquiry-management-status-form"
                onSubmit={saveStatus}
              >
                <label>
                  <span>{t("Enquiry status")}</span>
                  <select
                    value={nextStatus}
                    disabled={busy || loading}
                    onChange={(event) => {
                      setNextStatus(event.target.value as EnquiryStatus);
                      setSaveError("");
                      setSavedNotice("");
                    }}
                  >
                    {statuses.map((status) => (
                      <option key={status} value={status}>
                        {t(statusLabels[status])}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="button primary"
                  disabled={busy || loading || nextStatus === selected.status}
                  type="submit"
                >
                  {busy && (
                    <LoaderCircle
                      size={16}
                      className="enquiry-loading-icon"
                      aria-hidden="true"
                    />
                  )}
                  {busy ? t("Saving…") : t("Save status")}
                </button>
                {saveError && (
                  <p className="enquiry-management-save-error" role="alert">
                    {t(saveError)}
                  </p>
                )}
                {savedNotice && (
                  <p className="enquiry-management-saved" role="status">
                    {t(savedNotice)}
                  </p>
                )}
              </form>
            </section>
          )}
        </div>
      </div>
      <div
        className="enquiry-tab-panel"
        role="tabpanel"
        id={`${tabsId}-settings-panel`}
        aria-labelledby={`${tabsId}-settings-tab`}
        hidden={tab !== "settings"}
        tabIndex={0}
      >
        {settingsVisited && (
          <AskCraigSettings
            buildingId={buildingId}
            buildingName={buildingName}
          />
        )}
      </div>
    </Modal>
  );
}
