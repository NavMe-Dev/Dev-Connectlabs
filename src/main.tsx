import { languageReady, t } from "./i18n";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { Component, type ReactNode } from "react";
import App from "./App";
import { ThemeProvider } from "./theme";
import "./styles.css";
import { AccessibilityProvider } from "./lib/accessibility";
import "./components/AccessibilityCenter.css";
import "./components/InteractionFeedback.css";
import { occupancyColors } from "./lib/occupancy";

// A visitor tab may still have an old entry bundle after an atomic release.
// Revalidate the document once if a deferred asset cannot be imported.
window.addEventListener("vite:preloadError", (event) => {
  if (
    !["/", "/experience", "/experience/"].includes(location.pathname) ||
    new URLSearchParams(location.search).getAll("preview").includes("1") ||
    document.querySelector('[role="dialog"]') ||
    !navigator.onLine
  )
    return;
  const key = "connectlabs-asset-recovery";
  try {
    if (sessionStorage.getItem(key) === import.meta.url) return;
    sessionStorage.setItem(key, import.meta.url);
  } catch {
    return;
  }
  event.preventDefault();
  location.reload();
});

for (const [status, color] of Object.entries(occupancyColors))
  document.documentElement.style.setProperty(
    `--occupancy-${status.toLowerCase()}`,
    color,
  );
class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  componentDidCatch(error: Error) {
    document.getElementById("experience-boot")?.remove();
    console.error("ConnectLabs rendering error", error.name);
  }
  render() {
    return this.state.error ? (
      <div className="fatal">
        <h1>{t("Something interrupted your workspace")}</h1>
        <p>
          {t("Reload to reconnect. Your saved data is stored in Supabase.")}
        </p>
        <button className="button primary" onClick={() => location.reload()}>
          {t("Reload workspace")}
        </button>
      </div>
    ) : (
      this.props.children
    );
  }
}
void languageReady.then(() =>
  createRoot(document.getElementById("root")!).render(
    <ErrorBoundary>
      <ThemeProvider>
        <AccessibilityProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </AccessibilityProvider>
      </ThemeProvider>
    </ErrorBoundary>,
  ),
);
