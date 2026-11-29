import { t, useTranslation } from "../i18n";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArchiveRestore,
  Building2,
  ChevronRight,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { client, message } from "../lib/client";
import { save, uploadImage, type Data } from "../lib/data";
import { businessDate } from "../lib/occupancy";
import type { Row } from "../lib/types";
import { Modal } from "./Dialog";

export function CompanyProfileForm({
  company,
  initialName = "",
  buildingId,
  data,
  onSaved,
  onCancel,
  cancelLabel = "Back to companies",
}: {
  company?: Row;
  initialName?: string;
  buildingId: string;
  data: Data;
  onSaved: (company: Row) => Promise<void>;
  onCancel: () => void;
  cancelLabel?: string;
}) {
  useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [logo, setLogo] = useState<File | null>(null);
  const [logoUrl, setLogoUrl] = useState("");
  const savedId = useRef(company?.id);
  const savedLogo = useRef("");
  const saving = useRef(false);
  useEffect(() => {
    if (!company?.logo) return;
    let active = true;
    void client()
      .storage.from("spatial-images")
      .createSignedUrl(String(company.logo), 300)
      .then(({ data: signed }) => {
        if (active) setLogoUrl(signed?.signedUrl || "");
      });
    return () => {
      active = false;
    };
  }, [company?.logo]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const get = (key: string) => String(form.get(key) || "").trim();
    let uploaded = "";
    let persisted = false;
    try {
      const name = get("name");
      if (!name) throw new Error("Enter a company name.");
      if (
        data.companies.some(
          (candidate) =>
            candidate.building_id === buildingId &&
            candidate.id !== savedId.current &&
            String(candidate.name).trim().toLowerCase() === name.toLowerCase(),
        )
      )
        throw new Error(
          "That company already exists. Select its profile instead.",
        );
      const website = get("website");
      if (website && !/^https:\/\/[^\s]+$/i.test(website))
        throw new Error("Use an HTTPS website address.");
      const values: Record<string, unknown> = {
        building_id: buildingId,
        name,
        description: get("description"),
        contact_name: get("contact_name"),
        contact_email: get("contact_email"),
        contact_phone: get("contact_phone"),
        status: get("status"),
        ...(savedLogo.current ? { logo: savedLogo.current } : {}),
      };
      if ("public_logo_url" in (company || data.companies[0] || {})) {
        values.public_logo_url = get("public_logo_url") || null;
        values.public_branding = values.public_logo_url
          ? new FormData(event.currentTarget).get("public_branding") === "on"
          : false;
      }
      // The additional fields are used once the reviewed migration is applied.
      let websiteAvailable = "website" in (company || data.companies[0] || {});
      if (!websiteAvailable && get("website")) {
        const probe = await client()
          .from("spatial_companies")
          .select("website")
          .limit(0);
        websiteAvailable = !probe.error;
      }
      if (websiteAvailable) values.website = get("website") || null;
      else if (get("website"))
        throw new Error(
          "Company website needs the pending database migration before it can be saved.",
        );
      // Check optional capability before uploading a logo, so an unsupported
      // website never leaves a partially completed upload behind.
      if (logo && !savedLogo.current) {
        uploaded = await uploadImage(logo, buildingId);
        values.logo = uploaded;
      }
      const saved = await save("companies", values, savedId.current);
      savedId.current = saved.id;
      savedLogo.current = String(values.logo || "");
      persisted = true;
      await onSaved(saved);
    } catch (failure) {
      if (uploaded && !persisted)
        await client().storage.from("spatial-images").remove([uploaded]);
      setError(message(failure));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <form className="entity-form company-profile-form" onSubmit={submit}>
      <div className="company-form-head">
        <strong>
          {company
            ? t("Edit {{value0}}", { value0: company.name })
            : t("Add company")}
        </strong>
        <button type="button" className="text-button" onClick={onCancel}>
          {cancelLabel}
        </button>
      </div>
      <label>
        {t("Company name")}
        <input
          name="name"
          required
          maxLength={160}
          defaultValue={company?.name || initialName}
        />
      </label>
      <label>
        {t("Description")}
        <textarea
          name="description"
          rows={3}
          defaultValue={String(company?.description || "")}
        />
      </label>
      <label>
        {t("Contact person")}
        <input
          name="contact_name"
          defaultValue={String(company?.contact_name || "")}
        />
      </label>
      <label>
        {t("Contact email")}
        <input
          name="contact_email"
          type="email"
          defaultValue={String(company?.contact_email || "")}
        />
      </label>
      <label>
        {t("Contact phone")}
        <input
          name="contact_phone"
          type="tel"
          defaultValue={String(company?.contact_phone || "")}
        />
      </label>
      <label>
        {t("Company website")}
        <input
          name="website"
          type="url"
          placeholder="https://example.com"
          defaultValue={String(company?.website || "")}
        />
      </label>
      {"public_logo_url" in (company || data.companies[0] || {}) && (
        <>
          <label>
            {t("Public logo URL")}
            <input
              name="public_logo_url"
              type="url"
              defaultValue={String(company?.public_logo_url || "")}
              placeholder="https://…"
            />
          </label>
          <label className="master-checkbox">
            <input
              name="public_branding"
              type="checkbox"
              defaultChecked={Boolean(company?.public_branding)}
            />
            {t("Publish approved company logo")}
          </label>
        </>
      )}
      <label>
        {t("Company status")}
        <select
          name="status"
          defaultValue={String(company?.status || "Active")}
        >
          <option value="Active">{t("Active")}</option>
          <option value="Inactive">{t("Inactive")}</option>
        </select>
      </label>
      {Boolean(logoUrl || company?.public_logo_url) && (
        <img
          className="company-logo-preview"
          src={logoUrl || String(company?.public_logo_url || "")}
          alt={t("{{value0}} logo", { value0: company?.name })}
        />
      )}
      <label>
        {t("Company logo")}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            savedLogo.current = "";
            setLogo(event.target.files?.[0] || null);
          }}
        />
      </label>
      <p className="muted">
        {t(
          "Contact details and the logo stay in the private owner workspace. Public company information requires separate approval in Publication Settings.",
        )}
      </p>
      {error && (
        <p role="alert" className="error">
          {t(error)}
        </p>
      )}
      <button className="button primary" disabled={busy}>
        {busy ? t("Saving…") : t("Save company")}
      </button>
    </form>
  );
}

export function CompanyManagement({
  data,
  buildingId,
  onRefresh,
  onClose,
}: {
  data: Data;
  buildingId: string;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}) {
  useTranslation();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const companies = data.companies.filter(
    (company) => company.building_id === buildingId,
  );
  const filtered = companies
    .filter((company) => {
      const archived = Boolean(company.archived_at);
      return (
        (filter === "All" ||
          (filter === "Archived"
            ? archived
            : !archived && company.status === filter)) &&
        `${company.name} ${company.description}`
          .toLowerCase()
          .includes(search.toLowerCase())
      );
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const selected = companies.find((company) => company.id === selectedId);
  const history = selected
    ? data.occupancies
        .filter((assignment) => assignment.company_id === selected.id)
        .sort((a, b) => String(b.starts_on).localeCompare(String(a.starts_on)))
    : [];
  const now = businessDate();
  const blockingAssignments = selected?.archived_at
    ? []
    : history.filter(
        (assignment) =>
          !assignment.ended_at &&
          (!assignment.ends_on || String(assignment.ends_on) > now),
      );
  const blockingRooms = blockingAssignments.map((assignment) => {
    const room = data.spaces.find((space) => space.id === assignment.space_id);
    return String(room?.office_number || room?.name || "an assigned space");
  });
  const blockingRoomList = [...new Set(blockingRooms)].join(", ");
  const archiveSupported = Boolean(selected && "archived_at" in selected);
  async function archiveCompany() {
    if (!selected || busy) return;
    if (!selected.archived_at && blockingAssignments.length) {
      setError(
        `End ${selected.name}'s current or upcoming assignment${blockingAssignments.length === 1 ? "" : "s"} for ${blockingRoomList} before removing the company. Its occupancy history will be preserved.`,
      );
      return;
    }
    if (!archiveSupported) {
      setError(
        "Company removal is ready in the app, but the reviewed company-archiving database migration must be approved and applied first.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      await save(
        "companies",
        { archived_at: selected.archived_at ? null : new Date().toISOString() },
        selected.id,
      );
      await onRefresh();
      setConfirmArchive(false);
      if (!selected.archived_at) setSelectedId("");
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={t("Manage Companies")}
      drawer
      interactive
      onClose={onClose}
      className="company-management-drawer"
    >
      {editing ? (
        <CompanyProfileForm
          key={editing === "new" ? "new" : editing.id}
          company={editing === "new" ? undefined : editing}
          buildingId={buildingId}
          data={data}
          onCancel={() => setEditing(null)}
          onSaved={async (saved) => {
            await onRefresh();
            setSelectedId(saved.id);
            setEditing(null);
          }}
        />
      ) : (
        <div className="company-manager">
          <div className="company-manager-controls">
            <label className="company-search">
              <Search size={17} />
              <input
                aria-label={t("Search companies")}
                placeholder={t("Search companies")}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <select
              aria-label={t("Filter companies")}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="All">{t("All")}</option>
              <option value="Active">{t("Active")}</option>
              <option value="Inactive">{t("Inactive")}</option>
              <option value="Archived">{t("Archived")}</option>
            </select>
            <button
              className="button primary"
              onClick={() => setEditing("new")}
            >
              <Plus size={16} />
              {t("Add Company")}
            </button>
          </div>
          <div className="company-list">
            {filtered.map((company) => (
              <button
                key={company.id}
                className="company-list-item"
                aria-pressed={company.id === selectedId}
                onClick={() => {
                  setSelectedId(company.id);
                  setError("");
                  setConfirmArchive(false);
                }}
              >
                <span className="company-list-icon" aria-hidden="true">
                  <Building2 size={17} />
                </span>
                <span className="company-list-copy">
                  <strong>{company.name}</strong>
                  <small
                    className={`company-status ${company.archived_at ? "archived" : String(company.status || "Active").toLowerCase()}`}
                  >
                    {company.archived_at
                      ? t("Archived")
                      : t(String(company.status || "Active"))}
                  </small>
                </span>
                <ChevronRight
                  className="company-list-chevron"
                  size={17}
                  aria-hidden="true"
                />
              </button>
            ))}
            {!filtered.length && (
              <p className="muted">{t("No companies match this search.")}</p>
            )}
          </div>
          {!selected && (
            <div className="company-manager-empty-selection">
              <Building2 size={22} aria-hidden="true" />
              <strong>{t("Select a company")}</strong>
              <p>
                {t("Review its profile, assigned spaces, or remove it safely.")}
              </p>
            </div>
          )}
          {selected && (
            <section className="company-details">
              <div className="company-details-heading">
                <div>
                  <span className="eyebrow">{t("Company Profile")}</span>
                  <h3>{selected.name}</h3>
                </div>
                <span
                  className={`company-status ${selected.archived_at ? "archived" : String(selected.status || "Active").toLowerCase()}`}
                >
                  {selected.archived_at
                    ? t("Archived")
                    : t(String(selected.status || "Active"))}
                </span>
              </div>
              <p>
                {selected.description
                  ? String(selected.description)
                  : t("No description added.")}
              </p>
              <dl>
                <div>
                  <dt>{t("Contact")}</dt>
                  <dd>
                    {selected.contact_name
                      ? String(selected.contact_name)
                      : t("Not recorded")}
                  </dd>
                </div>
                <div>
                  <dt>{t("Email")}</dt>
                  <dd>
                    {selected.contact_email
                      ? String(selected.contact_email)
                      : t("Not recorded")}
                  </dd>
                </div>
                <div>
                  <dt>{t("Phone")}</dt>
                  <dd>
                    {selected.contact_phone
                      ? String(selected.contact_phone)
                      : t("Not recorded")}
                  </dd>
                </div>
                {Boolean(selected.website) && (
                  <div>
                    <dt>{t("Website")}</dt>
                    <dd>{String(selected.website)}</dd>
                  </div>
                )}
              </dl>
              <h4>{t("Current and historical spaces")}</h4>
              {history.map((assignment) => {
                const room = data.spaces.find(
                  (space) => space.id === assignment.space_id,
                );
                const current =
                  !assignment.ended_at &&
                  String(assignment.starts_on) <= now &&
                  (!assignment.ends_on || String(assignment.ends_on) > now);
                return (
                  <div className="company-assignment" key={assignment.id}>
                    <strong>
                      {String(room?.office_number || room?.name || "Space")}
                    </strong>
                    <span>
                      {current
                        ? t("Current")
                        : assignment.ended_at ||
                            (assignment.ends_on &&
                              String(assignment.ends_on) <= now)
                          ? t("Past")
                          : t("Scheduled")}
                    </span>
                    <small>
                      {String(assignment.starts_on)} →{" "}
                      {String(
                        assignment.actual_move_out_on ||
                          assignment.ends_on ||
                          "Ongoing",
                      )}
                    </small>
                    {Boolean(assignment.private_notes) && (
                      <small>
                        {t("Private notes:")}
                        {String(assignment.private_notes)}
                      </small>
                    )}
                  </div>
                );
              })}
              {!history.length && (
                <p className="muted">{t("No space assignments yet.")}</p>
              )}
              <div className="actions">
                <button
                  className="button secondary"
                  onClick={() => setEditing(selected)}
                >
                  {t("Edit Profile")}
                </button>
                {selected.archived_at ? (
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => void archiveCompany()}
                  >
                    <ArchiveRestore size={16} />
                    {t("Restore Company")}
                  </button>
                ) : (
                  <button
                    className="button danger company-remove-button"
                    disabled={busy}
                    onClick={() => {
                      setError("");
                      setConfirmArchive(true);
                    }}
                  >
                    <Trash2 size={16} />
                    {t("Remove Company")}
                  </button>
                )}
              </div>
              {confirmArchive && !selected.archived_at && (
                <div
                  className="company-remove-confirmation"
                  role="alertdialog"
                  aria-labelledby="remove-company-title"
                >
                  <strong id="remove-company-title">
                    {t("Remove")}
                    {String(selected.name)}?
                  </strong>
                  <p>
                    {t(
                      "The company will be archived, not permanently deleted. Existing occupancy history will remain intact.",
                    )}
                  </p>
                  {blockingAssignments.length > 0 && (
                    <p className="company-remove-blocker">
                      {t("End the assignment")}
                      {blockingAssignments.length === 1 ? "" : "s"} {t("for")}{" "}
                      {blockingRoomList} {t("before removing this company.")}
                    </p>
                  )}
                  {!blockingAssignments.length && !archiveSupported && (
                    <p className="company-remove-blocker">
                      {t(
                        "The reviewed company-archiving database migration must be applied before this action can be completed.",
                      )}
                    </p>
                  )}
                  <div className="actions">
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() => setConfirmArchive(false)}
                    >
                      {t("Cancel")}
                    </button>
                    <button
                      className="button danger"
                      disabled={
                        busy ||
                        blockingAssignments.length > 0 ||
                        !archiveSupported
                      }
                      onClick={() => void archiveCompany()}
                    >
                      {busy
                        ? t("Removing…")
                        : blockingAssignments.length
                          ? t("End {{value0}} first", {
                              value0: blockingRoomList,
                            })
                          : !archiveSupported
                            ? t("Migration required")
                            : t("Confirm Remove")}
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
          {error && (
            <p role="alert" className="error">
              {t(error)}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
