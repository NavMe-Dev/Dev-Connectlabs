import { t, useTranslation } from "../i18n";
import { useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { client, configured, message } from "../lib/client";
import BrandLogo from "./BrandLogo";
import { ThemeSwitcher } from "../theme";
export function Auth({
  recovery = false,
  onRecovered,
}: {
  recovery?: boolean;
  onRecovered?: () => void;
}) {
  useTranslation();
  const [mode, setMode] = useState(recovery ? "update" : "login"),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(""),
    [busy, setBusy] = useState(false),
    [showPassword, setShowPassword] = useState(false);
  function changeMode(next: string) {
    setMode(next);
    setError("");
    setSuccess("");
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setSuccess("");
    setBusy(true);
    const values = new FormData(e.currentTarget);
    const email = String(values.get("email") || "")
      .trim()
      .toLowerCase();
    const password = String(values.get("password") || "");
    try {
      const auth = client().auth;
      let result;
      if (mode === "register")
        result = await auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
      else if (mode === "reset")
        result = await auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin + "/auth/recovery",
        });
      else if (mode === "update") result = await auth.updateUser({ password });
      else result = await auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      if (mode === "register") {
        if (!("session" in result.data) || !result.data.session) {
          const signedIn = await auth.signInWithPassword({ email, password });
          if (signedIn.error) throw signedIn.error;
        }
      }
      if (mode === "reset")
        setSuccess(
          "If the account exists, a password reset email is on its way.",
        );
      if (mode === "update") {
        setSuccess("Password updated.");
        onRecovered?.();
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-layout">
      <div className="auth-theme">
        <ThemeSwitcher />
      </div>
      <section className="auth-form-area">
        <div className="auth-card">
          <a href="/" className="auth-card-brand" aria-label={t("ConnectLabs")}>
            <BrandLogo eager />
          </a>
          <h2>
            {mode === "register"
              ? t("Build your portfolio")
              : mode === "reset"
                ? t("Reset your password")
                : mode === "update"
                  ? t("Choose a new password")
                  : t("Welcome to ConnectLabs")}
          </h2>
          <p className="muted">
            {mode === "login"
              ? t("Sign in to see your spaces from a new perspective.")
              : t("Manage your workspace securely with Supabase Auth.")}
          </p>
          {!configured && (
            <div className="setup-card">
              <strong>{t("Connect your workspace")}</strong>
              <p>
                {t(
                  "Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to .env, then restart the app. See README.md for setup.",
                )}
              </p>
            </div>
          )}
          <form onSubmit={submit}>
            {mode !== "update" && (
              <label>
                {t("Email address")}
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder={t("you@company.com")}
                  required
                />
              </label>
            )}
            {mode !== "reset" && (
              <label>
                {t("Password")}
                <span className="password-input">
                  <input
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={
                      mode === "login" ? "current-password" : "new-password"
                    }
                    minLength={8}
                    required
                    placeholder={t("At least 8 characters")}
                  />
                  <button
                    type="button"
                    className="password-visibility"
                    aria-label={
                      showPassword ? t("Hide password") : t("Show password")
                    }
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </span>
              </label>
            )}
            {error && (
              <p className="error" role="alert">
                {t(error)}
              </p>
            )}
            {success && (
              <p className="success" role="status">
                {t(success)}
              </p>
            )}
            <button disabled={!configured || busy} className="button primary">
              {busy
                ? t("Please wait…")
                : mode === "login"
                  ? t("Sign in")
                  : mode === "register"
                    ? t("Create account")
                    : mode === "update"
                      ? t("Save password")
                      : t("Send reset link")}
              <ArrowRight size={17} />
            </button>
          </form>
          <div className="auth-links">
            {mode === "login" ? (
              <>
                <button onClick={() => changeMode("reset")}>
                  {t("Forgot password?")}
                </button>
                <button onClick={() => changeMode("register")}>
                  {t("Create an account")}
                </button>
              </>
            ) : (
              <button
                onClick={() => {
                  if (mode === "update") onRecovered?.();
                  changeMode("login");
                }}
              >
                {t("Back to sign in")}
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
