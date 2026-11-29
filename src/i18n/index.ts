import i18n, { type BackendModule } from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";

const catalogs = {
  es: () => import("./locales/es.json"),
  fr: () => import("./locales/fr.json"),
  ar: () => import("./locales/ar.json"),
  "zh-CN": () => import("./locales/zh-CN.json"),
  ja: () => import("./locales/ja.json"),
  pt: () => import("./locales/pt.json"),
};
const catalogBackend: BackendModule = {
  type: "backend",
  init() {},
  read(language, _namespace, done) {
    const load = catalogs[language as keyof typeof catalogs];
    if (!load) return done(null, {});
    void load().then(
      ({ default: catalog }) => done(null, catalog),
      (error: Error) => done(error, false),
    );
  },
};

export const languages = [
  { code: "en", name: "English" },
  { code: "es", name: "Español" },
  { code: "fr", name: "Français" },
  { code: "ar", name: "العربية" },
  { code: "zh-CN", name: "简体中文" },
  { code: "ja", name: "日本語" },
  { code: "pt", name: "Português" },
] as const;
export type Language = (typeof languages)[number]["code"];
export const LANGUAGE_STORAGE_KEY = "connectlabs-language";
function initialLanguage(): Language {
  try {
    localStorage.removeItem(LANGUAGE_STORAGE_KEY);
  } catch {
    /* Legacy persistence is optional and must not affect this session. */
  }
  try {
    const saved = sessionStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (languages.some(({ code }) => code === saved)) return saved as Language;
  } catch {
    /* A blocked preference store must not prevent startup. */
  }
  return "en";
}
function applyLanguage(language: string) {
  if (typeof document !== "undefined") {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
    document.title = "ConnectLabs | " + i18n.t("Workspace");
  }
  try {
    sessionStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    /* Optional persistence. */
  }
}
i18n.on("languageChanged", applyLanguage);
export const languageReady = i18n
  .use(initReactI18next)
  .use(catalogBackend)
  .init({
    resources: { en: { translation: en } },
    partialBundledLanguages: true,
    lng: initialLanguage(),
    fallbackLng: "en",
    supportedLngs: languages.map(({ code }) => code),
    keySeparator: false,
    nsSeparator: false,
    initAsync: false,
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });

// English phrases are centralized keys. Unknown server errors and user data
// pass through verbatim; interpolation never evaluates markup.
const normalizeLabel = (value: string) =>
  value.trim().replace(/\s+/g, " ").toLowerCase();
const labelKeys = new Map(
  Object.keys(en).map((key) => [normalizeLabel(key), key]),
);
const messageTemplates = Object.keys(en)
  .filter(
    (key) =>
      key.includes("{{") && /[A-Za-z]{3}/.test(key.replace(/\{\{\w+\}\}/g, "")),
  )
  // Specific messages must precede generic labels such as "Remove {{value0}}".
  .sort(
    (a, b) =>
      b.replace(/\{\{\w+\}\}/g, "").length -
      a.replace(/\{\{\w+\}\}/g, "").length,
  )
  .map((key) => {
    const names: string[] = [];
    const parts = key.split(/(\{\{\w+\}\})/g).map((part) => {
      if (part.startsWith("{{")) {
        names.push(part.slice(2, -2));
        return "(.*?)";
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    });
    return { key, names, pattern: new RegExp("^" + parts.join("") + "$", "s") };
  });
export function t(key: string, values?: Record<string, unknown>): string {
  if (Object.hasOwn(en, key) || values)
    return String(i18n.t(key, { ...values, defaultValue: key }));
  const canonical = labelKeys.get(normalizeLabel(key));
  if (canonical) return String(i18n.t(canonical));
  // Existing async workflows keep their English messages in state. Translate
  // their known templates at render time so an open notice also changes locale.
  for (const template of messageTemplates) {
    const match = template.pattern.exec(key);
    if (match)
      return String(
        i18n.t(
          template.key,
          Object.fromEntries(
            template.names.map((name, index) => [name, match[index + 1]]),
          ),
        ),
      );
  }
  const metadata =
    /^(Manufacturer|Brand|Model(?: No\.?| Number)?|Room)\s*[:：]\s*(.+)$/i.exec(
      key,
    );
  if (metadata) {
    const label = /^model/i.test(metadata[1]) ? "Model Number" : metadata[1];
    return `${t(label)}: ${metadata[2]}`;
  }
  if (key.includes("\n"))
    return key
      .split("\n")
      .map((line) => t(line))
      .join("\n");
  return key;
}
export { useTranslation } from "react-i18next";
export default i18n;
