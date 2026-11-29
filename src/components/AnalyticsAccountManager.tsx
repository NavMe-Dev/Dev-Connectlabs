import { useId, useRef, useState, type FormEvent } from "react";
import { LoaderCircle, LockKeyhole, UserPlus } from "lucide-react";
import { t, useTranslation } from "../i18n";
import { createAnalyticsAccount } from "../lib/analytics-accounts";
import { message } from "../lib/client";
import type { Row } from "../lib/types";
import "./AnalyticsAccountManager.css";
import { AccountSessionError, signInAgain } from "../lib/account-session";

export function AnalyticsAccountManager({ buildings }: { buildings: Row[] }) {
  useTranslation();
  const id = useId();
  const [selected, setSelected] = useState<string[]>(
    buildings.length === 1 ? [buildings[0].id] : [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reauthenticationRequired, setReauthenticationRequired] =
    useState(false);
  const [created, setCreated] = useState<{ email: string } | null>(null);
  const creating = useRef(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating.current) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get("email") || "").trim();
    const password = String(values.get("password") || "");
    setError("");
    setReauthenticationRequired(false);
    setCreated(null);
    if (!selected.length) {
      setError("Select a property for this client.");
      return;
    }
    if (password !== String(values.get("confirmation") || "")) {
      setError("The passwords do not match.");
      return;
    }
    creating.current = true;
    setBusy(true);
    try {
      const result = await createAnalyticsAccount({
        email,
        password,
        buildingIds: selected,
      });
      setCreated({ email: result.email });
      form.reset();
    } catch (failure) {
      setError(message(failure));
      setReauthenticationRequired(failure instanceof AccountSessionError);
    } finally {
      creating.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className="analytics-account-manager panel"
      aria-labelledby={`${id}-title`}
    >
      <div className="section-heading">
        <div>
          <h2 id={`${id}-title`}>{t("Client Analytics access")}</h2>
          <p>
            {t(
              "Create a client account for selected property summaries and enquiry totals.",
            )}
          </p>
        </div>
        <LockKeyhole size={22} aria-hidden="true" />
      </div>
      <p className="analytics-account-scope">
        <LockKeyhole size={16} aria-hidden="true" />
        {t("Analytics only · no editing or contact details")}
      </p>
      {!buildings.length ? (
        <p>{t("Add a property before creating a client account.")}</p>
      ) : (
        <form
          className="entity-form analytics-account-form"
          onSubmit={submit}
          aria-busy={busy}
        >
          <fieldset disabled={busy}>
            <legend>{t("Properties this client can see")}</legend>
            {buildings.map((building) => (
              <label className="analytics-account-property" key={building.id}>
                <input
                  type="checkbox"
                  checked={selected.includes(building.id)}
                  onChange={(event) =>
                    setSelected((current) =>
                      event.target.checked
                        ? [...current, building.id]
                        : current.filter((value) => value !== building.id),
                    )
                  }
                />
                <span>{building.name || t("Property")}</span>
              </label>
            ))}
          </fieldset>
          <label>
            {t("Client email")}
            <input
              name="email"
              type="email"
              autoComplete="off"
              required
              maxLength={254}
              disabled={busy}
            />
          </label>
          <label>
            {t("Password")}
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
              disabled={busy}
              aria-describedby={`${id}-password-hint`}
            />
          </label>
          <small id={`${id}-password-hint`}>
            {t(
              "Use 12–128 characters. Share the login details with your client securely.",
            )}
          </small>
          <label>
            {t("Confirm password")}
            <input
              name="confirmation"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
              disabled={busy}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {t(error)}
            </p>
          )}
          {reauthenticationRequired && (
            <button
              type="button"
              className="button secondary"
              onClick={() =>
                void signInAgain().catch((failure) =>
                  setError(message(failure)),
                )
              }
            >
              {t("Sign in again")}
            </button>
          )}
          {created && (
            <div className="analytics-account-success" role="status">
              <strong>{t("Client account created")}</strong>
              <p>{created.email}</p>
              <p>
                {t("Sign in at")}{" "}
                <a href="/analytics">
                  {new URL("/analytics", window.location.origin).href}
                </a>
              </p>
              <p>
                {t(
                  "The account can view Analytics for the selected properties. No email was sent.",
                )}
              </p>
            </div>
          )}
          <button
            className="button primary"
            type="submit"
            disabled={busy || !selected.length}
          >
            {busy ? (
              <LoaderCircle size={17} className="spin" aria-hidden="true" />
            ) : (
              <UserPlus size={17} aria-hidden="true" />
            )}
            {t(
              busy
                ? "Creating client account…"
                : "Create Analytics-only account",
            )}
          </button>
        </form>
      )}
    </section>
  );
}
