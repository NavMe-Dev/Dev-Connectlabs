import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Navigate, useLocation } from "react-router-dom";
import type { Session } from "@supabase/supabase-js";
import { client, message } from "../lib/client";
import {
  firstWorkspacePath,
  loadWorkspaceAccess,
  type WorkspaceAccess,
} from "../lib/workspace-access";
import { isManagedSection } from "../lib/managed-workspace";
import { t, useTranslation } from "../i18n";

const AccessContext = createContext<WorkspaceAccess | null>(null);
export function useWorkspaceAccess(): WorkspaceAccess {
  const access = useContext(AccessContext);
  if (!access) throw new Error("Workspace access has not been verified.");
  return access;
}

export function WorkspaceAccessGate({
  session,
  children,
}: {
  session: Session;
  children: ReactNode;
}) {
  useTranslation();
  const location = useLocation();
  const [access, setAccess] = useState<{
    userId: string;
    permissions: WorkspaceAccess;
  } | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const signOut = useCallback(async () => {
    const result = await client().auth.signOut();
    if (result.error) setError(message(result.error));
  }, []);

  useEffect(() => {
    let active = true;
    let request = 0;
    setError("");
    setAccess((current) =>
      current?.userId === session.user.id ? current : null,
    );
    const refresh = () => {
      const current = ++request;
      loadWorkspaceAccess().then(
        (result) => {
          if (active && current === request) {
            setError("");
            setAccess({
              userId: session.user.id,
              permissions: result,
            });
          }
        },
        (failure) => {
          if (active && current === request) {
            setAccess(null);
            setError(message(failure));
          }
        },
      );
    };
    const visibleRefresh = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    const timer = window.setInterval(visibleRefresh, 60_000);
    window.addEventListener("focus", visibleRefresh);
    document.addEventListener("visibilitychange", visibleRefresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", visibleRefresh);
      document.removeEventListener("visibilitychange", visibleRefresh);
    };
  }, [session.access_token, session.user.id, attempt]);

  if (error)
    return (
      <main className="fatal" role="alert">
        <h1>{t("Your access could not be verified")}</h1>
        <p>{t(error)}</p>
        <button
          className="button primary"
          onClick={() => setAttempt((n) => n + 1)}
        >
          {t("Retry")}
        </button>
        <button className="button secondary" onClick={() => void signOut()}>
          {t("Sign out")}
        </button>
      </main>
    );
  if (!access || access.userId !== session.user.id)
    return (
      <main className="fatal" role="status">
        {t("Checking your access…")}
      </main>
    );
  const permissions = access.permissions;
  if (permissions.managed_user) {
    const section = new URLSearchParams(location.search).get("section");
    const canOpen =
      (location.pathname === "/analytics" &&
        permissions.sections.analytics !== "none") ||
      (location.pathname === "/sections" &&
        ((!section && firstWorkspacePath(permissions) === "/sections") ||
          (isManagedSection(section) &&
            permissions.sections[section] !== "none")));
    if (!canOpen)
      return <Navigate to={firstWorkspacePath(permissions)} replace />;
  } else if (permissions.analytics_only && location.pathname !== "/analytics")
    return <Navigate to="/analytics" replace />;
  return (
    <AccessContext.Provider value={permissions}>
      {children}
    </AccessContext.Provider>
  );
}
