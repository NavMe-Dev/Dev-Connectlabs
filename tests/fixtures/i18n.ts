import en from "../../src/i18n/locales/en.json" with { type: "json" };
import es from "../../src/i18n/locales/es.json" with { type: "json" };
import fr from "../../src/i18n/locales/fr.json" with { type: "json" };
import ar from "../../src/i18n/locales/ar.json" with { type: "json" };
import zh from "../../src/i18n/locales/zh-CN.json" with { type: "json" };
import ja from "../../src/i18n/locales/ja.json" with { type: "json" };
import pt from "../../src/i18n/locales/pt.json" with { type: "json" };

export const interfaceCatalogs: Record<string, Record<string, string>> = {
  en,
  es,
  fr,
  ar,
  "zh-CN": zh,
  ja,
  pt,
};
