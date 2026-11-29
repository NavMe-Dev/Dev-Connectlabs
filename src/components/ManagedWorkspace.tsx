import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import {
  BarChart3,
  Building2,
  LoaderCircle,
  LogOut,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import BrandLogo from "./BrandLogo";
import { Modal } from "./Dialog";
import { ThemeSwitcher } from "../theme";
import i18n, { t, useTranslation } from "../i18n";
import { client, message } from "../lib/client";
import {
  isManagedSection,
  loadManagedSection,
  managedSectionLabels,
  managedSections,
  saveManagedRecord,
  type ManagedPermissions,
  type ManagedRecord,
  type ManagedSection,
  type ManagedSectionData,
} from "../lib/managed-workspace";
import "./ManagedWorkspace.css";

type Field = {
  key: string;
  label: string;
  type?: "textarea" | "number" | "email" | "checkbox" | "keywords" | "select";
  options?: string[];
  required?: boolean;
  max?: number;
};
const fields: Record<ManagedSection, Field[]> = {
  spaces: [
    { key: "office_number", label: "Space number", required: true, max: 80 },
    { key: "name", label: "Name", max: 160 },
    { key: "category", label: "Category", max: 80 },
    { key: "type", label: "Space type", max: 80 },
    { key: "capacity", label: "Capacity", type: "number" },
    { key: "description", label: "Description", type: "textarea", max: 5000 },
  ],
  companies: [
    { key: "name", label: "Company name", required: true, max: 160 },
    { key: "description", label: "Description", type: "textarea", max: 5000 },
    { key: "contact_name", label: "Contact name", max: 160 },
    { key: "contact_email", label: "Contact email", type: "email", max: 254 },
    { key: "contact_phone", label: "Contact phone", max: 80 },
    {
      key: "status",
      label: "Status",
      type: "select",
      options: ["Active", "Inactive"],
    },
  ],
  equipment: [
    { key: "name", label: "Equipment name", required: true, max: 160 },
    { key: "description", label: "Description", type: "textarea", max: 5000 },
    { key: "keywords", label: "Keywords", type: "keywords", max: 2000 },
    { key: "visible", label: "Visible in inventory", type: "checkbox" },
  ],
  enquiries: [
    {
      key: "status",
      label: "Status",
      type: "select",
      options: ["new", "contacted", "closed"],
    },
  ],
};

const displayFields: Record<ManagedSection, [string, string][]> = {
  spaces: [
    ["office_number", "Space number"],
    ["type", "Space type"],
    ["category", "Category"],
    ["capacity", "Capacity"],
    ["area", "Area (m²)"],
    ["status", "Status"],
    ["description", "Description"],
  ],
  companies: [
    ["description", "Description"],
    ["contact_name", "Contact name"],
    ["contact_email", "Contact email"],
    ["contact_phone", "Contact phone"],
    ["status", "Status"],
  ],
  equipment: [
    ["description", "Description"],
    ["keywords", "Keywords"],
    ["visible", "Visible in inventory"],
    ["review_status", "Review status"],
  ],
  enquiries: [
    ["room_number", "Space number"],
    ["company", "Company"],
    ["email", "Email address"],
    ["phone", "Phone"],
    ["interest", "Interest"],
    ["referral", "Referral"],
    ["message", "Message"],
    ["status", "Status"],
    ["submitted_at", "Submitted"],
  ],
};

function recordTitle(section: ManagedSection, record: ManagedRecord) {
  if (section === "enquiries")
    return (
      [record.first_name, record.last_name].filter(Boolean).join(" ") ||
      t("Enquiry")
    );
  return String(record.name || record.office_number || t("Untitled"));
}
function display(value: unknown, key?: string) {
  if (typeof value === "boolean") return t(value ? "Yes" : "No");
  if (key === "submitted_at" && typeof value === "string") {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? value
      : date.toLocaleString(i18n.language);
  }
  if (typeof value === "number")
    return new Intl.NumberFormat(i18n.language).format(value);
  if (Array.isArray(value))
    return value
      .map((item) => (typeof item === "string" ? t(item) : String(item)))
      .join(", ");
  if (
    typeof value === "string" &&
    [
      "type",
      "category",
      "status",
      "review_status",
      "interest",
      "referral",
    ].includes(key || "")
  )
    return t(value);
  return value === null || value === undefined || value === ""
    ? "—"
    : String(value);
}

export default function ManagedWorkspace({
  session,
  access,
}: {
  session: Session;
  access: { sections: ManagedPermissions };
}) {
  useTranslation();
  const [params] = useSearchParams();
  const selected = params.get("section");
  const allowed = managedSections.filter((section) =>
    ["view", "manage"].includes(access.sections[section]),
  );
  const section = isManagedSection(selected)
    ? selected
    : selected
      ? null
      : allowed[0] || null;
  const permitted =
    !!section && ["view", "manage"].includes(access.sections[section]);
  const [snapshot, setSnapshot] = useState<ManagedSectionData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [buildingId, setBuildingId] = useState("all");
  const [editing, setEditing] = useState<ManagedRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const request = useRef(0);
  const canEdit =
    snapshot?.section === section &&
    snapshot.access === "manage" &&
    access.sections[section!] === "manage";

  const refresh = useCallback(async () => {
    const run = ++request.current;
    if (!section || !permitted) {
      setSnapshot(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await loadManagedSection(section);
      if (run !== request.current) return;
      setSnapshot(data);
      if (data.access !== "manage") setEditing(null);
      setBuildingId((current) =>
        current === "all" ||
        data.buildings.some((building) => building.id === current)
          ? current
          : "all",
      );
    } catch (failure) {
      if (run !== request.current) return;
      setSnapshot(null);
      setEditing(null);
      setError(message(failure));
    } finally {
      if (run === request.current) setLoading(false);
    }
  }, [section, permitted]);

  useEffect(() => {
    setSnapshot(null);
    setEditing(null);
    setQuery("");
    setNotice("");
    setBuildingId("all");
    void refresh();
    const visibleRefresh = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(visibleRefresh, 60_000);
    window.addEventListener("focus", visibleRefresh);
    window.addEventListener("online", visibleRefresh);
    document.addEventListener("visibilitychange", visibleRefresh);
    return () => {
      request.current++;
      clearInterval(timer);
      window.removeEventListener("focus", visibleRefresh);
      window.removeEventListener("online", visibleRefresh);
      document.removeEventListener("visibilitychange", visibleRefresh);
    };
  }, [refresh]);

  async function signOut() {
    setSigningOut(true);
    try {
      const result = await client().auth.signOut();
      if (result.error) throw result.error;
    } catch (failure) {
      setError(message(failure));
      setSigningOut(false);
    }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || !section || !canEdit || saving) return;
    const values = new FormData(event.currentTarget);
    const updates: Record<string, unknown> = {};
    for (const field of fields[section]) {
      const value = String(values.get(field.key) || "").trim();
      const next =
        field.type === "checkbox"
          ? values.has(field.key)
          : field.type === "number"
            ? value === ""
              ? 0
              : Number(value)
            : field.type === "keywords"
              ? value
                  .split(",")
                  .map((word) => word.trim())
                  .filter(Boolean)
              : value;
      const previous =
        field.type === "checkbox"
          ? editing[field.key] === true
          : field.type === "number"
            ? Number(editing[field.key] || 0)
            : field.type === "keywords"
              ? Array.isArray(editing[field.key])
                ? editing[field.key]
                : []
              : String(editing[field.key] || "");
      if (JSON.stringify(next) !== JSON.stringify(previous))
        updates[field.key] = next;
    }
    if (!Object.keys(updates).length) {
      setEditing(null);
      setNotice("No changes to save.");
      return;
    }
    setSaving(true);
    setEditError("");
    try {
      await saveManagedRecord(section, editing, updates);
      setEditing(null);
      setNotice("Changes saved.");
      await refresh();
    } catch (failure) {
      setEditError(message(failure));
      if ((failure as { code?: string })?.code === "42501") {
        setSnapshot(null);
        setEditing(null);
        setError(
          "Your permission to edit this section has changed. Refresh to check your access.",
        );
      }
    } finally {
      setSaving(false);
    }
  }

  const current = snapshot?.section === section ? snapshot : null;
  const rows = (current?.records || []).filter(
    (record) =>
      (buildingId === "all" || record.building_id === buildingId) &&
      Object.values(record)
        .filter(
          (value) => typeof value === "string" || typeof value === "number",
        )
        .map((value) =>
          typeof value === "string" ? `${value} ${t(value)}` : value,
        )
        .join(" ")
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase().trim()),
  );
  return (
    <main className="managed-workspace">
      <header className="managed-workspace-header">
        <BrandLogo eager />
        <div className="managed-workspace-account">
          <ThemeSwitcher />
          <span>{session.user.email}</span>
          <button
            className="button secondary"
            type="button"
            disabled={signingOut}
            onClick={() => void signOut()}
          >
            <LogOut size={16} aria-hidden="true" />
            {t("Sign out")}
          </button>
        </div>
      </header>
      <div className="managed-workspace-body">
        <nav className="managed-workspace-nav" aria-label={t("Your sections")}>
          {["view", "manage"].includes(access.sections.analytics) && (
            <Link to="/analytics">
              <BarChart3 size={16} aria-hidden="true" />
              {t("Analytics")}
            </Link>
          )}
          {allowed.map((item) => (
            <Link
              key={item}
              to={`/sections?section=${item}`}
              aria-current={item === section ? "page" : undefined}
            >
              {t(managedSectionLabels[item])}
            </Link>
          ))}
        </nav>
        <div className="managed-workspace-heading">
          <div>
            <span className="managed-workspace-badge">
              <ShieldCheck size={14} aria-hidden="true" />
              {t(canEdit ? "Manage access" : "View-only access")}
            </span>
            <h1>
              {section ? t(managedSectionLabels[section]) : t("Your workspace")}
            </h1>
            <p>
              {t(
                "Access is limited to the sections and properties shared with you.",
              )}
            </p>
          </div>
          {permitted && (
            <button
              className="button secondary"
              aria-label={t("Refresh section")}
              onClick={() => void refresh()}
              disabled={loading}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {t("Refresh")}
            </button>
          )}
        </div>
        {notice && (
          <p className="managed-workspace-notice" role="status">
            {t(notice)}
          </p>
        )}
        {!permitted ? (
          <section className="managed-workspace-state">
            <ShieldCheck size={28} aria-hidden="true" />
            <h2>{t("Section unavailable")}</h2>
            <p>
              {t(
                "You do not have access to this section. Choose a section shared with you or contact the property owner.",
              )}
            </p>
          </section>
        ) : error ? (
          <section className="managed-workspace-state" role="alert">
            <h2>{t("Section unavailable")}</h2>
            <p>{t(error)}</p>
            <button className="button secondary" onClick={() => void refresh()}>
              {t("Retry")}
            </button>
          </section>
        ) : loading && !current ? (
          <section className="managed-workspace-state" role="status">
            <LoaderCircle className="spin" aria-hidden="true" />
            <p>{t("Loading your section…")}</p>
          </section>
        ) : current && !current.configured ? (
          <section className="managed-workspace-state">
            <h2>{t("Not configured")}</h2>
            <p>{t("This section is not yet configured for this workspace.")}</p>
          </section>
        ) : current ? (
          <>
            <div className="managed-workspace-filters">
              <label>
                <span>{t("Property")}</span>
                <select
                  value={buildingId}
                  onChange={(event) => setBuildingId(event.target.value)}
                >
                  <option value="all">{t("All shared properties")}</option>
                  {current.buildings.map((building) => (
                    <option key={building.id} value={building.id}>
                      {building.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t("Search")}</span>
                <span className="managed-workspace-search">
                  <Search size={16} aria-hidden="true" />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={t("Search this section")}
                  />
                </span>
              </label>
              <p role="status">
                {rows.length} {t("records")}
              </p>
            </div>
            {rows.length ? (
              <div className="managed-workspace-records" aria-busy={loading}>
                {rows.map((record) => (
                  <article className="managed-workspace-record" key={record.id}>
                    <div className="managed-workspace-record-title">
                      <div>
                        <small>
                          <Building2 size={13} aria-hidden="true" />
                          {
                            current.buildings.find(
                              (building) => building.id === record.building_id,
                            )?.name
                          }
                        </small>
                        <h2>{recordTitle(section!, record)}</h2>
                      </div>
                      {canEdit && (
                        <button
                          className="button secondary"
                          aria-label={`${t("Edit")} ${recordTitle(section!, record)}`}
                          onClick={() => {
                            setEditing(record);
                            setEditError("");
                          }}
                        >
                          <Pencil size={15} aria-hidden="true" />
                          {t("Edit")}
                        </button>
                      )}
                    </div>
                    <dl>
                      {displayFields[section!]
                        .filter(
                          ([key]) =>
                            record[key] !== undefined &&
                            record[key] !== null &&
                            record[key] !== "",
                        )
                        .map(([key, label]) => (
                          <div key={key}>
                            <dt>{t(label)}</dt>
                            <dd>{display(record[key], key)}</dd>
                          </div>
                        ))}
                    </dl>
                  </article>
                ))}
              </div>
            ) : (
              <section className="managed-workspace-state">
                <h2>{t("No matching records")}</h2>
                <p>{t("Try another search or property filter.")}</p>
              </section>
            )}
          </>
        ) : null}
      </div>
      {editing && section && canEdit && (
        <Modal
          title={`${t("Edit")} ${recordTitle(section, editing)}`}
          onClose={() => {
            if (!saving) setEditing(null);
          }}
          className="managed-workspace-dialog"
        >
          <form className="entity-form" onSubmit={save}>
            <p className="muted">
              {t("Changes apply only to this existing record.")}
            </p>
            {fields[section].map((field) => (
              <label
                key={field.key}
                className={
                  field.type === "checkbox"
                    ? "managed-workspace-check"
                    : undefined
                }
              >
                <span>{t(field.label)}</span>
                {field.type === "textarea" ? (
                  <textarea
                    aria-label={t(field.label)}
                    name={field.key}
                    defaultValue={String(editing[field.key] || "")}
                    rows={4}
                    maxLength={field.max}
                    disabled={saving}
                  />
                ) : field.type === "select" ? (
                  <select
                    aria-label={t(field.label)}
                    name={field.key}
                    defaultValue={String(
                      editing[field.key] || field.options?.[0],
                    )}
                    disabled={saving}
                  >
                    {field.options?.map((option) => (
                      <option key={option} value={option}>
                        {t(
                          option === "new"
                            ? "New"
                            : option === "contacted"
                              ? "Contacted"
                              : option === "closed"
                                ? "Closed"
                                : option,
                        )}
                      </option>
                    ))}
                  </select>
                ) : field.type === "checkbox" ? (
                  <input
                    aria-label={t(field.label)}
                    name={field.key}
                    type="checkbox"
                    defaultChecked={editing[field.key] === true}
                    disabled={saving}
                  />
                ) : (
                  <input
                    aria-label={t(field.label)}
                    name={field.key}
                    type={
                      field.type === "number"
                        ? "number"
                        : field.type === "email"
                          ? "email"
                          : "text"
                    }
                    defaultValue={
                      field.type === "keywords" &&
                      Array.isArray(editing[field.key])
                        ? (editing[field.key] as string[]).join(", ")
                        : String(editing[field.key] ?? "")
                    }
                    required={field.required}
                    maxLength={field.max}
                    min={field.type === "number" ? 0 : undefined}
                    max={field.type === "number" ? 100000 : undefined}
                    step={field.type === "number" ? 1 : undefined}
                    disabled={saving}
                  />
                )}
                {field.type === "keywords" && (
                  <small>{t("Separate keywords with commas.")}</small>
                )}
              </label>
            ))}
            {section === "spaces" && (
              <p className="muted">
                {t(
                  "Occupancy, assignments and published visibility are managed by the property owner.",
                )}
              </p>
            )}
            {editError && (
              <p className="error" role="alert">
                {t(editError)}
              </p>
            )}
            <div className="managed-workspace-form-actions">
              <button
                type="button"
                className="button secondary"
                disabled={saving}
                onClick={() => setEditing(null)}
              >
                {t("Cancel")}
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={saving}
              >
                {t(saving ? "Saving…" : "Save changes")}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </main>
  );
}
