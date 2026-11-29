import { ENQUIRY_UUID_PATTERN } from "./enquiry-contract.ts";
import { readBody, RequestError } from "./enquiry-handler.ts";

export type EmailAdminAction = "status" | "verify" | "test" | "retry" | "sync";
export function createEmailAdminHandler(options: {
  allowedOrigins: string[];
  authorize: (buildingId: string, token: string) => Promise<boolean>;
  perform: (
    action: EmailAdminAction,
    body: Record<string, unknown>,
  ) => Promise<unknown>;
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
    if (!token)
      return json({ error: "Sign in as an authorized administrator." }, 401);
    if (
      request.headers.get("Content-Type")?.split(";")[0].trim() !==
      "application/json"
    )
      return json({ error: "JSON required." }, 415);
    try {
      const body = await readBody(request);
      if (
        typeof body.buildingId !== "string" ||
        !ENQUIRY_UUID_PATTERN.test(body.buildingId)
      )
        return json({ error: "Building context required." }, 400);
      if (!(await options.authorize(body.buildingId, token)))
        return json({ error: "Administrator access required." }, 403);
      const action = body.action as EmailAdminAction;
      if (!["status", "verify", "test", "retry", "sync"].includes(action))
        return json({ error: "Unknown email action." }, 400);
      for (const field of action === "test"
        ? ["requestId"]
        : action === "retry" || action === "sync"
          ? ["jobId"]
          : []) {
        if (
          typeof body[field] !== "string" ||
          !ENQUIRY_UUID_PATTERN.test(body[field] as string)
        )
          return json({ error: "Valid email request ID required." }, 400);
      }
      return json(await options.perform(action, body));
    } catch (error) {
      if (error instanceof RequestError)
        return json({ error: error.message }, error.status);
      // perform only throws safe internal messages; no raw auth/provider errors.
      return json(
        {
          error:
            "Email action could not be completed. Check configuration and retry safely.",
        },
        503,
      );
    }
  };
}
