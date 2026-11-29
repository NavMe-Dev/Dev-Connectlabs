import { t, useTranslation } from "./i18n";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Moon, Sun } from "lucide-react";
import { LanguageSelector } from "./components/LanguageSelector";

export type ThemePreference = "light" | "dark";
const STORAGE_KEY = "connectlabs-theme";
const ThemeContext = createContext<{
  preference: ThemePreference;
  setPreference: (value: ThemePreference) => void;
} | null>(null);

function readPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === "light" || value === "dark") return value;
    if (value === "system")
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
  } catch {
    /* Storage may be unavailable. */
  }
  return "light";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  useTranslation();
  const [preference, setPreference] = useState<ThemePreference>(readPreference);
  useEffect(() => {
    document.documentElement.dataset.theme = preference;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", preference === "dark" ? "#181c20" : "#fff9f2");
    try {
      localStorage.setItem(STORAGE_KEY, preference);
    } catch {
      /* Storage may be unavailable. */
    }
  }, [preference]);
  return (
    <ThemeContext.Provider value={{ preference, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function ThemeSwitcher({
  variant = "icon",
  showLanguage = true,
}: {
  variant?: "icon" | "segmented";
  showLanguage?: boolean;
}) {
  useTranslation();
  const theme = useContext(ThemeContext);
  if (!theme) return null;
  if (variant === "segmented") {
    return (
      <div className="theme-switcher theme-switcher-segmented" role="group">
        {(["light", "dark"] as const).map((preference) => {
          const Icon = preference === "light" ? Sun : Moon;
          return (
            <button
              key={preference}
              className="theme-switcher-option"
              type="button"
              aria-pressed={theme.preference === preference}
              onClick={() => theme.setPreference(preference)}
            >
              <Icon size={16} aria-hidden="true" />
              {t(preference === "light" ? "Light" : "Dark")}
            </button>
          );
        })}
      </div>
    );
  }
  const Icon = theme.preference === "light" ? Sun : Moon;
  const nextTheme = theme.preference === "light" ? "dark" : "light";
  return (
    <div className="theme-switcher">
      {showLanguage && <LanguageSelector />}
      <button
        className="theme-switcher-button"
        type="button"
        aria-label={t(
          nextTheme === "dark" ? "Switch to dark mode" : "Switch to light mode",
        )}
        aria-pressed={theme.preference === "dark"}
        title={t(
          nextTheme === "dark" ? "Switch to dark mode" : "Switch to light mode",
        )}
        onClick={() => theme.setPreference(nextTheme)}
      >
        <Icon size={17} aria-hidden="true" />
      </button>
    </div>
  );
}
