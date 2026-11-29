import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ENQUIRY_INTERESTS,
  ENQUIRY_REFERRALS,
  loadEnquiries,
  normalizeEnquiryValues,
  submitEnquiry,
  updateEnquiryStatus,
  validateEnquiry,
} from "./enquiries";
import type { EnquirySubmission } from "./enquiries";

const mocks = vi.hoisted(() => ({ client: vi.fn() }));
vi.mock("./client", () => ({ client: mocks.client }));

const values = {
  firstName: "Ada",
  lastName: "Lovelace",
  company: "Example Lab",
  email: "ada@example.test",
  phone: "",
  interest: "Taking a Tour",
  referral: "Internet Search",
  message: "Please tell me about this space.",
};
const submission: EnquirySubmission = {
  submissionId: "f1000000-0000-4000-8000-000000000001",
  context: {
    buildingId: "b1000000-0000-4000-8000-000000000001",
    source: "general",
  },
  values,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("verified Ask Craig contract", () => {
  it("has the exact verified dropdown choices and required fields, with optional company and phone", () => {
    expect(ENQUIRY_INTERESTS).toEqual([
      "General Information",
      "Leasing Information",
      "Taking a Tour",
      "Media Inquiry",
    ]);
    expect(ENQUIRY_REFERRALS).toEqual([
      "Broker",
      "Event",
      "Internet Search",
      "Social Media",
      "Word of Mouth",
      "Other",
    ]);
    expect(validateEnquiry(values)).toEqual({});
    expect(validateEnquiry({ ...values, company: "" })).toEqual({});
    expect(
      Object.keys(validateEnquiry(normalizeEnquiryValues({}))).sort(),
    ).toEqual([
      "email",
      "firstName",
      "interest",
      "lastName",
      "message",
      "referral",
    ]);
    expect(
      normalizeEnquiryValues({
        ...values,
        firstName: " Ada ",
        consent: true,
        unexpected: "ignored",
      }),
    ).toEqual(values);
  });
  it("rejects invalid addresses, forged choices, controls and oversized content", () => {
    expect(
      validateEnquiry({
        ...values,
        email: "invalid",
        interest: "Unknown",
        referral: "Unknown",
        message: "x".repeat(5001),
        phone: "x".repeat(41),
      }),
    ).toMatchObject({
      email: expect.any(String),
      interest: expect.any(String),
      referral: expect.any(String),
      message: expect.any(String),
      phone: expect.any(String),
    });
    expect(
      validateEnquiry({ ...values, firstName: "\u0001Name" }).firstName,
    ).toBeTruthy();
  });
});

describe("public submission", () => {
  it("explains network or CORS failures and retains the same attempt for a safe retry", async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ enquiryId: submission.submissionId }), {
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetcher);
    await expect(submitEnquiry(submission)).rejects.toThrow(
      "could not reach the server",
    );
    await expect(submitEnquiry(submission)).resolves.toEqual({
      enquiryId: submission.submissionId,
    });
    expect(fetcher.mock.calls[0][1].body).toBe(fetcher.mock.calls[1][1].body);
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("uses the public endpoint without a stored admin session and preserves receipt IDs on retry", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ enquiryId: submission.submissionId }), {
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetcher);
    expect(await submitEnquiry(submission)).toEqual({
      enquiryId: submission.submissionId,
    });
    fetcher.mockResolvedValueOnce(
      new Response(JSON.stringify({ enquiryId: submission.submissionId }), {
        status: 200,
      }),
    );
    await submitEnquiry(submission);
    expect(mocks.client).not.toHaveBeenCalled();
    const [url, options] = fetcher.mock.calls[0];
    expect(String(url)).toContain("/functions/v1/submit-enquiry");
    expect(options.headers.Authorization).toBeUndefined();
    expect(JSON.parse(options.body).submissionId).toBe(submission.submissionId);
    expect(fetcher.mock.calls[1][1].body).toBe(options.body);
  });
  it("keeps failures retryable, respects rate headers and never accepts an unconfirmed success", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Unavailable" }), {
          status: 429,
          headers: { "Retry-After": "90" },
        }),
      )
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    await expect(submitEnquiry(submission)).rejects.toThrow("90 seconds");
    await expect(submitEnquiry(submission)).rejects.toThrow(
      "could not be confirmed",
    );
    expect(submission.values).toEqual(values);
  });
});

describe("owner enquiry API", () => {
  function chain(result: unknown) {
    const query: Record<string, ReturnType<typeof vi.fn>> = {};
    for (const method of ["from", "select", "eq", "order", "update"])
      query[method] = vi.fn(() => query);
    query.range = vi.fn(async () => result);
    query.single = vi.fn(async () => result);
    mocks.client.mockReturnValue(query);
    return query;
  }
  it("queries scoped private rows lazily and edits only the status", async () => {
    const query = chain({ data: [], error: null });
    expect(await loadEnquiries(submission.context.buildingId, "new")).toEqual(
      [],
    );
    expect(query.from).toHaveBeenCalledWith("spatial_enquiries");
    expect(query.eq).toHaveBeenCalledWith(
      "building_id",
      submission.context.buildingId,
    );
    expect(query.eq).toHaveBeenCalledWith("status", "new");
    expect(String(query.select.mock.calls[0][0])).not.toContain("request_hash");
    const updated = { id: submission.submissionId, status: "contacted" };
    const edit = chain({ data: updated, error: null });
    expect(
      await updateEnquiryStatus(submission.submissionId, "contacted"),
    ).toEqual(updated);
    expect(edit.update).toHaveBeenCalledWith({ status: "contacted" });
  });
  it("explains a review-only schema that has not been applied", async () => {
    chain({
      data: null,
      error: { code: "PGRST205", message: "missing table" },
    });
    await expect(loadEnquiries(submission.context.buildingId)).rejects.toThrow(
      "reviewed Ask Craig migration",
    );
  });
});
