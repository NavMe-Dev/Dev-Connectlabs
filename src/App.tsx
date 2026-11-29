import { t, useTranslation } from "./i18n";
import { lazy, Suspense, useLayoutEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { isKioskMode, kioskRestartUrl } from "./lib/kiosk-mode";
import { ReceptionBackdrop } from "./components/ReceptionBackdrop";
import { PublicExperienceSession } from "./components/PublicExperienceSession";

const PublicExperience = lazy(() => import("./components/PublicExperience"));
const AdminApp = lazy(() => import("./AdminApp"));
const adminPaths = new Set([
  "/admin",
  "/admin/guided-tours",
  "/auth/recovery",
  "/buildings",
  "/companies",
  "/editor",
  "/floors",
  "/master-data",
  "/overview",
  "/publishing",
  "/scans",
  "/settings",
  "/spaces",
  "/analytics",
  "/client-access",
  "/user-management",
  "/sections",
]);

export default function App() {
  useTranslation();
  const route = useLocation();
  const pathname = route.pathname.replace(/\/+$/, "") || "/";
  useLayoutEffect(() => {
    if (pathname !== "/experience") {
      // A route change can cancel the public frame before it runs. Never let
      // the document-only reception cover a committed workspace route.
      if (adminPaths.has(pathname))
        document.getElementById("experience-boot")?.remove();
      return;
    }
    // PublicExperience retires the first-paint image after published data has
    // resolved and its matching reception (or error state) has committed.
  }, [pathname]);
  if (pathname !== route.pathname)
    return (
      <Navigate
        to={{ pathname, search: route.search, hash: route.hash }}
        replace
      />
    );
  if (isKioskMode(route.search) && pathname !== "/experience")
    return <Navigate to={kioskRestartUrl(route.search)} replace />;
  if (pathname === "/kiosk") {
    const query = new URLSearchParams(route.search);
    query.set("kiosk", "1");
    return <Navigate to={`/experience?${query.toString()}`} replace />;
  }
  if (pathname === "/experience")
    return (
      <Suspense
        fallback={
          <div className="experience-bootstrap">
            <ReceptionBackdrop />
            <span className="sr-only" role="status">
              {t("Loading experience…")}
            </span>
          </div>
        }
      >
        {new URLSearchParams(route.search).get("preview") === "1" &&
        !isKioskMode(route.search) ? (
          <PublicExperience />
        ) : (
          <PublicExperienceSession>
            <PublicExperience />
          </PublicExperienceSession>
        )}
      </Suspense>
    );
  if (pathname === "/") return <Navigate to="/experience" replace />;
  if (!adminPaths.has(pathname)) return <Navigate to="/experience" replace />;
  return (
    <Suspense
      fallback={
        <div className="fatal" role="status">
          {t("Connecting to your workspace…")}
        </div>
      }
    >
      <AdminApp />
    </Suspense>
  );
}
