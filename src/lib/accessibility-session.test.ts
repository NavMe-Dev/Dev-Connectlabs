import { afterEach, expect, it, vi } from "vitest";
import {
  ACCESSIBILITY_KEY,
  accessibilityDefaults,
  parseAccessibility,
  readAccessibilitySession,
  readAccessibilitySessionEvent,
  saveAccessibilitySession,
} from "./accessibility";

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

it("ignores and removes device preferences while retaining other device data", () => {
  const device = memoryStorage({
    [ACCESSIBILITY_KEY]: JSON.stringify({ motion: "reduce", scale: 2 }),
    language: "es",
  });
  vi.stubGlobal("localStorage", device);
  vi.stubGlobal("sessionStorage", memoryStorage());

  expect(readAccessibilitySession()).toEqual(accessibilityDefaults);
  expect(device.getItem(ACCESSIBILITY_KEY)).toBeNull();
  expect(device.getItem("language")).toBe("es");
});

it("restores all selections on reload within a session and starts fresh in another session", () => {
  const device = memoryStorage();
  const session = memoryStorage();
  vi.stubGlobal("localStorage", device);
  vi.stubGlobal("sessionStorage", session);
  const preferences = parseAccessibility({
    motion: "reduce",
    scale: 1.5,
    contrastMode: "dark",
    tooltips: true,
    cursor: "guide",
    hideImages: true,
    speechRate: 1.5,
    voiceURI: "session-voice",
  });

  saveAccessibilitySession(preferences);
  expect(readAccessibilitySession()).toEqual(preferences);
  expect(device.getItem(ACCESSIBILITY_KEY)).toBeNull();

  vi.stubGlobal("sessionStorage", memoryStorage());
  expect(readAccessibilitySession()).toEqual(accessibilityDefaults);
});

it("keeps storage failures optional and discards malformed session data", () => {
  const blocked = {
    getItem() {
      throw new Error("Storage blocked");
    },
    removeItem() {
      throw new Error("Storage blocked");
    },
    setItem() {
      throw new Error("Storage blocked");
    },
  };
  vi.stubGlobal("localStorage", blocked);
  vi.stubGlobal("sessionStorage", blocked);
  expect(readAccessibilitySession()).toEqual(accessibilityDefaults);
  expect(() => saveAccessibilitySession(accessibilityDefaults)).not.toThrow();

  vi.stubGlobal(
    "sessionStorage",
    memoryStorage({ [ACCESSIBILITY_KEY]: "invalid JSON" }),
  );
  expect(readAccessibilitySession()).toEqual(accessibilityDefaults);
});

it("accepts same-session frame updates and ignores device or other-session updates", () => {
  const session = memoryStorage();
  const device = memoryStorage();
  vi.stubGlobal("sessionStorage", session);
  const event = {
    key: ACCESSIBILITY_KEY,
    newValue: JSON.stringify({ motion: "reduce", textSpacing: 2 }),
    storageArea: session,
  };

  expect(readAccessibilitySessionEvent(event)).toMatchObject({
    motion: "reduce",
    textSpacing: 2,
  });
  expect(
    readAccessibilitySessionEvent({ ...event, storageArea: device }),
  ).toBeNull();
  expect(
    readAccessibilitySessionEvent({ ...event, storageArea: memoryStorage() }),
  ).toBeNull();
  expect(
    readAccessibilitySessionEvent({ ...event, key: "other-key" }),
  ).toBeNull();
  expect(
    readAccessibilitySessionEvent({ ...event, newValue: "invalid JSON" }),
  ).toBeNull();
  expect(
    readAccessibilitySessionEvent({ ...event, newValue: null }),
  ).toEqual(accessibilityDefaults);
  expect(
    readAccessibilitySessionEvent({ ...event, key: null, newValue: null }),
  ).toEqual(accessibilityDefaults);
});
