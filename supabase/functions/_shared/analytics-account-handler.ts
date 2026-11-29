import { AccountAuthorizationError } from "./account-session.ts";

export type AnalyticsAccountInput = {
  email: string;
  password: string;
  buildingIds: string[];
};

const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateAnalyticsAccount(
  value: unknown,
): AnalyticsAccountInput {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Enter the client account details.");
  const body = value as Record<string, unknown>;
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (email.length > 254 || !emailPattern.test(email))
    throw new Error("Enter a valid client email address.");
  if (password.length < 12 || password.length > 128)
    throw new Error("Use a password between 12 and 128 characters.");
  if (
    !Array.isArray(body.buildingIds) ||
    !body.buildingIds.length ||
    body.buildingIds.length > 20 ||
    body.buildingIds.some((id) => typeof id !== "string" || !uuid.test(id))
  )
    throw new Error("Select between one and 20 properties.");
  return {
    email,
    password,
    buildingIds: [...new Set(body.buildingIds)] as string[],
  };
}

export function createAnalyticsAccountHandler(options: {
  allowedOrigins: string[];
  authorize: (token: string, buildingIds: string[]) => Promise<string | null>;
  create: (
    input: AnalyticsAccountInput,
    ownerId: string,
    token: string,
  ) => Promise<{ userId: string; email: string }>;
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
  return async (request: Request) => {
    const origin = request.headers.get("Origin") || "";
    const headers = {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Vary: "Origin",
      ...(origins.has(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
    };
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers });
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
    if (!request.body)
      return json({ error: "Enter the client account details." }, 400);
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
    let input: AnalyticsAccountInput;
    try {
      input = validateAnalyticsAccount(JSON.parse(raw));
    } catch (error) {
      return json(
        {
          error:
            error instanceof SyntaxError
              ? "Enter valid account details."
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
      return json(await options.create(input, ownerId, token), 201);
    } catch (failure) {
      if (failure instanceof AccountAuthorizationError)
        return json(
          { error: failure.message, code: failure.code },
          failure.status,
        );
      // Never echo provider errors: they may contain submitted account details.
      return json(
        {
          error:
            "The client account could not be created. Check that the email is unused and account setup is available, then retry.",
        },
        503,
      );
    }
  };
}
