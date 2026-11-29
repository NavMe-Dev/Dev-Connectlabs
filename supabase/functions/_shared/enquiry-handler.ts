import {
  ENQUIRY_UUID_PATTERN,
  normalizeEnquiryValues,
  validEnquiryContext,
  validateEnquiry,
} from "./enquiry-contract.ts";

type SubmissionArguments = {
  submission_id: string;
  submitted_values: ReturnType<typeof normalizeEnquiryValues>;
  submitted_context: {
    buildingId: string;
    scanId: string | null;
    spaceId: string | null;
    deskId?: string | null;
    source: "general" | "space";
  };
  submission_hash: string;
  network_hash: string;
  sender_hash: string;
};
type SubmissionResult = {
  data: { enquiryId?: unknown } | null;
  error: { code?: string; message: string } | null;
};

export class RequestError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function readBody(req: Request) {
  const maximum = 32 * 1024;
  if (Number(req.headers.get("content-length")) > maximum)
    throw new RequestError("Your enquiry is too long.", 413);
  if (!req.body) throw new RequestError("Enter your enquiry details.", 400);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > maximum) {
        await reader.cancel();
        throw new RequestError("Your enquiry is too long.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error("Invalid body");
    return value as Record<string, unknown>;
  } catch {
    throw new RequestError("Check your enquiry details and try again.", 400);
  }
}

function hex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function createEnquiryHandler(options: {
  allowedOrigins: readonly string[];
  rateSecret: string;
  submit: (args: SubmissionArguments) => Promise<SubmissionResult>;
  notify?: (enquiryId: string) => Promise<void>;
}) {
  const allowed = new Set(
    options.allowedOrigins.filter((origin) => {
      try {
        return new URL(origin).origin === origin && !origin.includes("*");
      } catch {
        return false;
      }
    }),
  );
  let hmacKey: Promise<CryptoKey> | undefined;
  const digest = async (value: string) =>
    hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  const privateDigest = async (value: string) => {
    hmacKey ??= crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(options.rateSecret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    return hex(
      await crypto.subtle.sign(
        "HMAC",
        await hmacKey,
        new TextEncoder().encode(value),
      ),
    );
  };

  return async (req: Request) => {
    const origin = req.headers.get("Origin");
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      Vary: "Origin",
    };
    if (origin && allowed.has(origin))
      headers["Access-Control-Allow-Origin"] = origin;
    const json = (body: unknown, status = 200, extra = {}) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { ...headers, ...extra },
      });
    if (!origin || !allowed.has(origin))
      return json({ error: "Origin not allowed." }, 403);
    if (req.method === "OPTIONS")
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          "Access-Control-Allow-Headers": "apikey, content-type, authorization",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
        },
      });
    if (req.method !== "POST")
      return json({ error: "Method not allowed." }, 405, {
        Allow: "POST, OPTIONS",
      });
    if (
      req.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      return json({ error: "Submit your enquiry as JSON." }, 415);
    if (!options.rateSecret)
      return json(
        { error: "Enquiry submission is temporarily unavailable." },
        503,
      );

    try {
      const body = await readBody(req);
      if (
        (body.website != null && typeof body.website !== "string") ||
        (typeof body.website === "string" && body.website.trim())
      )
        return json(
          { error: "Your enquiry could not be submitted. Please try again." },
          400,
        );
      const values = normalizeEnquiryValues(body.values);
      const fields = validateEnquiry(values);
      if (Object.keys(fields).length)
        return json(
          { error: "Check the highlighted fields and try again.", fields },
          400,
        );
      if (
        typeof body.submissionId !== "string" ||
        !ENQUIRY_UUID_PATTERN.test(body.submissionId) ||
        !validEnquiryContext(body.context)
      )
        return json(
          {
            error:
              "The experience context could not be verified. Refresh the page and try again.",
          },
          400,
        );
      const context = {
        buildingId: body.context.buildingId.toLowerCase(),
        scanId: body.context.scanId?.toLowerCase() || null,
        spaceId: body.context.spaceId?.toLowerCase() || null,
        source: body.context.source,
        ...(body.context.deskId
          ? { deskId: body.context.deskId.toLowerCase() }
          : {}),
      };
      const ip = (req.headers.get("x-forwarded-for") || "unknown")
        .split(",")[0]
        .trim()
        .slice(0, 256);
      const { data, error } = await options.submit({
        submission_id: body.submissionId.toLowerCase(),
        submitted_values: values,
        submitted_context: context,
        submission_hash: await digest(JSON.stringify({ context, values })),
        network_hash: await privateDigest(`network:${ip}`),
        sender_hash: await privateDigest(
          `sender:${values.email.toLowerCase()}`,
        ),
      });
      if (error) {
        if (error.message === "enquiry_rate_limited")
          return json(
            {
              error:
                "Too many enquiries. Please try again later. Your entries are still here.",
            },
            429,
            { "Retry-After": "3600" },
          );
        if (error.message === "enquiry_conflict")
          return json(
            {
              error:
                "These details differ from the previous attempt. Please review your entries and submit again.",
            },
            409,
          );
        if (error.message === "enquiry_context_unavailable")
          return json(
            {
              error:
                "The selected space or experience is no longer published. Refresh the experience before trying again. Your entries are kept.",
            },
            409,
          );
        if (["22023", "22P02", "23514"].includes(error.code || ""))
          return json(
            { error: "Check your enquiry details and try again." },
            400,
          );
        return json(
          {
            error:
              "Enquiry submission is temporarily unavailable. Your entries are still here; please try again later.",
          },
          503,
        );
      }
      if (data?.enquiryId !== body.submissionId.toLowerCase())
        return json(
          { error: "Submission could not be confirmed. Please retry safely." },
          503,
        );
      // The transaction already persisted the enquiry and its outbox rows.
      // Provider failures must never turn a successful submission into a loss.
      try {
        await options.notify?.(data.enquiryId);
      } catch {
        /* Durable jobs remain available to admins. */
      }
      return json({ enquiryId: data.enquiryId });
    } catch (error) {
      if (error instanceof RequestError)
        return json({ error: error.message }, error.status);
      return json(
        {
          error:
            "Your enquiry could not be submitted. Your entries are still here; please try again.",
        },
        503,
      );
    }
  };
}
