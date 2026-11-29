import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const languageKey = "connectlabs-language";
let languageModule: typeof import("./index") | undefined;

function preferenceStore(values: Record<string, string> = {}) {
  const entries = new Map(Object.entries(values));
  return {
    getItem: vi.fn((key: string) => entries.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      entries.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      entries.delete(key);
    }),
  };
}

async function loadLanguage() {
  languageModule?.default.off("languageChanged");
  vi.resetModules();
  languageModule = await import("./index");
  await languageModule.languageReady;
  return languageModule.default;
}

beforeEach(() => {
  vi.stubGlobal("localStorage", preferenceStore());
  vi.stubGlobal("sessionStorage", preferenceStore());
});

afterEach(() => {
  languageModule?.default.off("languageChanged");
  languageModule = undefined;
  vi.unstubAllGlobals();
});

describe("session language preference", () => {
  it("discards the old persistent language without changing other settings", async () => {
    const persistent = preferenceStore({
      [languageKey]: "ar",
      "connectlabs-theme": "dark",
    });
    vi.stubGlobal("localStorage", persistent);

    const i18n = await loadLanguage();

    expect(i18n.language).toBe("en");
    expect(persistent.getItem(languageKey)).toBeNull();
    expect(persistent.getItem("connectlabs-theme")).toBe("dark");
    expect(persistent.setItem).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(languageKey)).toBe("en");
  });

  it("restores the session choice after reload and saves language changes only in that session", async () => {
    const session = preferenceStore({ [languageKey]: "fr" });
    vi.stubGlobal("sessionStorage", session);

    const i18n = await loadLanguage();
    expect(i18n.language).toBe("fr");

    await i18n.changeLanguage("ja");
    expect(session.getItem(languageKey)).toBe("ja");
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect((await loadLanguage()).language).toBe("ja");

    vi.stubGlobal("sessionStorage", preferenceStore());
    expect((await loadLanguage()).language).toBe("en");
  });

  it("uses English for unsupported session values", async () => {
    vi.stubGlobal(
      "sessionStorage",
      preferenceStore({ [languageKey]: "unsupported" }),
    );

    expect((await loadLanguage()).language).toBe("en");
    expect(sessionStorage.getItem(languageKey)).toBe("en");
  });

  it("retains the session choice when the persistent store is blocked", async () => {
    vi.stubGlobal("localStorage", {
      removeItem() {
        throw new Error("Persistent storage blocked");
      },
    });
    vi.stubGlobal("sessionStorage", preferenceStore({ [languageKey]: "es" }));

    expect((await loadLanguage()).language).toBe("es");
  });

  it("keeps language selection usable when session storage is blocked", async () => {
    vi.stubGlobal("sessionStorage", {
      getItem() {
        throw new Error("Session storage blocked");
      },
      setItem() {
        throw new Error("Session storage blocked");
      },
    });

    const i18n = await loadLanguage();
    expect(i18n.language).toBe("en");
    await i18n.changeLanguage("ar");
    expect(i18n.language).toBe("ar");
  });
});
