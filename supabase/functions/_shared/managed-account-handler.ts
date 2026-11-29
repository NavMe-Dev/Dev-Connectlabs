import {
  validateAnalyticsAccount,
  type AnalyticsAccountInput,
} from "./analytics-account-handler.ts";
import { AccountAuthorizationError } from "./account-session.ts";

export type ManagedSectionAccess = Record<
  "analytics" | "spaces" | "companies" | "equipment" | "enquiries",
  "none" | "view" | "manage"
>;
export type ManagedAccountInput = AnalyticsAccountInput & {
  sections: ManagedSectionAccess;
};
const sectionNames = [
  "analytics",
  "spaces",
  "companies",
  "equipment",
  "enquiries",
] as const;

export function validateManagedAccount(value: unknown): ManagedAccountInput {
  const base = validateAnalyticsAccount(value);
  const raw = (value as Record<string, unknown>).sections;
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("Choose the sections this user can access.");
  const values = raw as Record<string, unknown>;
  if (
    Object.keys(values).some(
      (key) => !sectionNames.includes(key as (typeof sectionNames)[number]),
    )
  )
    throw new Error("Unknown section access.");
  const sections = Object.fromEntries(
    sectionNames.map((key) => {
      const access = values[key] ?? "none";
      if (
        access !== "none" &&
        access !== "view" &&
        !(key !== "analytics" && access === "manage")
      )
        throw new Error("Choose valid section permissions.");
      return [key, access];
    }),
  ) as ManagedSectionAccess;
  if (!Object.values(sections).some((access) => access !== "none"))
    throw new Error("Choose at least one section this user can access.");
  return { ...base, sections };
}

export function createManagedAccountHandler(options: {
  allowedOrigins: string[];
  authorize: (token: string, buildingIds: string[]) => Promise<string | null>;
  create: (
    input: ManagedAccountInput,
    ownerId: string,
    token: string,
  ) => Promise<{ userId: string; email: string }>;
  now?: () => number;
}) {
  const origins = new Set(
    options.allowedOrigins.filter((origin) => {
      try {
        return new URL(origin).origin === origin && !origin.includes("*");
      } catch {
        return false;
      }
    }),
  );
  // Per-runtime burst protection supplements Auth and database authorization.
  const recent = new Map<string, { until: number; count: number }>();
  const now = options.now ?? Date.now;
  return async (request: Request) => {
    const origin = request.headers.get("Origin") || "";
    const headers = {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Vary: "Origin",
      ...(origins.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
    };
    const json = (
      body: unknown,
      status = 200,
      extraHeaders: Record<string, string> = {},
    ) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...headers, ...extraHeaders },
      });
    if (!origins.has(origin))
      return json({ error: "Origin not allowed." }, 403);
    if (request.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          "Access-Control-Allow-Headers":
            "authorization, apikey, content-type, x-client-info",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
        },
      });
    if (request.method !== "POST")
      return json({ error: "Method not allowed." }, 405);
    const token = request.headers
      .get("Authorization")
      ?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return json({ error: "Sign in as the property owner." }, 401);
    if (
      request.headers
        .get("Content-Type")
        ?.split(";")[0]
        .trim()
        .toLowerCase() !== "application/json"
    )
      return json({ error: "JSON required." }, 415);
    if (Number(request.headers.get("content-length")) > 8192)
      return json({ error: "Account request is too large." }, 413);
    if (!request.body) return json({ error: "Enter the user details." }, 400);
    const reader = request.body.getReader();
    let raw = "";
    let byteLength = 0;
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        byteLength += value.byteLength;
        if (byteLength > 8192) {
          await reader.cancel();
          return json({ error: "Account request is too large." }, 413);
        }
        raw += decoder.decode(value, { stream: true });
      }
      raw += decoder.decode();
    } catch {
      return json({ error: "The account request could not be read." }, 400);
    } finally {
      reader.releaseLock();
    }
    let input: ManagedAccountInput;
    try {
      input = validateManagedAccount(JSON.parse(raw));
    } catch (error) {
      return json(
        {
          error:
            error instanceof SyntaxError
              ? "Enter valid user details."
              : (error as Error).message,
        },
        400,
      );
    }
    try {
      const ownerId = await options.authorize(token, input.buildingIds);
      if (!ownerId)
        return json(
          {
            error:
              "Property owner access is required for every selected property.",
          },
          403,
        );
      const time = now();
      const window = recent.get(ownerId);
      if (window && window.until > time && window.count >= 10)
        return json(
          {
            error: "Too many account requests. Please wait a minute and retry.",
          },
          429,
          { "Retry-After": "60" },
        );
      if (!window || window.until <= time)
        recent.set(ownerId, { until: time + 60_000, count: 1 });
      else window.count++;
      if (recent.size > 1000)
        for (const [key, value] of recent)
          if (value.until <= time) recent.delete(key);
      return json(await options.create(input, ownerId, token), 201);
    } catch (failure) {
      if (failure instanceof AccountAuthorizationError)
        return json(
          { error: failure.message, code: failure.code },
          failure.status,
        );
      return json(
        {
          error:
            "The user could not be created. Check that the email is unused and account setup is available, then retry.",
        },
        503,
      );
    }
  };
}
