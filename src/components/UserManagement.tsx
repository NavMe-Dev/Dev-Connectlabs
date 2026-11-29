import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { Link } from "react-router-dom";
import {
  Check,
  ChevronLeft,
  LoaderCircle,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserRound,
  UserRoundX,
  Users,
} from "lucide-react";
import { client, message } from "../lib/client";
import type { Row } from "../lib/types";
import { t, useTranslation } from "../i18n";
import {
  analyticsUserAccess,
  createManagedUser,
  loadManagedUsers,
  revokeUserAccess,
  saveUserAccess,
  userSections,
  type ManagedUser,
  type SectionAccess,
  type UserSectionAccess,
} from "../lib/user-management";
import BrandLogo from "./BrandLogo";
import { ThemeSwitcher } from "../theme";
import "./UserManagement.css";
import { AccountSessionError, signInAgain } from "../lib/account-session";

function accessLabel(value: SectionAccess) {
  return value === "manage"
    ? "Manage"
    : value === "view"
      ? "View only"
      : "No access";
}

export default function UserManagement({ session }: { session: Session }) {
  useTranslation();
  const id = useId();
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [buildings, setBuildings] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [formError, setFormError] = useState("");
  const [reauthenticationRequired, setReauthenticationRequired] =
    useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<ManagedUser | null>(null);
  const [selectedBuildings, setSelectedBuildings] = useState<string[]>([]);
  const [sections, setSections] =
    useState<UserSectionAccess>(analyticsUserAccess);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [query, setQuery] = useState("");
  const [revoke, setRevoke] = useState<ManagedUser | null>(null);
  const request = useRef(0);
  const operation = useRef(false);
  const formHeading = useRef<HTMLHeadingElement>(null);

  const refresh = useCallback(async () => {
    const run = ++request.current;
    setLoading(true);
    setLoadError("");
    try {
      const [nextUsers, properties] = await Promise.all([
        loadManagedUsers(),
        client()
          .from("spatial_buildings")
          .select("id,name,owner_id")
          .eq("owner_id", session.user.id)
          .order("name"),
      ]);
      if (request.current !== run) return;
      if (properties.error) throw properties.error;
      setUsers(nextUsers);
      setBuildings(properties.data as Row[]);
      setSelectedBuildings((current) =>
        current.length
          ? current.filter((value) =>
              properties.data.some((property) => property.id === value),
            )
          : properties.data.length === 1
            ? [properties.data[0].id]
            : [],
      );
    } catch (failure) {
      if (request.current !== run) return;
      setUsers([]);
      setBuildings([]);
      setLoadError(message(failure));
    } finally {
      if (request.current === run) setLoading(false);
    }
  }, [session.user.id]);
  useEffect(() => {
    void refresh();
    return () => {
      request.current++;
    };
  }, [refresh]);

  function clearForm() {
    setReauthenticationRequired(false);
    setEditing(null);
    setEmail("");
    setPassword("");
    setConfirmation("");
    setSections(analyticsUserAccess());
    setSelectedBuildings(buildings.length === 1 ? [buildings[0].id] : []);
    setFormError("");
    setRevoke(null);
  }
  function edit(user: ManagedUser) {
    setReauthenticationRequired(false);
    setEditing(user);
    setEmail(user.email);
    setPassword("");
    setConfirmation("");
    setSections({ ...user.sections });
    setSelectedBuildings([...user.building_ids]);
    setFormError("");
    setNotice("");
    setRevoke(null);
    requestAnimationFrame(() => {
      formHeading.current?.scrollIntoView({
        behavior: "instant",
        block: "start",
      });
      formHeading.current?.focus();
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (operation.current) return;
    setFormError("");
    setReauthenticationRequired(false);
    setNotice("");
    if (!selectedBuildings.length) {
      setFormError("Select at least one property.");
      return;
    }
    if (!Object.values(sections).some((value) => value !== "none")) {
      setFormError("Choose at least one section this user can access.");
      return;
    }
    if (!editing && password !== confirmation) {
      setFormError("The passwords do not match.");
      return;
    }
    operation.current = true;
    setBusy(true);
    try {
      if (editing) {
        await saveUserAccess(editing.id, selectedBuildings, sections);
        setNotice(`Access updated for ${editing.email}.`);
      } else {
        const created = await createManagedUser({
          email: email.trim().toLowerCase(),
          password,
          buildingIds: selectedBuildings,
          sections,
        });
        setNotice(
          `User created: ${created.email}. Share the login details securely; no email was sent.`,
        );
      }
      clearForm();
      await refresh();
    } catch (failure) {
      setFormError(message(failure));
      setReauthenticationRequired(failure instanceof AccountSessionError);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  async function confirmRevoke() {
    if (!revoke || operation.current) return;
    operation.current = true;
    setBusy(true);
    setFormError("");
    setNotice("");
    try {
      await revokeUserAccess(revoke.id);
      setNotice(`Access revoked for ${revoke.email}.`);
      clearForm();
      await refresh();
    } catch (failure) {
      setFormError(message(failure));
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  const filteredUsers = users.filter((user) =>
    user.email.toLowerCase().includes(query.toLowerCase().trim()),
  );
  return (
    <main className="user-management">
      <header className="user-management-header">
        <BrandLogo eager />
        <div className="user-management-owner">
          <ThemeSwitcher />
          <span>{session.user.email}</span>
        </div>
      </header>
      <div className="user-management-content">
        <Link className="text-button" to="/admin">
          <ChevronLeft size={16} />
          {t("Back to admin")}
        </Link>
        <div className="user-management-title">
          <div>
            <span className="user-management-eyebrow">
              <ShieldCheck size={14} />
              {t("Owner controls")}
            </span>
            <h1>{t("User Management")}</h1>
            <p>
              {t("Choose the properties and sections each user can access.")}
            </p>
          </div>
          <button
            className="button secondary"
            onClick={() => void refresh()}
            disabled={loading || busy}
          >
            <RefreshCw size={16} />
            {t("Refresh")}
          </button>
        </div>
        {notice && (
          <div className="user-management-notice" role="status">
            <Check size={18} />
            <span>{t(notice)}</span>
          </div>
        )}
        {loading && !users.length && !loadError && (
          <p className="user-management-status" role="status">
            <LoaderCircle className="spin" size={18} />
            {t("Loading users…")}
          </p>
        )}
        {loadError ? (
          <section className="user-management-panel" role="alert">
            <h2>{t("User Management unavailable")}</h2>
            <p>{t(loadError)}</p>
            <button className="button secondary" onClick={() => void refresh()}>
              {t("Retry")}
            </button>
          </section>
        ) : !loading || users.length ? (
          <div className="user-management-layout">
            <section
              className="user-management-panel user-management-list"
              aria-labelledby={`${id}-users`}
            >
              <div className="user-management-panel-title">
                <h2 id={`${id}-users`}>
                  {t("Users")} <span>{users.length}</span>
                </h2>
                <Users size={20} />
              </div>
              <label className="user-management-search">
                <span>{t("Search users")}</span>
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("Search by email")}
                />
              </label>
              {!filteredUsers.length ? (
                <div className="user-management-empty">
                  <UserRound size={28} />
                  <h3>
                    {t(
                      users.length ? "No matching users" : "No users added yet",
                    )}
                  </h3>
                  <p>{t("Create a user and choose their section access.")}</p>
                </div>
              ) : (
                <div className="user-management-user-cards">
                  {filteredUsers.map((user) => (
                    <article
                      className="user-management-user-card"
                      key={user.id}
                    >
                      <div className="user-management-user-identity">
                        <UserRound size={18} />
                        <strong>{user.email}</strong>
                        <span
                          className={`user-management-state ${user.disabled ? "revoked" : "active"}`}
                        >
                          {t(user.disabled ? "Access revoked" : "Active")}
                        </span>
                      </div>
                      <p className="user-management-properties">
                        {user.building_ids
                          .map(
                            (value) =>
                              buildings.find(
                                (building) => building.id === value,
                              )?.name || t("Property"),
                          )
                          .join(", ") || t("No properties shared")}
                      </p>
                      <div className="user-management-user-permissions">
                        {userSections
                          .filter(({ key }) => user.sections[key] !== "none")
                          .map(({ key, label }) => (
                            <span key={key}>
                              {t(label)} · {t(accessLabel(user.sections[key]))}
                            </span>
                          ))}
                      </div>
                      <div className="user-management-card-actions">
                        <button
                          className="button secondary"
                          onClick={() => edit(user)}
                          disabled={busy}
                        >
                          <Pencil size={15} />
                          {t(user.disabled ? "Restore access" : "Edit access")}
                        </button>
                        {!user.disabled && (
                          <button
                            className="text-button user-management-revoke"
                            onClick={() => {
                              setRevoke(user);
                              setFormError("");
                            }}
                            disabled={busy}
                          >
                            <UserRoundX size={15} />
                            {t("Revoke access")}
                          </button>
                        )}
                      </div>
                      {revoke?.id === user.id && (
                        <div
                          className="user-management-revoke-confirm"
                          role="alert"
                        >
                          <p>
                            {t(
                              "This user will lose access to all shared sections. Their account and existing records will be retained.",
                            )}
                          </p>
                          <div>
                            <button
                              className="button danger"
                              onClick={() => void confirmRevoke()}
                              disabled={busy}
                            >
                              {t(busy ? "Revoking…" : "Confirm revoke")}
                            </button>
                            <button
                              className="button secondary"
                              onClick={() => setRevoke(null)}
                              disabled={busy}
                            >
                              {t("Cancel")}
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
            <section
              className="user-management-panel user-management-editor"
              aria-labelledby={`${id}-form-title`}
            >
              <div className="user-management-panel-title">
                <h2 ref={formHeading} tabIndex={-1} id={`${id}-form-title`}>
                  {t(editing ? "Edit user access" : "Add user")}
                </h2>
                {editing ? (
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={clearForm}
                  >
                    <Plus size={15} />
                    {t("Add user")}
                  </button>
                ) : (
                  <LockKeyhole size={20} />
                )}
              </div>
              {!buildings.length ? (
                <p>{t("Add a property before creating a user.")}</p>
              ) : (
                <form
                  onSubmit={submit}
                  className="user-management-form"
                  aria-busy={busy}
                >
                  <label>
                    {t("Email address")}
                    <input
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      autoComplete="off"
                      required
                      maxLength={254}
                      disabled={busy || !!editing}
                    />
                  </label>
                  {!editing && (
                    <div className="user-management-passwords">
                      <label>
                        {t("Password")}
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={password}
                          onChange={(event) => setPassword(event.target.value)}
                          minLength={12}
                          maxLength={128}
                          required
                          disabled={busy}
                        />
                      </label>
                      <label>
                        {t("Confirm password")}
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={confirmation}
                          onChange={(event) =>
                            setConfirmation(event.target.value)
                          }
                          minLength={12}
                          maxLength={128}
                          required
                          disabled={busy}
                        />
                      </label>
                      <p>
                        {t(
                          "Use at least 12 characters. No invitation email is sent.",
                        )}
                      </p>
                    </div>
                  )}
                  <fieldset
                    disabled={busy}
                    className="user-management-building-scope"
                  >
                    <legend>{t("Properties")}</legend>
                    {buildings.map((building) => (
                      <label key={building.id}>
                        <input
                          type="checkbox"
                          checked={selectedBuildings.includes(building.id)}
                          onChange={(event) =>
                            setSelectedBuildings((current) =>
                              event.target.checked
                                ? [...current, building.id]
                                : current.filter(
                                    (value) => value !== building.id,
                                  ),
                            )
                          }
                        />
                        <span>{building.name}</span>
                      </label>
                    ))}
                  </fieldset>
                  <fieldset
                    disabled={busy}
                    className="user-management-section-scope"
                  >
                    <legend>{t("Section access")}</legend>
                    <div className="user-management-presets">
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => setSections(analyticsUserAccess())}
                      >
                        {t("Analytics only")}
                      </button>
                      <button
                        className="text-button"
                        type="button"
                        onClick={() =>
                          setSections({
                            analytics: "view",
                            spaces: "view",
                            companies: "view",
                            equipment: "view",
                            enquiries: "view",
                          })
                        }
                      >
                        {t("View all sections")}
                      </button>
                    </div>
                    {userSections.map(({ key, label, description, manage }) => (
                      <div className="user-management-permission-row" key={key}>
                        <label htmlFor={`${id}-${key}`}>
                          <strong>{t(label)}</strong>
                          <span>{t(description)}</span>
                        </label>
                        <select
                          id={`${id}-${key}`}
                          aria-label={`${t(label)} ${t("access")}`}
                          value={sections[key]}
                          onChange={(event) =>
                            setSections((current) => ({
                              ...current,
                              [key]: event.target.value as SectionAccess,
                            }))
                          }
                        >
                          <option value="none">{t("No access")}</option>
                          <option value="view">{t("View only")}</option>
                          {manage && (
                            <option value="manage">{t("Manage")}</option>
                          )}
                        </select>
                      </div>
                    ))}
                  </fieldset>
                  <p className="user-management-boundary">
                    {t(
                      "Manage access allows edits to existing records in the selected section.",
                    )}
                  </p>
                  <p className="user-management-boundary">
                    <ShieldCheck size={16} />
                    <span>
                      {t(
                        "Publishing, property settings, Master Data and User Management remain owner-only.",
                      )}
                    </span>
                  </p>
                  {formError && (
                    <p className="error" role="alert">
                      {t(formError)}
                    </p>
                  )}
                  {reauthenticationRequired && (
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() =>
                        void signInAgain().catch((failure) =>
                          setFormError(message(failure)),
                        )
                      }
                    >
                      {t("Sign in again")}
                    </button>
                  )}
                  <div className="user-management-form-actions">
                    <button
                      type="submit"
                      className="button primary"
                      disabled={busy || loading}
                    >
                      {busy && <LoaderCircle size={16} className="spin" />}
                      {t(
                        busy
                          ? "Saving…"
                          : editing
                            ? "Save access"
                            : "Create user",
                      )}
                    </button>
                    {editing && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={clearForm}
                        disabled={busy}
                      >
                        {t("Cancel")}
                      </button>
                    )}
                  </div>
                  <p className="user-management-login">
                    {t("Users sign in at")}{" "}
                    <a href="/admin">
                      {new URL("/admin", window.location.origin).href}
                    </a>
                  </p>
                </form>
              )}
            </section>
          </div>
        ) : null}
      </div>
    </main>
  );
}
