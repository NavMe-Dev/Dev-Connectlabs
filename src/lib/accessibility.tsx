import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { AccessibilityReadingTools } from "../components/AccessibilityReadingTools";

export const ACCESSIBILITY_KEY = "connectlabs-accessibility-v1";
export type AccessibilityPreferences = {
  scale: 1 | 1.25 | 1.5 | 2;
  contrast: boolean;
  underlineLinks: boolean;
  occupancyLabels: boolean;
  motion: "system" | "reduce";
  speechRate: number;
  voiceURI: string;
  contrastMode: "default" | "invert" | "dark" | "light";
  textSpacing: 0 | 1 | 2 | 3;
  hideImages: boolean;
  dyslexia: "off" | "friendly" | "legible";
  cursor: "default" | "large" | "guide" | "mask";
  tooltips: boolean;
  lineHeight: 0 | 1 | 2 | 3;
  textAlign: "default" | "left" | "center" | "right" | "justify";
  saturation: "default" | "low" | "high" | "grayscale";
  oversized: boolean;
};
export const accessibilityDefaults: AccessibilityPreferences = {
  scale: 1,
  contrast: false,
  underlineLinks: false,
  occupancyLabels: true,
  motion: "system",
  speechRate: 1,
  voiceURI: "",
  contrastMode: "default",
  textSpacing: 0,
  hideImages: false,
  dyslexia: "off",
  cursor: "default",
  tooltips: false,
  lineHeight: 0,
  textAlign: "default",
  saturation: "default",
  oversized: false,
};
export function parseAccessibility(value: unknown): AccessibilityPreferences {
  const p =
    value && typeof value === "object"
      ? (value as Partial<AccessibilityPreferences>)
      : {};
  const contrastMode =
    typeof p.contrastMode === "string" &&
    ["default", "invert", "dark", "light"].includes(p.contrastMode)
      ? p.contrastMode
      : p.contrast === true
        ? "dark"
        : "default";
  return {
    scale: [1, 1.25, 1.5, 2].includes(Number(p.scale))
      ? (Number(p.scale) as AccessibilityPreferences["scale"])
      : 1,
    contrast: contrastMode === "dark",
    underlineLinks: p.underlineLinks === true,
    occupancyLabels: p.occupancyLabels !== false,
    motion: p.motion === "reduce" ? "reduce" : "system",
    speechRate:
      typeof p.speechRate === "number" &&
      p.speechRate >= 0.5 &&
      p.speechRate <= 2
        ? p.speechRate
        : 1,
    voiceURI: typeof p.voiceURI === "string" ? p.voiceURI.slice(0, 512) : "",
    contrastMode: contrastMode as AccessibilityPreferences["contrastMode"],
    textSpacing: [1, 2, 3].includes(Number(p.textSpacing))
      ? (Number(p.textSpacing) as 1 | 2 | 3)
      : 0,
    hideImages: p.hideImages === true,
    dyslexia:
      p.dyslexia === "friendly" || p.dyslexia === "legible"
        ? p.dyslexia
        : "off",
    cursor:
      typeof p.cursor === "string" &&
      ["large", "guide", "mask"].includes(p.cursor)
        ? p.cursor!
        : "default",
    tooltips: p.tooltips === true,
    lineHeight: [1, 2, 3].includes(Number(p.lineHeight))
      ? (Number(p.lineHeight) as 1 | 2 | 3)
      : 0,
    textAlign:
      typeof p.textAlign === "string" &&
      ["left", "center", "right", "justify"].includes(p.textAlign)
        ? p.textAlign!
        : "default",
    saturation:
      typeof p.saturation === "string" &&
      ["low", "high", "grayscale"].includes(p.saturation)
        ? p.saturation!
        : "default",
    oversized: p.oversized === true,
  };
}

export function readAccessibilitySession(): AccessibilityPreferences {
  // Device-wide choices from older versions must not enter a new session.
  try {
    localStorage.removeItem(ACCESSIBILITY_KEY);
  } catch {
    /* Storage can be unavailable while in-memory preferences still work. */
  }
  try {
    return parseAccessibility(
      JSON.parse(sessionStorage.getItem(ACCESSIBILITY_KEY) || "null"),
    );
  } catch {
    return { ...accessibilityDefaults };
  }
}

export function saveAccessibilitySession(
  preferences: AccessibilityPreferences,
): void {
  try {
    sessionStorage.setItem(ACCESSIBILITY_KEY, JSON.stringify(preferences));
  } catch {
    /* Keep the current selections in memory when session storage is blocked. */
  }
}

export function readAccessibilitySessionEvent(
  event: Pick<StorageEvent, "key" | "newValue" | "storageArea">,
): AccessibilityPreferences | null {
  try {
    // Session storage events are shared only with frames in this browser tab.
    if (
      event.storageArea !== sessionStorage ||
      (event.key !== ACCESSIBILITY_KEY && event.key !== null)
    ) {
      return null;
    }
    return parseAccessibility(JSON.parse(event.newValue || "null"));
  } catch {
    return null;
  }
}

const Context = createContext<{
  preferences: AccessibilityPreferences;
  reducedMotion: boolean;
  update: (patch: Partial<AccessibilityPreferences>) => void;
  reset: () => void;
} | null>(null);
export function AccessibilityProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(readAccessibilitySession);
  const [systemMotion, setSystemMotion] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setSystemMotion(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  const reducedMotion = systemMotion || preferences.motion === "reduce";
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--a11y-text-scale", String(preferences.scale));
    root.dataset.a11yContrast = String(preferences.contrast);
    root.dataset.a11yLinks = String(preferences.underlineLinks);
    root.dataset.a11yLabels = String(preferences.occupancyLabels);
    root.dataset.a11yMotion = String(reducedMotion);
    root.dataset.a11yScaled = String(preferences.scale > 1);
    root.dataset.a11yColor = preferences.contrastMode;
    root.dataset.a11ySpacing = String(preferences.textSpacing);
    root.dataset.a11yImages = String(preferences.hideImages);
    root.dataset.a11yDyslexia = preferences.dyslexia;
    root.dataset.a11yCursor = preferences.cursor;
    root.dataset.a11yLineHeight = String(preferences.lineHeight);
    root.dataset.a11yAlign = preferences.textAlign;
    root.dataset.a11ySaturation = preferences.saturation;
    root.style.setProperty(
      "--a11y-letter-spacing",
      `${preferences.textSpacing * 0.05}em`,
    );
    root.style.setProperty(
      "--a11y-word-spacing",
      `${preferences.textSpacing * 0.12}em`,
    );
    root.style.setProperty(
      "--a11y-line-height",
      String(1.5 + preferences.lineHeight * 0.3),
    );
    root.style.setProperty(
      "--a11y-color-filter",
      preferences.contrastMode === "invert"
        ? "invert(1) hue-rotate(180deg)"
        : "brightness(1)",
    );
    root.style.setProperty(
      "--a11y-saturation-filter",
      {
        default: "saturate(1)",
        low: "saturate(0.5)",
        high: "saturate(1.8)",
        grayscale: "grayscale(1)",
      }[preferences.saturation],
    );
  }, [preferences, reducedMotion]);
  useEffect(() => {
    saveAccessibilitySession(preferences);
  }, [preferences]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      const next = readAccessibilitySessionEvent(event);
      if (next) setPreferences(next);
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  return (
    <Context.Provider
      value={{
        preferences,
        reducedMotion,
        update: (patch) =>
          setPreferences((current) =>
            parseAccessibility({
              ...current,
              ...patch,
              ...(patch.contrast !== undefined &&
              patch.contrastMode === undefined
                ? { contrastMode: patch.contrast ? "dark" : "default" }
                : {}),
            }),
          ),
        reset: () => setPreferences({ ...accessibilityDefaults }),
      }}
    >
      {children}
      <AccessibilityReadingTools
        cursor={preferences.cursor}
        tooltips={preferences.tooltips}
      />
    </Context.Provider>
  );
}
export function useAccessibility() {
  const value = useContext(Context);
  if (!value) throw new Error("AccessibilityProvider is required.");
  return value;
}
